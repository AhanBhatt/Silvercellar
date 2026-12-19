[CmdletBinding()]
param([switch]$CpuOnly,[switch]$SkipTests)
$ErrorActionPreference='Stop'
$oldPath=$env:PATH
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    if (-not (Test-Path '.venv\Scripts\python.exe')) {
        & "$PSScriptRoot\setup.ps1" -RuntimeOnly -CpuOnly:$CpuOnly
    } else {
        & "$PSScriptRoot\build-engine.ps1" -CpuOnly:$CpuOnly
    }
    if (-not $SkipTests) { & "$PSScriptRoot\test.ps1" }
    if (-not (Test-Path '.venv-package\Scripts\python.exe')) {
        & .venv\Scripts\python.exe -m venv .venv-package
        if ($LASTEXITCODE) { throw 'Could not create package environment' }
    }
    $python = '.\.venv-package\Scripts\python.exe'
    & $python -m pip install --disable-pip-version-check -r runtime.lock
    if ($LASTEXITCODE) { throw 'Packaging environment failed' }
    & $python scripts/tools.py inno
    if ($LASTEXITCODE) { throw 'Inno Setup acquisition failed' }
    $env:PATH="$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0"
    $env:SILVERCELLAR_PACKAGE_CPU=if($CpuOnly){'1'}else{'0'}
    & $python -m PyInstaller --noconfirm --clean Silvercellar.spec
    if ($LASTEXITCODE) { throw 'Freezing failed' }
    & .cache\inno\tools\ISCC.exe /Q scripts/Silvercellar.iss
    if ($LASTEXITCODE) { throw 'Installer compilation failed' }
    $out = Join-Path $PWD ('.cache\smoke-'+[guid]::NewGuid().ToString('N'))
    $proc=Start-Process -WindowStyle Hidden -FilePath .\dist\Silvercellar\Silvercellar.exe -ArgumentList "--self-test `"$out`"" -PassThru
    if (-not $proc.WaitForExit(600000)) { throw 'Portable self-test timed out' }
    Get-Content "$out\smoke.json"
    if ($proc.ExitCode -ne 0) { throw 'Portable self-test failed' }
    $env:PATH=$oldPath
    & $python -c "import shutil;shutil.make_archive('release/Silvercellar-1.0.0-Portable-x64','zip','dist','Silvercellar')"
    if ($LASTEXITCODE) { throw 'ZIP creation failed' }
    Get-ChildItem release
} finally {
    $env:PATH=$oldPath
    $env:SILVERCELLAR_PACKAGE_CPU=$null
    Pop-Location
}
