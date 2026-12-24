$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$config = Get-Content -Raw -Encoding UTF8 (Join-Path $root "src-tauri/tauri.conf.json") | ConvertFrom-Json
$temporary = Join-Path ([IO.Path]::GetTempPath()) ("xizhou-installer-test-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temporary | Out-Null
try {
    $old = Join-Path $temporary "$($config.productName)_$($config.version)_x64-setup.exe"
    $expected = Join-Path $temporary "xizhou_$($config.version)_x64-setup.exe"
    $rename = Join-Path $root "scripts/rename-installer.ps1"
    [IO.File]::WriteAllText($old, 'test installer')
    [IO.File]::WriteAllText("$old.sig", 'test signature')
    $result = & $rename -BundleDirectory $temporary
    if ($result -ne $expected -or (Test-Path $old) -or (Test-Path "$old.sig")) { throw 'Rename failed' }
    if ([IO.File]::ReadAllText($expected) -ne 'test installer' -or [IO.File]::ReadAllText("$expected.sig") -ne 'test signature') { throw 'Asset content changed' }
    $tag = "v$($config.version)"
    $notes = & (Join-Path $root 'scripts/read-release-notes.ps1') -Tag $tag
    $generate = Join-Path $root 'scripts/generate-updater-manifest.ps1'
    $params = @{
        BundleDirectory = $temporary
        Repository = 'test/repository'
        Tag = $tag
        Notes = $notes
        OutputPath = Join-Path $temporary 'latest.json'
    }
    & $generate @params | Out-Null
    $manifest = Get-Content -Raw -Encoding UTF8 $params.OutputPath | ConvertFrom-Json
    if ($manifest.notes -cne $notes) { throw 'Manifest release notes differ from the release summary' }
    $asset = "$tag/$([IO.Path]::GetFileName($expected))"
    if ($manifest.platforms.'windows-x86_64'.url -cne "https://github.com/test/repository/releases/download/$asset") { throw 'Unexpected default URL' }

    foreach ($repo in 'https://user:dummy@github.com/test/repo', 'test/repository?token=dummy', 'token@github.com/repo') {
        $params.Repository = $repo
        $rejected = $false
        try { & $generate @params | Out-Null } catch { $rejected = $_.Exception.Message -like 'Repository must*' }
        if (-not $rejected) { throw 'Credential-bearing repository accepted' }
    }
    $params.Repository = 'test/repository'
    foreach ($base in 'https://cdn.example.com/apps', 'https://cdn.example.com/apps/') {
        & $generate @params -DownloadBaseUrl $base | Out-Null
        $mirror = Get-Content -Raw -Encoding UTF8 $params.OutputPath | ConvertFrom-Json
        $platform = $mirror.platforms.'windows-x86_64'
        if ($platform.url -cne "https://cdn.example.com/apps/$asset") { throw 'Unexpected mirror URL' }
        if ($platform.signature -cne 'test signature' -or $mirror.notes -cne $notes) { throw 'Mirror changed signature or notes' }
    }
    foreach ($base in 'http://cdn.example.com', 'https://user@cdn.example.com', 'https://cdn.example.com/?a=b', 'https://cdn.example.com/#fragment', 'local/path') {
        $rejected = $false
        try { & $generate @params -DownloadBaseUrl $base | Out-Null } catch { $rejected = $_.Exception.Message -like '*DownloadBaseUrl*' }
        if (-not $rejected) { throw 'Invalid download URL accepted' }
    }
    [IO.File]::WriteAllText($old, 'new unsigned test installer')
    & $rename -BundleDirectory $temporary | Out-Null
    if (Test-Path "$expected.sig") { throw 'Stale signature retained' }
    $rejected = $false
    try { & $rename -BundleDirectory $temporary | Out-Null } catch { $rejected = $true }
    if (-not $rejected) { throw 'Missing new installer accepted' }
    Write-Output 'PASS: installer rename, signature pairing, repeat build, missing source, GitHub and mirror URLs, release notes'
} finally {
    $resolved = [IO.Path]::GetFullPath($temporary)
    $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
    if ($resolved.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and (Split-Path -Leaf $resolved) -like 'xizhou-installer-test-*') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
