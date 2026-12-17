# Windows installation — Iridium 0.4.0

Download the [Windows x64 installer](https://github.com/gh0stinthemirr0r/Iridium/releases/download/v0.4.0/Iridium-0.4.0-x64.msi) from [GitHub Releases](https://github.com/gh0stinthemirr0r/Iridium/releases/tag/v0.4.0). Open `Iridium-0.4.0-x64.msi` and follow the wizard. It defaults to an installation for your Windows user. The wizard also offers an all-users installation, which requires appropriate Windows privileges.

The installer creates desktop and Start menu shortcuts and registers Iridium in Windows Installed Apps. Remove it through Settings > Apps > Installed apps. Your vaults are separate user data and are not part of the MSI payload.

The [portable executable](https://github.com/gh0stinthemirr0r/Iridium/releases/download/v0.4.0/Iridium-0.4.0-portable.exe) runs without installation. It uses the normal Windows application-data folder for preferences. Vault settings, local history, trash and the index live in the vault's hidden `.iridium` folder.

Both builds are unsigned. Compare the SHA-256 hash of your download with the matching filename in the [release manifest](https://github.com/gh0stinthemirr0r/Iridium/releases/download/v0.4.0/SHA256SUMS-0.4.0.txt). In PowerShell, run the following command in the download folder, substituting the portable filename if needed.

```powershell
Get-FileHash -Algorithm SHA256 .\Iridium-0.4.0-x64.msi
```

If the hash differs, discard that download. A matching checksum verifies the file against the manifest. It does not authenticate the publisher.

## Unattended installation

The following command installs Iridium for the current Windows user without showing the wizard.

```powershell
msiexec /i "Iridium-0.4.0-x64.msi" /qn /norestart ALLUSERS=2 MSIINSTALLPERUSER=1
```

## Verifying a local build

After `npm run package`, run `.\scripts\verify-release.ps1 -WriteChecksums` from the project directory to generate a manifest for your build. Run `.\scripts\verify-release.ps1` again to check executable versions, MSI metadata, payload sizes and the local manifest without installing the app. A fresh build can differ from the published package.

**For maintainers** — `tests/msi-install.ps1` performs a real, silent installation and leaves the app installed. Use a disposable Windows environment for that test. The normal `npm run check` and `npm run test:packaged` commands leave the installed app alone.
