param([string]$SigningKeyPath)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot

# Keep credentials away from the build. Only the signing process receives the key path.
$private = @('TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PATH', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD',
    'TAURI_PRIVATE_KEY', 'TAURI_PRIVATE_KEY_PATH', 'TAURI_PRIVATE_KEY_PASSWORD',
    'GH_TOKEN', 'GITHUB_TOKEN', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN',
    'IMAGE_GEN_API_KEY', 'AMAP_MAPS_API_KEY', 'CS_CREDENTIAL_MEMORY_PATH', 'SITE_DEPLOY_KEY')
$previous = @{}
try {
    foreach ($name in $private + @('CARGO_BUILD_JOBS', 'CARGO_ENCODED_RUSTFLAGS')) {
        $previous[$name] = [Environment]::GetEnvironmentVariable($name)
    }
    foreach ($name in $private) {
        if ($null -ne $previous[$name]) { Remove-Item -LiteralPath "Env:$name" }
    }
    $env:CARGO_BUILD_JOBS = "2"
    Write-Output "Staging the compatible Codex Runtime and companion binaries..."
    pnpm runtime:stage
    if ($LASTEXITCODE -ne 0) { throw "Runtime staging failed, exit code: $LASTEXITCODE" }

    # Even stripped Rust binaries contain source paths for panic locations.
    $flags = @()
    if ($env:CARGO_ENCODED_RUSTFLAGS) { $flags = @($env:CARGO_ENCODED_RUSTFLAGS) }
    elseif ($env:RUSTFLAGS) { $flags = @($env:RUSTFLAGS.Trim() -split '\s+') }
    $profileDir = [Environment]::GetFolderPath("UserProfile")
    $flags += "--remap-path-prefix=$profileDir=/home"
    if ($env:CARGO_HOME) { $flags += "--remap-path-prefix=$env:CARGO_HOME=/cargo" }
    $flags += "--remap-path-prefix=$projectRoot=/xizhou"
    $env:CARGO_ENCODED_RUSTFLAGS = $flags -join [char]31

    Write-Output "Building the Windows installer..."
    pnpm tauri build --ci --config src-tauri/tauri.release.conf.json
    if ($LASTEXITCODE -ne 0) { throw "Tauri release packaging failed, exit code: $LASTEXITCODE" }

    $nsis = Join-Path $projectRoot "src-tauri\target\release\bundle\nsis"
    $installer = & (Join-Path $PSScriptRoot "rename-installer.ps1") -BundleDirectory $nsis
    if ($SigningKeyPath) {
        Write-Output "Signing the installer with the passwordless updater key..."
        $env:TAURI_SIGNING_PRIVATE_KEY_PATH = $SigningKeyPath
        node (Join-Path $projectRoot "node_modules\@tauri-apps\cli\tauri.js") signer sign --password= $installer
        if ($LASTEXITCODE -ne 0) { throw "Updater signing failed, exit code: $LASTEXITCODE" }
        if (-not (Test-Path -LiteralPath "$installer.sig" -PathType Leaf)) { throw "Missing updater signature." }
    }
    Write-Output $installer
}
finally {
    foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name, $previous[$name]) }
    Pop-Location
}
