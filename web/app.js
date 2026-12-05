/* Asset-Verwaltung – read-only viewer (German UI). Data comes from window.__ASSET_DATA__ (standalone page) or data/devices.json (written by scripts/Get-IntuneAssets.ps1).
   No credentials, no calls to Graph. Everything user-visible goes through esc(). */
'use strict';

const $app = document.getElementById('app');
const state = { data: null, assets: [], licenses: [], sort: { key: 'label', desc: false } };
const DAY = 86400000;

// Display names for values that come from the data (SharePoint choice values stay English codes; filters use the raw value).
const DE_VAL = {
  'In use': 'In Nutzung', 'In stock': 'Auf Lager', 'In repair': 'In Reparatur', 'Retired': 'Ausgemustert', 'Lost': 'Verloren',
  'Active': 'Aktiv', 'Renewed': 'Erneuert', 'Revoked': 'Widerrufen',
  'compliant': 'konform', 'noncompliant': 'nicht konform', 'inGracePeriod': 'Schonfrist',
  'ok': 'in Garantie', 'expiring': 'läuft bald ab', 'expired': 'abgelaufen', 'unknown': 'unbekannt', 'has': 'mit Belegen', 'none': 'ohne Belege',
  '0-1 yr': '0–1 Jahre', '1-3 yrs': '1–3 Jahre', '3-4 yrs': '3–4 Jahre', '4+ yrs': '4+ Jahre',
  'Endpoint': 'Endgerät', 'Infrastructure': 'Infrastruktur', 'Peripheral': 'Peripherie', 'Facility': 'Ausstattung', 'Other': 'Sonstiges',
  'Laptop/Desktop': 'Notebook/Desktop', 'Laptop': 'Notebook', 'Phone': 'Smartphone', 'Phone/Tablet': 'Smartphone/Tablet',
  'Printer': 'Drucker', 'Mouse': 'Maus', 'Keyboard': 'Tastatur', 'Dock': 'Dockingstation', 'Docking station': 'Dockingstation',
  'Network cable': 'Netzwerkkabel', 'Furniture': 'Möbel', 'Vehicle': 'Fahrzeug', 'Antenna': 'Antenne', 'Access point': 'Access Point',
  'Other peripheral': 'Sonstige Peripherie', 'Other physical item': 'Sonstiger Gegenstand',
  'License': 'Lizenz', 'Certificate': 'Zertifikat', 'Subscription': 'Abonnement', 'Online service': 'Online-Dienst',
  'SIM / mobile line': 'SIM / Mobilfunk', 'Contract': 'Vertrag', 'Insurance / inspection': 'Versicherung / Prüfung',
  'Perpetual': 'Unbefristet', 'Maintenance': 'Wartung', 'Code signing': 'Code-Signing', 'Client auth/VPN': 'Client-Auth/VPN',
  'Invoice': 'Rechnung', 'Warranty': 'Garantie', 'Delivery note': 'Lieferschein', 'Contract/Lease': 'Vertrag/Leasing',
  'Handover form': 'Übergabeprotokoll', 'Repair report': 'Reparaturbericht', 'Disposal certificate': 'Entsorgungsnachweis',
  'added': 'hinzugefügt', 'removed': 'entfernt', 'user changed': 'Benutzer geändert', 'status changed': 'Status geändert', 'expiry changed': 'Ablaufdatum geändert',
  'parent not found': 'übergeordnetes Objekt nicht gefunden', 'self-reference': 'verweist auf sich selbst', 'cycle': 'Zirkelbezug',
  '(none)': '(leer)', '(unassigned)': '(nicht zugeordnet)',
};
const v = x => (x != null && Object.prototype.hasOwnProperty.call(DE_VAL, x)) ? DE_VAL[x] : x;

// ---------- utils ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '#';
const fmtDate = d => d ? String(d).slice(0, 10).split('-').reverse().join('.') : '—';
const fmtMoney = n => (n == null || n === '') ? '—' : Number(n).toLocaleString('de-DE', { maximumFractionDigits: 0 }) + ' €';
const daysUntil = d => d ? Math.round((new Date(d) - Date.now()) / DAY) : null;
const yearsSince = d => d ? (Date.now() - new Date(d)) / (365.25 * DAY) : null;
const uniq = (arr) => [...new Set(arr.filter(v => v != null && v !== ''))].sort();
const countBy = (arr, fn) => { const m = new Map(); arr.forEach(a => { const k = fn(a) || '(none)'; m.set(k, (m.get(k) || 0) + 1); }); return [...m].sort((a, b) => b[1] - a[1]); };

function enrich(a) {
  a.ageYears = yearsSince(a.purchaseDate);
  const w = daysUntil(a.warrantyEnd);
  a.warrantyDays = w;
  a.warrantyState = a.warrantyEnd == null ? 'unknown' : w < 0 ? 'expired' : w <= 90 ? 'expiring' : 'ok';
  a.ageBucket = a.ageYears == null ? 'unknown' : a.ageYears < 1 ? '0-1 yr' : a.ageYears < 3 ? '1-3 yrs' : a.ageYears < 4 ? '3-4 yrs' : '4+ yrs';
  const types = (a.documents || []).map(d => (d.docType || '').toLowerCase());
  a.hasInvoice = types.some(t => t.includes('invoice') || t.includes('rechnung'));
  a.hasWarrantyDoc = types.some(t => t.includes('warrant') || t.includes('garantie'));
  a.docCount = (a.documents || []).length;
  a.isPurchasable = a.status !== 'Retired' && a.status !== 'Lost';
  a.class = a.class || (a.inIntune ? 'Endpoint' : 'Other');
  a.quantity = a.quantity || 1;
  a.childIds = a.childIds || [];
  a.attached = a.childIds.length;
  a.label = a.deviceName || a.hostname || [v(a.type), a.assetTag || a.serial].filter(Boolean).join(' · ') || a.model || a.id;
  return a;
}
// Peripherals (mice, cables…) are leaf items; keep them out of headline numbers unless asked for.
const primary = a => a.class !== 'Peripheral';
const qtySum = list => list.reduce((s, a) => s + (a.quantity || 1), 0);
const countByQty = (arr, fn) => { const m = new Map(); arr.forEach(a => { const k = fn(a) || '(none)'; m.set(k, (m.get(k) || 0) + (a.quantity || 1)); }); return [...m].sort((a, b) => b[1] - a[1]); };
const docRelevant = a => a.class === 'Endpoint' || a.class === 'Infrastructure' || /vehicle/i.test(a.type || '');
const assetById = id => state.assets.find(x => x.id === id);
const active = a => a.status !== 'Retired' && a.status !== 'Lost';

// Expiry state for licenses/certificates. Thresholds come from data.config.expiry (same values the digest script uses).
// Renewed/Revoked/Retired items are inactive: no colour, no alerts.
function expiryState(date, status) {
  if (/^(renewed|revoked|retired)$/i.test(status || '')) return { key: 'inactive', label: v(status), cls: '', days: null };
  if (!date) return { key: 'none', label: 'Kein Ablaufdatum', cls: 'warn', days: null };
  const { warnDays = 60, critDays = 30 } = state.data?.config?.expiry || {};
  const days = daysUntil(date);
  if (days < 0) return { key: 'expired', label: `Seit ${-days} T. abgelaufen`, cls: 'bad strong', days };
  if (days <= critDays) return { key: 'critical', label: days === 0 ? 'Läuft heute ab' : `noch ${days} T.`, cls: 'bad', days };
  if (days <= warnDays) return { key: 'warning', label: `noch ${days} T.`, cls: 'warn', days };
  return { key: 'ok', label: `noch ${days} T.`, cls: 'ok', days };
}
const EXP_ALERT = new Set(['warning', 'critical', 'expired']);
const expChip = l => `<span class="chip ${l.exp.cls}">${esc(l.exp.label)}</span>`;
const licensesForAsset = a => state.licenses.filter(l => l.assignments.some(x => x.assetId === a.id));
const licensesForUser = name => state.licenses.filter(l => l.assignments.some(x => x.type === 'user' && (x.label === name || x.key === name)));
const assigneeText = l => l.assignments.map(x => x.label || x.key).join(', ');
const rowCls = l => l.exp.key === 'expired' ? 'row-strong' : l.exp.key === 'critical' ? 'row-bad' : l.exp.key === 'warning' ? 'row-warn' : '';

