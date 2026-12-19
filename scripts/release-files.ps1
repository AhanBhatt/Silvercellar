# Assemble deliverables from the checked-out commit and previously tested binaries.
[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $prefix='Silvercellar-2.0.0'
    $files=@("$prefix-Setup-x64.exe","$prefix-Portable-x64.zip","$prefix-ThirdPartySources.zip")
    foreach ($file in $files) {
        if (-not (Test-Path -LiteralPath "release\$file" -PathType Leaf)) { throw "Missing $file" }
    }
    if (git status --porcelain) { throw 'Commit release sources and validation first' }
    $revision=git rev-parse HEAD
    if ($LASTEXITCODE) { throw 'Cannot identify the release commit' }
    $source="$prefix-Source.zip"
    git archive --format=zip "--prefix=$prefix/" "--output=release/$source" HEAD
    if ($LASTEXITCODE) { throw 'Source archive failed' }
    $gallery="$prefix-Gallery.zip"
    $galleryDate = git log -1 --format=%cI -- docs/gallery
    git archive --format=zip "--mtime=$galleryDate" "--prefix=Silvercellar Gallery/" "--output=release/$gallery" HEAD:docs/gallery
    if ($LASTEXITCODE) { throw 'Gallery archive failed' }
    $plugins="$prefix-Integrations.zip"
    $parts=@('integrations','Silvercellar.ofx.bundle','Install-OFX.ps1') | ForEach-Object {
        (Resolve-Path -LiteralPath "dist/Silvercellar/$_").Path
    }
    Compress-Archive -LiteralPath $parts -DestinationPath "release/$plugins" -Force
    $files+=@($gallery,$plugins)
    $report="$prefix-Validation.md"
    $data=@("# Silvercellar 2.0.0 | Release validation","Tested sources at commit [$revision](https://github.com/AhanBhatt/Silvercellar/tree/$revision).")
    foreach ($doc in @('QA.md','performance.md','measurements.md','comparison.md','NEGS.md','MOTION.md','OPENCL.md','STOCKS.md','ENGINE.md','PROCESS.md','io.md')) {
        $body=Get-Content -LiteralPath "docs/$doc" -Raw -Encoding utf8
        $body=$body -replace '\]\(\.\./', "](https://github.com/AhanBhatt/Silvercellar/blob/$revision/"
        $body=$body -replace '\]\((?!https?://|#)', "](https://github.com/AhanBhatt/Silvercellar/blob/$revision/docs/"
        $data+=$body
    }
    $data -join "`n`n" | Set-Content -LiteralPath "release/$report" -Encoding utf8NoBOM
    $files+=@($source,$report)
    $lines=foreach ($file in $files | Sort-Object) {
        $hash=(Get-FileHash -LiteralPath "release/$file" -Algorithm SHA256).Hash.ToLowerInvariant()
        "$hash  $file"
    }
    $lines|Set-Content -LiteralPath 'release/SHA256SUMS.txt' -Encoding ascii
    $lines
} finally {
    Pop-Location
}
