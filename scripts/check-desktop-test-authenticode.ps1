param(
  [ValidateSet('init', 'sign', 'observe-installer', 'cleanup')][string]$Action,
  [string]$Target,
  [string]$Scratch
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:SCIMATE_REHEARSAL_RUNNER -ne 'github-hosted') { throw 'Use only a disposable GitHub Actions Windows runner.' }
if ($Action -eq 'observe-installer') {
  $log = Join-Path $Target 'logs\desktop.log'
  $deadline = [DateTime]::UtcNow.AddSeconds(55)
  while ([DateTime]::UtcNow -lt $deadline) {
    $line = Get-Content -LiteralPath $log -Tail 100 -ErrorAction SilentlyContinue |
      Select-String '\[updater\] Windows installer PID (\d+)' | Select-Object -Last 1
    if ($line) {
      $installerId = [int]$line.Matches[0].Groups[1].Value
      $installer = Get-Process -Id $installerId
      $expected = Join-Path $Target 'updates\scimate-update-*\scimate-desktop-win32-x64.exe'
      if ($installer.Path -notlike $expected) { throw "Unexpected process at installer PID $installerId." }
      $null = $installer.Handle
      Write-Output "Observed native NSIS installer PID $installerId."
      if (-not $installer.WaitForExit(90000)) { throw "NSIS installer PID $installerId did not exit." }
      $result = [ordered]@{ installerPid = $installerId; exitCode = $installer.ExitCode }
      $result | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath 'windows-npm-evidence/installer-process.json'
      Write-Output "Native NSIS installer PID $installerId exited $($installer.ExitCode)."
      if ($installer.ExitCode -ne 0) { throw 'The native NSIS installer failed.' }
      exit
    }
    Start-Sleep -Milliseconds 150
  }
  throw 'The desktop did not report starting its native NSIS installer.'
}
$thumbprintPath = Join-Path $Scratch 'authenticode-test-thumbprint'
if ($Action -eq 'init') {
  Write-Output 'Creating a non-exportable four-hour test signing key in the runner.'
  $certificate = New-SelfSignedCertificate -Type CodeSigningCert -Subject 'CN=SciMate disposable CI update test' -CertStoreLocation Cert:\CurrentUser\My -KeyExportPolicy NonExportable -NotAfter (Get-Date).AddHours(4)
  Set-Content -LiteralPath $thumbprintPath -Value $certificate.Thumbprint
  $publicPath = Join-Path $Scratch 'authenticode-test-public.cer'
  Export-Certificate -Cert $certificate -FilePath $publicPath | Out-Null
  Write-Output 'Installing only the public test certificate in the hosted runner root store.'
  & certutil.exe -f -addstore Root $publicPath
  if ($LASTEXITCODE -ne 0) { throw "The hosted runner could not trust the test certificate: $LASTEXITCODE" }
  exit
}
if ($Action -eq 'cleanup') {
  $thumbprint = (Get-Content -LiteralPath $thumbprintPath -Raw).Trim()
  & certutil.exe -delstore Root $thumbprint | Out-Null
  Remove-Item -LiteralPath "Cert:\CurrentUser\My\$thumbprint" -DeleteKey -ErrorAction SilentlyContinue
  exit
}
if ($Action -eq 'sign') {
  $thumbprint = (Get-Content -LiteralPath $thumbprintPath -Raw).Trim()
  $kits = Join-Path "${env:ProgramFiles(x86)}" 'Windows Kits\10\bin'
  $tool = Get-ChildItem -LiteralPath $kits -Directory | Sort-Object Name -Descending |
    ForEach-Object { Join-Path $_.FullName 'x64\signtool.exe' } |
    Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (-not $tool) { throw 'The hosted Windows SDK has no x64 signtool.exe.' }
  Write-Output 'Signing the complete disposable NSIS update with the Windows SDK.'
  & $tool sign /s My /sha1 $thumbprint /fd SHA256 $Target
  if ($LASTEXITCODE -ne 0) { throw "The Windows SDK could not sign the installer: $LASTEXITCODE" }
  $signed = Get-AuthenticodeSignature -LiteralPath $Target
  if ($signed.Status -ne 'Valid' -or $signed.SignerCertificate.Thumbprint -ne $thumbprint) {
    throw "Native Authenticode verification rejected the disposable installer: $($signed.Status) $($signed.StatusMessage)"
  }
  Write-Output 'Native Authenticode verified the disposable NSIS signature.'
  exit
}
