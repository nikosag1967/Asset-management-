<#
.SYNOPSIS
  Builds ONE self-contained HTML file (CSS + JavaScript + data embedded) from web\ and devices.json.

.DESCRIPTION
  The result needs no server and no extra files: open it from a SharePoint library / OneDrive-synced folder
  or double-click it. Called by Get-IntuneAssets.ps1 after each sync; can also be run on its own.
  Optionally copies ONLY the finished HTML file into a OneDrive-synced SharePoint folder (-PublishFolder).
  Nothing else (no JSON, no config, no logs) is ever copied there.

.PARAMETER DataPath     devices.json (default: ..\web\data\devices.json)
.PARAMETER WebRoot      folder with index.html, style.css, app.js (default: ..\web)
.PARAMETER OutPath      where to write the built page (default: ..\data\Assets.html)
.PARAMETER PublishFolder  optional: synced folder to copy the page to (file name = Assets.html or -PublishName)
.PARAMETER PublishName  file name in the publish folder
#>
[CmdletBinding()]
param(
    [string]$DataPath = (Join-Path $PSScriptRoot '../web/data/devices.json'),
    [string]$WebRoot = (Join-Path $PSScriptRoot '../web'),
    [string]$OutPath = (Join-Path $PSScriptRoot '../data/Assets.html'),
    [string]$PublishFolder,
    [string]$PublishName = 'Assets.html'
)

Set-StrictMode -Version 1.0
$ErrorActionPreference = 'Stop'

function Read-Utf8([string]$p) { return [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8) }

if (-not (Test-Path $DataPath)) { throw "Data file not found: $DataPath" }
$html = Read-Utf8 (Join-Path $WebRoot 'index.html')
$css  = Read-Utf8 (Join-Path $WebRoot 'style.css')
$js   = Read-Utf8 (Join-Path $WebRoot 'app.js')
$json = (Read-Utf8 $DataPath).Trim()
if ($json.StartsWith([string][char]0xFEFF)) { $json = $json.Substring(1) }

# Inline the data. '<' is escaped so the JSON can never close the script tag or open an HTML comment.
$jsonSafe = $json.Replace('<', '<')
if ($js -match '</script') { throw 'app.js must not contain the text </script' }

$linkTag   = '<link rel="stylesheet" href="style.css">'
$scriptTag = '<script src="app.js"></script>'
if (-not $html.Contains($linkTag) -or -not $html.Contains($scriptTag)) { throw 'index.html does not contain the expected style.css/app.js tags.' }

$dataScript = "<script>window.__ASSET_DATA__ = $jsonSafe;</script>"
$out = $html.Replace($linkTag, "<style>`n$css`n</style>").Replace($scriptTag, "$dataScript`n<script>`n$js`n</script>")

$dir = Split-Path -Parent ([System.IO.Path]::GetFullPath($OutPath))
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
$tmp = "$OutPath.tmp"
[System.IO.File]::WriteAllText($tmp, $out, (New-Object System.Text.UTF8Encoding($false)))
Move-Item -Path $tmp -Destination $OutPath -Force
Write-Host ("Built {0} ({1:N0} KB)" -f $OutPath, ((Get-Item $OutPath).Length / 1KB))

if ($PublishFolder) {
    if (-not (Test-Path $PublishFolder)) { throw "Publish folder not found (is OneDrive sync running?): $PublishFolder" }
    $target = Join-Path $PublishFolder $PublishName
    $tmp2 = "$target.tmp"
    Copy-Item -Path $OutPath -Destination $tmp2 -Force
    Move-Item -Path $tmp2 -Destination $target -Force
    Write-Host "Published to $target"
}
