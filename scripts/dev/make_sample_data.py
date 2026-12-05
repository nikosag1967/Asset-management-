#!/usr/bin/env python3
"""Generate web/data/devices.sample.json with the same schema Get-IntuneAssets.ps1 writes.
Lets you develop/demo the web app without a tenant. Deterministic (seeded)."""
import json, random, datetime as dt, pathlib

random.seed(42)
today = dt.date.today()
now = dt.datetime.now(dt.timezone.utc)

people = [("Maria Papadopoulou", "Finance"), ("John Smith", "IT"), ("Elena Georgiou", "HR"),
          ("Nikos Dimitriou", "Sales"), ("Anna Kowalski", "Sales"), ("Peter Novak", "Operations"),
          ("Sofia Rossi", "Marketing"), ("Luca Bianchi", "Operations"), ("Eva Müller", "Finance"),
          ("Dimitris Alexiou", "IT"), ("Kate Brown", "Legal"), ("Tom Wilson", "Sales")]
sites = ["Athens HQ", "Thessaloniki", "Remote", "Warehouse"]
costc = {"Finance": "CC100", "IT": "CC200", "HR": "CC110", "Sales": "CC300", "Operations": "CC400",
         "Marketing": "CC310", "Legal": "CC120"}
suppliers = ["Dell Direct", "Public", "Apple Business", "Insight", "Plaisio"]
models = {
    "Windows": [("Dell", "Latitude 5540", 1150, "10.0.22631"), ("Dell", "Latitude 7440", 1650, "10.0.22631"),
                ("Lenovo", "ThinkPad T14 Gen 3", 1300, "10.0.19045"), ("HP", "EliteBook 840 G9", 1400, "10.0.22631")],
    "macOS": [("Apple", "MacBook Pro 14", 2400, "14.5"), ("Apple", "MacBook Air M2", 1500, "14.5")],
    "iOS": [("Apple", "iPhone 14", 900, "17.5"), ("Apple", "iPhone 13", 800, "16.7"), ("Apple", "iPad 10th gen", 600, "17.5")],
    "Android": [("Samsung", "Galaxy S23", 850, "14"), ("Samsung", "Galaxy Tab A9", 250, "13")],
}
weights = [("Windows", 22), ("macOS", 5), ("iOS", 9), ("Android", 6)]
doc_types = ["Invoice", "Warranty", "Delivery note", "Handover form"]


def d(x):
    return x.isoformat() if x else None


