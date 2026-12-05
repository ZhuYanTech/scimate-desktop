param(
  [ValidateSet('init', 'sign', 'finish-installer', 'cleanup')][string]$Action,
  [string]$Target,
  [string]$Scratch
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:SCIMATE_REHEARSAL_RUNNER -ne 'github-hosted') { throw 'Use only a disposable GitHub Actions Windows runner.' }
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
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class SciMateInstallerDialog {
    [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr wparam, IntPtr lparam);
}
'@
$staged = Join-Path $Target 'updates\scimate-update-*\scimate-desktop-win32-x64.exe'
$seen = $false
$sent = 0
$deadline = [DateTime]::UtcNow.AddSeconds(85)
while ([DateTime]::UtcNow -lt $deadline) {
  $processes = @(Get-CimInstance Win32_Process -Filter "Name = 'scimate-desktop-win32-x64.exe'" |
    Where-Object { $_.ExecutablePath -like $staged -or $_.CommandLine -match '(?i)\s--updated(?:\s|$)' })
  if ($processes.Count -eq 0 -and $seen) {
    Write-Output "Native NSIS updater exited after $sent confirmation clicks."
    exit
  }
  foreach ($entry in $processes) {
    $seen = $true
    $process = Get-Process -Id $entry.ProcessId -ErrorAction SilentlyContinue
    if (-not $process -or $process.MainWindowHandle -eq [IntPtr]::Zero) { continue }
    $button = [SciMateInstallerDialog]::GetDlgItem($process.MainWindowHandle, 1)
    if ($button -ne [IntPtr]::Zero -and [SciMateInstallerDialog]::IsWindowEnabled($button)) {
      [SciMateInstallerDialog]::PostMessage($process.MainWindowHandle, 0x111, [IntPtr]1, $button) | Out-Null
      $sent++
    }
  }
  Start-Sleep -Milliseconds 500
}
throw "Timed out waiting for the updater's native NSIS window or exit (installer seen: $seen, clicks: $sent)."
