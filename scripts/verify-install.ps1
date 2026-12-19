# Installs and uninstalls only a new disposable copy. Leaves the test evidence under .cache.
[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$setup=Join-Path $root 'release\Silvercellar-2.0.0-Setup-x64.exe'
$installation='{A56DF3AF-1C81-452F-9517-9B793256083D}_is1'
foreach ($hive in @('HKCU:','HKLM:')) {
    if (Test-Path -LiteralPath "$hive\Software\Microsoft\Windows\CurrentVersion\Uninstall\$installation") {
        throw 'Silvercellar is already installed. Use a fresh test machine.'
    }
}
$test=Join-Path $root ('.cache\installer-'+[guid]::NewGuid().ToString('N'))
$app=Join-Path $test 'Silvercellar'
$witness=Join-Path $test 'evidence'
New-Item -ItemType Directory -Path $witness -Force | Out-Null
Write-Host "Evidence folder $witness"
$oldPath=$env:PATH
function Invoke-SilvercellarVerification {
    param([string]$Program,[string]$Options)
    $process=Start-Process -FilePath $Program -ArgumentList $Options -WindowStyle Hidden -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "$Program returned $($process.ExitCode)" }
}
$quiet='/SP- /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOICONS'
try {
    $env:PATH="$env:SystemRoot\System32;$env:SystemRoot"
    (Get-FileHash -LiteralPath $setup).Hash | Set-Content -LiteralPath "$witness\installer.sha256"
    Invoke-SilvercellarVerification $setup "$quiet /DIR=`"$app`" /LOG=`"$witness\install.log`""
    $exe=Join-Path $app 'Silvercellar.exe'
    if (-not (Test-Path -LiteralPath $exe)) { throw 'Installer did not create the requested app directory' }
    Invoke-SilvercellarVerification $exe "--self-test `"$witness`""
    $smoke=Get-Content -LiteralPath "$witness\smoke.json" -Raw | ConvertFrom-Json
    if (-not ($smoke.passed -and $smoke.reopened)) { throw 'Installed smoke test failed' }
    Get-Content -LiteralPath "$witness\smoke.json"
} finally {
    $env:PATH=$oldPath
    $uninstaller=Join-Path $app 'unins000.exe'
    if (Test-Path -LiteralPath $uninstaller) {
        Invoke-SilvercellarVerification $uninstaller "$quiet /LOG=`"$witness\uninstall.log`""
    }
}
if (Test-Path -LiteralPath $app) { throw 'App directory left behind' }
Write-Host "Uninstall verified"
