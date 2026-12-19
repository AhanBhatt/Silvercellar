# A native Windows external editor test using a separate stub host executable.
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$root = Join-Path $project ("build\test-editor-" + [guid]::NewGuid().ToString("N"))
$install = Join-Path $root 'integrations'
New-Item -ItemType Directory -Path $install | Out-Null
Copy-Item -LiteralPath "$project\build\editor\Silvercellar Editor.exe" -Destination $install
@'
using System;
using System.IO;
public class Check {
  public static int Main(string[] args) {
    if(args.Length!=3 || args[0]!="--roundtrip" || args[2]!="--editor-copy") return 7;
    File.AppendAllText("seen.log",args[1]+Environment.NewLine);
    return 0;
  }
}
'@ | Set-Content -LiteralPath "$root\host.cs" -Encoding UTF8
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo "/out:$root\Silvercellar.exe" "$root\host.cs"
if ($LASTEXITCODE -ne 0) { throw 'Stub host failed to compile.' }
$hostA = Join-Path $root ("Garden " + [char]0x00e9 + ".tif")
$hostB = Join-Path $root ("City square " + [char]0x4eac + ".tiff")
New-Item -ItemType File -Path $hostA,$hostB | Out-Null
$p = Start-Process -FilePath "$install\Silvercellar Editor.exe" -ArgumentList ('"' + $hostA + '" "' + $hostB + '"') -WindowStyle Hidden -PassThru -Wait
if ($p.ExitCode -ne 0) { throw 'Wrapper failed.' }
$seen = Get-Content -LiteralPath "$root\seen.log" -Encoding UTF8
if (($seen.Count -ne 2) -or ($seen[0] -cne $hostA) -or ($seen[1] -cne $hostB)) { throw 'Incorrect host arguments.' }
Write-Output 'Two Unicode TIFF paths reached the stub host in sequence.'

