/* Spitalik Sleep – jadro appky: jazyk, číselníky, stav a ukladanie, analýza faktorov, grafy, experimenty.
   Súbory appky (app.js, views.js, backup.js, record.js, main.js) sa načítajú v tomto poradí a zdieľajú
   jeden rozsah (klasické skripty, nie moduly). Spúšťací kód je až v main.js, keď sú načítané všetky funkcie.
   Content-Security-Policy v index.html nedovoľuje skripty vložené priamo do stránky. */
"use strict";

// ---------- Jazyk ----------
// Všetky texty sú v slovníkoch i18n/<kód>.js (zdroj i18n/sk.js, kľúče rovnaké vo všetkých jazykoch).
// L(kľúč, premenné) = text; Ln(kľúč, počet, premenné) = text v správnom tvare množného čísla.
const I18 = SDI18N;
const L = (k, v) => I18.t(k, v);
const Ln = (k, n, v) => I18.t(k, Object.assign({ n }, v));
const LOC = () => I18.htmlLang();   // jazyk pre formát dátumu a čísel
const decSep = () => { const d = I18.dict(I18.lang()); return (d && d._dec) || ","; };
// názov faktora uprostred vety malým písmenom (v nemčine sa podstatné mená píšu veľkým)
const lc = s => I18.lang() === "de" ? s : s.toLowerCase();

