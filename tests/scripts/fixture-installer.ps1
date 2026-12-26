# Used in an isolated directory. Neither the builder nor the signer is executed.
$ErrorActionPreference = "Stop"
$env:TAURI_SIGNING_PRIVATE_KEY = 'fixture'
$env:TAURI_SIGNING_PRIVATE_KEY_PATH = 'fixture'
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = 'fixture'
$global:fixtureNames = @('IMAGE_GEN_WORK_API_KEY', 'CS_MCP_ABCD', 'XIZHOU_KEY_NATIVE_TEST', 'TUZI_API_KEY',
    'AMAP_MAPS_API_KEY', 'TENCENTCLOUD_SECRET_ID', 'TENCENTCLOUD_SECRET_KEY', 'CLOUDFLARE_API_TOKEN',
    'CS_CREDENTIAL_MEMORY_PATH', 'SITE_DEPLOY_KEY')
foreach ($name in $global:fixtureNames) { [Environment]::SetEnvironmentVariable($name, 'fixture') }
$env:GH_TOKEN = 'fixture'
$env:OPENAI_API_KEY = 'fixture'
$env:TAURI_PRIVATE_KEY = 'fixture'
$env:CARGO_ENCODED_RUSTFLAGS = '--cfg=fixture'
$global:fixtureSigned = $false
$global:fixtureFail = $false

function pnpm {
    foreach ($key in $global:fixtureNames) {
        if ([Environment]::GetEnvironmentVariable($key)) { throw 'Build inherited a skill or provider credential' }
    }
    if ($env:TAURI_PRIVATE_KEY -or $env:GH_TOKEN -or $env:OPENAI_API_KEY -or $env:TAURI_SIGNING_PRIVATE_KEY -or
        $env:TAURI_SIGNING_PRIVATE_KEY_PATH -or $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) { throw 'Build inherited a credential' }
    if ($args[0] -eq 'tauri') {
        if ($args[1] -ne 'build' -or $args[-1] -ne 'src-tauri/tauri.release.conf.json') { throw 'Incorrect build settings' }
        $flags = $env:CARGO_ENCODED_RUSTFLAGS.Split([char]31)
        if ($flags[0] -ne '--cfg=fixture' -or $flags[1] -notlike '--remap-path-prefix=*=/*') { throw 'Missing path remapping' }
        if ($global:fixtureFail) { throw 'Simulated build failure' }
        Set-Content -LiteralPath 'src-tauri/target/release/bundle/nsis/demo_1.0.0_x64-setup.exe' -Value 'inert'
    }
    $global:LASTEXITCODE = 0
}

function node {
    if ($args[1] -ne 'signer' -or $args[2] -ne 'sign' -or $args -contains 'fixture-path' -or
        $env:TAURI_SIGNING_PRIVATE_KEY_PATH -ne 'fixture-path' -or $env:TAURI_SIGNING_PRIVATE_KEY -or $env:TAURI_PRIVATE_KEY -or
        $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -or $env:GH_TOKEN) { throw 'Unexpected signer input' }
    Set-Content -LiteralPath ($args[-1] + '.sig') -Value 'inert'
    $global:fixtureSigned = $true
    $global:LASTEXITCODE = 0
}

function Assert-Restored {
    foreach ($key in $global:fixtureNames) {
        if ([Environment]::GetEnvironmentVariable($key) -ne 'fixture') { throw 'Credential environment not restored' }
    }
    if ($env:TAURI_SIGNING_PRIVATE_KEY -ne 'fixture' -or $env:TAURI_SIGNING_PRIVATE_KEY_PATH -ne 'fixture' -or
        $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ne 'fixture' -or $env:GH_TOKEN -ne 'fixture' -or
        $env:OPENAI_API_KEY -ne 'fixture' -or $env:TAURI_PRIVATE_KEY -ne 'fixture' -or $env:CARGO_ENCODED_RUSTFLAGS -ne '--cfg=fixture') { throw 'Environment not restored' }
}

$build = Join-Path $PSScriptRoot 'scripts/build-installer.ps1'
& $build
Assert-Restored
if ($global:fixtureSigned) { throw 'Unsigned build signed' }
& $build -SigningKeyPath 'fixture-path'
Assert-Restored
if (-not $global:fixtureSigned) { throw 'Missing signer call' }
$global:fixtureFail = $true
try {
    & $build
    throw 'Failure was not propagated'
} catch {
    if ($_.Exception.Message -ne 'Simulated build failure') { throw }
}
Assert-Restored
