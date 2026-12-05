<#
.SYNOPSIS
  One-time (idempotent) provisioning of the SharePoint structures for the asset system.

.DESCRIPTION
  Creates/updates, from scripts\sharepoint-schema.json:
    - the "Assets" site (only with -CreateSite)
    - list "Asset Register", list "Licenses & Certificates", library "Asset Documents"
    - all columns (internal names without spaces), choice values, lookups, indexes, versioning, views
    - groups "Asset Owners" (Edit) and "Asset Viewers" (Read)
    - optional: read-only access for the collector app on THIS site only (Sites.Selected grant)
  Finally prints / writes the IDs the collector needs (config.generated.json).
  Existing lists/columns are left alone (re-running only adds what is missing), so it is safe to run again.

  Run it as a SharePoint admin (site creation also needs a SharePoint Admin / Global Admin).
  Requires PnP.PowerShell 2.x and a PnP Entra app registration for interactive login (see docs/runbook.md).

.PARAMETER SiteUrl
  e.g. https://contoso.sharepoint.com/sites/Assets
.PARAMETER ClientId
  Client id of YOUR PnP.PowerShell interactive-login app registration (mandatory since 2024).
.PARAMETER CollectorClientId
  Client id of the AssetInventory-Reader app; if given it is granted READ on this one site.
.PARAMETER CreateSite
  Create the site (communication site) if it does not exist.
.PARAMETER OutputPath
  Where to write the generated config snippet. Default: ..\config.generated.json
.EXAMPLE
  .\Initialize-SharePoint.ps1 -SiteUrl https://contoso.sharepoint.com/sites/Assets -ClientId <pnp-app-id> -CollectorClientId <reader-app-id> -CreateSite -WhatIf
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [Parameter(Mandatory)] [string]$SiteUrl,
    [Parameter(Mandatory)] [string]$ClientId,
    [string]$CollectorClientId,
    [switch]$CreateSite,
    [string]$SchemaPath = (Join-Path $PSScriptRoot 'sharepoint-schema.json'),
    [string]$OutputPath = (Join-Path $PSScriptRoot '..\config.generated.json')
)

Set-StrictMode -Version 1.0
$ErrorActionPreference = 'Stop'
Import-Module PnP.PowerShell -ErrorAction Stop

function Esc([string]$s) { [System.Security.SecurityElement]::Escape($s) }

