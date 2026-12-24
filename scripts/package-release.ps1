param(
    [string]$SigningKeyPath = "",
    [string]$Repository = "",
    [string]$Tag = "",
    [string]$OutputDirectory = "",
    [string]$DownloadBaseUrl = ""
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
    if (-not $SigningKeyPath) { $SigningKeyPath = $env:TAURI_SIGNING_PRIVATE_KEY_PATH }
    if (-not $SigningKeyPath) {
        $defaultKey = Join-Path ([Environment]::GetFolderPath("UserProfile")) ".tauri\codex-shell.key"
        if (Test-Path -LiteralPath $defaultKey -PathType Leaf) { $SigningKeyPath = $defaultKey }
    }
    if (-not $SigningKeyPath -or -not (Test-Path -LiteralPath $SigningKeyPath -PathType Leaf)) {
        throw "Signing key not found. Pass -SigningKeyPath or set TAURI_SIGNING_PRIVATE_KEY_PATH."
    }
    if (-not $Repository) { $Repository = $env:GITHUB_REPOSITORY }
    if (-not $Repository) { throw "Pass -Repository OWNER/REPOSITORY." }
    $config = Get-Content -Raw -Encoding UTF8 (Join-Path $projectRoot "src-tauri\tauri.conf.json") | ConvertFrom-Json
    if (-not $Tag) { $Tag = "v$($config.version)" }
    if (-not $Tag.StartsWith("v")) { $Tag = "v$Tag" }
    if ($Tag.Substring(1) -ne [string]$config.version) {
        throw "Release tag $Tag does not match tauri.conf.json version $($config.version). Update the version before packaging."
    }
    node (Join-Path $PSScriptRoot "check-release-inputs.mjs")
    if ($LASTEXITCODE -ne 0) { throw "Release input check failed." }
    $notes = & (Join-Path $PSScriptRoot "read-release-notes.ps1") -Tag $Tag
    if (-not $OutputDirectory) { $OutputDirectory = Join-Path $projectRoot "release-artifacts\$Tag" }
    $outputPath = [IO.Path]::GetFullPath($OutputDirectory)
    $checkOutput = Join-Path $PSScriptRoot 'check-release-output.ps1'
    & $checkOutput -Directory $outputPath -Version $config.version

    $resolvedSigningKeyPath = (Resolve-Path -LiteralPath $SigningKeyPath).Path
    $repoRoot = [IO.Path]::GetFullPath($projectRoot).TrimEnd('\') + '\'
    if ($resolvedSigningKeyPath.StartsWith($repoRoot, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Keep the signing key outside the repository."
    }
    & (Join-Path $PSScriptRoot "build-installer.ps1") -SigningKeyPath $resolvedSigningKeyPath

    $nsisDirectory = Join-Path $projectRoot "src-tauri\target\release\bundle\nsis"
    $installerPath = Join-Path $nsisDirectory "xizhou_$($config.version)_x64-setup.exe"
    & $checkOutput -Directory $outputPath -Version $config.version
    New-Item -ItemType Directory -Force -Path $outputPath | Out-Null
    Copy-Item -LiteralPath $installerPath -Destination $outputPath -Force
    Copy-Item -LiteralPath "$installerPath.sig" -Destination $outputPath -Force
    $manifestPath = Join-Path $outputPath "latest.json"
    & (Join-Path $projectRoot "scripts\generate-updater-manifest.ps1") -BundleDirectory $nsisDirectory -Repository $Repository -Tag $Tag -OutputPath $manifestPath -Notes $notes -DownloadBaseUrl $DownloadBaseUrl
    if ($LASTEXITCODE -ne 0) { throw "Updater manifest generation failed, exit code: $LASTEXITCODE" }

    Write-Output "Release assets ready: $outputPath"
    Get-ChildItem -LiteralPath $outputPath -File | Select-Object Name, Length
}
finally {
    Pop-Location
}
