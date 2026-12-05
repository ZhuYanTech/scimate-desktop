param(
  [ValidateSet('sign', 'finish-installer', 'cleanup')][string]$Action,
  [string]$Target,
  [string]$Scratch
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Use only a disposable GitHub Actions Windows runner.' }
$thumbprintPath = Join-Path $Scratch 'authenticode-test-thumbprint'
if ($Action -eq 'sign') {
  $certificate = New-SelfSignedCertificate -Type CodeSigningCert -Subject 'CN=SciMate disposable CI update test' `
    -CertStoreLocation Cert:\CurrentUser\My -KeyExportPolicy NonExportable -NotAfter (Get-Date).AddHours(4)
  Set-Content -LiteralPath $thumbprintPath -Value $certificate.Thumbprint
  $publicOnly = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($certificate.RawData)
  foreach ($name in @('Root', 'TrustedPublisher')) {
    $store = [System.Security.Cryptography.X509Certificates.X509Store]::new($name, 'CurrentUser')
    try { $store.Open('ReadWrite'); $store.Add($publicOnly) } finally { $store.Close() }
  }
  Set-AuthenticodeSignature -LiteralPath $Target -Certificate $certificate -HashAlgorithm SHA256 | Out-Null
  $signed = Get-AuthenticodeSignature -LiteralPath $Target
  if ($signed.Status -ne 'Valid' -or $signed.SignerCertificate.Thumbprint -ne $certificate.Thumbprint) {
    throw "Native Authenticode verification rejected the disposable installer: $($signed.Status) $($signed.StatusMessage)"
  }
  Write-Output 'Native Authenticode verified the disposable NSIS signature.'
  exit
}
if ($Action -eq 'cleanup') {
  if (Test-Path -LiteralPath $thumbprintPath) {
    $thumbprint = (Get-Content -LiteralPath $thumbprintPath -Raw).Trim()
    foreach ($name in @('Root', 'TrustedPublisher')) {
      Remove-Item -LiteralPath "Cert:\CurrentUser\$name\$thumbprint" -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath "Cert:\CurrentUser\My\$thumbprint" -DeleteKey -ErrorAction SilentlyContinue
  }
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
    Where-Object { $_.ExecutablePath -like $staged })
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
