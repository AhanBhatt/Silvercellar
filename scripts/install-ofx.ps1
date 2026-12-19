# Run elevated with Resolve closed. This script manages only Silvercellar's bundle.
#Requires -RunAsAdministrator
[CmdletBinding()]
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$plugins = Join-Path $env:CommonProgramFiles 'OFX\Plugins'
$target = Join-Path $plugins 'Silvercellar.ofx.bundle'
$source = Join-Path $PSScriptRoot 'Silvercellar.ofx.bundle'
$files = @('Contents\Win64\Silvercellar.ofx', 'Contents\Resources\OpenFX.txt', 'Contents\Resources\Silvercellar.txt')
if (-not [Environment]::Is64BitProcess) { throw 'Run the x64 edition of PowerShell.' }
if (Get-Process -Name Resolve -ErrorAction SilentlyContinue) { throw 'Close Resolve and try again.' }
if ($Uninstall) {
    foreach ($file in $files) {
        $path = Join-Path $target $file
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
    }
    foreach ($folder in @("$target\Contents\Win64","$target\Contents\Resources","$target\Contents",$target)) {
        if ((Test-Path -LiteralPath $folder) -and -not (Get-ChildItem -LiteralPath $folder -Force)) {
            Remove-Item -LiteralPath $folder
        }
    }
    $installed = Get-ItemPropertyValue -LiteralPath HKCU:\Software\Silvercellar -Name InstallPath -ErrorAction SilentlyContinue
    if ($installed -eq $PSScriptRoot) {
        Remove-ItemProperty -LiteralPath HKCU:\Software\Silvercellar -Name InstallPath
    }
    Write-Host 'Removed Silvercellar OpenFX. Relaunch Resolve.'
    return
}
if (-not (Test-Path -LiteralPath "$PSScriptRoot\Silvercellar.exe")) {
    throw 'Place Install-OFX.ps1 and the Silvercellar.ofx.bundle folder beside Silvercellar.exe.'
}
foreach ($file in $files) {
    $path = Join-Path $target $file
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $path) | Out-Null
    Copy-Item -LiteralPath (Join-Path $source $file) -Destination $path -Force
}
if (-not (Test-Path -LiteralPath HKCU:\Software\Silvercellar)) {
    New-Item -Path HKCU:\Software\Silvercellar | Out-Null
}
New-ItemProperty -Path HKCU:\Software\Silvercellar -Name InstallPath -PropertyType String -Value $PSScriptRoot -Force | Out-Null
Write-Host "Installed in $target. Relaunch Resolve and search the Effects library for Silvercellar."

