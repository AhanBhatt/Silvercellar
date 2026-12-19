# Native Windows application for hosts with an Edit With picker.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$msvc = Get-Command cl.exe -ErrorAction SilentlyContinue
if (-not $env:INCLUDE -or -not $msvc) {
    $finder = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    $install = & $finder -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (-not $install) { throw 'Install Visual Studio Build Tools with Desktop development with C++.' }
    $vars = Join-Path $install 'VC\Auxiliary\Build\vcvars64.bat'
    $lines = & cmd.exe /d /c ('call "' + $vars + '" > nul && set')
    foreach ($line in $lines) {
        if ($line -match '^([^=]+)=(.*)$') {
            [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
        }
    }
}
$build = Join-Path $root 'build\editor'
New-Item -ItemType Directory -Force -Path $build | Out-Null
Push-Location $build
try {
    & cl.exe /nologo /O2 /MT /EHsc /std:c++17 /utf-8 "$root\editor\main.cpp" "/Fe:$build\Silvercellar Editor.exe" user32.lib shell32.lib /link /SUBSYSTEM:WINDOWS
    if ($LASTEXITCODE -ne 0) { throw 'Editor build failed.' }
} finally {
    Pop-Location
}