function chip(text, kind) { return `<span class="chip ${kind || ''}">${esc(text)}</span>`; }
function complianceChip(c) { if (!c) return ''; return chip(v(c), c === 'compliant' ? 'ok' : c === 'inGracePeriod' ? 'warn' : 'bad'); }
function statusChip(s) { return chip(v(s), s === 'In use' ? 'ok' : s === 'In repair' ? 'warn' : s === 'Retired' || s === 'Lost' ? 'bad' : ''); }
function warrantyChip(a) {
  if (a.warrantyState === 'expired') return chip('Garantie abgelaufen', 'bad');
  if (a.warrantyState === 'expiring') return chip(`Garantie endet in ${a.warrantyDays} T.`, 'warn');
  if (a.warrantyState === 'ok') return chip('In Garantie', 'ok');
  return chip('Kein Garantiedatum', 'warn');
}

function bars(rows, linkFn) {
  const max = Math.max(1, ...rows.map(r => r[1]));
  return rows.map(([name, n]) => {
    const inner = `<span class="name" title="${esc(v(name))}">${esc(v(name))}</span><span class="track"><span class="fill" style="width:${(n / max * 100).toFixed(0)}%;display:block"></span></span><span class="v">${n}</span>`;
    const href = linkFn ? linkFn(name) : null;
    return href ? `<a class="bar-row" href="${esc(href)}">${inner}</a>` : `<div class="bar-row">${inner}</div>`;
  }).join('') || '<div class="empty">Keine Daten</div>';
}

function toCsv(rows, cols) {
  const q = v => { v = v == null ? '' : String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [cols.map(c => q(c.label)).join(','), ...rows.map(r => cols.map(c => q(c.csv ? c.csv(r) : r[c.key])).join(','))].join('\r\n');
}
function download(name, text) {
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- data + freshness ----------
async function load() {
  let sample = false;
  if (window.__ASSET_DATA__) {
    state.data = window.__ASSET_DATA__;          // standalone page: data is embedded (see scripts/Build-StandalonePage.ps1)
  } else {
    let res = await fetch('data/devices.json', { cache: 'no-store' });
    if (!res.ok) { res = await fetch('data/devices.sample.json', { cache: 'no-store' }); sample = true; }
    if (!res.ok) throw new Error('Keine Datendatei gefunden (data/devices.json). Ist der Abgleich gelaufen?');
    state.data = await res.json();
  }
  state.assets = (state.data.assets || []).map(enrich);
  state.licenses = (state.data.licenses || []).map(l => Object.assign(l, { assignments: l.assignments || [], documents: l.documents || [], exp: expiryState(l.expiryDate, l.status) }));
  const f = document.getElementById('freshness'), b = document.getElementById('banner');
  const gen = new Date(state.data.generatedAt), hrs = (Date.now() - gen) / 3600000;
  f.textContent = 'Datenstand: ' + gen.toLocaleString('de-DE');
  const warnHrs = state.data.config?.warnAfterHours || 96;   // weekday-only sync: Monday morning is ~72 h after Friday
  f.classList.toggle('stale', hrs > warnHrs);
  const msgs = [];
  if (sample || state.data.isSample) msgs.push('BEISPIELDATEN – nicht der echte Bestand.');
  if (hrs > warnHrs) msgs.push(`Die Daten sind ${Math.floor(hrs)} Stunden alt – der Abgleich ist möglicherweise fehlgeschlagen.`);
  b.hidden = !msgs.length; b.textContent = msgs.join(' '); b.classList.toggle('bad', hrs > warnHrs);
}

// ---------- router ----------
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { route: parts[0] || 'dashboard', arg: parts[1], q: new URLSearchParams(qs || '') };
}
function assetsLink(params) { const q = new URLSearchParams(params).toString(); return '#/assets' + (q ? '?' + q : ''); }

function render() {
  if (!state.data) return;
  const { route, arg, q } = parseHash();
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.route === (route === 'asset' ? 'assets' : route === 'license' ? 'licenses' : route)));
  window.scrollTo(0, 0);
  if (route === 'assets') return renderAssets(q);
  if (route === 'asset') return renderDetail(arg);
  if (route === 'reports') return renderReports(q);
  if (route === 'licenses') return renderLicenses(q);
  if (route === 'license') return renderLicense(arg);
  return renderDashboard();
}

