/* Spitalik Sleep – záloha (ZIP), obnova, CSV a prehľad pre lekára.
   Súbory appky (app.js, views.js, backup.js, record.js, main.js) sa načítajú v tomto poradí a zdieľajú
   jeden rozsah (klasické skripty, nie moduly). Spúšťací kód je až v main.js, keď sú načítané všetky funkcie.
   Content-Security-Policy v index.html nedovoľuje skripty vložené priamo do stránky. */
"use strict";

// ---------- Záloha, CSV, prehľad pre lekára ----------
const daysBetween = (a, b) => Math.round((toD(b) - toD(a)) / 864e5);
const fullDate = s => toD(s).toLocaleDateString(LOC());
const lastBackupText = () => SET.lastBackup ? L("lastBackup", { date: fullDate(SET.lastBackup) }) : L("noBackup");
function backupDue() {
  if (D.nights.length < 3) return false;
  if (SET.lastBackup && daysBetween(SET.lastBackup, today()) < 14) return false;
  if (SET.backupSnooze && daysBetween(SET.backupSnooze, today()) < 7) return false;
  return true;
}
function backupCard() {
  if (!backupDue()) return "";
  return '<div class="card"><div class="eyebrow">' + L("backupEyebrow") + "</div><h3>" + L("backupTitle") + '</h3><p class="small muted">' + lastBackupText() + " " + L("backupWhy") + "</p>" +
    '<div class="row"><button class="btn" data-act="export" type="button" style="flex:1">' + L("btnExport") + '</button><button class="btn ghost" data-act="backupLater" type="button">' + L("later") + "</button></div></div>";
}
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
// V natívnej appke sa <a download> nedá použiť: súbor sa zapíše do súkromnej cache appky
// a otvorí sa systémové Zdieľať (uložiť do Súborov, poslať lekárovi...). Cache sa maže pri štarte.
const EXPORT_DIR = "export";
// Filesystem chce base64; po kúskoch, aby veľký súbor nepretiekol zásobník
function toB64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromB64(b64, type) {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: type || "" });
}
async function saveFile(blob, name) {
  const FS = plugin("Filesystem"), SH = plugin("Share");
  if (!FS || !SH) { download(blob, name); return true; }
  try {
    const data = toB64(new Uint8Array(await blob.arrayBuffer()));
    const f = await FS.writeFile({ path: EXPORT_DIR + "/" + name, data, directory: "CACHE", recursive: true });
    await SH.share({ title: name, files: [f.uri] });
    return true;
  } catch (e) {
    if (!/cancel/i.test(String(e && (e.message || e)))) toast(L("saveFail"));
    return false;
  }
}
function clearExports() {
  const FS = plugin("Filesystem");
  if (FS) FS.rmdir({ path: EXPORT_DIR, directory: "CACHE", recursive: true }).catch(() => { /* priečinok nie je */ });
}