assets, n = [], 0
for os_name, count in weights:
    for _ in range(count):
        n += 1
        mfr, model, price, ver = random.choice(models[os_name])
        user, dept = random.choice(people)
        age_days = random.choice([60, 200, 400, 700, 900, 1100, 1300, 1500, 1700])
        pdate = today - dt.timedelta(days=age_days + random.randint(0, 120))
        warranty_years = 3 if os_name in ("Windows",) else (1 if os_name in ("Android", "iOS") else 3)
        wend = pdate + dt.timedelta(days=365 * warranty_years)
        days_sync = random.choice([0, 0, 0, 1, 1, 2, 3, 5, 12, 45, 90]) if random.random() > 0.1 else random.choice([0, 1])
        status = random.choices(["In use", "In stock", "In repair"], [85, 9, 6])[0]
        serial = f"{mfr[:2].upper()}{random.randint(10**6, 10**7 - 1)}"
        tag = f"AST-{n:05d}"
        docs = []
        inv = f"INV-{random.randint(2020, 2026)}-{random.randint(100, 999)}"
        if random.random() > 0.15:
            docs.append({"name": f"{serial}_Invoice_{pdate:%Y-%m}.pdf", "docType": "Invoice", "validUntil": None,
                         "webUrl": f"https://contoso.sharepoint.com/sites/Assets/Asset%20Documents/{serial}_Invoice.pdf"})
        if random.random() > 0.3:
            docs.append({"name": f"{serial}_Warranty.pdf", "docType": "Warranty", "validUntil": d(wend),
                         "webUrl": f"https://contoso.sharepoint.com/sites/Assets/Asset%20Documents/{serial}_Warranty.pdf"})
        if random.random() > 0.6:
            docs.append({"name": f"{serial}_Handover.pdf", "docType": "Handover form", "validUntil": None,
                         "webUrl": f"https://contoso.sharepoint.com/sites/Assets/Asset%20Documents/{serial}_Handover.pdf"})
        total = random.choice([256, 512, 1024]) if os_name in ("Windows", "macOS") else random.choice([128, 256])
        assets.append({
            "id": f"intune-{n:04d}", "intuneId": f"{random.getrandbits(32):08x}-0000-4000-8000-{n:012d}", "inIntune": True,
            "assetTag": tag, "deviceName": f"{dept[:3].upper()}-{os_name[:3].upper()}-{n:03d}",
            "type": "Laptop/Desktop" if os_name in ("Windows", "macOS") else ("Tablet" if "iPad" in model or "Tab" in model else "Phone"),
            "manufacturer": mfr, "model": model, "serial": serial, "os": os_name, "osVersion": ver,
            "user": user if status == "In use" else "", "userEmail": user.lower().replace(" ", ".") + "@contoso.com",
            "department": dept, "location": random.choice(sites), "costCentre": costc[dept], "status": status,
            "compliance": random.choices(["compliant", "noncompliant", "inGracePeriod"], [88, 8, 4])[0],
            "managementState": "managed",
            "lastSync": (now - dt.timedelta(days=days_sync, hours=random.randint(0, 20))).isoformat(),
            "daysSinceLastSync": days_sync, "stale": days_sync > 30,
            "enrolledDate": d(pdate + dt.timedelta(days=3)),
            "enrollmentType": "windowsAzureADJoin" if os_name == "Windows" else "userEnrollment",
            "ownerType": "company", "imei": None if os_name in ("Windows", "macOS") else str(random.randint(10**14, 10**15 - 1)),
            "mac": ":".join(f"{random.randint(0, 255):02X}" for _ in range(6)),
            "storageTotalGB": total, "storageFreeGB": round(total * random.uniform(0.1, 0.7), 1),
            "encrypted": random.random() > 0.05,
            "purchaseDate": d(pdate), "purchasePrice": price, "supplier": random.choice(suppliers), "invoiceNo": inv,
            "warrantyEnd": d(wend), "replaceDate": d(pdate + dt.timedelta(days=365 * (4 if os_name in ("Windows", "macOS") else 3))),
            "notes": "", "documents": docs,
        })

# ---- non-Intune assets: infrastructure, peripherals (linked to parents), facility ----
def extra(cls, cat, tag_n, mfr, model, price, years_old, *, parent=None, qty=1, host=None, ip=None, room=None,
          custodian=None, loc=None, serial=True, status="In use", warranty_years=3, dept=None):
    global n
    n += 1
    pdate = today - dt.timedelta(days=int(365 * years_old) + random.randint(0, 90))
    ser = f"{mfr[:2].upper()}{random.randint(10**6, 10**7 - 1)}" if serial else None
    a = {
        "id": f"sp-{n}", "intuneId": None, "inIntune": False, "assetTag": f"AST-{n:05d}", "deviceName": None, "type": cat,
        "manufacturer": mfr, "model": model, "serial": ser, "os": None, "osVersion": None, "user": "", "userEmail": None,
        "department": dept or random.choice(list(costc)), "location": loc or random.choice(sites), "costCentre": None,
        "status": status, "compliance": None, "managementState": None, "lastSync": None, "daysSinceLastSync": None,
        "stale": False, "enrolledDate": None, "enrollmentType": None, "ownerType": None, "imei": None, "mac": None,
        "storageTotalGB": None, "storageFreeGB": None, "encrypted": None,
        "purchaseDate": d(pdate), "purchasePrice": price, "supplier": random.choice(suppliers),
        "invoiceNo": f"INV-{random.randint(2020, 2026)}-{random.randint(100, 999)}",
        "warrantyEnd": d(pdate + dt.timedelta(days=365 * warranty_years)) if warranty_years else None,
        "replaceDate": None, "notes": "", "documents": [],
        "class": cls, "quantity": qty, "hostname": host, "ip": ip, "room": room, "custodian": custodian,
        "parentId": parent["id"] if parent else None, "parentIssue": None, "childIds": [],
    }
    if ser and random.random() > 0.3:
        a["documents"].append({"name": f"{ser}_Invoice.pdf", "docType": "Invoice", "validUntil": None,
                               "webUrl": f"https://contoso.sharepoint.com/sites/Assets/Asset%20Documents/{ser}_Invoice.pdf"})
    assets.append(a)
    return a


