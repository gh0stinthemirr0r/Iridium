$ErrorActionPreference = 'Stop'
$expectedVersion = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '../package.json') | ConvertFrom-Json).version
$installerPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../release/Iridium-$expectedVersion-x64.msi"))
$logPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../test-results/msi-install.log'))
New-Item -ItemType Directory -Path (Split-Path -Parent $logPath) -Force | Out-Null
$process = Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', ('"' + $installerPath + '"'), '/qn', '/norestart', 'ALLUSERS=2', 'MSIINSTALLPERUSER=1', '/L*V', ('"' + $logPath + '"')) -WindowStyle Hidden -Wait -PassThru
if ($process.ExitCode -notin @(0, 3010)) { throw "MSI installation failed: $($process.ExitCode). See $logPath" }
$registration = Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall' | Get-ItemProperty | Where-Object {$_.DisplayName -eq 'Iridium' -and $_.DisplayVersion -like "$expectedVersion*"}
if (!$registration) { throw 'MSI uninstall registration missing' }
$desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Iridium.lnk'
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Iridium.lnk'
if (!(Test-Path -LiteralPath $desktop)) { throw 'Desktop shortcut missing' }
if (!(Test-Path -LiteralPath $startMenu)) { throw 'Start menu shortcut missing' }
$shell = New-Object -ComObject WScript.Shell
$installedExe = $shell.CreateShortcut($startMenu).TargetPath
if (!(Test-Path -LiteralPath $installedExe)) { throw "Installed executable missing: $installedExe" }
$version = (Get-Item -LiteralPath $installedExe).VersionInfo.ProductVersion
if ($version -notlike "$expectedVersion*") { throw "Unexpected installed version: $version" }
@{installerExit=$process.ExitCode; executable=$installedExe;version=$version;desktopShortcut=$desktop;startMenuShortcut=$startMenu} | ConvertTo-Json | Set-Content (Join-Path $PSScriptRoot '../test-results/msi-installed.json') -Encoding utf8
$env:IRIDIUM_TEST_EXE=$installedExe
node (Join-Path $PSScriptRoot 'packaged-smoke.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Installed app validation failed' }
Write-Output 'PASS MSI installation, version, desktop and Start menu shortcuts, and installed app checks'
