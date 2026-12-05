# Asset Management (Intune-backed)

Read-only asset inventory (German UI). A scheduled PowerShell task on a Windows PC (weekdays 08:30) pulls devices from
Intune (Microsoft Graph) plus a SharePoint *Asset Register* list, a *Licenses & Certificates* list and an
*Asset Documents* library, merges them into `devices.json`, and builds **one self-contained `Assets.html`** (data embedded) that
is copied into the OneDrive-synced SharePoint folder of the IT team. No server is needed. Data entry happens in SharePoint.

```
scripts/Get-IntuneAssets.ps1   collector (Task Scheduler, weekdays 08:30); builds and publishes the page
scripts/Build-StandalonePage.ps1  inlines CSS + JS + data into one Assets.html (+ copy into the synced folder)
scripts/Initialize-SharePoint.ps1  one-time admin script: creates the SharePoint site, lists, library, columns, views, groups
scripts/sharepoint-schema.json   single source of truth for the SharePoint structures (checked by scripts/dev/check_schema.py)
scripts/Import-AssetsCsv.ps1   bulk-load existing assets from CSV (template in docs/templates/)
scripts/Send-ExpiryDigest.ps1  daily Teams/e-mail digest for expiring licenses & certificates
scripts/dev/make_sample_data.py  generates web/data/devices.sample.json for demos/dev
web/                           the app sources (index.html, app.js, style.css) – German, no framework
config.example.json            copy to config.json (gitignored) and fill in
docs/runbook.md                setup + operations
```

## Try it without a tenant
```bash
python3 scripts/dev/make_sample_data.py
cd web && python3 -m http.server 8080   # open http://localhost:8080
# or build the single-file page from the sample data and just open it:
pwsh scripts/Build-StandalonePage.ps1 -DataPath web/data/devices.sample.json -OutPath data/Assets.html
```
The app falls back to `web/data/devices.sample.json` (with a "BEISPIELDATEN" banner) when no data is embedded or found.

## Going live
Follow `docs/runbook.md`: app registration + certificate, SharePoint site/lists/library (provisioning script), config, scheduled task on the PC, synced SharePoint folder.

## What is tracked
Intune devices (laptops, desktops, phones, tablets) plus everything else in one **Asset Register**: infrastructure (servers, routers, switches, antennas, printers…), peripherals linked to a parent asset (monitors, mice, docks, network cables with quantities), and facility items (furniture, vehicles). Anything with an expiry date – licenses, certificates incl. S/MIME, domains, SaaS, SIM cards, insurance – goes in the **Licenses & Certificates** list. Documents live in a SharePoint library and are linked, never copied. The app is read-only; data is edited in SharePoint.

## Licenses & certificates
Software licenses and certificates (incl. S/MIME issued outside Entra) are kept in a SharePoint list, assigned to users, devices or free-text resources (with seat counts), and shown on the **Licenses & Certs** tab, asset pages, dashboard and reports. Items turn amber at 60 days, red at 30 days and strong red once expired; the daily digest notifies by Teams/e-mail. See the runbook for the list columns.

## Notes
- Both scripts parse cleanly and were exercised against a stubbed Graph module (paging, merge, license assignment resolution, change tracking, digest sending/de-duplication/re-arming). They have **not** been run against a real tenant yet – run `Get-IntuneAssets.ps1` manually first (runbook step 6) and compare counts with the Intune portal.
- Nothing secret is stored in the repo; `config.json`, certificates, logs and real data are gitignored.