srv1 = extra("Infrastructure", "Server", 1, "Dell", "PowerEdge R750", 8200, 2.2, host="srv-app-01", ip="10.10.1.11", room="Rack 2 / U14", custodian="john.smith@contoso.com", loc="Athens HQ", dept="IT")
srv2 = extra("Infrastructure", "Server", 2, "HPE", "ProLiant DL380", 7400, 4.5, host="srv-db-01", ip="10.10.1.12", room="Rack 2 / U18", custodian="dimitris.alexiou@contoso.com", loc="Athens HQ", dept="IT", warranty_years=3)
extra("Infrastructure", "Router", 3, "Cisco", "ISR 4331", 2900, 3.1, host="rtr-hq-01", ip="10.10.0.1", room="Rack 1 / U2", custodian="john.smith@contoso.com", loc="Athens HQ", dept="IT")
extra("Infrastructure", "Switch", 4, "HPE Aruba", "2930F 48G", 1800, 3.5, host="sw-hq-01", ip="10.10.0.2", room="Rack 1 / U4", custodian="john.smith@contoso.com", loc="Athens HQ", dept="IT")
extra("Infrastructure", "Antenna", 5, "Ubiquiti", "AirFiber 60", 900, 1.4, ip="10.10.5.4", room="Roof mast B", custodian="dimitris.alexiou@contoso.com", loc="Warehouse", dept="IT")
extra("Infrastructure", "Printer", 6, "HP", "LaserJet M428", 450, 2.0, host="prt-fin-01", ip="10.10.2.30", room="Floor 2", loc="Athens HQ", dept="Finance")
extra("Infrastructure", "Printer", 7, "Brother", "HL-L6400", 380, 5.2, host="prt-ops-02", ip="10.10.2.31", loc="Warehouse", dept="Operations", warranty_years=2)
extra("Infrastructure", "UPS", 8, "APC", "Smart-UPS 3000", 1500, 3.0, room="Rack 2 / U1", loc="Athens HQ", dept="IT")

laptops = [a for a in assets if a["inIntune"] and a["os"] in ("Windows", "macOS")]
for lap in laptops[:8]:
    mon = extra("Peripheral", "Monitor", 0, "Dell", "U2723QE", 520, 1.8, parent=lap, loc=lap["location"], dept=lap["department"], status=lap["status"])
    extra("Peripheral", "Mouse", 0, "Logitech", "MX Master 3", 90, 1.5, parent=lap, loc=lap["location"], dept=lap["department"], serial=False, warranty_years=0, status=lap["status"])
    if random.random() > 0.5:
        extra("Peripheral", "Dock", 0, "Dell", "WD19S", 220, 1.9, parent=lap, loc=lap["location"], dept=lap["department"], status=lap["status"])
    if random.random() > 0.6:
        extra("Peripheral", "Network cable", 0, "Generic", "Cat6 2 m", 4, 1.0, parent=mon, qty=2, serial=False, warranty_years=0, loc=lap["location"], dept=lap["department"])
extra("Peripheral", "Network cable", 0, "Generic", "Cat6 5 m (store stock)", 6, 0.8, qty=40, serial=False, warranty_years=0, status="In stock", loc="Warehouse", dept="IT")
extra("Peripheral", "Monitor", 0, "LG", "27UK850", 400, 5.5, status="In stock", loc="Warehouse", dept="IT")   # spare monitor, no parent
extra("Peripheral", "Headset", 0, "Jabra", "Evolve 40", 110, 1.2, parent=srv1, serial=False, warranty_years=0)    # odd: attached to a server, to show a linked item