// ---------- Číselníky ----------
// Názvy faktorov sú v slovníku: fac.<k> (názov), fac.<k>.exp (experiment), fac.<k>.short (do vety).
const BASE_FACTORS = [
  { k: "coffee", icon: "☕" }, { k: "phone", icon: "📱" }, { k: "alcohol", icon: "🍷" }, { k: "lateMeal", icon: "🍝" },
  { k: "stress", icon: "😣" }, { k: "sportEve", icon: "🏃" }, { k: "nap", icon: "💤" }, { k: "warmRoom", icon: "🌡️" },
  // dobré návyky (good): experiment znie „každý deň s tým“, v spise sú medzi spojencami
  { k: "outdoor", icon: "🚶", good: true }, { k: "morningLight", icon: "☀️", good: true },
  { k: "calmEve", icon: "📖", good: true }, { k: "warmShower", icon: "🛁", good: true }
];
// Staršie verzie ukladali teplotu v spálni z posuvníka (predvolene 20 °C), ktorá sa nikde nevyhodnocovala.
// Nahradil ju faktor „Teplá spálňa“: pri 22 °C a viac bol posuvník zjavne posunutý na teplo, nižšie hodnoty sa zahodia.
const WARM_FROM = 22;
// Dĺžka šlofíka pri večernom zázname (minúty): do 30 min, 30–60 min, viac ako hodina.
const NAP_VALS = [20, 45, 90];
// Vlastné faktory si používateľ pridá v nastaveniach (D.custom). Zoznam FACTORS sa skladá znova po každej zmene.
const MAX_CUSTOM = 8;
const CUSTOM_ICONS = ["🔹", "🌡️", "🖥️", "🍫", "🍺", "🚬", "💊", "🧘", "🌙", "🩸", "🧳", "🐶"];
const cleanName = v => String(v == null ? "" : v).replace(/[<>&"'`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 30);
let FACTORS = BASE_FACTORS, FMAP = {};
// Dáta z úložiska alebo zo zálohy – súbor so zálohou môže byť podvrhnutý. Ponecháme len očakávaný tvar
// a z textov a kľúčov odstránime znaky, ktorými by sa dal do stránky vložiť HTML kód. Pri obnove zo zálohy
// a pri spustení tak cudzí kód neprejde, ani keby sa niekde zabudlo na esc().
const UNSAFE = /[<>&"'`\\]/g, UNSAFE1 = /[<>&"'`\\]/;
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const okDate = v => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v);
const STOP_CAUSE_CODES = ["webview", "appUpdate", "sysUpdate", "system", "memory", "crash", "user", "permission"];
const okHm = v => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function cleanDeep(v, depth) {
  if (typeof v === "string") return v.replace(UNSAFE, "");
  if (typeof v === "number") return isFinite(v) ? v : null;
  if (typeof v === "boolean" || v === null) return v;
  if (depth > 8 || typeof v !== "object") return null;
  if (Array.isArray(v)) return v.map(x => cleanDeep(x, depth + 1));
  const o = {};
  Object.keys(v).forEach(k => { if (!UNSAFE1.test(k) && k !== "__proto__") o[k] = cleanDeep(v[k], depth + 1); });
  return o;
}
// Súhrn pohybu noci (sound.js motionSummary): len čísla v rozumnom rozsahu, inak ho zahodíme.
function cleanMotion(m) {
  if (!isObj(m)) return null;
  const int = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  if (!int(m.n, 2000) || !int(m.ups, 2000) || !Array.isArray(m.act) || m.act.length > 300 || !m.act.every(v => int(v, 10))) return null;
  const o = { n: m.n, act: m.act.slice(), ups: m.ups, still: m.still === true };
  if (!o.still && Number.isFinite(m.onset) && Number.isFinite(m.final) && m.final > m.onset &&
    int(m.latencyMin, 1440) && int(m.wakes, 200) && int(m.wakeMin, 1440) && int(m.sleepMin, 1440)) {
    Object.assign(o, { onset: m.onset, final: m.final, latencyMin: m.latencyMin, wakes: m.wakes, wakeMin: m.wakeMin, sleepMin: m.sleepMin });
  }
  return o;
}
function cleanData(d) {
  const x = Object.assign(emptyData(), cleanDeep(isObj(d) ? d : {}, 0));
  x.nights = (Array.isArray(x.nights) ? x.nights : []).filter(n => isObj(n) && okDate(n.date));
  // čas uloženia a vstávania z ranného záznamu: len „HH:MM“, inak ho zahodíme
  x.nights.forEach(n => ["bed", "off", "wake", "up"].forEach(k => { if (k in n && !okHm(n[k])) delete n[k]; }));
  // spánkový denník: bdenie v noci a skoré prebudenie v celých minútach, značka v: 2 (presné údaje); inak preč
  x.nights.forEach(n => {
    ["waso", "early"].forEach(k => { if (k in n && !(Number.isInteger(n[k]) && n[k] >= 0 && n[k] <= 720)) delete n[k]; });
    if ("v" in n && n.v !== 2) delete n.v;
  });
  ["evenings", "verdicts", "sounds"].forEach(k => { if (!isObj(x[k])) x[k] = {}; });
  Object.keys(x.evenings).forEach(k => {
    const e = x.evenings[k];
    if (!okDate(k) || !isObj(e)) { delete x.evenings[k]; return; }
    if (!isObj(e.f)) e.f = {};
    if ("aid" in e && e.aid !== true) delete e.aid;   // liek alebo prípravok na spanie
    if ("napMin" in e && !NAP_VALS.includes(e.napMin)) delete e.napMin;
    if ("temp" in e) {
      if (typeof e.temp === "number" && e.temp >= WARM_FROM) e.f.warmRoom = true;
      delete e.temp;
    }
  });
  Object.keys(x.sounds).forEach(k => { if (!okDate(k) || !isObj(x.sounds[k])) delete x.sounds[k]; });
  // príčina prerušenia záznamu: len známy kód a čas; súhrn pohybu len v očakávanom tvare
  Object.values(x.sounds).forEach(s => {
    if ("motion" in s) { const m = cleanMotion(s.motion); if (m) s.motion = m; else delete s.motion; }
    if ("cause" in s && !STOP_CAUSE_CODES.includes(s.cause)) { delete s.cause; delete s.causeAt; }
    if ("causeAt" in s && !(typeof s.causeAt === "number" && isFinite(s.causeAt))) delete s.causeAt;
    // rozprávanie zo spánku: počty len ako nezáporné čísla, druh ukážky len zo známych hodnôt
    const okCount = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
    if ("talk" in s && !okCount(s.talk, 10000)) delete s.talk;
    if ("talkSec" in s && !okCount(s.talkSec, 86400)) delete s.talkSec;
    if (Array.isArray(s.timeline)) s.timeline.forEach(b => { if (isObj(b) && "talk" in b && !okCount(b.talk, 300)) delete b.talk; });
    if (Array.isArray(s.clips)) s.clips.forEach(c => { if (isObj(c) && !SOUND_KINDS.includes(c.kind)) c.kind = "noise"; });
  });
  Object.keys(x.verdicts).forEach(k => { if (!isObj(x.verdicts[k])) delete x.verdicts[k]; });
  x.closed = (Array.isArray(x.closed) ? x.closed : []).filter(isObj).map(c => {
    if (!okDate(c.from) || !okDate(c.to)) { delete c.from; delete c.to; }
    return c;
  });
  if (!isObj(x.exp) || typeof x.exp.k !== "string" || !okDate(x.exp.start) || !Number.isInteger(x.exp.length)) x.exp = null;
  // smer experimentu: "do" = každý deň s faktorom (dobrý návyk), inak (chýba) = bez faktora
  const okDir = o => { if (isObj(o) && o.dir !== "do") delete o.dir; };
  okDir(x.exp); Object.values(x.verdicts).forEach(okDir); x.closed.forEach(okDir);
  if (!Array.isArray(x.custom)) x.custom = [];
  return x;
}
function refreshFactors() {
  const custom = Array.isArray(D.custom) ? D.custom.filter(c => c && /^c[a-z0-9]{1,20}$/.test(c.k) && cleanName(c.name)) : [];
  D.custom = custom.map(c => ({ k: c.k, name: cleanName(c.name), icon: CUSTOM_ICONS.includes(c.icon) ? c.icon : CUSTOM_ICONS[0] }));
  FACTORS = BASE_FACTORS.map(f => ({ k: f.k, icon: f.icon, good: !!f.good, name: L("fac." + f.k), exp: L("fac." + f.k + ".exp"), expShort: L("fac." + f.k + ".short") }))
    .concat(D.custom.map(c => ({ k: c.k, name: c.name, icon: c.icon, custom: true,
      exp: L("customExp", { name: c.name }), expShort: L("customExpShort", { name: lc(c.name) }) })));
  FMAP = Object.fromEntries(FACTORS.map(f => [f.k, f]));
  if (D.exp && !Object.prototype.hasOwnProperty.call(FMAP, D.exp.k)) D.exp = null;   // experiment s neznámym faktorom
  D.body = cleanBody(D.body);   // aj telesné údaje z úložiska či zálohy skontrolujeme
}
const METRICS = [
  { k: "latency", get label() { return L("m.latency"); }, better: "low",  thr: 10,   fmt: v => L("unitMin", { n: Math.round(v) }) },
  { k: "wakes",   get label() { return L("m.wakes"); },   better: "low",  thr: 0.5,  fmt: v => dec(v) + "×" },
  { k: "quality", get label() { return L("m.quality"); }, better: "high", thr: 0.45, fmt: v => dec(v) + " / 5" }
];
const STATUS = {};
[["confirmed", "t-bad"], ["prime", "t-bad"], ["suspect", "t-mid"], ["clear", "t-good"], ["acquitted", "t-good"], ["maybe", "t-mid"], ["few", "t-few"],
  ["ally", "t-good"], ["helps", "t-good"], ["noHelp", "t-few"], ["neutral", "t-few"]]
  .forEach(([k, cls]) => { STATUS[k] = { cls, get label() { return L("st." + k); } }; });
const MIN_NIGHTS = 7;     // od koľkých nocí so záznamom večera aj rána sa ukáže spis
const GOOD_NIGHTS = 14;   // od koľkých nocí sú výsledky spoľahlivejšie

// ---------- Pomocné funkcie ----------
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dec = v => (Math.round(v * 10) / 10).toFixed(1).replace(".", decSep());
const dec0 = v => dec(v).replace(/[.,]0$/, "");   // bez ",0" na konci
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
const variance = a => { if (a.length < 2) return 0; const m = mean(a); return a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1); };
// Približná neistota rozdielu dvoch priemerov (2 smerodajné chyby ≈ 95 % interval).
const diffErr = (a, b) => 2 * Math.sqrt(variance(a) / Math.max(1, a.length) + variance(b) / Math.max(1, b.length));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const toD = s => new Date(s + "T12:00:00");
const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const today = () => iso(new Date());
const addDays = (s, n) => { const d = toD(s); d.setDate(d.getDate() + n); return iso(d); };
// dátumy vo formáte zvoleného jazyka (Intl)
const dtfCache = {};
const dtf = (id, o) => { const k = LOC() + "|" + id; return dtfCache[k] || (dtfCache[k] = new Intl.DateTimeFormat(LOC(), o)); };
const short = s => dtf("s", { day: "numeric", month: "numeric" }).format(toD(s));
const longRaw = s => dtf("l", { weekday: "long", day: "numeric", month: "long" }).format(toD(s));
const long = s => { const w = longRaw(s); return w.charAt(0).toUpperCase() + w.slice(1); };
const hmShort = h => { const m = Math.round(h * 60); return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0"); };
const clock = ms => { const d = new Date(ms); return d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0"); };
const SOUND_KINDS = ["snore", "noise", "talk"];   // druhy zvuku v ukážkach
const nightsN = n => Ln("pl.nights", n);   // „3 noci“

// ---------- Natívna appka (Capacitor: Android, iOS) ----------
// V prehliadači window.Capacitor nie je a appka beží ako PWA. V natívnej appke sa súbory namiesto
// sťahovania zdieľajú (Filesystem + Share), obrazovku drží zapnutú KeepAwake a tlačidlo Späť rieši App.
const NATIVE = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
const plugin = name => NATIVE && window.Capacitor && window.Capacitor.Plugins ? window.Capacitor.Plugins[name] || null : null;
// Záznam na pozadí (Android): natívna služba na popredí so stálym upozornením v lište. Kým beží,
// obrazovka môže zhasnúť a appka môže byť na pozadí – ako diktafón. Na iOS a v prehliadači nie je.
const bgPlugin = () => plugin("BackgroundRecording");

// ---------- Stav ----------
// D = dáta, ktoré zadal používateľ. SET = nastavenia. UI = stav obrazovky (neukladá sa).
const DATA_KEY = "sleepDetective.data.v2";
const SET_KEY = "sleepDetective.settings.v1";
const LEGACY_KEY = "sleepDetective.state.v1";   // staré ukážkové dáta z prototypu
const emptyData = () => ({
  nights: [],      // ranné check-iny: { date, quality, duration, latency, wakes, energy, bed?, off?, wake?, up?, waso?, early?, v? }
                   // (časy „HH:MM“; waso/early v minútach; v: 2 = presný spánkový denník, staršie bez v mali rozpätia)
  evenings: {},    // večerné záznamy podľa dátumu: { f: {faktor: true}, saved, aid?: true (liek na spanie), napMin? (dĺžka šlofíka) }
  exp: null,       // bežiaci experiment: { k, start, length }
  verdicts: {},    // výsledky experimentov podľa faktora
  closed: [],      // uzavreté experimenty
  sounds: {},      // nočné záznamy zvuku podľa dátumu rána (súhrn; ukážky sú v IndexedDB)
  custom: [],      // vlastné faktory: { k, name, icon }
  body: { height: null, weights: [], birthYear: null, sex: null }   // nepovinné: výška (cm), história hmotnosti [{ date, kg }], rok narodenia, pohlavie "f"/"m"
});
let D = emptyData();
let SET = { theme: "dark", lang: I18.detect(), name: "", expLength: 7, installDismissed: false, soundSensitivity: "medium",
  clipSnoreN: 4, clipSnoreSec: 10, clipNoiseN: 8, clipNoiseSec: 10, clipTalkN: 4, clipTalkSec: 20, clipKbps: 32,
  soundAudio: true, soundFull: false, fullKeepDays: 14,
  autoOn: false, autoFrom: "22:30", autoTo: "07:00",
  recNotice: false,       // používateľ videl upozornenie o ľuďoch v izbe pred prvým nahrávaním
  powerAsked: false,      // Android: pred prvým záznamom sme ponúkli nastavenie batérie (beh na pozadí)
  lastBackup: null, backupSnooze: null,
  fontSize: "normal",   // veľkosť písma: normal / large / xlarge
  remindOn: false, remindMorning: "08:00", remindEvening: "21:30" };   // pripomienky (len natívna appka)   // dátum poslednej stiahnutej zálohy a odloženia pripomienky   // automatické spustenie a ukončenie nočného záznamu   // fullKeepDays: koľko dní uchovávať nahrávky celej noci (1–14)   // soundAudio: ukladať nahrávky vôbec; soundFull: aj celú noc, nielen ukážky   // ukážky: počet za noc a dĺžka v s pre každý druh zvuku
const UI = { tab: "today", logMode: new Date().getHours() >= 15 ? "evening" : "morning", msg: null, evDate: null };   // evDate: doplňovaný včerajší večer

function save() {
  try { localStorage.setItem(DATA_KEY, JSON.stringify(D)); } catch (e) { /* bez úložiska appka beží len do zatvorenia */ }
}
function saveSet() {
  try { localStorage.setItem(SET_KEY, JSON.stringify(SET)); } catch (e) { /* nastavenie sa len nezapamätá */ }
}
function load() {
  try { localStorage.removeItem(LEGACY_KEY); } catch (e) { /* nič */ }
  try {
    const d = JSON.parse(localStorage.getItem(DATA_KEY));
    if (d && Array.isArray(d.nights)) D = cleanData(d);
  } catch (e) { /* poškodené dáta ignorujeme */ }
  D.nights.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  refreshFactors();
  try {
    const s = JSON.parse(localStorage.getItem(SET_KEY));
    if (s) {
      // staršie nastavenie „ukladať ukážky: nie“ = žiadne ukážky
      if (s.soundClips === false && s.clipSnoreN === undefined) { s.clipSnoreN = 0; s.clipNoiseN = 0; }
      delete s.soundClips;
      // aj nastavenia môžu pochádzať zo zálohy: texty bez znakov HTML (meno sa pri zobrazení ošetruje esc())
      const c = cleanDeep(isObj(s) ? s : {}, 0);
      if (typeof s.name === "string") c.name = s.name.slice(0, 30);
      SET = Object.assign(SET, c);
    }
  } catch (e) { /* predvolené nastavenia */ }
  if (!I18.has(SET.lang)) SET.lang = I18.detect();
  I18.setLang(SET.lang);
  refreshFactors();   // názvy faktorov v zvolenom jazyku
}
// Jazyk: statická časť stránky (data-i18n), atribút lang a popis.
function applyLang() {
  I18.setLang(SET.lang);
  document.documentElement.setAttribute("lang", LOC());
  document.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = L(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-aria]").forEach(el => { el.setAttribute("aria-label", L(el.dataset.i18nAria)); el.setAttribute("title", L(el.dataset.i18nAria)); });
  const md = document.querySelector('meta[name="description"]');
  if (md) md.setAttribute("content", L("metaDesc"));
}

// ---------- Vzhľad ----------
const lightQuery = matchMedia("(prefers-color-scheme: light)");
const FONT_SIZES = ["normal", "large", "xlarge"];
function applyFont() {
  if (!FONT_SIZES.includes(SET.fontSize)) SET.fontSize = "normal";
  document.documentElement.setAttribute("data-font", SET.fontSize);
}
function applyTheme() {
  applyFont();   // spolu so vzhľadom: pri spustení, po obnove zálohy aj po zmene v druhej kópii appky
  document.documentElement.setAttribute("data-theme", SET.theme);
  const light = SET.theme === "light" || (SET.theme === "system" && lightQuery.matches);
  $("#theme-color").setAttribute("content", light ? "#f3f5fa" : "#141a2d");
}
lightQuery.addEventListener("change", applyTheme);

// ---------- Dáta pre analýzu ----------
// Ranný záznam z dňa D patrí k večeru dňa D-1. Faktory sa berú z večerného záznamu.
function nightsF() {
  return D.nights.map(n => {
    const ev = D.evenings[addDays(n.date, -1)];
    return Object.assign({}, n, { f: ev ? ev.f : null, aid: !!(ev && ev.aid), napMin: ev && ev.napMin || null });
  });
}
const analyzable = () => nightsF().filter(n => n.f);

// Spojenec potrebuje o niečo väčší rozdiel ako podozrivý: pri mnohých faktoroch niektorý vyjde „dobre“ aj náhodou.
const ALLY_MIN = 1.4;
const HARMFUL = ["confirmed", "prime", "suspect"];
// Každý faktor porovnáme v oboch smeroch: kazí spánok (harm > 0), alebo mu pomáha (gain = -harm > 0).
// r.best je metrika v silnejšom smere, r.score jeho sila (v násobkoch prahu metriky).
function analyze(list) {
  return FACTORS.map(F => {
    const w = list.filter(n => n.f[F.k]), wo = list.filter(n => !n.f[F.k]);
    const r = { F, nWith: w.length, nWithout: wo.length, m: {} };
    let worst = null, help = null;
    for (const M of METRICS) {
      const av = w.map(n => n[M.k]), bv = wo.map(n => n[M.k]);
      const a = mean(av), b = mean(bv);
      const harm = (M.better === "low" ? a - b : b - a) / M.thr;
      r.m[M.k] = { a, b, harm, err: diffErr(av, bv) };
      const x = { M, a, b, harm, err: r.m[M.k].err };
      if (!worst || harm > worst.harm) worst = x;
      if (!help || -harm > -help.harm) help = x;
    }
    const helpSide = -help.harm > worst.harm;
    r.best = helpSide ? help : worst;
    r.score = Math.max(0, helpSide ? -help.harm : worst.harm);
    const v = D.verdicts[F.k];
    if (v) r.status = v.dir === "do" ? (v.confirmed ? "helps" : "noHelp") : (v.confirmed ? "confirmed" : "acquitted");
    else if (w.length < 3 || wo.length < 3) r.status = "few";
    else if (!helpSide && worst.harm >= 2.2) r.status = "prime";
    else if (!helpSide && worst.harm >= 1.1) r.status = "suspect";
    else if (helpSide && -help.harm >= ALLY_MIN) r.status = "ally";
    else r.status = F.good ? "neutral" : "clear";
    // rozdiel menší ako jeho neistota môže byť náhoda (rozptyl nocí je veľký, nocí málo)
    if ((r.status === "prime" || r.status === "suspect" || r.status === "ally") && Math.abs(r.best.a - r.best.b) <= r.best.err) r.status = "maybe";
    // v spise: spojenci (aj dobré návyky bez jasného účinku) zvlášť od podozrivých
    r.ally = r.status === "ally" || r.status === "helps" || (F.good && !HARMFUL.includes(r.status));
    r.with = companions(F, list);
    const order = { confirmed: 5, helps: 5, prime: 4, ally: 4, suspect: 3, maybe: 2, clear: 1, neutral: 1, acquitted: 0, noHelp: 0, few: -1 };
    r.rank = order[r.status] * 10 + r.score;
    return r;
  }).sort((x, y) => y.rank - x.rank);
}
// Smer experimentu: dobrý návyk alebo zistený spojenec = každý deň s ním, inak bez neho.
// Tlačidlá faktorov vo večernom zázname a v check-ine: čo mohlo uškodiť, čo si urobil pre spánok, vlastné.
function factorChips(attr, sel) {
  const chip = F => '<button type="button" class="chip" ' + attr + '="' + F.k + '" aria-pressed="' + !!sel[F.k] + '"><span aria-hidden="true">' + F.icon + "</span>" + F.name + "</button>";
  return [["evHarm", F => !F.good && !F.custom], ["evHelp", F => F.good], ["evOwn", F => F.custom]]
    .map(([lab, fn]) => { const fs = FACTORS.filter(fn); return fs.length ? '<div class="eyebrow chip-group">' + L(lab) + '</div><div class="chips">' + fs.map(chip).join("") + "</div>" : ""; })
    .join("");
}
const expDir = (F, r) => F.good || (r && (r.status === "ally" || r.status === "helps")) ? "do" : "avoid";
const expText = (F, dir) => dir === "do" && !F.good ? L("expDo", { name: F.name }) : F.exp;
const expShortText = (F, dir) => dir === "do" && !F.good ? L("expDoShort", { name: lc(F.name) }) : F.expShort;

// Faktory, ktoré prišli väčšinou spolu s F: ich vplyv sa z porovnania nedá oddeliť.
function companions(F, list) {
  const w = list.filter(n => n.f[F.k]);
  if (w.length < 3) return [];
  return FACTORS.filter(G => G.k !== F.k).map(G => {
    const both = w.filter(n => n.f[G.k]).length, g = list.filter(n => n.f[G.k]).length;
    return { G, both, nF: w.length, nG: g };
  }).filter(c => c.both >= 2 && c.both / c.nF >= 0.6 && c.both / c.nG >= 0.5);
}

function sentence(r) {
  const v = verdictText(r.F.k);
  if (v) return v.text;
  if (r.status === "few") {
    if (r.nWith < 3) return L("sFewWith", { nights: nightsN(r.nWith) });
    return L("sFewWithout", { nights: nightsN(r.nWithout) });
  }
  if (r.status === "clear") return L("sClear");
  if (r.status === "maybe") {
    const { M, a, b } = r.best;
    return L("sMaybe", { metric: M.label, a: M.fmt(a), b: M.fmt(b) });
  }
  const { M, a, b } = r.best;
  if (M.k === "latency") return L(a < b ? "sLatencyFaster" : "sLatency", { d: Math.round(Math.abs(a - b)), a: Math.round(a), b: Math.round(b) });
  if (M.k === "wakes") return L("sWakes", { a: dec(a), b: dec(b) });
  return L("sQuality", { a: dec(a), b: dec(b) });
}

// Faktory, ktoré prichádzajú spolu s r.F: porovnanie ich nevie oddeliť, rozhodne experiment.
const withNote = r => r.with && r.with.length && r.status !== "few" ? " " + L("oftenWith", { list: r.with.map(c => c.G.icon + " " + lc(c.G.name)).join(", ") }) : "";
// Istota súvislosti: koľko nocí je v menšej skupine a o koľko je rozdiel väčší ako jeho neistota.
// Rozsudok z experimentu má vlastný text, „málo dôkazov“ a „bez vplyvu“ istotu neukazujú.
function confLevel(r) {
  if (!["prime", "suspect", "ally", "maybe"].includes(r.status) || !r.best) return null;
  const n = Math.min(r.nWith, r.nWithout), d = Math.abs(r.best.a - r.best.b);
  const ratio = r.best.err > 0 ? d / r.best.err : (d > 0 ? 9 : 0);
  if (r.status !== "maybe" && n >= 7 && ratio >= 2) return "high";
  if (r.status !== "maybe" && n >= 4 && ratio >= 1.3) return "mid";
  return "low";
}
const confLine = r => { const c = confLevel(r); return c ? '<span class="conf small conf-' + c + '">' + L("conf." + c) + "</span>" : ""; };
// Ranné záznamy chýbajúce za posledných 7 dní (bez dneška): dajú sa doplniť cez výber dňa.
const BACKFILL_DAYS = 7;
function missingDays() {
  const t = today(), have = new Set(D.nights.map(n => n.date)), out = [];
  for (let i = 1; i <= BACKFILL_DAYS; i++) { const d = addDays(t, -i); if (!have.has(d)) out.push(d); }
  return out;
}
// Upozornenie na starý posledný záznam (3+ dni) s odkazom na doplnenie chýbajúcich rán.
function staleNote(date) {
  const days = Math.round((toD(today()) - toD(date)) / 864e5);
  if (days < 3) return "";
  return '<p class="small t-lamp">' + L("staleNote", { n: days }) + "</p>" +
    (missingDays().length ? '<button class="link" data-act="pickDay" type="button">' + L("fillGaps") + "</button>" : "");
}

// ---------- Graf ----------
function nightChart(F, M, list, opts) {
  opts = opts || {};
  const nights = list.slice(-30);
  const W = 340, H = 132, pl = 30, pr = 4, pt = 10, pb = 22;
  const vals = nights.map(n => n[M.k]);
  const max = M.k === "quality" ? 5 : M.k === "wakes" ? Math.max(3, Math.ceil(Math.max(...vals))) : Math.max(10, Math.ceil(Math.max(...vals) / 10) * 10);
  const bw = (W - pl - pr) / Math.max(nights.length, 7), ih = H - pt - pb;
  const y = v => pt + ih - (v / max) * ih;
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + L("chartAria", { metric: M.label }) + '">';
  [0, max / 2, max].forEach(t => {
    s += '<line class="grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(t) + '" y2="' + y(t) + '"/>';
    s += '<text x="' + (pl - 5) + '" y="' + (y(t) + 3) + '" text-anchor="end">' + (M.k === "latency" ? Math.round(t) : dec0(t)) + "</text>";
  });
  nights.forEach((n, i) => {
    const v = n[M.k], h = Math.max(1.5, (v / max) * ih);
    const x = pl + i * bw + 1.2, w = Math.max(2, bw - 2.4);
    s += '<rect class="' + (n.f[F.k] ? "b-on" : "b-off") + '" x="' + x.toFixed(1) + '" y="' + (pt + ih - h).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.5"><title>' + short(n.date) + ": " + M.fmt(v) + (n.f[F.k] ? " · " + F.name : "") + "</title></rect>";
    if (opts.expMark && D.exp && D.exp.k === F.k && n.date >= D.exp.start) {
      s += '<rect class="b-exp" x="' + x.toFixed(1) + '" y="' + (pt + ih + 3) + '" width="' + w.toFixed(1) + '" height="3" rx="1"/>';
    }
  });
  s += '<text x="' + pl + '" y="' + (H - 4) + '">' + short(nights[0].date) + "</text>";
  if (nights.length > 1) s += '<text x="' + (pl + nights.length * bw) + '" y="' + (H - 4) + '" text-anchor="end">' + short(nights[nights.length - 1].date) + "</text>";
  return '<div class="chart">' + s + "</svg></div>";
}

// ---------- Experiment ----------
function expNights() {
  if (!D.exp) return [];
  return nightsF().filter(n => n.date >= D.exp.start).slice(0, D.exp.length);
}
// Pravidlo: pri „bez“ je porušené, keď faktor bol; pri „každý deň“, keď nebol (aj keď večer chýba).
const brokeRule = (n, k, dir) => dir === "do" ? !(n.f && n.f[k]) : !!(n.f && n.f[k]);

function concludeExp() {
  const k = D.exp.k, F = FMAP[k], dir = D.exp.dir === "do" ? "do" : "avoid";
  const all = nightsF();
  const en = expNights();
  const kept = en.filter(n => !brokeRule(n, k, dir));
  const pre = all.filter(n => n.date < D.exp.start && n.f);
  // základ: noci, ktoré experiment mení – pri „bez“ tie s faktorom, pri „každý deň“ tie bez neho
  const preW = pre.filter(n => n.f[k]), preWo = pre.filter(n => !n.f[k]);
  const baseN = dir === "do" ? preWo : preW, otherN = dir === "do" ? preW : preWo;
  // porovnávame tú vec, v ktorej bol rozdiel najväčší (pri nedostatku dát zaspávanie)
  let M = METRICS[0];
  if (baseN.length && otherN.length) {
    let bestH = -Infinity;
    METRICS.forEach(m => {
      const a = mean(baseN.map(n => n[m.k])), b = mean(otherN.map(n => n[m.k]));
      const hh = (m.better === "low" ? a - b : b - a) / m.thr;
      if (hh > bestH) { bestH = hh; M = m; }
    });
  }
  // Výsledok sa ukladá ako čísla (r), text sa skladá až pri zobrazení – v jazyku, ktorý je práve zvolený.
  const from = D.exp.start, to = en.length ? en[en.length - 1].date : today();
  const base = { k, icon: F.icon, name: expText(F, dir), from, to };
  if (dir === "do") base.dir = "do";
  let msg;
  if (baseN.length < 2 || kept.length < 3) {
    const r = baseN.length < 2 ? { c: "noBase", n: baseN.length } : { c: "fewKept", kept: kept.length, total: en.length };
    D.closed.unshift(Object.assign(base, { tone: "t-few", lab: "none", r }));
    msg = L("msgExpNoVerdict");
  } else {
    const before = mean(baseN.map(n => n[M.k])), during = mean(kept.map(n => n[M.k]));
    const gain = (M.better === "low" ? before - during : during - before) / M.thr;
    const confirmed = gain >= 1;
    const r = { c: "res", m: M.k, before, during };
    D.verdicts[k] = dir === "do" ? { confirmed, r, dir } : { confirmed, r };
    if (dir === "do") {
      D.closed.unshift(Object.assign(base, { tone: confirmed ? "t-good" : "t-few", lab: confirmed ? "helps" : "notConfirmed", r }));
      msg = L(confirmed ? "msgHelps" : "msgNoHelp", { name: F.name });
    } else {
      D.closed.unshift(Object.assign(base, { tone: confirmed ? "t-bad" : "t-good", lab: confirmed ? "guilty" : "notConfirmed", r }));
      msg = L(confirmed ? "msgGuilty" : "msgInnocent", { name: F.name });
    }
  }
  D.exp = null;
  return msg;
}
// Text výsledku experimentu z uložených čísel. Staršie záznamy (pred prekladmi) majú hotový text.
function resText(r, dir) {
  if (!r) return "";
  const d = dir === "do" ? "Do" : "";   // pri „každý deň“ sa porovnáva s nocami bez návyku
  if (r.c === "noBase") return L((r.n === 1 ? "expNoBase1" : "expNoBase0") + d);
  if (r.c === "fewKept") return L("expFewKept", { kept: nightsN(r.kept), total: r.total });
  const M = METRICS.find(m => m.k === r.m) || METRICS[0];
  return M.k === "latency" ? L("expResLatency" + d, { during: Math.round(r.during), before: Math.round(r.before) })
    : L("expResOther" + d, { metric: M.label, during: M.fmt(r.during), before: M.fmt(r.before) });
}
function verdictText(k) {
  const v = D.verdicts[k];
  if (!v) return null;
  if (!v.r) return { text: esc(v.text || ""), advice: esc(v.advice || "") };
  const F = FMAP[k];
  if (v.dir === "do") return { text: L(v.confirmed ? "verdictHelps" : "verdictNoHelp") + " " + resText(v.r, "do"),
    advice: v.confirmed ? L("adviceHelps", { short: F ? expShortText(F, "do") : "" }) : L("adviceNoHelp") };
  return { text: L(v.confirmed ? "verdictYes" : "verdictNo") + " " + resText(v.r),
    advice: v.confirmed ? L("adviceYes", { short: F ? F.expShort : "" }) : L("adviceNo") };
}
const LAB = { none: "labelNoVerdict", guilty: "labelGuilty", notConfirmed: "labelNotConfirmed", helps: "labelHelps" };
function closedView(c) {
  // c pochádza z úložiska alebo zo zálohy: texty ošetríme, tón a štítok len zo známych hodnôt
  const own = (o, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
  const F = own(FMAP, c.k) ? FMAP[c.k] : null;
  return { icon: esc(c.icon || ""), name: F ? expText(F, c.dir) : esc(c.name || ""),
    tone: /^t-(bad|good|few|mid)$/.test(c.tone) ? c.tone : "t-few",
    when: c.from ? short(c.from) + " – " + short(c.to) : esc(c.when || ""),
    label: own(LAB, c.lab) ? L(LAB[c.lab]) : esc(c.label || ""), text: isObj(c.r) ? resText(c.r, c.dir) : esc(c.text || "") };
}