# Build the field XML for one schema column. $listId is needed for self-lookups.
function New-FieldXml($c, [string]$listId) {
    $n = Esc $c.internalName; $d = Esc $c.displayName
    $desc = if ($c.PSObject.Properties['description'] -and $c.description) { " Description=`"$(Esc $c.description)`"" } else { '' }
    $req = if ($c.PSObject.Properties['required'] -and $c.required) { ' Required="TRUE"' } else { '' }
    $idx = if ($c.PSObject.Properties['indexed'] -and $c.indexed) { ' Indexed="TRUE"' } else { '' }
    $common = "Name=`"$n`" StaticName=`"$n`" DisplayName=`"$d`"$desc$req$idx"
    $def = if ($c.PSObject.Properties['default'] -and $c.default) { "<Default>$(Esc $c.default)</Default>" } else { '' }
    switch ($c.type) {
        'Text'     { return "<Field Type=`"Text`" $common MaxLength=`"255`">$def</Field>" }
        'Note'     {
            $rich = if ($c.PSObject.Properties['plainText'] -and $c.plainText) { 'RichText="FALSE"' } else { 'RichText="TRUE"' }
            return "<Field Type=`"Note`" $common NumLines=`"6`" $rich />"
        }
        'Number'   {
            $min = if ($c.PSObject.Properties['min']) { " Min=`"$($c.min)`"" } else { '' }
            return "<Field Type=`"Number`" $common$min>$def</Field>"
        }
        'Currency' { return "<Field Type=`"Currency`" $common Decimals=`"2`" />" }
        'DateOnly' { return "<Field Type=`"DateTime`" $common Format=`"DateOnly`" />" }
        'Boolean'  { return "<Field Type=`"Boolean`" $common><Default>0</Default></Field>" }
        'Choice'   {
            $fill = if ($c.PSObject.Properties['fillIn'] -and $c.fillIn) { 'TRUE' } else { 'FALSE' }
            $choices = ($c.choices | ForEach-Object { "<CHOICE>$(Esc $_)</CHOICE>" }) -join ''
            return "<Field Type=`"Choice`" $common Format=`"Dropdown`" FillInChoice=`"$fill`">$def<CHOICES>$choices</CHOICES></Field>"
        }
        'LookupSelf' {
            $show = if ($c.PSObject.Properties['lookupField']) { Esc $c.lookupField } else { 'Title' }
            return "<Field Type=`"Lookup`" $common List=`"{$listId}`" ShowField=`"$show`" />"
        }
        default { throw "Unsupported column type '$($c.type)' for $($c.internalName)" }
    }
}

$schema = Get-Content -Raw -Path $SchemaPath | ConvertFrom-Json
$report = New-Object System.Collections.Generic.List[string]
$ids = [ordered]@{}

# ---------- connect (create site first if requested) ----------
$uri = [uri]$SiteUrl
$rootUrl = "$($uri.Scheme)://$($uri.Host)"
$siteExists = $true
try {
    Connect-PnPOnline -Url $SiteUrl -Interactive -ClientId $ClientId
    [void](Get-PnPWeb)
} catch {
    $siteExists = $false
}
if (-not $siteExists) {
    if (-not $CreateSite) { throw "Site $SiteUrl not found. Re-run with -CreateSite (as SharePoint admin) or create it first." }
    if ($PSCmdlet.ShouldProcess($SiteUrl, 'Create communication site')) {
        Connect-PnPOnline -Url $rootUrl -Interactive -ClientId $ClientId
        [void](New-PnPSite -Type CommunicationSite -Title $schema.siteTitle -Url $SiteUrl -Wait)
        Connect-PnPOnline -Url $SiteUrl -Interactive -ClientId $ClientId
        $report.Add("created site $SiteUrl")
    } else { $report.Add("would create site $SiteUrl") }
}

# ---------- lists, columns, views ----------
foreach ($l in $schema.lists) {
    $list = $null
    try { $list = Get-PnPList -Identity $l.title -ErrorAction Stop } catch { $list = $null }
    if (-not $list) {
        if ($PSCmdlet.ShouldProcess($l.title, "Create $($l.template)")) {
            $url = if ($l.PSObject.Properties['internalUrlName']) { $l.internalUrlName } else { ($l.title -replace '\s', '') }
            $list = New-PnPList -Title $l.title -Template $l.template -Url "Lists/$url" -OnQuickLaunch -EnableVersioning
            if ($l.template -eq 'DocumentLibrary') { $list = Get-PnPList -Identity $l.title }
            $report.Add("created $($l.template) '$($l.title)'")
        } else { $report.Add("would create $($l.template) '$($l.title)'"); continue }
    } else { $report.Add("exists: '$($l.title)'") }

    if ($PSCmdlet.ShouldProcess($l.title, 'Set description + versioning')) {
        Set-PnPList -Identity $list -Description $l.description -EnableVersioning $true -MajorVersions 50 | Out-Null
    }
    if ($l.PSObject.Properties['titleDisplayName'] -and $l.template -eq 'GenericList') {
        if ($PSCmdlet.ShouldProcess("$($l.title).Title", "Rename to '$($l.titleDisplayName)'")) {
            Set-PnPField -List $list -Identity 'Title' -Values @{ Title = $l.titleDisplayName } | Out-Null
        }
    }

    $existing = @{}
    foreach ($f in (Get-PnPField -List $list)) { $existing[$f.InternalName] = $true }
    $viewFields = New-Object System.Collections.Generic.List[string]
    $viewFields.Add($(if ($l.template -eq 'DocumentLibrary') { 'LinkFilename' } else { 'Title' }))
    foreach ($c in $l.columns) {
        $viewFields.Add($c.internalName)
        if ($existing.ContainsKey($c.internalName)) { continue }
        $xml = New-FieldXml $c ([string]$list.Id)
        if ($PSCmdlet.ShouldProcess("$($l.title).$($c.internalName)", 'Add column')) {
            Add-PnPFieldFromXml -List $list -FieldXml $xml | Out-Null
            $report.Add("  + $($l.title).$($c.internalName)")
        } else { $report.Add("  would add $($l.title).$($c.internalName)") }
    }

    # verify Graph-facing internal names exactly as in the schema (a clash with a site column would append a digit)
    if (-not $WhatIfPreference) {
        $after = @{}; foreach ($f in (Get-PnPField -List $list)) { $after[$f.InternalName] = $true }
        foreach ($c in $l.columns) {
            if (-not $after.ContainsKey($c.internalName)) { $report.Add("  !! column '$($c.internalName)' missing or renamed in '$($l.title)' - check config field names") }
        }
        # default view: show our columns (lookups are fine in a view)
        $dv = Get-PnPView -List $list | Where-Object { $_.DefaultView } | Select-Object -First 1
        if ($dv) { Set-PnPView -List $list -Identity $dv.Id -Fields $viewFields.ToArray() | Out-Null }
        # custom views
        foreach ($v in $l.views) {
            $have = Get-PnPView -List $list -Identity $v.title -ErrorAction SilentlyContinue
            if (-not $have) { Add-PnPView -List $list -Title $v.title -Fields $viewFields.ToArray() -Query $v.query | Out-Null; $report.Add("  + view '$($v.title)'") }
        }
        $ids[$l.key] = [string]$list.Id
    }
    # index (also set via Indexed attribute on creation; this covers pre-existing columns)
    foreach ($c in ($l.columns | Where-Object { $_.PSObject.Properties['indexed'] -and $_.indexed })) {
        if ($PSCmdlet.ShouldProcess("$($l.title).$($c.internalName)", 'Index column')) {
            try { Set-PnPField -List $list -Identity $c.internalName -Values @{ Indexed = $true } | Out-Null } catch { $report.Add("  index on $($c.internalName) failed: $($_.Exception.Message)") }
        }
    }
}

# ---------- groups ----------
foreach ($g in $schema.groups) {
    $have = Get-PnPGroup -Identity $g.name -ErrorAction SilentlyContinue
    if (-not $have) {
        if ($PSCmdlet.ShouldProcess($g.name, "Create group ($($g.permission))")) {
            New-PnPGroup -Title $g.name -Description $g.description | Out-Null
            Set-PnPGroupPermissions -Identity $g.name -AddRole $g.permission | Out-Null
            $report.Add("created group '$($g.name)' ($($g.permission))")
        } else { $report.Add("would create group '$($g.name)'") }
    } else { $report.Add("exists: group '$($g.name)'") }
}

# ---------- collector app: read-only on this site only ----------
if ($CollectorClientId) {
    if ($PSCmdlet.ShouldProcess($SiteUrl, "Grant app $CollectorClientId READ (Sites.Selected)")) {
        Grant-PnPAzureADAppSitePermission -AppId $CollectorClientId -DisplayName 'AssetInventory-Reader' -Site $SiteUrl -Permissions Read | Out-Null
        $report.Add("granted READ on $SiteUrl to app $CollectorClientId")
    } else { $report.Add("would grant READ on $SiteUrl to app $CollectorClientId") }
}

# ---------- output for config.json ----------
if (-not $WhatIfPreference) {
    $site = Get-PnPSite -Includes Id; $web = Get-PnPWeb
    $gen = [ordered]@{
        sharePoint = [ordered]@{
            siteId          = "$($uri.Host),$($site.Id),$($web.Id)"
            registerListId  = $ids['register']
            documentsListId = $ids['documents']
            libraryUrl      = "$SiteUrl/Asset%20Documents"
        }
        licenses = [ordered]@{ listId = $ids['licenses'] }
    }
    $gen | ConvertTo-Json -Depth 5 | Set-Content -Path $OutputPath -Encoding UTF8
    $report.Add("wrote $OutputPath - merge these ids into config.json")
}
$report | ForEach-Object { Write-Host $_ }