extra("Facility", "Vehicle", 0, "Toyota", "Proace City (plate IKA-4821)", 21000, 2.8, loc="Athens HQ", custodian="peter.novak@contoso.com", dept="Operations", warranty_years=3)
extra("Facility", "Vehicle", 0, "Fiat", "Ducato (plate IMB-7733)", 27000, 4.1, loc="Warehouse", custodian="luca.bianchi@contoso.com", dept="Operations", warranty_years=3)
extra("Facility", "Furniture", 0, "IKEA", "Bekant desk", 250, 4.0, loc="Athens HQ", serial=False, warranty_years=0, dept="Finance")
extra("Facility", "Furniture", 0, "Steelcase", "Leap chair", 650, 3.0, loc="Athens HQ", serial=False, warranty_years=0, dept="Finance")

# defaults + parent -> children links for all assets
for a in assets:
    a.setdefault("class", "Endpoint")
    for k, v in (("quantity", 1), ("hostname", None), ("ip", None), ("room", None), ("custodian", None), ("parentId", None), ("parentIssue", None)):
        a.setdefault(k, v)
    a.setdefault("childIds", [])
by_id = {a["id"]: a for a in assets}
for a in assets:
    if a["parentId"]:
        by_id[a["parentId"]]["childIds"].append(a["id"])
# one deliberately broken link for the data-quality report
broken = [a for a in assets if a["class"] == "Peripheral" and not a["parentId"] and a["status"] != "In stock"]
if not broken:
    extra("Peripheral", "Keyboard", 0, "Logitech", "K400", 40, 2.0, serial=False, warranty_years=0)
    assets[-1].update(parentIssue="parent not found")
    assets[-1].setdefault("childIds", [])

hist = [
    {"at": (now - dt.timedelta(days=1)).isoformat(), "assetId": assets[3]["id"], "label": assets[3]["deviceName"], "event": "user changed", "detail": "Kate Brown -> " + assets[3]["user"]},
    {"at": (now - dt.timedelta(days=2)).isoformat(), "assetId": assets[10]["id"], "label": assets[10]["deviceName"], "event": "status changed", "detail": "In use -> In repair"},
    {"at": (now - dt.timedelta(days=5)).isoformat(), "assetId": "gone-1", "label": "SAL-WIN-099 DE1234567", "event": "removed", "detail": "last user: Former Employee"},
    {"at": (now - dt.timedelta(days=6)).isoformat(), "assetId": assets[20]["id"], "label": assets[20]["deviceName"], "event": "added", "detail": ""},
]

# ---- licenses & certificates ----
def email(name):
    return name.lower().replace(" ", ".") + "@contoso.com"


def u(name):
    return {"type": "user", "key": email(name), "label": name, "assetId": None, "resolved": True}


def dev(a):
    return {"type": "device", "key": a["serial"], "label": a["deviceName"], "assetId": a["id"], "resolved": True}


def by_id_tag(model_part):
    return next(a for a in assets if model_part in (a["model"] or ""))


def res(name):
    return {"type": "resource", "key": name, "label": name, "assetId": None, "resolved": True}


def lic(i, name, itype, sub, vendor, ref, seats, days, assigns, owner="John Smith", status="Active", cost=None, renewed=None, auto=False):
    exp = today + dt.timedelta(days=days) if days is not None else None
    return {"id": f"lic-{i}", "name": name, "itemType": itype, "subtype": sub, "vendor": vendor, "reference": ref,
            "seatsTotal": seats, "seatsUsed": len(assigns),
            "startDate": d(exp - dt.timedelta(days=365)) if exp else None, "expiryDate": d(exp), "autoRenew": auto,
            "cost": cost, "owner": owner, "status": status, "renewedBy": renewed, "assignments": assigns,
            "documents": [{"name": f"{name.split()[0]}_Certificate_Public.cer" if itype == "Certificate" else f"{name.split()[0]}_Order.pdf",
                           "docType": "Contract/Lease" if itype != "Certificate" else "Certificate", "validUntil": d(exp),
                           "webUrl": "https://contoso.sharepoint.com/sites/Assets/Asset%20Documents/" + str(i) + ".pdf"}] if i % 2 else [],
            "source": "manual"}


