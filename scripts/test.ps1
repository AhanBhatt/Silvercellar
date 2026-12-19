[CmdletBinding()]
param([switch]$Validate,[switch]$Benchmarks,[switch]$Smoke)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$plugins=$env:PYTEST_DISABLE_PLUGIN_AUTOLOAD
try {
    $python = '.\.venv\Scripts\python.exe'
    $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD='1'
    & $python -m pytest -q tests
    if ($LASTEXITCODE) { throw 'Tests failed' }
    if ($Smoke) {
        $out = Join-Path '.cache' ("qa-" + [guid]::NewGuid().ToString('N'))
        & $python -m silvercellar --self-test $out
        $rc=$LASTEXITCODE
        Get-Content "$out\smoke.json"
        if ($rc) { throw 'Desktop smoke test failed' }
    }
    if ($Validate) {
        & $python -m validation.measure
        if ($LASTEXITCODE) { throw 'Density and spatial evaluation failed' }
        & $python scripts/check_reference.py
        if ($LASTEXITCODE) { throw 'Reference comparison failed' }
    }
    if ($Benchmarks) {
        & $python scripts/profile_engine.py
        if ($LASTEXITCODE) { throw 'Profiling failed' }
        & $python -m validation.benchmark
        if ($LASTEXITCODE) { throw 'Benchmark failed' }
    }
    if ($Validate -or $Benchmarks) {
        & $python -m validation.report
        if ($LASTEXITCODE) { throw 'Refresh both reports against the current code' }
    }
} finally {
    $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD=$plugins
    Pop-Location
}
