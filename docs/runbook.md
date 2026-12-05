# Runbook

## 1. Entra app registration (once)
1. Entra admin center -> App registrations -> New: `AssetInventory-Reader`, single tenant.
2. API permissions -> Microsoft Graph -> **Application** permissions, then *Grant admin consent*:
   - `DeviceManagementManagedDevices.Read.All`
   - `Sites.Selected`
3. Grant the app **read** on the single Assets SharePoint site only (needs an admin; Graph):
   `POST https://graph.microsoft.com/v1.0/sites/{siteId}/permissions`
   body: `{"roles":["read"],"grantedToIdentities":[{"application":{"id":"<clientId>","displayName":"AssetInventory-Reader"}}]}`
4. Certificates & secrets -> upload the public `.cer` (create with `New-SelfSignedCertificate -Subject CN=AssetInventory -CertStoreLocation Cert:\LocalMachine\My -KeyExportPolicy NonExportable -NotAfter (Get-Date).AddYears(2)`; export the public part). Note the expiry date in your calendar.
5. Create the certificate in the Windows certificate store of that user (certmgr.msc); the private key stays non-exportable.

## 2. SharePoint (once)

### 2a. What is stored where
| Kind | Lives in |
|---|---|
| Intune devices (laptops, desktops, phones, tablets) | Intune; business data (price, warranty, location…) in the **Asset Register**, joined by serial number |
| Servers, routers, switches, firewalls, access points, antennas, UPS, printers | **Asset Register** (`AssetClass` = Infrastructure; hostname, IP, rack/room, custodian) |
| Peripherals: monitors, mice, keyboards, docks, headsets, network cables | **Asset Register** (`AssetClass` = Peripheral), linked to what they belong to via **Parent asset**; bulk items (cables) are one row with a **Quantity** |
| Furniture, vehicles, other physical items | **Asset Register** (`AssetClass` = Facility) |
| Software licenses, subscriptions, certificates (S/MIME, TLS…), domains, online services/SaaS, SIM cards / mobile lines, vehicle insurance/inspection | **Licenses & Certificates** list (anything with an expiry date; assigned to users, devices/assets or free-text resources) |
| Invoices, warranty papers, certificate public parts, handover forms | **Asset Documents** library |

### 2b. Create everything with the provisioning script (recommended)
Run once, by a SharePoint admin (site creation needs SharePoint Administrator or Global Administrator). The script reads `scripts\sharepoint-schema.json` – the single source of truth for lists, columns, choices, views and groups – and is safe to re-run (it only adds what is missing).
1. `Install-Module PnP.PowerShell -Scope CurrentUser`
2. Register a PnP interactive-login app once (mandatory since 2024): `Register-PnPEntraIDAppForInteractiveLogin -ApplicationName 'PnP Asset Setup' -Tenant contoso.onmicrosoft.com -SharePointDelegatePermissions AllSites.FullControl` – note the client id it prints.
3. Dry run: `.\scripts\Initialize-SharePoint.ps1 -SiteUrl https://contoso.sharepoint.com/sites/Assets -ClientId <pnp-app-id> -CollectorClientId <AssetInventory-Reader client id> -CreateSite -WhatIf`
4. Real run: the same without `-WhatIf` (try it on a test site first). It creates the site (with `-CreateSite`), the two lists and the library with all columns, indexes `SerialNumber`, turns on versioning, adds views (Infrastructure, Peripherals, Facility, In stock, Expiring soon), creates the groups **Asset Owners** (edit) and **Asset Viewers** (read), grants the collector app **read on this one site only** (this replaces step 1.3 above), and writes `config.generated.json` with the site/list ids – merge those into `config.json`.
5. Read the script's report: lines starting with `!!` mean a column got a different internal name than the schema says (the collector would not find it) – fix before continuing.
6. Add people to the two groups. Check that the schema and config agree any time you change either: `python3 scripts/dev/check_schema.py`.

### 2c. Load the existing assets (optional)
Fill `docs\templates\assets-import.csv` in Excel (save as CSV UTF-8) and run `.\scripts\Import-AssetsCsv.ps1 -SiteUrl … -ClientId … -CsvPath …\assets-import.csv -WhatIf`, then without `-WhatIf`. Existing asset tags are skipped; `ParentAssetTag` links peripherals to their parent (by asset tag or serial) in a second pass.

### 2d. Manual alternative / column reference
The columns the script creates (create them by hand only if you cannot run it) – internal names must match `config.json`. Site "Assets", with:

**List `Asset Register`** (Title = asset tag, e.g. AST-00123). Columns (internal names must match `config.json -> sharePoint.registerFields`):
SerialNumber (text, indexed), Category (choice), Manufacturer, Model, PurchaseDate (date), PurchasePrice (currency), Supplier, InvoiceNo,
WarrantyEnd (date), CostCentre, Department, Location, LifecycleStatus (choice: In stock / In use / In repair / Lost / Retired), AssignedTo (text), ReplaceDate (date), Notes.

**Library `Asset Documents`** with columns `AssetKey` (multi-line plain text: serial numbers and/or asset tags, separated by `;` or new lines – one invoice can list many devices), `DocType` (choice: Invoice, Warranty, Delivery note, Contract/Lease, Handover form, Repair report, Disposal certificate), `ValidUntil` (date).
Fallback: if AssetKey is empty, a file name starting with a known serial/tag (`SN123456_Invoice.pdf`) is matched automatically.

**List `Licenses & Certificates`** (one row per license/certificate – including S/MIME and other certs that live outside Entra). Column internal names must match `config.json -> licenses.fields`:
Title (name, e.g. "S/MIME - Maria Papadopoulou"), ItemType (choice: License / Certificate / Subscription / Other), Subtype (choice: S/MIME, TLS/SSL, Code signing, Client auth/VPN, Perpetual, Subscription, Maintenance, Other), Vendor (vendor or issuing CA), Reference (serial/thumbprint/order no.), SeatsTotal (number, default 1), StartDate, ExpiryDate, AutoRenew (yes/no), RenewalCost, Owner (person responsible for renewal – use their e-mail/UPN if you want them mailed by the digest), LifecycleStatus (choice: Active / Renewed / Revoked / Retired), RenewedBy (lookup to this same list; exposed to Graph as `RenewedByLookupId`), and three multi-line plain-text columns **AssignedUsers** (UPN/e-mail, one per line or `;`), **AssignedDevices** (serial, asset tag or device name) and **AssignedResources** (free text: servers, shared mailboxes, websites…).
Seats used = number of assignees. Items with status Renewed/Revoked/Retired are never coloured or alerted. Documents for an item go into `Asset Documents` with AssetKey = the item's Title or Reference.
**Never store license keys or private keys in SharePoint** – keep them in the password manager and put only a reference in `Reference`.

Get IDs: `GET /sites/{hostname}:/sites/Assets` (site id) and `GET /sites/{siteId}/lists?$select=id,displayName`.

## 3. The PC that runs the sync
No server is needed. A normal Windows PC (or any always-reachable Windows machine) runs one scheduled task on weekdays, like the vuln-agent project (keep the two projects as sibling folders, e.g. `%USERPROFILE%\vuln-agent` and `%USERPROFILE%\asset-management`, each with its own app registration, certificate and task):
- Windows 10/11 or Server, PowerShell 7 (or 5.1): `Install-Module Microsoft.Graph.Authentication -Scope CurrentUser`.
- The **OneDrive sync client** signed in, with the Assets SharePoint library (or a subfolder of it) synced to the PC. Only the finished `Assets.html` is copied into that folder – never `devices.json`, `config.json`, logs or certificates.
- The certificate of the `AssetInventory-Reader` app in the certificate store of the user that runs the task (non-exportable private key).
- If the PC is off at 08:45 the task runs as soon as it is available (`-StartWhenAvailable`); a missed day only means data that is one day older. The page shows a red banner when the data is older than `freshness.warnAfterHours` (default 96 h, so a normal weekend does not trigger it).

