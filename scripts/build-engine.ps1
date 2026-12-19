# Build the static-CRT CPU engine and, if nvcc 13+ is available, a CUDA engine.
[CmdletBinding()]
param([switch]$CpuOnly)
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
$build = New-Item -ItemType Directory -Force -Path (Join-Path $root 'build\renderer')
$target = Join-Path $root 'silvercellar\physical'
$source = Join-Path $target 'renderer.cu'
Push-Location $build.FullName
try {
    & cl.exe /nologo /O2 /fp:precise /MT /EHsc /std:c++17 /TP /LD $source /Fe:cpu.dll
    if ($LASTEXITCODE -ne 0) { throw 'CPU renderer failed to build.' }
    Copy-Item -LiteralPath cpu.dll -Destination $target -Force
    if (-not $CpuOnly -and (Get-Command nvcc.exe -ErrorAction SilentlyContinue)) {
        & nvcc.exe -std=c++17 --extended-lambda --shared -O3 -Xcompiler=/MT --cudart=static --fmad=false -gencode 'arch=compute_75,code=compute_75' -gencode 'arch=compute_120,code=sm_120' $source -o cuda.dll
        if ($LASTEXITCODE -ne 0) { throw 'CUDA renderer failed to build.' }
        Copy-Item -LiteralPath cuda.dll -Destination $target -Force
    }
} finally {
    Pop-Location
}