// ---------- dashboard ----------
function renderDashboard() {
  const all = state.assets.filter(primary), act = all.filter(active);
  const periph = state.assets.filter(a => a.class === 'Peripheral' && active(a));
  const n = (fn) => all.filter(fn).length;
  const licCount = k => state.licenses.filter(l => l.exp.key === k).length;
  const soonest = state.licenses.filter(l => EXP_ALERT.has(l.exp.key)).sort((a, b) => a.exp.days - b.exp.days);
  const months = (() => { const m = new Map(); const base = new Date(); for (let i = 0; i < 12; i++) { const d = new Date(base.getFullYear(), base.getMonth() + i, 1); m.set(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), 0); }
    state.licenses.filter(l => l.exp.key !== 'inactive' && l.expiryDate && l.exp.days >= 0).forEach(l => { const k = l.expiryDate.slice(0, 7); if (m.has(k)) m.set(k, m.get(k) + 1); }); return [...m]; })();
  const kpi = (num, label, href, cls) => `<a class="card kpi ${cls || ''}" href="${esc(href)}"><div class="n">${num}</div><div class="l">${esc(label)}</div></a>`;
  const attention = [
    ['Veraltete Geräte (kein Abgleich)', all.filter(a => a.stale && active(a)), a => `${a.daysSinceLastSync} Tage`],
    ['Rechnung fehlt', act.filter(a => docRelevant(a) && !a.hasInvoice), () => ''],
    ['Garantiebeleg fehlt', act.filter(a => docRelevant(a) && !a.hasWarrantyDoc), () => ''],
    ['Seriennummer fehlt', act.filter(a => !a.serial && docRelevant(a)), () => ''],
    ['Kein Benutzer zugeordnet (in Nutzung)', act.filter(a => a.status === 'In use' && a.class === 'Endpoint' && !a.user), () => ''],
  ];
  $app.innerHTML = `
    <h1>Übersicht</h1>
    <div class="grid kpis">
      ${kpi(all.length, 'Assets gesamt (ohne Peripherie)', '#/assets')}
      ${periph.length ? kpi(qtySum(periph), 'Peripherie-Teile', assetsLink({ class: 'Peripheral' })) : ''}
      ${kpi(n(a => a.status === 'In use'), 'In Nutzung', assetsLink({ status: 'In use' }))}
      ${kpi(n(a => a.status === 'In stock'), 'Auf Lager', assetsLink({ status: 'In stock' }))}
      ${kpi(n(a => a.status === 'In repair'), 'In Reparatur', assetsLink({ status: 'In repair' }), 'warn')}
      ${kpi(n(a => a.status === 'Retired'), 'Ausgemustert', assetsLink({ status: 'Retired' }))}
      ${kpi(act.filter(a => a.compliance && a.compliance !== 'compliant').length, 'Nicht konform', assetsLink({ compliance: 'noncompliant' }), 'bad')}
      ${kpi(act.filter(a => a.stale).length, 'Kein Abgleich seit > ' + (state.data.config?.staleAfterDays || 30) + ' T.', assetsLink({ stale: '1' }), 'warn')}
      ${kpi(act.filter(a => a.warrantyState === 'expiring').length, 'Garantie endet in ≤ 90 T.', assetsLink({ warranty: 'expiring' }), 'warn')}
      ${kpi(act.filter(a => a.ageBucket === '4+ yrs').length, 'Älter als 4 Jahre', assetsLink({ age: '4+ yrs' }))}
      ${state.licenses.length ? `
      ${kpi(licCount('warning'), 'Lizenzen/Zertifikate laufen bald ab', '#/licenses?state=warning', 'warn')}
      ${kpi(licCount('critical'), 'Lizenzen/Zertifikate ≤ ' + (state.data.config?.expiry?.critDays || 30) + ' T.', '#/licenses?state=critical', 'bad')}
      ${kpi(licCount('expired'), 'Lizenzen/Zertifikate abgelaufen', '#/licenses?state=expired', 'bad')}` : ''}
    </div>
    <div class="grid cols">
      <div class="card"><h2>Nach Klasse</h2>${bars(countByQty(state.assets.filter(active), a => a.class), v => assetsLink({ class: v }))}</div>
      <div class="card"><h2>Nach Kategorie (Stück)</h2>${bars(countByQty(state.assets.filter(active), a => a.type).slice(0, 10), v => assetsLink({ type: v, class: 'all' }))}</div>
      <div class="card"><h2>Nach Plattform</h2>${bars(countBy(act.filter(a => a.os), a => a.os), v => assetsLink({ os: v }))}</div>
      <div class="card"><h2>Nach Alter</h2>${bars(['0-1 yr', '1-3 yrs', '3-4 yrs', '4+ yrs', 'unknown'].map(b => [b, act.filter(a => a.ageBucket === b).length]).filter(r => r[1]), v => assetsLink({ age: v }))}</div>
      <div class="card"><h2>Nach Compliance</h2>${bars(countBy(act.filter(a => a.compliance), a => a.compliance), v => assetsLink({ compliance: v }))}</div>
      <div class="card"><h2>Häufigste Modelle</h2>${bars(countBy(act, a => `${a.manufacturer || ''} ${a.model || ''}`.trim()).slice(0, 8), v => assetsLink({ q: v }))}</div>
      <div class="card"><h2>Nach Standort</h2>${bars(countBy(act, a => a.location), v => assetsLink({ site: v }))}</div>
      <div class="card"><h2>Nach Abteilung</h2>${bars(countBy(act, a => a.department), v => assetsLink({ dept: v }))}</div>
      <div class="card"><h2>Betriebssystem-Versionen</h2>${bars(countBy(act.filter(a => a.os), a => `${a.os} ${a.osVersion || ''}`.trim()).slice(0, 8))}</div>
      ${state.licenses.length ? `<div class="card"><h2>Ablauf von Lizenzen &amp; Zertifikaten pro Monat</h2>${bars(months, v => '#/licenses?month=' + v)}</div>` : ''}
    </div>
    <h1>Handlungsbedarf</h1>
    <div class="grid cols">
      ${state.licenses.length ? `<div class="card"><h2>Lizenzen &amp; Zertifikate laufen ab <span class="chip ${soonest.length ? 'bad' : 'ok'}">${soonest.length}</span></h2>
        ${soonest.length ? soonest.slice(0, 6).map(l => `<div><a href="#/license/${encodeURIComponent(l.id)}">${esc(l.name)}</a> ${expChip(l)}</div>`).join('') + (soonest.length > 6 ? `<div><a href="#/licenses?state=alert">+ ${soonest.length - 6} weitere</a></div>` : '') : '<div class="muted">Nichts läuft bald ab ✓</div>'}</div>` : ''}
      ${attention.map(([title, list, extra]) => `
        <div class="card"><h2>${esc(title)} <span class="chip ${list.length ? 'warn' : 'ok'}">${list.length}</span></h2>
        ${list.length ? list.slice(0, 6).map(a => `<div><a href="#/asset/${encodeURIComponent(a.id)}">${esc(a.deviceName || a.assetTag || a.serial || a.id)}</a> <span class="muted">${esc(a.user || '')} ${esc(extra(a))}</span></div>`).join('') + (list.length > 6 ? `<div class="muted">+ ${list.length - 6} weitere</div>` : '') : '<div class="muted">Nichts zu tun ✓</div>'}
        </div>`).join('')}
    </div>`;
}

// ---------- asset list ----------
const COLS = [
  { key: 'assetTag', label: 'Asset-Nr.' },
  { key: 'label', label: 'Gerät / Objekt' },
  { key: 'class', label: 'Klasse', val: a => v(a.class), csv: a => v(a.class) },
  { key: 'type', label: 'Kategorie', val: a => v(a.type), csv: a => v(a.type) },
  { key: 'model', label: 'Modell', val: a => `${a.manufacturer || ''} ${a.model || ''}`.trim(), csv: a => `${a.manufacturer || ''} ${a.model || ''}`.trim() },
  { key: 'serial', label: 'Seriennr.' },
  { key: 'os', label: 'OS', val: a => a.os ? `${a.os} ${a.osVersion || ''}` : '', csv: a => a.os ? `${a.os} ${a.osVersion || ''}` : '' },
  { key: 'quantity', label: 'Menge' },
  { key: 'user', label: 'Benutzer / Verantwortlich', val: a => a.user || a.custodian || '', csv: a => a.user || a.custodian || '' },
  { key: 'department', label: 'Abteilung' },
  { key: 'location', label: 'Standort' },
  { key: 'status', label: 'Status', val: a => v(a.status), csv: a => v(a.status), html: a => statusChip(a.status) },
  { key: 'compliance', label: 'Compliance', html: a => complianceChip(a.compliance) },
  { key: 'lastSync', label: 'Letzter Abgleich', val: a => a.lastSync ? String(a.lastSync).slice(0, 10) : '', html: a => a.stale ? chip(fmtDate(a.lastSync), 'bad') : esc(a.lastSync ? fmtDate(a.lastSync) : '') },
  { key: 'purchaseDate', label: 'Gekauft am', val: a => a.purchaseDate ? String(a.purchaseDate).slice(0, 10) : '', html: a => esc(a.purchaseDate ? fmtDate(a.purchaseDate) : '') },
  { key: 'warrantyEnd', label: 'Garantie bis', val: a => a.warrantyEnd ? String(a.warrantyEnd).slice(0, 10) : '', html: a => a.warrantyEnd ? (a.warrantyState === 'expired' ? chip(fmtDate(a.warrantyEnd), 'bad') : a.warrantyState === 'expiring' ? chip(fmtDate(a.warrantyEnd), 'warn') : esc(fmtDate(a.warrantyEnd))) : '' },
  { key: 'docCount', label: 'Belege', html: a => a.docCount ? `📎 ${a.docCount}` : '<span class="muted">0</span>' },
  { key: 'attached', label: 'Zugeordnet', val: a => a.attached || '' },
];
const cellVal = (c, a) => c.val ? c.val(a) : (a[c.key] ?? '');

