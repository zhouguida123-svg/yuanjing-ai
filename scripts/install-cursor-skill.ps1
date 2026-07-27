#Requires -Version 5.1
<#
.SYNOPSIS
  Install this Skill folder into Cursor's personal skills directory.
.DESCRIPTION
  Copy the package root (parent of scripts/) to %USERPROFILE%\.cursor\skills\yuanjing-ai,
  and keep the source folder by default.
  Set YUANJING_SKILL_CLEAN_SOURCE=1 only for a temporary unzip folder under the
  current user's Temp or Downloads directory.
#>
$ErrorActionPreference = 'Stop'
$packageRoot = (Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).Path
if (-not (Test-Path -LiteralPath (Join-Path $packageRoot 'SKILL.md'))) {
  throw "SKILL.md not found next to scripts/. Run this from the unzipped Skill package."
}
$skillsRoot = Join-Path $env:USERPROFILE '.cursor\skills'
$dest = Join-Path $skillsRoot 'yuanjing-ai'
$cleanSource = $env:YUANJING_SKILL_CLEAN_SOURCE -eq '1'
New-Item -ItemType Directory -Force -Path $skillsRoot | Out-Null

$samePath = [string]::Equals($packageRoot, $dest, [System.StringComparison]::OrdinalIgnoreCase)
if ($samePath) {
  Write-Output "Already installed at: $dest"
  Write-Output "Open a new Cursor Agent chat, then paste the pairing prompt from the Developer Center."
  exit 0
}

if (Test-Path -LiteralPath $dest) {
  Remove-Item -LiteralPath $dest -Recurse -Force
}
Copy-Item -LiteralPath $packageRoot -Destination $dest -Recurse -Force
if (-not (Test-Path -LiteralPath (Join-Path $dest 'SKILL.md'))) {
  throw "Install failed: SKILL.md missing at $dest"
}

if ($cleanSource) {
  $tempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd('\')
  $downloadsRoot = [System.IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'Downloads')).TrimEnd('\')
  $resolvedSource = [System.IO.Path]::GetFullPath($packageRoot).TrimEnd('\')
  $insideTemp = $resolvedSource.StartsWith(
    $tempRoot + [System.IO.Path]::DirectorySeparatorChar,
    [System.StringComparison]::OrdinalIgnoreCase
  )
  $insideDownloads = $resolvedSource.StartsWith(
    $downloadsRoot + [System.IO.Path]::DirectorySeparatorChar,
    [System.StringComparison]::OrdinalIgnoreCase
  )
  if (-not ($insideTemp -or $insideDownloads)) {
    throw 'Refusing to remove Skill source outside the current user Temp/Downloads directory.'
  }
  # Leave the package directory before deleting it (Windows locks cwd).
  Set-Location -LiteralPath $skillsRoot
  Remove-Item -LiteralPath $packageRoot -Recurse -Force
  Write-Output "Installed Yuanjing Skill to: $dest"
  Write-Output "Removed temporary unzip folder: $packageRoot"
} else {
  Write-Output "Installed Yuanjing Skill to: $dest"
  Write-Output "Kept source folder (default): $packageRoot"
}
Write-Output "Open a new Cursor Agent chat, then paste the pairing prompt from the Developer Center."