// Tabuľka pre Excel: jeden riadok na ráno. Pri desatinnej čiarke je oddeľovač „;“, pri bodke „,“ (ako Excel v danom jazyku).
function csvText() {
  const wt = Object.fromEntries(D.body.weights.map(w => [w.date, w.kg]));
  const dates = new Set(D.nights.map(n => n.date).concat(Object.keys(D.sounds), Object.keys(D.evenings).map(d => addDays(d, 1)), Object.keys(wt)));
  const ds = decSep(), sep = ds === "," ? ";" : ",";
  const num = v => v == null || v === "" ? "" : String(v).replace(".", ds);
  const cell = v => { v = String(v); return v.includes(sep) || /["\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const rows = [L("csvHead").slice()];
  [...dates].sort().forEach(d => {
    const n = D.nights.find(x => x.date === d) || {}, ev = D.evenings[addDays(d, -1)], s = D.sounds[d];
    const sp = n.bed && n.up ? ciSpan(n) : null;
    rows.push([d, num(n.quality), num(n.duration), n.bed || "", n.off || "", n.wake || "", n.up || "",
      sp && !sp.bad ? num(Math.round(sp.tib / 60 * 100) / 100) : "", num(n.latency), num(n.wakes), num(n.waso), num(n.early), num(n.energy),
      ev ? FACTORS.filter(F => ev.f[F.k]).map(F => F.name).join(", ") || L("nothingSpecial") : "",
      ev && ev.aid ? "1" : "", ev && ev.napMin ? num(ev.napMin) : "",
      s ? num(s.snoreMin) : "", s ? num(s.noise) : "", s ? num(s.talk || 0) : "", wt[d] != null ? num(wt[d]) : ""]);
  });
  return String.fromCharCode(0xfeff) + rows.map(r => r.map(cell).join(sep)).join("\r\n") + "\r\n";
}
function exportCsv() {
  saveFile(new Blob([csvText()], { type: "text/csv;charset=utf-8" }), "spitalik-sleep-" + today() + ".csv")
    .then(ok => { if (ok && !NATIVE) toast(L("csvDone")); });
}

const repDays = () => [14, 30, 90].includes(UI.repDays) ? UI.repDays : 30;
function reportHtml(days) {
  const to = today(), from = addDays(to, -days + 1);
  const nights = D.nights.filter(n => n.date >= from && n.date <= to);
  const sk = Object.keys(D.sounds).filter(k => k >= from && k <= to && !D.sounds[k].partial).sort();
  const evs = Object.keys(D.evenings).filter(d => d >= addDays(from, -1) && d < to && D.evenings[d].saved);
  const avg = (key, f) => nights.length ? f(mean(nights.map(n => n[key]))) : "–";
  const row = (th, td) => "<tr><th>" + th + "</th><td>" + td + "</td></tr>";
  const min = v => L("unitMin", { n: v });
  let h = '<div class="rep"><h1>' + L("repTitle") + "</h1>" +
    "<p>" + L("repPeriod", { from: fullDate(from), to: fullDate(to), days: Ln("pl.days", days) }) + "</p>";
  if (!nights.length && !sk.length) return h + "<p>" + L("repEmpty") + "</p></div>";
  h += "<h2>" + L("repSleep") + "</h2><table><tbody>" +
    row(L("repMornings"), nights.length) +
    row(L("qualityScale"), avg("quality", dec)) +
    row(L("durationLabel"), avg("duration", v => hmShort(v) + " h")) +
    row(L("m.latency"), avg("latency", v => min(Math.round(v)))) +
    row(L("repWakes"), avg("wakes", dec)) +
    row(L("repEnergy"), avg("energy", dec));
  const exact = nights.filter(n => n.v === 2), spans = exact.map(n => ciSpan(n)).filter(sp => sp && !sp.bad), effs = exact.map(nightEff).filter(v => v !== null);
  if (spans.length) h += row(L("repTib"), hmShort(mean(spans.map(sp => sp.tib)) / 60) + " h");
  if (effs.length) h += row(L("repEff"), Math.round(mean(effs)) + " %");
  if (exact.length) h += row(L("repWaso"), min(Math.round(mean(exact.map(n => n.waso || 0))))) +
    row(L("repEarly"), L("repOf", { n: exact.filter(n => n.early > 0).length, of: exact.length }));
  const rr = rhythmRows(from, to);
  if (rr.length >= 3) {
    const st = rhythmStats(rr), pm = v => " (± " + L("unitMin", { n: Math.round(v) }) + ")";
    h += row(L("repBed"), minClock(st.bed) + pm(st.bsd)) + row(L("repUp"), minClock(st.up) + pm(st.usd)) +
      row(L("repRhythm"), L(RHYTHM_PILL[st.level][1]) + (st.shift !== null ? ", " + L("repShift", { h: (st.shift >= 0 ? "+" : "−") + hmShort(Math.abs(st.shift) / 60) }) : ""));
  }
  h += "</tbody></table>";
  h += diaryGrid(to);
  if (sk.length) {
    const sn = sk.map(k => D.sounds[k].snoreMin || 0);
    h += "<h2>" + L("repSnore") + "</h2><table><tbody>" +
      row(L("repSoundNights"), sk.length) +
      row(L("repSnoreAvg"), min(Math.round(mean(sn)))) +
      row(L("repSnore30"), sn.filter(v => v >= 30).length) +
      row(L("repSnoreMax"), min(Math.max(...sn))) +
      row(L("repNoiseAvg"), dec(mean(sk.map(k => D.sounds[k].noise || 0)))) +
      row(L("repTalkNights"), sk.filter(k => D.sounds[k].talk > 0).length) +
      row(L("repTalkEp"), sk.reduce((a, k) => a + (D.sounds[k].talk || 0), 0)) + "</tbody></table>";
  }
  const bi = bodyInfo();
  if (bi) {
    h += "<h2>" + L("bodyTitle") + "</h2><table><tbody>" +
      (bi.age !== null ? row(L("repAge"), Ln("pl.years", bi.age)) : "") +
      (bi.sex ? row(L("sexLabel"), L(SEX_LABEL[bi.sex])) : "") +
      row(L("heightRow"), bi.height + " cm") +
      row(L("repWeight", { date: fullDate(bi.date) }), kg(bi.kg)) +
      // len číslo BMI bez kategórie (nadváha, obezita…): appka lekárovi nič nehodnotí (MDR)
      row("BMI", dec(bi.bmi)) +
      (bi.child ? "" : row(L("repOptimal", { range: bmiRange(bi) }), Math.round(bi.lo) + "–" + Math.round(bi.hi) + " kg"));
    const W = D.body.weights.filter(w => w.date >= from);
    if (W.length >= 2) h += "<tr><th>" + L("repChange") + "</th><td>" + (W[W.length - 1].kg - W[0].kg > 0 ? "+" : "") + kg(W[W.length - 1].kg - W[0].kg) + "</td></tr>";
    h += "</tbody></table>";
  }
  if (evs.length) {
    const counts = FACTORS.map(F => ({ F, n: evs.filter(d => D.evenings[d].f[F.k]).length })).filter(c => c.n);
    h += "<h2>" + L("repEvenings", { evenings: Ln("pl.eveningsN", evs.length) }) + "</h2>" +
      (counts.length ? "<p>" + counts.map(c => c.F.name + ": " + c.n + "×").join(", ") + ".</p>" : "<p>" + L("repNoFactor") + "</p>");
    const aids = evs.filter(d => D.evenings[d].aid).length, naps = evs.map(d => D.evenings[d].napMin).filter(Boolean);
    if (aids) h += "<p>" + L("evAid") + ": " + aids + "×.</p>";
    if (naps.length) h += "<p>" + L("repNapLen", { m: Math.round(mean(naps)) }) + "</p>";
  }
  if (D.closed.length) h += "<h2>" + L("repClosed") + "</h2><ul>" + D.closed.slice(0, 8).map(closedView).map(c => "<li>" + c.name + " (" + c.when + "): " + c.label + ".</li>").join("") + "</ul>";
  const dates = [...new Set(nights.map(n => n.date).concat(sk))].sort();
  h += "<h2>" + L("repByNight") + '</h2><div class="rep-wide"><table><thead><tr>' + L("repCols").map(c => "<th>" + c + "</th>").join("") + "</tr></thead><tbody>" +
    dates.map(d => {
      const n = D.nights.find(x => x.date === d), s = D.sounds[d], ev = D.evenings[addDays(d, -1)];
      const td = v => "<td>" + (v === undefined || v === null ? "" : v) + "</td>";
      return "<tr>" + td(short(d) + (ev && ev.aid ? " 💊" : "")) + (n ? td(n.quality) + td(n.bed && n.up ? esc(n.bed) + "–" + esc(n.up) : "") +
        td(approx(n) + hmShort(n.duration)) + td(approx(n) + min(n.latency)) + td(wakesText(n)) + td(n.wakes && typeof n.waso === "number" ? min(n.waso) : "") +
        td(n.early ? min(n.early) : "") + td(n.energy) : td("").repeat(8)) + td(s ? min(s.snoreMin) : "") + td(s ? s.talk || 0 : "") + td(s ? s.noise : "") + "</tr>";
    }).join("") + "</tbody></table></div>";
  return h + '<p class="rep-note">' + L("repNote") + "</p></div>";
}
// Spánkový denník za posledných 14 rán: riadok = noc, os od 18:00 do 12:00 (čas pred 18:00 sa oreže). Svetlý pás = čas v posteli,
// tmavý = od zaspania po posledné prebudenie. Vpravo dĺžka spánku, 💊 liek na spanie a 💤 šlofík deň pred nocou.
const GRID_DAYS = 14;
function diaryGrid(to) {
  const ds = Array.from({ length: GRID_DAYS }, (_, i) => addDays(to, i - GRID_DAYS + 1));
  const nf = Object.fromEntries(nightsF().map(n => [n.date, n]));
  if (!ds.some(d => nf[d] && nf[d].bed && nf[d].up)) return "";
  const LW = 38, CW = 240, RW = 86, RH = 17, TOP = 16, SPAN = 1080, W = LW + CW + RW, H = TOP + ds.length * RH + 2;
  let s = '<svg class="dgrid" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + L("repGrid") + '">';
  for (let hh = 0; hh <= 18; hh += 3) {
    const x = (LW + hh / 18 * CW).toFixed(1);
    s += '<line class="g-ax" x1="' + x + '" y1="' + (TOP - 3) + '" x2="' + x + '" y2="' + (H - 2) + '"/>' +
      '<text x="' + x + '" y="10" text-anchor="middle">' + (hh + 18) % 24 + "</text>";
  }
  ds.forEach((d, i) => {
    const y = TOP + i * RH, n = nf[d];
    s += '<text x="0" y="' + (y + 12) + '">' + short(d) + "</text>";
    const sp = n && n.bed && n.up ? ciSpan(n) : null;
    if (sp && !sp.bad) {
      let base = (hmMin(n.bed) - 1080 + 1440) % 1440;   // minúty od 18:00; uloženie medzi 12:00 a 18:00 je pred osou
      if (base > SPAN) base -= 1440;
      const px = r => LW + clamp(base + r, 0, SPAN) / SPAN * CW;
      const rect = (cls, a, z, pad) => z > a ? '<rect class="' + cls + '" x="' + px(a).toFixed(1) + '" y="' + (y + pad) + '" width="' + Math.max(1, px(z) - px(a)).toFixed(1) + '" height="' + (RH - 2 * pad - 1) + '" rx="1"/>' : "";
      s += rect("g-bed", 0, sp.tib, 2) + rect("g-sleep", sp.o + (n.latency || 0), sp.w, 4);
    }
    const marks = n ? (n.aid ? " 💊" : "") + (n.f && n.f.nap ? " 💤" : "") : "";
    s += '<text x="' + (LW + CW + 5) + '" y="' + (y + 12) + '">' + (n && typeof n.duration === "number" ? approx(n) + hmShort(n.duration) + " h" : "–") + marks + "</text>";
  });
  return "<h2>" + L("repGrid") + "</h2>" + s + '</svg><p class="rep-note">' + L("repGridLegend") + "</p>";
}
function openReport() {
  const days = repDays();
  let h = sheetTop(L("forDoctor"), "×") + '<div class="scroll">';
  h += '<div class="head"><h2>' + L("btnReport") + '</h2><p class="small muted">' + L("reportIntro") + "</p></div>";
  h += '<div class="seg" role="group" aria-label="' + L("periodAria") + '" style="--n:3">' + [14, 30, 90].map(d => '<button type="button" data-repdays="' + d + '" aria-pressed="' + (d === days) + '">' + Ln("pl.days", d) + "</button>").join("") + "</div>";
  h += '<div class="card">' + reportHtml(days) + "</div>";
  h += '<button class="btn" data-act="printReport" type="button">' + L(NATIVE ? "shareReport" : "printPdf") + "</button>";
  if (NATIVE) h += '<p class="small muted">' + L("reportNativeNote") + "</p>";
  h += '<button class="btn ghost" data-act="exportCsv" type="button">' + L("btnCsv") + "</button></div>";
  showSheet(h);
}
// Samostatná stránka s prehľadom (natívna appka nemá window.print): biely papier, systémové písmo.
function reportDoc() {
  return '<!doctype html><html lang="' + LOC() + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<title>" + esc(L("repTitle")) + "</title><style>" +
    "body{font:15px/1.45 system-ui,sans-serif;color:#000;background:#fff;margin:0 auto;max-width:760px;padding:16px}" +
    "h1{font-size:22px;margin:0 0 6px}h2{font-size:17px;margin:18px 0 6px}p{margin:4px 0}" +
    "table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:4px 6px;border-bottom:1px solid #999;vertical-align:top}" +
    "th{font-weight:500;color:#333}.dgrid{display:block;width:100%;max-width:520px;font:11px system-ui,sans-serif}.dgrid text{fill:#333}.dgrid .g-ax{stroke:#ccc;stroke-width:.5}" +
    ".dgrid .g-bed{fill:#c8cfdf}.dgrid .g-sleep{fill:#2b3a67}.rep-wide{overflow-x:auto}.rep-wide td,.rep-wide th{white-space:nowrap}.rep-note{color:#333;font-size:13px;margin-top:14px}" +
    "@media print{@page{margin:14mm}body{padding:0}}</style></head><body>" + reportHtml(repDays()) + "</body></html>";
}
function printReport() {
  if (NATIVE) { saveFile(new Blob([reportDoc()], { type: "text/html" }), "spitalik-sleep-" + L("fileReport") + "-" + today() + ".html"); return; }
  const el = $("#print");
  if (!el) return;
  el.innerHTML = reportHtml(repDays());
  if (typeof window.print === "function") window.print();
}

// Natívna appka: zálohy sa ukladajú do jedného priečinka a „Obnoviť zo zálohy“ ponúkne zálohy práve
// z neho. Android: verejné Dokumenty/SpitalikSleep (súbor prežije odinštalovanie appky).
// iOS: Súbory → Na mojom iPhone → Spitalik Sleep → SpitalikSleep.
// Appka sa predtým volala Sleep Detective: zálohy zo starého priečinka SleepDetective sa ponúkajú tiež.
const BACKUP_DIR = "SpitalikSleep";
const BACKUP_DIRS = [BACKUP_DIR, "SleepDetective"];
const backupDir = d => BACKUP_DIRS.includes(d) ? d : BACKUP_DIR;
const isIOSApp = () => NATIVE && typeof window.Capacitor.getPlatform === "function" && window.Capacitor.getPlatform() === "ios";
const backupPlace = () => L(isIOSApp() ? "backupPlaceIOS" : "backupPlaceAndroid", { dir: BACKUP_DIR });
async function fsReady(FS) {
  // Android 10 a starší pýtajú povolenie na úložisko; novšie verzie ho na vlastné súbory nepotrebujú
  try { if (FS.requestPermissions) await FS.requestPermissions(); } catch (e) { /* skúsime aj tak */ }
}

// ---------- ZIP bez kompresie ----------
// Záloha je ZIP: sleep-detective.json (záznamy a nastavenia) + nahrávky v priečinku nahravky/<ráno>/.
// Zvuk je už skomprimovaný, preto stačí metóda „store“ a nepotrebujeme knižnicu. Súbor otvorí každý
// program na ZIP a nahrávky sa dajú prehrať aj mimo appky. Staršie zálohy (.json) sa dajú obnoviť ďalej.
const BACKUP_JSON = "sleep-detective.json", AUDIO_DIR = "nahravky", ZIP_MAX = 0xfff00000;
const CRC_T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
// files: [{ name, blob }] → časti ZIP súboru (Uint8Array a Blob), ktoré stačí zapísať za sebou
async function zipParts(files) {
  const enc = new TextEncoder(), now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [], cd = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), size = f.blob.size;
    const crc = crc32(new Uint8Array(await f.blob.arrayBuffer()));
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);   // 0x0800 = názvy v UTF-8
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
    h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, f.blob);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
    c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    cd.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + size;
    if (off > ZIP_MAX) throw new Error("too-big");
  }
  const cdSize = cd.reduce((n, x) => n + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  return parts.concat(cd, [new Uint8Array(e.buffer)]);
}
// ZIP → { názov: { blob } }; číta len hlavičky, dáta zostanú ako výrezy súboru (nič veľké v pamäti)
async function unzip(blob) {
  const tailLen = Math.min(blob.size, 22 + 65535);
  const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
  let e = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error("zip");
  const n = tail.getUint16(e + 10, true), cdSize = tail.getUint32(e + 12, true), cdOff = tail.getUint32(e + 16, true);
  const cdBuf = await blob.slice(cdOff, cdOff + cdSize).arrayBuffer(), cd = new DataView(cdBuf), dec = new TextDecoder();
  const out = {};
  for (let i = 0, p = 0; i < n; i++) {
    if (p + 46 > cdSize || cd.getUint32(p, true) !== 0x02014b50) throw new Error("zip");
    const method = cd.getUint16(p + 10, true), size = cd.getUint32(p + 20, true);
    const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true), lo = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cdBuf, p + 46, nl));
    const lh = new DataView(await blob.slice(lo, lo + 30).arrayBuffer());
    if (method !== 0 || lh.byteLength < 30 || lh.getUint32(0, true) !== 0x04034b50) throw new Error("zip");
    const start = lo + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    out[name] = { blob: blob.slice(start, start + size) };
    p += 46 + nl + xl + cl;
  }
  return out;
}
const mb = bytes => bytes < 1e6 ? Math.max(1, Math.round(bytes / 1e3)) + " kB" : dec0(bytes / 1e6) + " MB";