function applyFilters(list, q) {
  const s = (q.get('q') || '').toLowerCase().trim();
  const cls = q.get('class');
  return list.filter(a => {
    // peripherals are hidden by default (they would drown the list) unless a class is chosen or the user searches
    if (cls === 'all') { /* show everything */ } else if (cls) { if (a.class !== cls) return false; } else if (a.class === 'Peripheral' && !s && !q.get('type')) return false;
    if (s && !JSON.stringify([a.assetTag, a.deviceName, a.hostname, a.ip, a.custodian, a.serial, a.model, a.manufacturer, a.user, a.userEmail, a.department, a.location, a.imei, a.invoiceNo, a.notes]).toLowerCase().includes(s)) return false;
    if (q.get('os') && a.os !== q.get('os')) return false;
    if (q.get('type') && a.type !== q.get('type')) return false;
    if (q.get('status') && a.status !== q.get('status')) return false;
    if (q.get('site') && (a.location || '(none)') !== q.get('site')) return false;
    if (q.get('dept') && (a.department || '(none)') !== q.get('dept')) return false;
    if (q.get('compliance')) { const c = q.get('compliance'); if (c === 'noncompliant' ? (!a.compliance || a.compliance === 'compliant') : a.compliance !== c) return false; }
    if (q.get('age') && a.ageBucket !== q.get('age')) return false;
    if (q.get('warranty') && a.warrantyState !== q.get('warranty')) return false;
    if (q.get('docs') === 'none' && a.docCount) return false;
    if (q.get('docs') === 'has' && !a.docCount) return false;
    if (q.get('stale') && !a.stale) return false;
    if (q.get('user') && a.user !== q.get('user')) return false;
    return true;
  });
}

