# Runs only inside the disposable, network-disabled Windows Server container.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$Sha256
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if ($env:SILVERCELLAR_DISPOSABLE -ne '1') {
    throw 'Use the clean Windows workflow. This script expects its disposable container.'
}
$installer = 'C:\input\setup.exe'
$homeDir = 'C:\Silvercellar'
$exe = Join-Path $homeDir 'Silvercellar.exe'
$out = 'C:\evidence'
$work = 'C:\offline-test'
$quiet = @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/SP-')
$record = [ordered]@{
    os = [Environment]::OSVersion.Version.ToString()
    installerSha256 = $Sha256
    offline = $false
    noDeveloperPython = $false
    installed = $false
    smoke = $false
    uninstalled = $false
}

function Invoke-VerifiedProcess {
    param([string]$File, [string[]]$Arguments, [string]$Stage, [int]$Seconds)
    Write-Host "Running $Stage (timeout $Seconds s)"
    $options = @{
        FilePath = $File
        ArgumentList = $Arguments
        PassThru = $true
        WindowStyle = 'Hidden'
        RedirectStandardOutput = "$out\$Stage.stdout.log"
        RedirectStandardError = "$out\$Stage.stderr.log"
    }
    $proc = Start-Process @options
    # Windows PowerShell 5.1 can lose ExitCode after WaitForExit without this.
    $null = $proc.Handle
    if (-not $proc.WaitForExit(1000 * $Seconds)) { throw "$Stage timed out" }
    $proc.WaitForExit()
    if ($proc.ExitCode -ne 0) { throw "$Stage returned exit code $($proc.ExitCode)" }
    Write-Host "$Stage returned 0"
}

try {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $installer).Hash -ne $Sha256) {
        throw 'Installer SHA-256 mismatch inside container'
    }
    $active = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
        Where-Object {
            $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback' -and
            $_.GetIPProperties().UnicastAddresses.Count -gt 0
        }
    if ($active) { throw 'Container has an active network interface' }
    $record.offline = $true
    foreach ($name in 'python.exe','python3.exe','py.exe') {
        if (Get-Command $name -ErrorAction SilentlyContinue) { throw "Unexpected runtime $name" }
    }
    foreach ($key in 'HKLM:\SOFTWARE\Python','HKCU:\SOFTWARE\Python','HKLM:\SOFTWARE\Wow6432Node\Python') {
        if (Test-Path -LiteralPath $key) { throw "Unexpected Python registration at $key" }
    }
    $record.noDeveloperPython = $true
    if ((Test-Path -LiteralPath $homeDir) -or (Test-Path -LiteralPath $work)) {
        throw 'Expected a clean image'
    }
    New-Item -ItemType Directory -Path $work | Out-Null
    Write-Host "Windows build $($record.os), offline, no developer Python in PATH or registry"
    Invoke-VerifiedProcess $installer ($quiet + @("/DIR=$homeDir","/LOG=$out\install.log")) 'install' 240
    if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Installed executable missing' }
    $record.installed = $true

    # The container has no interactive desktop. Exercise the Qt GUI offscreen.
    $env:QT_QPA_PLATFORM = 'offscreen'
    $env:QT_QPA_FONTDIR = Join-Path $env:SystemRoot 'Fonts'
    $env:QT_OPENGL = 'software'
    $env:SILVERCELLAR_BACKEND = 'cpu'
    $env:SILVERCELLAR_STRATA = 'cpu'
    $env:QT_DEBUG_PLUGINS = '1'
    $env:PYTHONPATH = $null
    $env:PYTHONHOME = $null
    Set-Location -LiteralPath $work
    Invoke-VerifiedProcess $exe @('--self-test', $work) 'self-test' 600
    $smoke = Get-Content -Raw -LiteralPath "$work\smoke.json" | ConvertFrom-Json
    if (-not $smoke.passed -or -not $smoke.reopened) { throw 'Self-test or reopen failed' }
    if ($smoke.native_grid -ne $true -or $smoke.strata_sites -lt 1) { throw 'Missing Strata grid or sites' }
    foreach ($view in 'grains','section','light','compare','photo','1:1') {
        if ($view -notin $smoke.strata_views) { throw "Missing Strata view $view" }
    }
    foreach ($format in 'jpeg','tiff16','tiff32','png','original') {
        if ($smoke.exports.$format -ne 'done') { throw "Missing export $format" }
    }
    $record.smoke = $true
    Write-Host 'Import, edit, export, original preservation and reopen succeeded'
}
finally {
    try {
        if (Test-Path -LiteralPath "$work\smoke.json") {
            Copy-Item -LiteralPath "$work\smoke.json" -Destination $out
            Get-Content -LiteralPath "$out\smoke.json"
        }
        if (Test-Path -LiteralPath $work) {
            Get-ChildItem -LiteralPath $work -Filter '*.png' -File |
                Where-Object { $_.BaseName -in 'darkroom','contact','strip','scope','split','queue','table',
                                                 'section','light','comparison','native' } |
                Copy-Item -Destination $out
        }
        if ($record.installed) {
            $uninstaller = Get-ChildItem -LiteralPath $homeDir -Filter 'unins*.exe' -File |
                Select-Object -First 1
            if (-not $uninstaller) { throw 'Uninstaller missing' }
            Invoke-VerifiedProcess $uninstaller.FullName ($quiet + "/LOG=$out\uninstall.log") 'uninstall' 180
            for ($attempt = 0; $attempt -lt 30 -and (Test-Path -LiteralPath $homeDir); $attempt++) {
                Start-Sleep -Seconds 1
            }
            if (Test-Path -LiteralPath $homeDir) {
                Get-ChildItem -LiteralPath $homeDir | Select-Object -First 10 Name
                throw 'Uninstall left the application directory in place'
            }
            $record.uninstalled = $true
            Write-Host 'Verified removal of the installed application'
        }
    }
    finally {
        $record | ConvertTo-Json | Set-Content -LiteralPath "$out\verification.json" -Encoding UTF8
        foreach ($log in 'install.log','self-test.stderr.log','uninstall.log') {
            if (Test-Path -LiteralPath "$out\$log") {
                Get-Content -LiteralPath "$out\$log" -Tail 15
            }
        }
    }
}

