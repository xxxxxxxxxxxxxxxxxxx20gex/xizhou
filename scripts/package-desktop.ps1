$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot

Push-Location $projectRoot
try {
    & (Join-Path $PSScriptRoot "build-installer.ps1")
    $bundleDirectory = Join-Path $projectRoot "src-tauri\target\release\bundle"
    if (-not (Test-Path -LiteralPath $bundleDirectory -PathType Container)) {
        throw "Tauri completed without creating the release bundle directory"
    }
    $packages = @(Get-ChildItem -LiteralPath $bundleDirectory -Recurse -File |
        Where-Object { $_.Extension -in @('.msi', '.exe') })
    if ($packages.Count -eq 0) {
        throw "Tauri completed without creating an installer package"
    }
    Write-Output "Release packages: $bundleDirectory"
    $packages | Select-Object FullName, Length
}
finally {
    Pop-Location
}
