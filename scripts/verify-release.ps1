# Inspect the built Windows artifacts without running the installer.
[CmdletBinding()]
param([switch] $WriteChecksums)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$release = Join-Path $root 'release'
$version = (Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json).version
$msi = Get-Item -LiteralPath (Join-Path $release "Iridium-$version-x64.msi")
$portable = Get-Item -LiteralPath (Join-Path $release "Iridium-$version-portable.exe")
$app = Get-Item -LiteralPath (Join-Path $release 'win-unpacked/Iridium.exe')
$asar = Get-Item -LiteralPath (Join-Path $release 'win-unpacked/resources/app.asar')
foreach ($file in @($app, $portable)) {
    if ($file.VersionInfo.ProductVersion -notin @($version, "$version.0")) {
        throw "Unexpected version for $($file.Name)"
    }
}

$installer = New-Object -ComObject WindowsInstaller.Installer
$db = $installer.OpenDatabase($msi.FullName, 0)
$query = $db.OpenView('SELECT `Property`, `Value` FROM `Property`')
$query.Execute()
$properties = @{}
while ($row = $query.Fetch()) { $properties[$row.StringData(1)] = $row.StringData(2) }
$query.Close()
if ($properties.ProductName -ne 'Iridium' -or $properties.ProductVersion -ne "$version.0") {
    throw 'Unexpected MSI product name or version'
}

$query = $db.OpenView('SELECT `FileName`, `FileSize` FROM `File`')
$query.Execute()
$sizes = @{}
while ($row = $query.Fetch()) {
    $name = $row.StringData(1).Split('|')[-1]
    $sizes[$name] = $row.IntegerData(2)
}
$query.Close()
foreach ($file in @($app, $asar)) {
    if ($sizes[$file.Name] -ne $file.Length) {
        throw "The MSI file table does not match $($file.Name)"
    }
}
Write-Output "PASS Iridium $version executable versions, MSI metadata and payload sizes"

$manifest = Join-Path $release "SHA256SUMS-$version.txt"
$hashes = foreach ($file in @($msi, $portable)) {
    (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash.ToLowerInvariant() + '  ' + $file.Name
}
if ($WriteChecksums) { Set-Content -LiteralPath $manifest -Value $hashes -Encoding ascii }
if (Compare-Object -ReferenceObject $hashes -DifferenceObject @(Get-Content -LiteralPath $manifest)) {
    throw 'The published files do not match the SHA-256 manifest'
}
Write-Output "PASS $manifest"