// Obsah zálohy: JSON so záznamami a všetky nahrávky, ktoré sú v zariadení (ukážky aj celé noci).
async function backupFiles() {
  const files = [], audio = [];
  for (const k of Object.keys(D.sounds).sort()) {
    for (const c of nightFiles(D.sounds[k])) {
      let blob = null;
      try { blob = await IDB.get(c.id); } catch (e) { /* nahrávka chýba */ }
      if (!blob || !blob.size) continue;
      const ext = /mp4/.test(blob.type) ? "m4a" : /ogg/.test(blob.type) ? "ogg" : "webm";
      const file = AUDIO_DIR + "/" + k + "/" + c.id + "." + ext;
      audio.push({ id: c.id, file, type: blob.type, night: k });
      files.push({ name: file, blob });
    }
  }
  const json = JSON.stringify({ app: "sleep-detective", exported: new Date().toISOString(),
    note: L("backupJsonNote", { dir: AUDIO_DIR }), data: D, settings: SET, audio }, null, 2);
  files.unshift({ name: BACKUP_JSON, blob: new Blob([json], { type: "application/json" }) });
  return { files, count: audio.length, bytes: files.reduce((n, f) => n + f.blob.size, 0) };
}
// Zápis veľkého súboru v natívnej appke po 3 MB (násobok 3 → kúsky base64 sa dajú spájať)
async function writeParts(FS, path, parts) {
  const CH = 3 * 1024 * 1024;
  let first = true, pend = [], pendLen = 0;
  const flush = async () => {
    const buf = new Uint8Array(pendLen);
    let o = 0;
    pend.forEach(x => { buf.set(x, o); o += x.length; });
    pend = []; pendLen = 0;
    const data = toB64(buf);
    if (first) { await FS.writeFile({ path, data, directory: "DOCUMENTS", recursive: true }); first = false; }
    else await FS.appendFile({ path, data, directory: "DOCUMENTS" });
  };
  for (const part of parts) {
    const blob = part instanceof Blob ? part : null;
    const size = blob ? blob.size : part.length;
    for (let o = 0; o < size; ) {
      const take = Math.min(CH - pendLen, size - o);
      const bytes = blob ? new Uint8Array(await blob.slice(o, o + take).arrayBuffer()) : part.subarray(o, o + take);
      pend.push(bytes); pendLen += bytes.length; o += take;
      if (pendLen >= CH) await flush();
    }
  }
  if (pendLen || first) await flush();
}

