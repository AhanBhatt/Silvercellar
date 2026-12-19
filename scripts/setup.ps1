[CmdletBinding()]
param([switch]$RuntimeOnly,[switch]$CpuOnly,[switch]$Samples)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $lock = if ($RuntimeOnly) { 'tests.lock' } else { 'requirements.lock' }
    if (-not (Test-Path '.venv\Scripts\python.exe')) {
        python -c "import sys; assert sys.version_info[:2]==(3,13) and sys.maxsize>2**32, 'Use Python 3.13 x64'"
        if ($LASTEXITCODE) { throw 'Python 3.13 x64 required' }
        python -m venv .venv
        if ($LASTEXITCODE) { throw 'Unable to create environment' }
    }
    $python = '.\.venv\Scripts\python.exe'
    & $python -m pip install --disable-pip-version-check -r $lock
    if ($LASTEXITCODE) { throw 'Dependency installation failed' }
    & "$PSScriptRoot\build-engine.ps1" -CpuOnly:$CpuOnly
    if ($Samples) {
        & $python scripts/fetch_photos.py --raw
        if ($LASTEXITCODE) { throw 'CC0 input acquisition failed' }
    }
    & $python -c "from silvercellar.engine import device; print('Renderer:',device())"
    if ($LASTEXITCODE) { throw 'Missing renderer' }
} finally {
    Pop-Location
}
