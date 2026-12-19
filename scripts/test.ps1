[CmdletBinding()]
param(
    [switch]$Validate,[switch]$Benchmarks,[switch]$Smoke,
    [ValidateSet('all','core','microscope','desktop','movie','codecs','exports')]
    [string]$Suite='all'
)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$plugins=$env:PYTEST_DISABLE_PLUGIN_AUTOLOAD
try {
    $python = '.\.venv\Scripts\python.exe'
    $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD='1'
    # Every file has one home. New files go to core unless assigned below.
    # Local builds keep a single process to catch cross-module regressions.
    $selection = @('tests')
    if ($Suite -ne 'all') {
        $selection = @(foreach ($file in Get-ChildItem -Path tests -Filter 'test_*.py' -File -Recurse) {
            $group = switch -Regex ($file.BaseName) {
                '^test_(strata_|emulsion$)' { 'microscope'; break }
                '^test_(window|studio|ui_regression)$' { 'desktop'; break }
                '^test_motion_dialog$' { 'movie'; break }
                '^test_video$' { 'codecs'; break }
                '^test_workflow$' { 'exports'; break }
                default { 'core' }
            }
            if ($group -eq $Suite) { $file.FullName }
        })
        if (-not $selection.Count) { throw "No tests in suite $Suite" }
        if ($Suite -eq 'movie') {
            # Split the long-running codec exports from pause/resume, seeking
            # and the Qt timeline test without selecting a partial parameter set.
            $selection += @('tests/test_video.py','-k','not test_timestamped_exports')
        } elseif ($Suite -eq 'codecs') {
            $selection += @('-k','test_timestamped_exports')
        }
    }
    & $python -m pytest -q --durations=8 @selection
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
