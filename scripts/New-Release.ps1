# Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
    [ValidateSet('Prepare', 'Publish')]
    [string]$Action,

    [string]$Version
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent

function Invoke-Checked {
    param([string]$Executable, [string[]]$CommandArguments)

    & $Executable @CommandArguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Executable failed with exit code $LASTEXITCODE."
    }
}

if (-not $Action) {
    Write-Host 'Prepare updates version files for review and merging.'
    Write-Host 'Publish tags the merged version and triggers GitHub Actions.'
    $selection = Read-Host 'Choose [P]repare or [T]ag and publish'
    switch ($selection) {
        { $_ -in 'P', 'Prepare' } { $Action = 'Prepare' }
        { $_ -in 'T', 'Publish' } { $Action = 'Publish' }
        default { throw 'Choose P to prepare or T to publish.' }
    }
}
if (-not $Version) {
    $Version = Read-Host 'Semantic version without v (for example 1.2.0-rc.1 or 1.2.0)'
}
if (-not $Version) {
    throw 'A version is required.'
}

Push-Location -LiteralPath $projectRoot
try {
    $tag = "v$Version"
    $branch = Invoke-Checked node @('scripts/release-rules.mjs', 'classify', $tag)
    Write-Host "Version $Version targets $branch."

    if ($Action -eq 'Prepare') {
        if ($PSCmdlet.ShouldProcess('package.json, package-lock.json and plugin manifest', "Set version to $Version")) {
            Invoke-Checked node @('scripts/release-rules.mjs', 'prepare', $tag) | Out-Null
            Write-Host "Review and commit the version changes, then merge them into $branch."
            Write-Host 'Run this script again to publish after the merge.'
        }
        return
    }

    $currentBranch = Invoke-Checked git @('branch', '--show-current')
    if ($currentBranch -ne $branch) {
        throw "Check out $branch before publishing."
    }
    $changes = @(Invoke-Checked git @('status', '--porcelain'))
    if ($changes.Count -gt 0) {
        throw 'Commit or otherwise resolve working tree changes before publishing.'
    }

    if (-not $PSCmdlet.ShouldProcess("origin/$branch", "Fetch, create and push tag $tag")) {
        return
    }

    Invoke-Checked git @('fetch', '--no-tags', 'origin', "${branch}:refs/remotes/origin/$branch") | Out-Host
    $head = Invoke-Checked git @('rev-parse', 'HEAD')
    $remoteHead = Invoke-Checked git @('rev-parse', "refs/remotes/origin/$branch")
    if ($head -ne $remoteHead) {
        throw "Local $branch must match origin/$branch."
    }
    Invoke-Checked node @('scripts/release-rules.mjs', 'verify', $tag) | Out-Null
    Invoke-Checked git @('tag', '-a', $tag, '-m', "Release $Version") | Out-Host
    try {
        Invoke-Checked git @('push', 'origin', "refs/tags/$tag") | Out-Host
    } catch {
        throw "Could not push $tag. The local tag remains; inspect it before retrying. $_"
    }
    Write-Host "Pushed $tag. Check GitHub Actions for the release."
} finally {
    Pop-Location
}
