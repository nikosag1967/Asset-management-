<#
.SYNOPSIS
  Bulk-loads assets (servers, printers, peripherals, vehicles, ...) from a CSV into the SharePoint "Asset Register".

.DESCRIPTION
  Template: docs\templates\assets-import.csv (open in Excel, save as CSV UTF-8).
  Columns = schema internal names, except AssetTag (-> Title) and ParentAssetTag (serial number or asset tag of the parent;
  resolved to the "Parent asset" lookup in a second pass, so parents and children can be in the same file).
  Rows whose AssetTag already exists are skipped (safe to re-run). Always try -WhatIf first.
  Run it as someone with Edit rights on the Assets site. Requires PnP.PowerShell + your PnP app ClientId.

.EXAMPLE
  .\Import-AssetsCsv.ps1 -SiteUrl https://contoso.sharepoint.com/sites/Assets -ClientId <pnp-app-id> -CsvPath ..\docs\templates\assets-import.csv -WhatIf
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [Parameter(Mandatory)] [string]$SiteUrl,
    [Parameter(Mandatory)] [string]$ClientId,
    [Parameter(Mandatory)] [string]$CsvPath,
    [string]$ListTitle = 'Asset Register'
)
Set-StrictMode -Version 1.0
$ErrorActionPreference = 'Stop'
Import-Module PnP.PowerShell -ErrorAction Stop
Connect-PnPOnline -Url $SiteUrl -Interactive -ClientId $ClientId

$rows = @(Import-Csv -Path $CsvPath -Encoding UTF8)
if (-not $rows.Count) { throw 'CSV is empty.' }
$textCols = 'SerialNumber','AssetClass','Category','Manufacturer','Model','Hostname','IPAddress','Location','Room','Department','CostCentre','Custodian','LifecycleStatus','Supplier','InvoiceNo','Notes'
$dateCols = 'PurchaseDate','WarrantyEnd','ReplaceDate'
$numCols  = 'Quantity','PurchasePrice'

# existing rows: asset tag / serial -> item id
$byKey = @{}
foreach ($it in (Get-PnPListItem -List $ListTitle -PageSize 500 -Fields 'Title','SerialNumber')) {
    foreach ($k in @($it['Title'], $it['SerialNumber'])) { if ($k) { $byKey[([string]$k).Trim().ToUpperInvariant()] = $it.Id } }
}

$created = 0; $skipped = 0; $newIds = @{}
foreach ($r in $rows) {
    $tag = ([string]$r.AssetTag).Trim()
    if (-not $tag) { Write-Warning 'Row without AssetTag skipped.'; continue }
    if ($byKey.ContainsKey($tag.ToUpperInvariant())) { Write-Host "skip (exists): $tag"; $skipped++; continue }
    $v = @{ Title = $tag }
    foreach ($c in $textCols) { if ($r.PSObject.Properties[$c] -and $r.$c) { $v[$c] = $r.$c.Trim() } }
    foreach ($c in $dateCols) { if ($r.PSObject.Properties[$c] -and $r.$c) { $v[$c] = [datetime]::ParseExact($r.$c.Trim(), 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture) } }
    foreach ($c in $numCols)  { if ($r.PSObject.Properties[$c] -and $r.$c) { $v[$c] = [double]::Parse($r.$c.Trim(), [Globalization.CultureInfo]::InvariantCulture) } }
    if ($PSCmdlet.ShouldProcess($tag, 'Create register row')) {
        $item = Add-PnPListItem -List $ListTitle -Values $v
        $byKey[$tag.ToUpperInvariant()] = $item.Id
        if ($r.SerialNumber) { $byKey[([string]$r.SerialNumber).Trim().ToUpperInvariant()] = $item.Id }
        $newIds[$tag] = $item.Id
        $created++
    }
}

# second pass: parent links
$linked = 0
foreach ($r in $rows) {
    $tag = ([string]$r.AssetTag).Trim(); $ptag = if ($r.PSObject.Properties['ParentAssetTag']) { ([string]$r.ParentAssetTag).Trim() } else { '' }
    if (-not $ptag -or -not $newIds.ContainsKey($tag)) { continue }
    $pid2 = $byKey[$ptag.ToUpperInvariant()]
    if (-not $pid2) { Write-Warning "Parent '$ptag' of $tag not found - left unlinked."; continue }
    if ($PSCmdlet.ShouldProcess($tag, "Attach to $ptag")) { Set-PnPListItem -List $ListTitle -Identity $newIds[$tag] -Values @{ ParentAsset = $pid2 } | Out-Null; $linked++ }
}
Write-Host "Done. created=$created skipped=$skipped linked=$linked"