let backupBusy = false;
async function exportData() {
  if (backupBusy) return;
  backupBusy = true;
  try {
    toast(L("preparing"));
    const { files, count, bytes } = await backupFiles();
    const parts = await zipParts(files);
    const name = "spitalik-sleep-" + today() + ".zip";
    const what = count ? " " + L("backupContains", { recs: Ln("pl.recs", count), size: mb(bytes) }) : "";
    const FS = plugin("Filesystem");
    let ok = true;
    if (FS) {
      try {
        await fsReady(FS);
        await writeParts(FS, BACKUP_DIR + "/" + name, parts);
        toast(L("backupSaved", { path: backupPlace() + "/" + name }) + what);
      } catch (e) {
        // priečinok nie je dostupný (napr. zakázané povolenie): ponúkneme aspoň zdieľanie
        ok = await saveFile(new Blob(parts, { type: "application/zip" }), name);
      }
    } else {
      download(new Blob(parts, { type: "application/zip" }), name);
      toast(L("backupDownloaded") + what);
    }
    if (!ok) return;
    SET.lastBackup = today(); SET.backupSnooze = null; saveSet();
    if (!$("#sheet").hidden && $("#sheet").innerHTML.includes('data-act="askReset"')) openSettings(); else if ($("#sheet").hidden) render();
  } catch (e) {
    infoModal(L("backupFailTitle"), L(e && e.message === "too-big" ? "backupTooBig" : "backupErr"));
  } finally {
    backupBusy = false;
  }
}

