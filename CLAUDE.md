# asset-management: notes for Claude

Architecture and file roles: README.md. Setup and operations: docs/runbook.md. Sibling project (do not touch from here): `vuln-agent`.

## Rules
- The finished page `data\Assets.html` and `data\devices.json` are generated. Never hand-edit them; change `scripts\` or `web\` and re-run the collector / `Build-StandalonePage.ps1`.
- Only `Assets.html` may be copied into `publish.syncFolder` (the OneDrive-synced SharePoint folder). Never `devices.json`, `config.json`, logs, certificates or history files.
- The UI is German. Data values from SharePoint stay English codes (`In use`, `Endpoint`, `Invoice` …); the app shows them through the `DE_VAL` map in `web\app.js` and filters/links keep the raw code. A new choice value in `sharepoint-schema.json` needs an entry in `DE_VAL`, otherwise the English code is shown.
- `scripts\sharepoint-schema.json` is the single source of truth for SharePoint lists/columns. After any change to it, `config.example.json`, the scripts or the runbook tables run `python scripts/dev/check_schema.py` (field names in the config must exist in the schema).
- This project has its own Entra app (`AssetInventory-Reader`) and certificate. Never reuse, change or read the vuln-agent app, its certificate or the Windows task `Intune-Export`.
- Personal data: the page shows real user names, so the SharePoint site must stay restricted to the IT team. Never write license keys, passwords or private keys into SharePoint lists, config or the repo (lists hold references only).
- Never commit `config.json`, `data\`, `logs\`, `*.pfx/*.cer`, or real tenant/list IDs (`.gitignore` covers them; check before committing).
- Provisioning (`Initialize-SharePoint.ps1`) and the CSV import change a live tenant: run with `-WhatIf` first and only after the user's explicit OK.

## Before and after code changes
- `python scripts/dev/check_schema.py`
- Parse-check every script (PowerShell 7: `[System.Management.Automation.Language.Parser]::ParseFile(...)`), and `node --check web/app.js`.
- Regenerate sample data (`python scripts/dev/make_sample_data.py`), build the page (`pwsh scripts/Build-StandalonePage.ps1 -DataPath web/data/devices.sample.json -OutPath data/Assets.html`) and open it as a local file; check dashboard, assets, detail, licenses and reports for console errors. Explain every visible difference before calling a change done.
- The collector and provisioning scripts have only been run against stubbed Graph/PnP modules, never against the real tenant. Say so in reports, and test new Graph/PnP logic with a stub module (see how `Get-IntuneAssets.ps1` is exercised: a fake `Microsoft.Graph.Authentication` module on `PSModulePath` that answers `Invoke-MgGraphRequest`).

## Gotchas
- Write regexes and Windows paths with the Edit/Write tools, never through a shell heredoc or `python -c` (backslashes get mangled; this bit the sibling project several times).
- Scripts use `Set-StrictMode -Version 1.0` on purpose: Graph omits null properties and the last page has no `@odata.nextLink`. Access optional properties with `PSObject.Properties[...]` checks, never assume they exist.
- SharePoint lookup columns come back from Graph as `<InternalName>LookupId` (e.g. `ParentAssetLookupId`, `RenewedByLookupId`). Internal column names must match the schema exactly; the provisioning script reports mismatches with `!!`.
- PnP.PowerShell needs the admin's own Entra app registration (`-ClientId`) since 2024.
- The sync runs on weekdays only, so Monday morning data is ~72 h old: the stale banner and the digest use `freshness.warnAfterHours` / `digest.maxDataAgeHours` (96), not 24.
- Expiry colours: `config.expiry.warnDays` (amber, 60) and `critDays` (red, 30) are shared by the page and the digest; Renewed/Revoked/Retired items are never coloured or alerted.
- Peripherals are leaf items: hidden from the default asset list and headline numbers; bulk items use `Quantity`. Parent links are validated (not found / self / cycle) in the collector and shown in the Data quality report.
- Inlining data into `Assets.html` escapes `<` as `<`; `app.js` must never contain the text `</script`.