## 3b. The GUI – what it is, where it lives, how it is called
- One **self-contained, read-only HTML file** (`Assets.html`, German): *Übersicht*, *Assets* (filter by class; detail page with attached items, documents, licenses), *Lizenzen & Zertifikate* (amber/red expiry chips, seats, assignees), *Auswertungen*. All data is embedded in the file, so it needs no server and no sign-in to open.
- It lives in the SharePoint library of the Assets site (the sync client copies it there after each run). IT team members open it from the library, from a link in a Teams channel/SharePoint page, or from the synced folder. If SharePoint downloads the file instead of showing it, open the downloaded/synced copy in the browser – it works the same.
- Links inside the page (`#/asset/<id>`, `#/licenses?state=critical`, …) work within the opened file. Document links open in SharePoint with the viewer's own permissions.
- **Nothing is edited in the page.** Data entry happens in SharePoint (list forms / grid view / the CSV import). Changes show up after the next run – or run the task manually (see 6).
- The file contains all asset data including user names: keep the SharePoint site restricted to the IT team.
- *Optional alternative:* the same `web\` folder can be served by IIS (it falls back to `data\devices.json` when no data is embedded).

## 4. Install
1. Copy the repo to `%USERPROFILE%\asset-management` – a sibling of the `vuln-agent` folder, **outside** any OneDrive-synced folder (Desktop/Documents), otherwise `data\devices.json` would be synced to the cloud. `Copy-Item config.example.json config.json` and fill tenantId, clientId, thumbprint, SharePoint ids, and `publish.syncFolder` (the local path of the synced library folder, e.g. `C:\Users\<you>\<Company>\Assets - Documents\Assets`).
2. Keep `config.json` and the `data\` and `logs\` folders readable only by the user that runs the task.
3. Test: `pwsh scripts\Get-IntuneAssets.ps1`, then open `data\Assets.html` and the copy in the synced folder.

## 5. Scheduled tasks (weekdays, after the Intune-Export task of vuln-agent at 08:30)
```powershell
$root = Join-Path $env:USERPROFILE 'asset-management'
$a = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument "-NoProfile -File `"$root\scripts\Get-IntuneAssets.ps1`""
$t = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At 8:45
$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName 'AssetSync' -Action $a -Trigger $t -Settings $s   # runs as the current user, when logged on
```
"Run whether user is logged on or not" needs the user's password stored in the task; running only when logged on is fine for a normal workstation, because `-StartWhenAvailable` catches up after a missed start. Do not remove your own Intune-Export task; this one is separate.

### 5b. Expiry digest
`scripts\Send-ExpiryDigest.ps1` reads `devices.json` and notifies (German text) when a license/certificate reaches 60 / 30 / 14 / 7 days before expiry (`digest.thresholds`) and when it expires. Each stage is sent once per item and expiry date (state in `data\alert-state.json`); changing the expiry date (renewal) re-arms the item. It also warns once a day if `devices.json` is older than `digest.maxDataAgeHours` (default 96).
```powershell
$a = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument "-NoProfile -File `"$root\scripts\Send-ExpiryDigest.ps1`""
$t = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At 9:15
Register-ScheduledTask -TaskName 'AssetExpiryDigest' -Action $a -Trigger $t -Settings $s
```
- **Teams:** put a webhook URL in `alerts.teamsWebhookUrl` (the script posts `{"text": "..."}`; if you use a Power Automate *Workflows* webhook, adapt its trigger to accept that payload).
- **E-mail (optional):** set `digest.email.enabled=true`, `from`, `to`, `notifyOwners`. Needs the Graph application permission `Mail.Send` – restrict it to the one sender mailbox with an Exchange *application access policy* (`New-ApplicationAccessPolicy`), otherwise the app could send as anyone.
- Test without sending anything: `pwsh scripts\Send-ExpiryDigest.ps1 -DryRun`.
- Colours in the page use `expiry.warnDays` (amber, default 60) and `expiry.critDays` (red, default 30); expired items are shown in strong red.

## 6. First run / verification
- Run `scripts\Get-IntuneAssets.ps1` by hand. Check `logs\asset-sync.log`, `data\devices.json` and `data\Assets.html`; the synced folder must contain only `Assets.html`.
- Compare device counts per OS with Intune portal -> Devices -> All devices. Spot-check 5 devices (serial, user, last sync).
- Break the cert thumbprint temporarily: the old JSON and page stay, the log shows ERROR and the Teams alert fires (if configured).
- Stop the OneDrive client or point `publish.syncFolder` to a wrong folder: the run reports "Publish folder not found" and exits with an error, the data file stays fine.
- Open the page from SharePoint as a team member and as someone without access to the site.

## 7. Operations
- **Run it now:** Task Scheduler -> AssetSync -> Run (or `Start-ScheduledTask -TaskName AssetSync`).
- **Cert renewal:** create new cert, upload public part to the app, update `certificateThumbprint`, delete the old one. Do this before expiry.
- **Job failing:** check `logs\asset-sync.log`; common causes – expired cert, consent removed, Graph throttling (script retries), SharePoint column renamed (update `config.json` field names), OneDrive not running.
- **BYOD:** set `includeByod` to false to exclude personally-owned devices.
- **Safety:** the script refuses to overwrite `devices.json` if Intune returns 0 devices; only the finished HTML page is ever copied into the synced folder.