// Zoznam záloh v priečinku BACKUP_DIR (najnovšie hore). Zálohu z iného miesta otvorí systémový výber súboru.
async function openBackups() {
  const FS = plugin("Filesystem");
  let files = [];
  try { await fsReady(FS); } catch (e) { /* povolenie nedostaneme, skúsime aj tak */ }
  for (const d of BACKUP_DIRS) {
    try {
      const r = await FS.readdir({ path: d, directory: "DOCUMENTS" });
      (r.files || []).map(f => typeof f === "string" ? { name: f } : f)
        .filter(f => f && typeof f.name === "string" && /^[\w.\-]+\.(zip|json)$/i.test(f.name) && f.type !== "directory")
        .forEach(f => files.push(Object.assign({}, f, { dir: d })));
    } catch (e) { /* priečinok neexistuje */ }
  }
  files.sort((a, b) => (b.mtime || 0) - (a.mtime || 0) || (a.name < b.name ? 1 : -1));
  // celá cesta k priečinku (napr. /storage/emulated/0/Documents/SpitalikSleep), aby sa dal nájsť aj v inej appke
  let full = "";
  try {
    const u = await FS.getUri({ path: BACKUP_DIR, directory: "DOCUMENTS" });
    full = decodeURIComponent(String(u && u.uri || "").replace(/^file:\/\//, ""));
  } catch (e) { /* cestu nepoznáme, ukážeme aspoň názov priečinka */ }
  let h = '<div class="sheet-top"><button class="icon-btn" data-act="settings" type="button" aria-label="' + L("back") + '">←</button><span class="eyebrow">' + L("backupEyebrow") + '</span><span style="width:38px"></span></div><div class="scroll">';
  h += '<div class="head"><h2>' + L("btnImport") + '</h2><p class="small muted">' + L("restoreFrom", { dir: esc(backupPlace()) }) + "</p>" +
    (full ? '<p class="small muted">' + L("backupFullPath") + ' <span class="path">' + esc(full) + "</span></p>" : "") + "</div>";
  h += '<div class="card">';
  if (!files.length) h += '<p class="small muted">' + L("noBackups") + "</p>";
  files.forEach(f => {
    const when = f.mtime ? new Date(Number(f.mtime)).toLocaleString(LOC(), { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
    h += '<div class="backup-row"><button class="sound-row" data-act="importNative" data-name="' + esc(f.name) + '" data-dir="' + esc(f.dir) + '" type="button"><span class="muted">' + esc(when) + "</span><span>" + esc(f.name) +
      (f.size ? ' <span class="muted">· ' + mb(f.size) + (/\.json$/i.test(f.name) ? ", " + L("noRecsSuffix") : "") + "</span>" : "") + '</span><span class="t-lamp">→</span></button>' +
      '<button class="icon-btn" data-act="delBackup" data-name="' + esc(f.name) + '" data-dir="' + esc(f.dir) + '" type="button" aria-label="' + esc(L("delBackupAria", { name: f.name })) + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button></div>';
  });
  h += "</div>";
  h += '<button class="btn ghost" data-act="importPick" type="button">' + L("pickOther") + "</button>" +
    '<input id="import-file" type="file" accept=".zip,.json,application/zip,application/json" hidden>' +
    '<p class="small muted">' + L("pickOtherHint") + (isIOSApp() ? "" : " " + L("pickOtherAndroid")) + "</p></div>";
  showSheet(h);
}
// Vymazanie zálohy z priečinka záloh (po potvrdení). Android niekedy nedovolí vymazať súbor, ktorý uložila
// predchádzajúca inštalácia appky – vtedy poradíme appku Súbory.
function delBackup(name, dir) {
  const FS = plugin("Filesystem");
  if (!FS || !/^[\w.\-]+\.(zip|json)$/i.test(name)) return;
  confirmModal({ title: L("delBackupQ"), text: L("delBackupText", { name: esc(name) }), ok: L("delete"), danger: true }, async () => {
    closeModal();
    try {
      await FS.deleteFile({ path: backupDir(dir) + "/" + name, directory: "DOCUMENTS" });
      toast(L("backupDeleted"));
    } catch (e) {
      infoModal(L("delBackupFailTitle"), L("delBackupFailText", { dir: esc(backupPlace()) }));
    }
    openBackups();
  });
}
// Veľký ZIP sa číta cez lokálnu adresu súboru (po častiach); keď to nejde, celý cez readFile (base64).
async function nativeBlob(FS, path) {
  try {
    const { uri } = await FS.getUri({ path, directory: "DOCUMENTS" });
    const r = await fetch(window.Capacitor.convertFileSrc(uri));
    if (r.ok) return await r.blob();
  } catch (e) { /* skúsime readFile */ }
  const r = await FS.readFile({ path, directory: "DOCUMENTS" });
  return typeof r.data === "string" ? fromB64(r.data) : r.data;
}
async function importNative(name, dir) {
  const FS = plugin("Filesystem");
  if (!FS || !/^[\w.\-]+\.(zip|json)$/i.test(name)) return;
  let blob;
  try { blob = await nativeBlob(FS, backupDir(dir) + "/" + name); } catch (e) {
    infoModal(L("openFailTitle"), L("openFailText"));
    return;
  }
  importBlob(blob).catch(importFail);
}

// Obnovenie zo zálohy: nahradí všetky dáta. Nahrávky zo ZIP zálohy sa vrátia do zariadenia; z nahrávok,
// ktoré v zálohe nie sú (staršia záloha .json), ponecháme tie, ktoré tu ešte sú a záloha ich pozná.
// Ostatné sa zmažú ako osirelé.
const importFail = () => infoModal(L("importFailTitle"), L("importFailText"));
function importFile(file) {
  if (!file) return;
  if (rec || startingRec) { toast(L("stopFirst")); return; }
  importBlob(file).catch(importFail);
}
async function importBlob(blob) {
  let head = "";
  try { if (blob.slice) head = await blob.slice(0, 2).text(); } catch (e) { /* nie je Blob */ }
  if (head !== "PK") { importText(await blob.text()); return; }   // staršia záloha .json
  let z;
  try { z = await unzip(blob); } catch (e) { importFail(); return; }
  if (!z[BACKUP_JSON]) { importFail(); return; }
  importText(await z[BACKUP_JSON].blob.text(), z);
}
function importText(txt, zip) {
  if (rec || startingRec) { toast(L("stopFirst")); return; }
  const fail = importFail;
  {
    let b;
    try { b = JSON.parse(txt); } catch (e) { fail(); return; }
    const d = b && b.data;
    if (!b || b.app !== "sleep-detective" || !d || !Array.isArray(d.nights) || (d.sounds && typeof d.sounds !== "object")) { fail(); return; }
    const nd = cleanData(d);   // podvrhnutá záloha: len očakávaný tvar, texty bez HTML
    const aud = zip && Array.isArray(b.audio) ? b.audio.filter(a => a && /^(clip|full)-\d+$/.test(a.id) && typeof a.file === "string" && zip[a.file]) : [];
    const audBytes = aud.reduce((n, a) => n + zip[a.file].blob.size, 0);
    // nahrávky staršie ako doba uchovávania by pruneFiles po obnove hneď zmazal – povieme to vopred
    const keepFull = Number.isInteger(SET.fullKeepDays) ? Math.min(KEEP_CLIP_DAYS, Math.max(1, SET.fullKeepDays)) : KEEP_CLIP_DAYS;
    const expired = aud.filter(a => String(a.night || "") < addDays(today(), /^full-/.test(a.id) ? -keepFull : -KEEP_CLIP_DAYS)).length;
    const when = b.exported ? new Date(b.exported) : null;
    const date = when && !isNaN(when) ? when.toLocaleDateString(LOC()) : L("unknownDate");
    confirmModal({
      title: L("restoreQ"),
      text: L("restoreText", { date, mornings: Ln("pl.mornings", nd.nights.length), evenings: Ln("pl.evenings", Object.keys(nd.evenings || {}).length),
        sounds: nightsN(Object.keys(nd.sounds || {}).length), recs: aud.length ? Ln("pl.recsNom", aud.length) + " (" + mb(audBytes) + ")" : L("noRecs") }) +
        (expired ? " " + Ln("pl.expired", expired) : ""),
      ok: L("restoreOk"), danger: true
    }, () => {
      if (rec || startingRec) { closeModal(); toast(L("stopFirst")); return; }
      stopPlaying();
      if (standby) cancelStandby();
      D = nd;
      D.nights.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
      if (b.settings && typeof b.settings === "object") {
        const keep = { installDismissed: SET.installDismissed, recNotice: SET.recNotice, powerAsked: SET.powerAsked, lastBackup: SET.lastBackup, backupSnooze: SET.backupSnooze };
        try { localStorage.setItem(SET_KEY, JSON.stringify(b.settings)); } catch (e) { /* nič */ }
        load();   // rovnaká kontrola a prevod starších nastavení ako pri spustení
        D = nd;
        Object.assign(SET, keep, { recNotice: keep.recNotice || SET.recNotice });
        saveSet(); applyTheme();
      }
      refreshFactors();   // load() v bloku nastavení pracoval so starými dátami
      save();
      // nahrávky zo zálohy vrátime do zariadenia (po jednej, aby sa veľké noci nenačítali naraz),
      // potom odkazy na nahrávky, ktoré v tomto zariadení nie sú, odstránime
      const ids = [];
      Object.keys(D.sounds).forEach(k => nightFiles(D.sounds[k]).forEach(c => ids.push(c.id)));
      restoring = true;
      (async () => {
        let put = 0;
        for (const a of aud) {
          try { await IDB.put(a.id, new Blob([zip[a.file].blob], { type: a.type || "audio/webm" })); put++; } catch (e) { /* ďalšia */ }
        }
        return put;
      })().then(put => {
        restoring = false;
        if (aud.length) toast(put === aud.length ? L("restoredRecs", { n: put }) : L("restoredPartial", { n: put, total: aud.length }));
        return IDB.has(ids).catch(() => null);
      }).then(have => {
        if (have) {
          const ok = new Set(have);
          Object.keys(D.sounds).forEach(k => {
            const s = D.sounds[k];
            if (s.clips) s.clips = s.clips.filter(c => ok.has(c.id));
            if (s.segs) s.segs = s.segs.filter(c => ok.has(c.id));
          });
          save();
        }
        tidySounds();
      });
      UI.tab = "today"; UI.msg = null;
      closeModal(); closeSheet();
      toast(L(aud.length ? "restoringRecs" : "restored"));
    });
  }
}