win = [a for a in assets if a["os"] == "Windows"]
licenses = [
    lic(1, "Microsoft 365 E3", "License", "Subscription", "Microsoft", "EA-884213", 25, 200, [u(p[0]) for p in people[:10]], cost=9000, auto=True),
    lic(2, "Adobe Acrobat Pro", "License", "Subscription", "Adobe", "ADB-2291", 8, 45, [u(p[0]) for p in people[:6]], owner="Elena Georgiou", cost=1700),
    lic(3, "S/MIME - Maria Papadopoulou", "Certificate", "S/MIME", "GlobalSign", "SN 4F:2A:9C:11", 1, 10, [u("Maria Papadopoulou")], owner="Maria Papadopoulou", cost=45),
    lic(4, "S/MIME - John Smith", "Certificate", "S/MIME", "GlobalSign", "SN 7A:11:03:E8", 1, 400, [u("John Smith")], cost=45),
    lic(5, "Wildcard TLS *.contoso.com", "Certificate", "TLS/SSL", "DigiCert", "THUMB 91AC…D3", 3, 25, [res("web-prod-01"), res("web-prod-02"), res("mail gateway")], cost=520),
    lic(6, "Code signing certificate", "Certificate", "Code signing", "Sectigo", "ORDER 55102", 1, -3, [res("Build server")], owner="Dimitris Alexiou", cost=380),
    lic(7, "VPN client certificate", "Certificate", "Client auth/VPN", "Internal CA", "TEMPLATE VPN-Client", 5, 120, [dev(a) for a in win[:2]]),
    lic(8, "Veeam Backup & Replication", "License", "Maintenance", "Veeam", "VBR-77120", 2, 75, [res("Backup server"), res("DR site host")], cost=2300),
    lic(9, "S/MIME - Maria Papadopoulou (old)", "Certificate", "S/MIME", "GlobalSign", "SN 11:22:33:44", 1, -40, [u("Maria Papadopoulou")], owner="Maria Papadopoulou", status="Renewed", renewed="lic-3"),
    lic(11, "Vehicle insurance IKA-4821", "Insurance / inspection", "Other", "Hellenic Insurance", "POL-77120", 1, 18, [dev(by_id_tag("Proace City (plate IKA-4821)"))], owner="Peter Novak", cost=640),
    lic(12, "SIM +30 697 000 1234 - Nikos Dimitriou", "SIM / mobile line", "Other", "Cosmote", "ICCID 8930…4421", 1, 95, [u("Nikos Dimitriou")], owner="John Smith", cost=240),
    lic(13, "contoso.com (domain)", "Domain", "Other", "GoDaddy", "", 1, 33, [res("www.contoso.com"), res("mail gateway")], owner="Dimitris Alexiou", cost=22, auto=True),
    lic(14, "Salesforce Sales Cloud", "Online service", "Subscription", "Salesforce", "ORG-9912", 12, 140, [u(p[0]) for p in people if p[1] == "Sales"], owner="Tom Wilson", cost=15000),
    lic(10, "Project Server licenses", "License", "Perpetual", "Microsoft", "", 5, None, [], owner=""),
]

out = {
    "generatedAt": now.isoformat(), "source": "sample", "isSample": True,
    "licenses": licenses,
    "config": {"staleAfterDays": 30, "expiry": {"warnDays": 60, "critDays": 30},
               "intunePortalDeviceUrl": "https://intune.microsoft.com/#view/Microsoft_Intune_Devices/DeviceSettingsMenuBlade/~/overview/mdmDeviceId/{intuneId}",
               "sharePointLibraryUrl": "https://contoso.sharepoint.com/sites/Assets/Asset%20Documents"},
    "assets": assets,
    "orphanDocuments": [{"name": "Scan_0042.pdf", "docType": "Invoice", "validUntil": None, "webUrl": "https://contoso.sharepoint.com/sites/Assets/Asset%20Documents/Scan_0042.pdf"}],
    "history": hist,
}
path = pathlib.Path(__file__).resolve().parents[2] / "web" / "data" / "devices.sample.json"
path.write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
print(f"wrote {path} ({len(assets)} assets)")
