# Build a native x64 OpenFX bundle. No runtime dependency on the developer SDK.
[CmdletBinding()]
param([switch]$Test, [string]$Python)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $Python) {
    $Python = Join-Path $root '.venv\Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $Python)) { $Python = 'python.exe' }
}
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
$build = Join-Path $root 'build\ofx'
$bundle = Join-Path $build 'Silvercellar.ofx.bundle'
$bin = Join-Path $bundle 'Contents\Win64'
$resources = Join-Path $bundle 'Contents\Resources'
New-Item -ItemType Directory -Force -Path $bin,$resources | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'ofx\include\LICENSE.md') -Destination "$resources\OpenFX.txt"
Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination "$resources\Silvercellar.txt"
Copy-Item -LiteralPath (Join-Path $root 'scripts\install-ofx.ps1') -Destination "$build\Install-OFX.ps1"
Push-Location $root
try {
    & $Python -c "from silvercellar.stocks import STOCKS;from pathlib import Path;import json;Path('build/ofx/stocks.inc').write_text(','.join(map(json.dumps,STOCKS)),encoding='ascii')"
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read film list.' }
} finally {
    Pop-Location
}
Push-Location $build
try {
    $options = @('/nologo','/O2','/MT','/EHsc','/std:c++17','/utf-8',"/I$root\ofx\include","/I$build")
    & cl.exe @options /LD "$root\ofx\Silvercellar.cpp" "/Fe:$bin\Silvercellar.ofx" advapi32.lib ole32.lib /link /IMPLIB:Silvercellar.lib
    if ($LASTEXITCODE -ne 0) { throw 'OpenFX build failed.' }
    if ($Test) {
        $testDir = Join-Path $root 'build\test-ofx'
        New-Item -ItemType Directory -Force -Path $testDir | Out-Null
        Copy-Item -LiteralPath $bundle -Destination $testDir -Recurse -Force
        & cl.exe @options "$root\ofx\host_test.cpp" "/Fe:$testDir\Silvercellar.exe"
        if ($LASTEXITCODE -ne 0) { throw 'OFX test host did not compile.' }
        $env:SILVERCELLAR_TEST_PYTHON = (Get-Command $Python).Source
        $env:PYTHONPATH = $root
        & "$testDir\Silvercellar.exe" "$testDir\Silvercellar.ofx.bundle\Contents\Win64\Silvercellar.ofx"
        if ($LASTEXITCODE -ne 0) { throw 'OFX host test failed.' }
    }
} finally {
    Pop-Location
}


