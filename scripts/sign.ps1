# Authenticode signing with an existing certificate and private key.
# No keys, passwords or signing identities are stored in this repository.
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][ValidatePattern('^[0-9A-Fa-f]{40}$')][string]$Thumbprint,
    [Parameter(Mandatory)][string[]]$Path,
    [Parameter(Mandatory)][ValidatePattern('^https://')][string]$TimestampUrl,
    [string]$SignTool,
    [switch]$MachineStore
)
$ErrorActionPreference = 'Stop'
if (-not $SignTool) {
    $sdk = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\bin'
    $candidate = Get-ChildItem -Path (Join-Path $sdk '10.*\x64\signtool.exe') -File |
        Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
    if (-not $candidate) { throw 'Install Windows SDK signing tools or pass -SignTool.' }
    $SignTool = $candidate.FullName
}
$tool = Get-Item -LiteralPath $SignTool
if ($tool.Name -ne 'signtool.exe') { throw 'Expected Windows SDK signtool.exe.' }
$store = if ($MachineStore) { 'LocalMachine' } else { 'CurrentUser' }
$certificate = Get-Item -LiteralPath "Cert:\$store\My\$Thumbprint"
if (-not $certificate.HasPrivateKey -or $certificate.NotAfter -lt (Get-Date)) {
    throw 'The selected certificate must be valid and have a private key.'
}
$options = @('sign', '/s', 'My', '/sha1', $Thumbprint, '/fd', 'SHA256',
             '/tr', $TimestampUrl, '/td', 'SHA256')
if ($MachineStore) { $options += '/sm' }
foreach ($item in $Path) {
    $target = Get-Item -LiteralPath $item
    if ($target.PSIsContainer -or $target.Extension -notin '.exe', '.dll', '.ofx') {
        throw "Expected an executable or library at $item."
    }
    if ($PSCmdlet.ShouldProcess($target.FullName, 'Sign and verify publisher signature')) {
        & $tool.FullName @options $target.FullName
        if ($LASTEXITCODE) { throw "Signing failed for $item." }
        & $tool.FullName verify /pa /all /tw $target.FullName
        if ($LASTEXITCODE) { throw "Signature verification failed for $item." }
        $signature = Get-AuthenticodeSignature -LiteralPath $target.FullName
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $Thumbprint) {
            throw "Unexpected signer for $item."
        }
    }
}
