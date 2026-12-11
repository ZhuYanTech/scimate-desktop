# Install SciMate 0.1.0

[Choose the installer for your computer](../../download/). On a Mac, open About This Mac and check the chip or processor. Apple M-series chips use the Apple Silicon build. On Linux, `uname -m` should report `x86_64` for the published AppImage.

## Verify the file

Download [SHA256SUMS](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/SHA256SUMS) from the same release. Compute the digest of the downloaded file and compare it with the line for that exact filename.

```sh
shasum -a 256 scimate-desktop-darwin-arm64.dmg
sha256sum scimate-desktop-linux-x86_64.AppImage
```

```powershell
Get-FileHash -Algorithm SHA256 .\scimate-desktop-win32-x64.exe
```

## Open the desktop application

On macOS, drag the application from the DMG into Applications. Both Mac builds have ad hoc signatures and have not been notarized. The Windows x64 installer has no Authenticode signature. Follow your device policy after verifying the original file. On Linux, run `chmod +x scimate-desktop-linux-x86_64.AppImage` and open the AppImage. Choose a personal or organization workspace on first launch. Public automatic updates are disabled for 0.1.0.

## Service {#service}

On macOS or Linux, install Git, Node.js 24 or later and npm. Download and verify [the service source archive](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-0.1.0-source.tar.gz). The first build needs npm and GitHub access.

```sh
tar -xzf scimate-0.1.0-source.tar.gz
cd scimate-0.1.0
npm run setup
npm run build
npm start
```

Use the one-time link in `app/.data/首次设置.md` to claim the administrator account, then sign in at `http://localhost:7465`. Keep the data directory across restarts. Put an HTTPS reverse proxy or trusted tunnel in front of the gateway for remote access and keep the internal port 17465 private.