function renderAssets(q) {
  const all = state.assets;
  const sel = (name, label, opts) => `<select data-f="${name}"><option value="">${esc(label)}</option>${opts.map(o => `<option value="${esc(o)}" ${q.get(name) === o ? 'selected' : ''}>${esc(v(o))}</option>`).join('')}</select>`;
  const rows = applyFilters(all, q);
  const k = state.sort.key, col = COLS.find(c => c.key === k) || COLS[1];
  rows.sort((a, b) => { const x = cellVal(col, a), y = cellVal(col, b); const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true }); return state.sort.desc ? -r : r; });
  $app.innerHTML = `
    <h1>Assets</h1>
    <div class="tools">
      <input type="search" id="search" placeholder="Suche: Nr., Name, Seriennr., Benutzer, Modell…" value="${esc(q.get('q') || '')}">
      <select data-f="class"><option value="">Klasse: alle außer Peripherie</option>${['Endpoint', 'Infrastructure', 'Peripheral', 'Facility', 'Other'].map(c => `<option value="${c}" ${q.get('class') === c ? 'selected' : ''}>${esc(v(c))}</option>`).join('')}<option value="all" ${q.get('class') === 'all' ? 'selected' : ''}>Klasse: alles inkl. Peripherie</option></select>
      ${sel('os', 'Alle Plattformen', uniq(all.map(a => a.os)))}
      ${sel('type', 'Alle Kategorien', uniq(all.map(a => a.type)))}
      ${sel('status', 'Alle Status', uniq(all.map(a => a.status)))}
      ${sel('site', 'Alle Standorte', uniq(all.map(a => a.location)))}
      ${sel('dept', 'Alle Abteilungen', uniq(all.map(a => a.department)))}
      ${sel('compliance', 'Beliebige Compliance', ['compliant', 'noncompliant', 'inGracePeriod'])}
      ${sel('age', 'Beliebiges Alter', ['0-1 yr', '1-3 yrs', '3-4 yrs', '4+ yrs'])}
      ${sel('warranty', 'Beliebige Garantie', ['ok', 'expiring', 'expired', 'unknown'])}
      ${sel('docs', 'Belege: alle', ['has', 'none'])}
      <button id="clear">Zurücksetzen</button>
      <span class="count">${rows.length} von ${all.length}</span>
      <button class="primary" id="csv">CSV-Export</button>
    </div>
    <div class="tablewrap"><table><thead><tr>${COLS.map(c => `<th data-k="${c.key}" class="${k === c.key ? 'sorted' + (state.sort.desc ? ' desc' : '') : ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(a => `<tr data-id="${esc(a.id)}" style="cursor:pointer">${COLS.map((c, i) => `<td>${i === 1 ? `<a href="#/asset/${encodeURIComponent(a.id)}">${esc(a.label || '—')}</a>` : c.html ? c.html(a) : esc(cellVal(c, a))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${COLS.length}" class="empty">Keine Assets entsprechen den Filtern.</td></tr>`}</tbody></table></div>`;

  const setParam = (key, val) => { const p = new URLSearchParams(location.hash.split('?')[1] || ''); val ? p.set(key, val) : p.delete(key); location.hash = '#/assets' + (p.toString() ? '?' + p : ''); };
  $app.querySelectorAll('select[data-f]').forEach(s => s.onchange = () => setParam(s.dataset.f, s.value));
  const search = document.getElementById('search');
  let t; search.oninput = () => { clearTimeout(t); t = setTimeout(() => { setParam('q', search.value); const el = document.getElementById('search'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 250); };
  document.getElementById('clear').onclick = () => { location.hash = '#/assets'; };
  document.getElementById('csv').onclick = () => download(`assets-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, COLS.filter(c => c.key !== 'docCount').concat([{ key: 'purchasePrice', label: 'Preis' }, { key: 'supplier', label: 'Lieferant' }, { key: 'invoiceNo', label: 'Rechnungsnr.' }, { key: 'costCentre', label: 'Kostenstelle' }, { key: 'docCount', label: 'Belege (Anzahl)' }])));
  $app.querySelectorAll('th[data-k]').forEach(th => th.onclick = () => { state.sort = { key: th.dataset.k, desc: state.sort.key === th.dataset.k ? !state.sort.desc : false }; renderAssets(parseHash().q); });
  $app.querySelectorAll('tbody tr[data-id]').forEach(tr => tr.onclick = e => { if (e.target.tagName !== 'A') location.hash = '#/asset/' + encodeURIComponent(tr.dataset.id); });
}

// ---------- asset detail ----------
function renderDetail(id, tab) {
  const a = state.assets.find(x => x.id === id);
  if (!a) { $app.innerHTML = `<h1>Nicht gefunden</h1><p><a href="#/assets">Zurück zu den Assets</a></p>`; return; }
  tab = tab || 'hardware';
  const intuneUrl = a.intuneId && state.data.config?.intunePortalDeviceUrl ? state.data.config.intunePortalDeviceUrl.replace('{intuneId}', encodeURIComponent(a.intuneId)) : null;
  const libUrl = state.data.config?.sharePointLibraryUrl;
  const dl = pairs => `<dl>${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v == null || v === '' ? '<span class="muted">—</span>' : v}</dd>`).join('')}</dl>`;
  const warn = [];
  if (a.hasInvoice === false && active(a) && docRelevant(a)) warn.push(chip('Keine Rechnung hinterlegt', 'warn'));
  if (!a.hasWarrantyDoc && active(a) && docRelevant(a)) warn.push(chip('Kein Garantiebeleg', 'warn'));
  if (a.parentIssue) warn.push(chip(`Problem bei der Zuordnung: ${v(a.parentIssue)}`, 'bad'));
  if (a.class === 'Peripheral' && !a.parentId && a.status === 'In use') warn.push(chip('Peripherie keinem Gerät zugeordnet', 'warn'));
  if (a.stale) warn.push(chip(`Seit ${a.daysSinceLastSync} Tagen nicht abgeglichen`, 'bad'));
  if (a.encrypted === false) warn.push(chip('Nicht verschlüsselt', 'bad'));
  if (a.ageBucket === '4+ yrs') warn.push(chip('Ersatz fällig (4+ Jahre)', 'warn'));
  const lics = licensesForAsset(a);
  const worst = lics.find(l => l.exp.key === 'expired' || l.exp.key === 'critical');
  if (worst) warn.push(chip(`${worst.name}: ${worst.exp.label}`, 'bad'));
  const history = (state.data.history || []).filter(h => h.assetId === a.id);
  const kids = a.childIds.map(assetById).filter(Boolean);
  const parent = a.parentId ? assetById(a.parentId) : null;
  const sections = {
    hardware: dl([['Hersteller', esc(a.manufacturer)], ['Modell', esc(a.model)], ['Seriennummer', esc(a.serial)], ['Menge', a.quantity > 1 ? esc(a.quantity) : ''], ['Hostname', esc(a.hostname)], ['IP-Adresse', esc(a.ip)], ['Raum / Rack', esc(a.room)], ['IMEI', esc(a.imei)], ['MAC (WLAN)', esc(a.mac)],
      ['Speicher', a.storageTotalGB ? `${esc(a.storageFreeGB)} GB frei von ${esc(a.storageTotalGB)} GB` : ''], ['Verschlüsselt', a.encrypted == null ? '' : a.encrypted ? 'Ja' : 'Nein']]),
    software: dl([['OS', esc(a.os ? `${a.os} ${a.osVersion || ''}` : '')], ['Registriert am', fmtDate(a.enrolledDate)], ['Registrierungsart', esc(a.enrollmentType)], ['Besitzart', esc(a.ownerType)],
      ['Verwaltungsstatus', esc(a.managementState)], ['Compliance', complianceChip(a.compliance)], ['Letzter Abgleich', a.lastSync ? esc(new Date(a.lastSync).toLocaleString('de-DE')) : '']]),
    lifecycle: dl([['Kaufdatum', fmtDate(a.purchaseDate)], ['Alter', a.ageYears == null ? '' : a.ageYears.toFixed(1).replace('.', ',') + ' Jahre'], ['Preis', fmtMoney(a.purchasePrice)], ['Lieferant', esc(a.supplier)],
      ['Rechnungsnr.', esc(a.invoiceNo)], ['Garantie bis', a.warrantyEnd ? `${fmtDate(a.warrantyEnd)} ${warrantyChip(a)}` : warrantyChip(a)], ['Geplanter Ersatz', fmtDate(a.replaceDate)], ['Kostenstelle', esc(a.costCentre)], ['Notizen', esc(a.notes)]]),
    documents: `${a.docCount ? `<div class="tablewrap"><table class="table-static"><thead><tr><th>Dokument</th><th>Typ</th><th>Gültig bis</th></tr></thead><tbody>${a.documents.map(d => `<tr><td><a href="${esc(safeUrl(d.webUrl))}" target="_blank" rel="noopener noreferrer">${esc(d.name)}</a></td><td>${esc(v(d.docType))}</td><td>${fmtDate(d.validUntil)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Keine Dokumente mit diesem Asset verknüpft.</div>'}
      <p class="muted">Dokumente öffnen sich in SharePoint – der Zugriff richtet sich nach Ihren SharePoint-Berechtigungen. ${libUrl ? `<a href="${esc(safeUrl(libUrl))}" target="_blank" rel="noopener noreferrer">Bibliothek öffnen, um ein Dokument hochzuladen</a> (Feld „AssetKey“ auf <b>${esc(a.serial || a.assetTag)}</b> setzen).` : ''}</p>`,
    attached: kids.length ? `<div class="tablewrap"><table class="table-static"><thead><tr><th>Objekt</th><th>Kategorie</th><th>Menge</th><th>Seriennr.</th><th>Status</th></tr></thead><tbody>${kids.map(k => `<tr><td><a href="#/asset/${encodeURIComponent(k.id)}">${esc(k.label)}</a></td><td>${esc(v(k.type))}</td><td>${esc(k.quantity)}</td><td>${esc(k.serial)}</td><td>${statusChip(k.status)}</td></tr>`).join('')}</tbody></table></div><p class="muted">${esc(qtySum(kids))} Teile insgesamt. Die Zuordnung ändern Sie in SharePoint (Spalte „Parent asset“).</p>` : '<div class="empty">Diesem Asset ist nichts zugeordnet.</div>',
    licenses: lics.length ? `<div class="tablewrap"><table class="table-static"><thead><tr><th>Ablauf</th><th>Name</th><th>Typ</th><th>Ablaufdatum</th></tr></thead><tbody>${lics.map(l => `<tr class="${rowCls(l)}"><td>${expChip(l)}</td><td><a href="#/license/${encodeURIComponent(l.id)}">${esc(l.name)}</a></td><td>${esc(v(l.itemType))}</td><td>${fmtDate(l.expiryDate)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Diesem Gerät sind keine Lizenzen oder Zertifikate zugeordnet.</div>',
    history: history.length ? `<div class="tablewrap"><table class="table-static"><thead><tr><th>Wann</th><th>Ereignis</th><th>Details</th></tr></thead><tbody>${history.map(h => `<tr><td>${esc(new Date(h.at).toLocaleString('de-DE'))}</td><td>${esc(v(h.event))}</td><td>${esc(h.detail)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Noch keine Änderungen erfasst.</div>',
  };
  const labels = { hardware: 'Hardware', software: 'Software / OS', lifecycle: 'Lebenszyklus', documents: `Dokumente (${a.docCount})`, attached: `Zugeordnete Teile (${kids.length})`, licenses: `Lizenzen & Zertifikate (${lics.length})`, history: 'Verlauf' };
  $app.innerHTML = `
    <p><a href="#/assets">← Assets</a></p>
    <div class="detail-head"><h1>${esc(a.label)}</h1>${statusChip(a.status)} ${a.inIntune ? '' : chip('Nicht in Intune')} <span class="muted">${esc(a.assetTag)}</span>
      ${intuneUrl ? `<a style="margin-left:auto" href="${esc(safeUrl(intuneUrl))}" target="_blank" rel="noopener noreferrer">In Intune öffnen ↗</a>` : ''}</div>
    <div class="card" style="margin-bottom:12px">${dl([['Zugeordneter Benutzer', a.user ? `<a href="${esc(assetsLink({ user: a.user }))}">${esc(a.user)}</a> <span class="muted">${esc(a.userEmail || '')}</span>` : ''], ['Verantwortlich', a.custodian ? `<a href="${esc(assetsLink({ q: a.custodian, class: 'all' }))}">${esc(a.custodian)}</a>` : ''], ['Gehört zu', parent ? `<a href="#/asset/${encodeURIComponent(parent.id)}">${esc(parent.label)}</a> <span class="muted">${esc(v(parent.type))}</span>` : ''], ['Abteilung', esc(a.department)], ['Standort', esc(a.location)], ['Klasse / Kategorie', esc(v(a.class) + ' · ' + v(a.type || ''))]])}</div>
    <div class="chips">${warn.join('') || chip('Keine Auffälligkeiten', 'ok')}</div>
    <div class="tabs">${Object.entries(labels).map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${esc(l)}</button>`).join('')}</div>
    <div class="card">${sections[tab]}</div>`;
  $app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => renderDetail(id, b.dataset.tab));
}

// ---------- licenses & certificates ----------
const docsTable = docs => docs.length ? `<div class="tablewrap"><table class="table-static"><thead><tr><th>Dokument</th><th>Typ</th><th>Gültig bis</th></tr></thead><tbody>${docs.map(d => `<tr><td><a href="${esc(safeUrl(d.webUrl))}" target="_blank" rel="noopener noreferrer">${esc(d.name)}</a></td><td>${esc(v(d.docType))}</td><td>${fmtDate(d.validUntil)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Keine Dokumente verknüpft.</div>';
const seatsCell = l => { const over = l.seatsUsed > l.seatsTotal; return `${l.seatsUsed} / ${l.seatsTotal ?? '?'}${over ? ' ' + chip('überbelegt', 'bad') : ''}`; };

function renderLicenses(q) {
  const all = state.licenses;
  const s = (q.get('q') || '').toLowerCase().trim();
  const st = q.get('state');
  const rows = all.filter(l => {
    if (s && !JSON.stringify([l.name, l.vendor, l.reference, l.owner, assigneeText(l)]).toLowerCase().includes(s)) return false;
    if (q.get('type') && l.itemType !== q.get('type')) return false;
    if (q.get('subtype') && l.subtype !== q.get('subtype')) return false;
    if (q.get('owner') && l.owner !== q.get('owner')) return false;
    if (q.get('vendor') && l.vendor !== q.get('vendor')) return false;
    if (q.get('month') && !(l.expiryDate || '').startsWith(q.get('month'))) return false;
    if (st === 'alert' ? !EXP_ALERT.has(l.exp.key) : st && l.exp.key !== st) return false;
    return true;
  }).sort((a, b) => (a.exp.key === 'inactive') - (b.exp.key === 'inactive') || (a.expiryDate ? 0 : 1) - (b.expiryDate ? 0 : 1) || String(a.expiryDate).localeCompare(String(b.expiryDate)));
  const sel = (name, label, opts) => `<select data-f="${name}"><option value="">${esc(label)}</option>${opts.map(o => `<option value="${esc(o)}" ${q.get(name) === o ? 'selected' : ''}>${esc(v(o))}</option>`).join('')}</select>`;
  const stSel = `<select data-f="state"><option value="">Beliebiger Ablaufstatus</option>${[['ok', 'In Ordnung'], ['warning', 'Läuft bald ab'], ['critical', 'Kritisch'], ['expired', 'Abgelaufen'], ['alert', 'Alle mit Handlungsbedarf'], ['none', 'Kein Ablaufdatum'], ['inactive', 'Erneuert / widerrufen']].map(([v, l]) => `<option value="${v}" ${st === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  $app.innerHTML = `
    <h1>Lizenzen &amp; Zertifikate</h1>
    <div class="tools">
      <input type="search" id="search" placeholder="Suche: Name, Hersteller, Verantwortlicher, Zuordnung…" value="${esc(q.get('q') || '')}">
      ${sel('type', 'Alle Typen', uniq(all.map(l => l.itemType)))}${sel('subtype', 'Alle Untertypen', uniq(all.map(l => l.subtype)))}
      ${stSel}${sel('vendor', 'Alle Hersteller', uniq(all.map(l => l.vendor)))}${sel('owner', 'Alle Verantwortlichen', uniq(all.map(l => l.owner)))}
      <button id="clear">Zurücksetzen</button><span class="count">${rows.length} von ${all.length}</span><button class="primary" id="csv">CSV-Export</button>
    </div>
    <div class="tablewrap"><table><thead><tr><th>Ablauf</th><th>Name</th><th>Typ</th><th>Hersteller / Aussteller</th><th>Plätze</th><th>Zugeordnet zu</th><th>Verantwortlich</th><th>Ablaufdatum</th></tr></thead><tbody>
    ${rows.map(l => `<tr class="${rowCls(l)}" data-id="${esc(l.id)}" style="cursor:pointer"><td>${expChip(l)}</td><td><a href="#/license/${encodeURIComponent(l.id)}">${esc(l.name)}</a></td><td>${esc(v(l.itemType))}${l.subtype ? ' · ' + esc(l.subtype) : ''}</td><td>${esc(l.vendor)}</td><td>${seatsCell(l)}</td><td>${esc(assigneeText(l).slice(0, 60))}${assigneeText(l).length > 60 ? '…' : ''}</td><td>${esc(l.owner)}</td><td>${fmtDate(l.expiryDate)}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">Keine Treffer für die Filter.</td></tr>'}
    </tbody></table></div>`;
  const setParam = (key, val) => { const p = new URLSearchParams(location.hash.split('?')[1] || ''); val ? p.set(key, val) : p.delete(key); location.hash = '#/licenses' + (p.toString() ? '?' + p : ''); };
  $app.querySelectorAll('select[data-f]').forEach(x => x.onchange = () => setParam(x.dataset.f, x.value));
  const search = document.getElementById('search'); let t;
  search.oninput = () => { clearTimeout(t); t = setTimeout(() => { setParam('q', search.value); const el = document.getElementById('search'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 250); };
  document.getElementById('clear').onclick = () => { location.hash = '#/licenses'; };
  document.getElementById('csv').onclick = () => download(`licenses-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, [
    { label: 'Name', key: 'name' }, { label: 'Typ', key: 'itemType' }, { label: 'Untertyp', key: 'subtype' }, { label: 'Hersteller', key: 'vendor' }, { label: 'Referenz', key: 'reference' },
    { label: 'Plätze gesamt', key: 'seatsTotal' }, { label: 'Plätze belegt', key: 'seatsUsed' }, { label: 'Zugeordnet zu', csv: assigneeText }, { label: 'Verantwortlich', key: 'owner' },
    { label: 'Ablaufdatum', key: 'expiryDate' }, { label: 'Zustand', csv: l => l.exp.label }, { label: 'Status', key: 'status' }, { label: 'Kosten', key: 'cost' }]));
  $app.querySelectorAll('tbody tr[data-id]').forEach(tr => tr.onclick = e => { if (e.target.tagName !== 'A') location.hash = '#/license/' + encodeURIComponent(tr.dataset.id); });
}

function renderLicense(id) {
  const l = state.licenses.find(x => x.id === id);
  if (!l) { $app.innerHTML = `<h1>Nicht gefunden</h1><p><a href="#/licenses">Zurück zu Lizenzen</a></p>`; return; }
  const byId = x => state.licenses.find(y => y.id === x);
  const replaces = state.licenses.filter(x => x.renewedBy === l.id);
  const pct = l.seatsTotal ? Math.min(100, l.seatsUsed / l.seatsTotal * 100) : 0;
  const assign = x => x.type === 'device' && x.assetId ? `<a href="#/asset/${encodeURIComponent(x.assetId)}">${esc(x.label)}</a>`
    : x.type === 'user' ? `<a href="${esc(assetsLink({ user: x.label }))}">${esc(x.label)}</a> <span class="muted">${x.label !== x.key ? esc(x.key) : ''}</span>` : esc(x.label || x.key);
  const dl = pairs => `<dl>${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v == null || v === '' ? '<span class="muted">—</span>' : v}</dd>`).join('')}</dl>`;
  const groups = [['user', 'Benutzer'], ['device', 'Geräte'], ['resource', 'Ressourcen']];
  $app.innerHTML = `
    <p><a href="#/licenses">← Lizenzen &amp; Zertifikate</a></p>
    <div class="detail-head"><h1>${esc(l.name)}</h1>${expChip(l)} ${chip(v(l.itemType))} ${l.subtype ? chip(l.subtype) : ''}</div>
    ${l.exp.key === 'critical' || l.exp.key === 'expired' ? `<div class="banner bad" style="margin:0 0 12px;border-radius:8px">${l.exp.key === 'expired' ? 'Dieser Eintrag ist abgelaufen.' : 'Dieser Eintrag läuft sehr bald ab.'} Verantwortlich: ${esc(l.owner || 'nicht gesetzt')}</div>` : ''}
    <div class="grid cols">
      <div class="card"><h2>Details</h2>${dl([['Hersteller / Aussteller', esc(l.vendor)], ['Referenz', esc(l.reference)], ['Beginn', fmtDate(l.startDate)], ['Ablauf', `${fmtDate(l.expiryDate)} ${expChip(l)}`], ['Automatische Verlängerung', l.autoRenew ? 'Ja' : 'Nein'], ['Verlängerungskosten', fmtMoney(l.cost)], ['Verantwortlich', esc(l.owner)], ['Status', esc(v(l.status))],
        ['Erneuert durch', l.renewedBy && byId(l.renewedBy) ? `<a href="#/license/${encodeURIComponent(l.renewedBy)}">${esc(byId(l.renewedBy).name)}</a>` : ''], ['Ersetzt', replaces.map(r => `<a href="#/license/${encodeURIComponent(r.id)}">${esc(r.name)}</a>`).join(', ')]])}</div>
      <div class="card"><h2>Plätze</h2><div class="bar-row" style="grid-template-columns:1fr 90px"><span class="track"><span class="fill" style="width:${pct.toFixed(0)}%;display:block;${l.seatsUsed > l.seatsTotal ? 'background:var(--bad)' : ''}"></span></span><span class="v">${seatsCell(l)}</span></div>
        <p class="muted">${l.seatsTotal != null ? Math.max(0, l.seatsTotal - l.seatsUsed) + ' frei' : ''}</p></div>
    </div>
    <div class="card" style="margin-bottom:12px"><h2>Zugeordnet zu</h2>${l.assignments.length ? groups.map(([t, label]) => { const g = l.assignments.filter(x => x.type === t); return g.length ? `<div style="margin-bottom:8px"><span class="muted">${label} (${g.length})</span><br>${g.map(x => `<span style="margin-right:14px;display:inline-block">${assign(x)}${x.resolved === false ? ' ' + chip('nicht gefunden', 'warn') : ''}</span>`).join('')}</div>` : ''; }).join('') : '<div class="empty">Noch niemandem zugeordnet.</div>'}</div>
    <div class="card"><h2>Dokumente</h2>${docsTable(l.documents)}<p class="muted">Lizenzschlüssel und private Schlüssel niemals in SharePoint speichern – im Passwortmanager ablegen und hier nur darauf verweisen.</p></div>`;
}

// ---------- reports ----------
function renderReports(q) {
  const tab = q.get('tab') || 'warranty';
  const act = state.assets.filter(active);
  const tabs = { warranty: 'Garantie-Ablauf', replace: 'Ersatz-Prognose', cost: 'Kosten nach Abteilung / Standort', expiry: 'Ablauf-Zeitleiste', multi: 'Geräte pro Benutzer', periph: 'Peripherie pro Benutzer', removed: 'Zu- und Abgänge', quality: 'Datenqualität', user: 'Benutzer-Abfrage' };
  const link = a => `<a href="#/asset/${encodeURIComponent(a.id)}">${esc(a.label)}</a>`;
  const table = (heads, rows) => rows.length ? `<div class="tablewrap"><table class="table-static"><thead><tr>${heads.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nichts anzuzeigen ✓</div>';
  let body = '';
  if (tab === 'warranty') {
    const list = act.filter(a => a.warrantyEnd && a.warrantyDays <= 180).sort((a, b) => a.warrantyDays - b.warrantyDays);
    body = `<p class="muted">Garantie bereits abgelaufen oder endet innerhalb von 180 Tagen.</p>` + table(['Asset', 'Benutzer', 'Modell', 'Garantie bis', 'Tage übrig'], list.map(a => [link(a), esc(a.user), esc(a.model), fmtDate(a.warrantyEnd), a.warrantyDays < 0 ? chip(a.warrantyDays + ' T.', 'bad') : chip(a.warrantyDays + ' T.', 'warn')]));
  } else if (tab === 'replace') {
    const yr = new Date().getFullYear();
    const target = a => a.replaceDate ? new Date(a.replaceDate).getFullYear() : (a.purchaseDate ? new Date(a.purchaseDate).getFullYear() + 4 : null);
    const withY = act.filter(a => target(a) != null && (a.class === 'Endpoint' || a.class === 'Infrastructure')).map(a => ({ a, y: Math.max(target(a), yr) }));
    const years = [...new Set(withY.map(x => x.y))].sort();
    body = `<p class="muted">Grundlage ist das geplante Ersatzdatum, sonst Kaufjahr + 4. Das Budget wird mit dem ursprünglichen Kaufpreis geschätzt. Überfällige Geräte zählen für ${yr}.</p>` +
      table(['Jahr', 'Geräte', 'Geschätztes Budget'], years.map(y => { const g = withY.filter(x => x.y === y); return [y, g.length, fmtMoney(g.reduce((s, x) => s + (Number(x.a.purchasePrice) || 0), 0))]; }));
  } else if (tab === 'cost') {
    const agg = fn => { const m = new Map(); act.forEach(a => { const k = fn(a) || '(none)'; const o = m.get(k) || { n: 0, c: 0 }; o.n += a.quantity || 1; o.c += (Number(a.purchasePrice) || 0) * (a.quantity || 1); m.set(k, o); }); return [...m].sort((x, y) => y[1].c - x[1].c).map(([k, o]) => [esc(k), o.n, fmtMoney(o.c)]); };
    body = `<div class="grid cols"><div><h2>Nach Abteilung</h2>${table(['Abteilung', 'Assets', 'Kaufwert'], agg(a => a.department))}</div><div><h2>Nach Standort</h2>${table(['Standort', 'Assets', 'Kaufwert'], agg(a => a.location))}</div></div>`;
  } else if (tab === 'expiry') {
    const items = [
      ...state.licenses.filter(l => l.exp.key !== 'inactive' && l.expiryDate).map(l => ({ kind: l.itemType, name: l.name, href: '#/license/' + encodeURIComponent(l.id), date: l.expiryDate, who: l.owner, chipHtml: expChip(l) })),
      ...act.filter(a => a.warrantyEnd).map(a => ({ kind: 'Warranty', name: a.label, href: '#/asset/' + encodeURIComponent(a.id), date: a.warrantyEnd, who: a.user, chipHtml: warrantyChip(a) })),
    ].sort((x, y) => x.date.localeCompare(y.date));
    const horizon = new Date(); horizon.setMonth(horizon.getMonth() + 12);
    const shown = items.filter(i => new Date(i.date) <= horizon);
    const groups = new Map(); shown.forEach(i => { const k = new Date(i.date) < new Date(new Date().toDateString()) ? 'Bereits abgelaufen' : i.date.slice(0, 7); groups.set(k, [...(groups.get(k) || []), i]); });
    body = `<p class="muted">Lizenzen, Zertifikate und Geräte-Garantien, die innerhalb von 12 Monaten ablaufen (erneuerte/widerrufene Einträge ausgeblendet).</p>` +
      ([...groups].map(([k, l]) => `<h2 style="margin-top:14px">${esc(k)} <span class="chip">${l.length}</span></h2>` + table(['Eintrag', 'Art', 'Datum', 'Verantwortlich', 'Status'], l.map(i => [`<a href="${esc(i.href)}">${esc(i.name)}</a>`, esc(v(i.kind)), fmtDate(i.date), esc(i.who), i.chipHtml]))).join('') || '<div class="empty">In den nächsten 12 Monaten läuft nichts ab ✓</div>');
  } else if (tab === 'multi') {
    const m = new Map(); act.filter(a => a.user && a.class === 'Endpoint').forEach(a => m.set(a.user, [...(m.get(a.user) || []), a]));
    const rows = [...m].filter(([, l]) => l.length >= 3).sort((a, b) => b[1].length - a[1].length);
    body = `<p class="muted">Personen mit 3 oder mehr Assets.</p>` + table(['Benutzer', 'Anzahl', 'Assets'], rows.map(([u, l]) => [`<a href="${esc(assetsLink({ user: u }))}">${esc(u)}</a>`, l.length, l.map(link).join(', ')]));
  } else if (tab === 'periph') {
    const root = a => { let cur = a, guard = 0; while (cur.parentId && guard++ < 20) { const p = assetById(cur.parentId); if (!p) break; cur = p; } return cur; };
    const m = new Map();
    act.filter(a => a.class === 'Peripheral').forEach(a => { const r = root(a); const u = r.user || r.custodian || '(unassigned)'; m.set(u, [...(m.get(u) || []), a]); });
    body = `<p class="muted">Peripherie wird der Person zugerechnet, die das Gerät hat, dem sie zugeordnet ist (nach Menge gewichtet).</p>` +
      table(['Benutzer / Verantwortlich', 'Teile', 'Peripherie'], [...m].sort((x, y) => qtySum(y[1]) - qtySum(x[1])).map(([u, l]) => [u === '(unassigned)' ? esc(v(u)) : `<a href="${esc(assetsLink({ user: u }))}">${esc(u)}</a>`, qtySum(l), l.map(a => `<a href="#/asset/${encodeURIComponent(a.id)}">${esc(v(a.type))}${a.quantity > 1 ? ' ×' + a.quantity : ''}</a>`).join(', ')]));
  } else if (tab === 'removed') {
    const list = (state.data.history || []).filter(h => h.event === 'removed' || h.event === 'added').sort((a, b) => b.at.localeCompare(a.at));
    body = table(['Wann', 'Ereignis', 'Asset', 'Details'], list.map(h => [esc(new Date(h.at).toLocaleString('de-DE')), chip(v(h.event), h.event === 'removed' ? 'bad' : 'ok'), esc(h.label), esc(h.detail)]));
  } else if (tab === 'quality') {
    const checks = [
      ['Intune-Geräte ohne Eintrag im Asset Register (keine Kauf-/Garantiedaten)', act.filter(a => a.inIntune && !a.purchaseDate)],
      ['Assets ohne Rechnung', act.filter(a => docRelevant(a) && !a.hasInvoice)],
      ['Assets ohne Garantiebeleg', act.filter(a => docRelevant(a) && !a.hasWarrantyDoc)],
      ['Assets ohne Seriennummer', act.filter(a => docRelevant(a) && !a.serial)],
      ['Assets ohne Standort', act.filter(a => !a.location)],
      ['Peripherie in Nutzung, aber keinem Gerät zugeordnet', act.filter(a => a.class === 'Peripheral' && a.status === 'In use' && !a.parentId)],
      ['Fehlerhafte Zuordnungen (nicht gefunden / selbst / Zirkel)', act.filter(a => a.parentIssue)],
      ['Infrastruktur ohne Hostname oder IP', act.filter(a => a.class === 'Infrastructure' && !['UPS', 'Antenna'].includes(a.type) && (!a.hostname || !a.ip))],
      ['Infrastruktur / Ausstattung ohne Verantwortlichen', act.filter(a => (a.class === 'Infrastructure' || a.class === 'Facility') && !a.custodian && !a.user)],
    ];
    const L = state.licenses.filter(l => l.exp.key !== 'inactive');
    const lchecks = [
      ['Lizenzen/Zertifikate ohne Ablaufdatum', L.filter(l => !l.expiryDate)],
      ['Lizenzen/Zertifikate ohne Verantwortlichen', L.filter(l => !l.owner)],
      ['Lizenzen/Zertifikate ohne Zuordnung', L.filter(l => !l.assignments.length)],
      ['Lizenzen/Zertifikate mit mehr Zuordnungen als Plätzen', L.filter(l => l.seatsUsed > l.seatsTotal)],
      ['Lizenzen/Zertifikate mit nicht gefundenen Benutzern/Geräten', L.filter(l => l.assignments.some(x => x.resolved === false))],
    ];
    const lcard = lchecks.map(([t, l]) => `<div class="card" style="margin-bottom:12px"><h2>${esc(t)} <span class="chip ${l.length ? 'warn' : 'ok'}">${l.length}</span></h2>${l.length ? l.map(x => `<span style="margin-right:12px"><a href="#/license/${encodeURIComponent(x.id)}">${esc(x.name)}</a></span>`).join('') : '<span class="muted">Alles in Ordnung ✓</span>'}</div>`).join('');
    const orphans = state.data.orphanDocuments || [];
    body = (state.licenses.length ? lcard : '') + checks.map(([t, l]) => `<div class="card" style="margin-bottom:12px"><h2>${esc(t)} <span class="chip ${l.length ? 'warn' : 'ok'}">${l.length}</span></h2>${l.length ? l.slice(0, 15).map(a => `<span style="margin-right:12px">${link(a)}</span>`).join('') + (l.length > 15 ? `<span class="muted">+ ${l.length - 15} weitere</span>` : '') : '<span class="muted">Alles in Ordnung ✓</span>'}</div>`).join('') +
      `<div class="card"><h2>Dokumente ohne passendes Asset <span class="chip ${orphans.length ? 'warn' : 'ok'}">${orphans.length}</span></h2>${orphans.map(d => `<div><a href="${esc(safeUrl(d.webUrl))}" target="_blank" rel="noopener noreferrer">${esc(d.name)}</a> <span class="muted">${esc(v(d.docType))}</span></div>`).join('') || '<span class="muted">Alle Dokumente sind zugeordnet ✓</span>'}</div>`;
  } else if (tab === 'user') {
    const users = uniq(state.assets.map(a => a.user));
    const sel = q.get('u') || '';
    const list = state.assets.filter(a => a.user === sel);
    const ul = sel ? licensesForUser(sel) : [];
    const kidsOf = list.flatMap(a => a.childIds.map(assetById).filter(Boolean));
    body =`<div class="tools"><input list="users" id="ulookup" placeholder="Name eingeben…" value="${esc(sel)}"><datalist id="users">${users.map(u => `<option value="${esc(u)}">`).join('')}</datalist><button id="ugo" class="primary">Anzeigen</button></div>` +
      (sel ? table(['Asset', 'Typ', 'Modell', 'Seriennr.', 'Status', 'Gekauft am'], list.map(a => [link(a), esc(v(a.type)), esc(a.model), esc(a.serial), statusChip(a.status), fmtDate(a.purchaseDate)])) + (kidsOf.length ? `<h2 style="margin-top:16px">Zugeordnete Teile</h2>` + table(['Objekt', 'Kategorie', 'Menge', 'Zugeordnet zu'], kidsOf.map(k => [link(k), esc(v(k.type)), esc(k.quantity), link(assetById(k.parentId))])) : '') + `<h2 style="margin-top:16px">Lizenzen &amp; Zertifikate</h2>` + table(['Name', 'Typ', 'Ablaufdatum', 'Status'], ul.map(l => [`<a href="#/license/${encodeURIComponent(l.id)}">${esc(l.name)}</a>`, esc(v(l.itemType)), fmtDate(l.expiryDate), expChip(l)])) : '<p class="muted">Wählen Sie eine Person, um alles zu sehen, was ihr zugeordnet ist – praktisch beim Austritt.</p>');
  }
  $app.innerHTML = `<h1>Auswertungen</h1><div class="tabs">${Object.entries(tabs).map(([k, l]) => `<a href="#/reports?tab=${k}"><button class="${k === tab ? 'active' : ''}" tabindex="-1">${esc(l)}</button></a>`).join('')}</div>${body}`;
  const go = document.getElementById('ugo');
  if (go) go.onclick = () => { location.hash = '#/reports?tab=user&u=' + encodeURIComponent(document.getElementById('ulookup').value); };
}

// ---------- boot ----------
window.addEventListener('hashchange', render);
load().then(render).catch(err => {
  document.getElementById('freshness').textContent = 'Keine Daten';
  $app.innerHTML = `<div class="card"><h1>Daten konnten nicht geladen werden</h1><p>${esc(err.message)}</p></div>`;
});
