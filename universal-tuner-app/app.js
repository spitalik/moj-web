/* Spitalik AIO Tuner – hlavný skript appky (ladenie, nástroje, referenčné tóny, nastavenia).
   Je v samostatnom súbore, lebo Content-Security-Policy v index.html nedovoľuje skripty vložené priamo do stránky.
   Texty sú v i18n/*.js (zdroj i18n/sk.js), detektor tónu v pitch.js. */
(function () {
  "use strict";
  const P = window.TunerPitch;

  // ---------- Jazyk ----------
  // T(kľúč, premenné) = text; Ln(kľúč, počet, premenné) = text v správnom tvare množného čísla.
  const I18 = window.UTI18N;
  const T = (k, v) => I18.t(k, v);
  const Tn = (k, n, v) => I18.t(k, Object.assign({ n }, v));
  const hasKey = k => { const d = I18.dict("sk"); return !!d && d[k] != null; };
  const decSep = () => { const d = I18.dict(I18.lang()); return (d && d._dec) || ","; };
  const dec = (v, digits) => v.toFixed(digits).replace(".", decSep());
  const $ = s => document.querySelector(s);

  // ---------- Natívna appka (Capacitor: Android, iOS) ----------
  // V prehliadači window.Capacitor nie je a appka beží ako PWA. V natívnej appke sa záloha namiesto
  // sťahovania zdieľa (Filesystem + Share), obrazovku drží zapnutú KeepAwake a tlačidlo Späť rieši App.
  const NATIVE = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
  const plugin = name => NATIVE && window.Capacitor.Plugins ? window.Capacitor.Plugins[name] || null : null;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cleanName = v => String(v == null ? "" : v).replace(/[<>&"'`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 30);

  // ---------- Nastavenia ----------
  // Appka si pamätá len nastavenia a vlastné ladenia (localStorage). Zvuk z mikrofónu sa nikde neukladá.
  const SET_KEY = "universalTuner.settings.v1";
  const MAX_CUSTOM = 12, MAX_STRINGS = 12, MIN_NOTE = 21, MAX_NOTE = 96;   // A0 až C7
  const TOLS = [3, 5, 10, 15, 20];
  const GATE = { low: -42, medium: -52, high: -62 };   // od akej hlasitosti (dBFS) appka tón hľadá
  // notation "sk" = stredoeurópske názvy (H a B), "en" = anglické (B a B♭)
  const defaults = () => ({ theme: "dark", lang: I18.detect(), inst: "guitar", tuning: "std", a4: 440, notation: "sk", accidental: "sharp",
    tol: 10, gate: "medium", transpose: "c", custom: [], installDismissed: false,
    stringMode: "auto", views: {}, temper: "equal", temperKey: 0, bpm: 100, beats: 4,
    capo: {}, harm: {}, sub: 1, accent: "2111", click: "beep", trOn: false, trStep: 5, trBars: 4, trTarget: 140, drone: 0,
    profiles: [], strDate: {}, strWeeks: 12, strSnooze: {},
    offs: {}, noise: false, say: "off", lefty: false, suggest: true, presets: [], poly: 0, countIn: false });
  const BPM_MIN = 30, BPM_MAX = 250, BEATS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  // doladenie strún v centoch, hlásenie stavu (pípnutie / hlas), polyrytmus (počet úderov druhého hlasu na takt), uložené tempá
  const OFF_MAX = 25, SAYS = ["off", "beep", "voice"], POLYS = [0, 2, 3, 4, 5], MAX_PRESETS = 20;
  const BOOLS = ["trOn", "noise", "lefty", "suggest", "countIn"];
  const VIEWS = ["instrument", "gauge", "strobe"];   // kresba nástroja, ručička alebo stroboskop
  // kapodaster: nástroje s pražcami okrem basy a balalajky; flažolety: basgitara a kontrabas
  const CAPO_INST = P.FRETTED.filter(id => id !== "bass" && id !== "balalaika"), CAPO_MAX = 7;
  const HARM_INST = ["bass", "dbass"], HARMS = [12, 19];          // 12. pražec = oktáva, 7. pražec = oktáva + kvinta
  const SUBS = [1, 2, 3, 4], CLICKS = ["beep", "wood", "bell"], TR_STEPS = [2, 5, 10], TR_BARS = [2, 4, 8];
  const DRONES = [0, 5, 7, 12];                                     // bourdon: bez, kvarta, kvinta, oktáva
  const MAX_PROFILES = 12, STR_WEEKS = [0, 4, 8, 12, 26];
  const isoDay = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const validDay = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + "T12:00:00").getTime());
  const defAccent = n => n > 1 ? "2" + "1".repeat(n - 1) : "1";
  // mapa { nástroj: hodnota } len so známymi nástrojmi a povolenými hodnotami (nie __proto__)
  function cleanMap(m, ids, ok) {
    const out = {};
    if (!m || typeof m !== "object" || Array.isArray(m)) return out;
    ids.forEach(id => { if (Object.prototype.hasOwnProperty.call(m, id) && ok(m[id])) out[id] = m[id]; });
    return out;
  }
  let SET = defaults();

  // Každé nastavenie (z úložiska aj zo zálohy) prejde touto kontrolou: neplatná hodnota = predvolená.
  function cleanSettings(s) {
    const d = defaults();
    if (!s || typeof s !== "object") return d;
    const pick = (k, ok) => { if (ok(s[k])) d[k] = s[k]; };
    pick("theme", v => /^(dark|light|system)$/.test(v));
    pick("lang", v => typeof v === "string" && /^[a-z]{2}$/.test(v) && I18.has(v));
    pick("a4", v => Number.isInteger(v) && v >= 415 && v <= 466);
    pick("notation", v => v === "sk" || v === "en");
    pick("accidental", v => v === "sharp" || v === "flat");
    pick("tol", v => TOLS.includes(v));
    pick("gate", v => v in GATE);
    pick("transpose", v => P.TRANSPOSE.some(t => t.id === v));
    pick("installDismissed", v => typeof v === "boolean");
    pick("stringMode", v => v === "auto" || v === "next");
    // zobrazenie pri každom nástroji zvlášť: { guitar: "gauge", violin: "instrument", … }, len známe nástroje
    if (s.views && typeof s.views === "object" && !Array.isArray(s.views)) {
      P.INSTRUMENTS.map(i => i.id).concat(["custom"]).forEach(id => {
        if (Object.prototype.hasOwnProperty.call(s.views, id) && VIEWS.includes(s.views[id])) d.views[id] = s.views[id];
      });
    }
    pick("temper", v => typeof v === "string" && P.TEMPERAMENTS.some(t => t.id === v));
    pick("temperKey", v => Number.isInteger(v) && v >= 0 && v <= 11);
    pick("bpm", v => Number.isInteger(v) && v >= BPM_MIN && v <= BPM_MAX);
    pick("beats", v => BEATS.includes(v));
    const allIds = P.INSTRUMENTS.map(i => i.id).concat(["custom"]);
    d.capo = cleanMap(s.capo, CAPO_INST, v => Number.isInteger(v) && v >= 1 && v <= CAPO_MAX);
    d.harm = cleanMap(s.harm, HARM_INST, v => HARMS.includes(v));
    pick("sub", v => SUBS.includes(v));
    d.accent = typeof s.accent === "string" && /^[0-2]{1,12}$/.test(s.accent) && s.accent.length === d.beats ? s.accent : defAccent(d.beats);
    pick("click", v => CLICKS.includes(v));
    pick("trOn", v => typeof v === "boolean");
    pick("trStep", v => TR_STEPS.includes(v));
    pick("trBars", v => TR_BARS.includes(v));
    pick("trTarget", v => Number.isInteger(v) && v >= BPM_MIN && v <= BPM_MAX);
    pick("drone", v => DRONES.includes(v));
    pick("strWeeks", v => STR_WEEKS.includes(v));
    const today = isoDay(new Date());
    d.strDate = cleanMap(s.strDate, allIds, v => validDay(v) && v <= today);
    d.strSnooze = cleanMap(s.strSnooze, allIds, validDay);
    d.offs = cleanMap(s.offs, allIds, v => Array.isArray(v) && v.length >= 1 && v.length <= MAX_STRINGS && v.every(c => Number.isInteger(c) && c >= -OFF_MAX && c <= OFF_MAX));
    Object.keys(d.offs).forEach(k => { d.offs[k] = d.offs[k].slice(); });
    ["noise", "lefty", "suggest", "countIn"].forEach(k => pick(k, v => typeof v === "boolean"));
    pick("say", v => SAYS.includes(v));
    pick("poly", v => POLYS.includes(v));
    // uložené tempá metronómu
    if (Array.isArray(s.presets)) {
      const ids = {};
      d.presets = s.presets.filter(p => p && typeof p === "object" && /^m[a-z0-9]{1,12}$/.test(p.id) && !ids[p.id] && (ids[p.id] = true)).slice(0, MAX_PRESETS).map(p => {
        if (!(Number.isInteger(p.bpm) && p.bpm >= BPM_MIN && p.bpm <= BPM_MAX) || !BEATS.includes(p.beats)) return null;
        return { id: p.id, name: cleanName(p.name) || T("presetDefault"), bpm: p.bpm, beats: p.beats, sub: SUBS.includes(p.sub) ? p.sub : 1,
          accent: typeof p.accent === "string" && /^[0-2]{1,12}$/.test(p.accent) && p.accent.length === p.beats ? p.accent : defAccent(p.beats),
          poly: POLYS.includes(p.poly) ? p.poly : 0 };
      }).filter(Boolean);
    }
    if (Array.isArray(s.custom)) {
      const ids = {};
      d.custom = s.custom.filter(c => c && /^c[a-z0-9]{1,12}$/.test(c.id) && !ids[c.id] && (ids[c.id] = true) &&
        Array.isArray(c.notes) && c.notes.length >= 1 && c.notes.length <= MAX_STRINGS &&
        c.notes.every(n => Number.isInteger(n) && n >= MIN_NOTE && n <= MAX_NOTE))
        .slice(0, MAX_CUSTOM)
        .map(c => ({ id: c.id, name: cleanName(c.name) || T("customDefault"), notes: c.notes.slice() }));
    }
    d.inst = s.inst; d.tuning = s.tuning;
    if (!instById(d.inst, d)) { d.inst = "guitar"; d.tuning = "std"; }
    const ins = instById(d.inst, d);
    if (ins.tunings.length && !ins.tunings.some(t => t.id === d.tuning)) d.tuning = ins.tunings[0].id;
    if (d.inst === "custom" && !d.custom.length) { d.inst = "guitar"; d.tuning = "std"; }
    // profily nástrojov: nástroj a ladenie musia existovať, ostatné hodnoty prejdú rovnakou kontrolou
    if (Array.isArray(s.profiles)) {
      const ids = {};
      d.profiles = s.profiles.filter(p => p && typeof p === "object" && /^p[a-z0-9]{1,12}$/.test(p.id) && !ids[p.id] && (ids[p.id] = true)).slice(0, MAX_PROFILES).map(p => {
        const ins = instById(p.inst, d);
        if (!ins || ins.id === "chromatic" || !ins.tunings.some(t => t.id === p.tuning)) return null;
        return { id: p.id, name: cleanName(p.name) || T("profileDefault"), inst: p.inst, tuning: p.tuning,
          a4: Number.isInteger(p.a4) && p.a4 >= 415 && p.a4 <= 466 ? p.a4 : 440,
          capo: CAPO_INST.includes(p.inst) && Number.isInteger(p.capo) && p.capo >= 0 && p.capo <= CAPO_MAX ? p.capo : 0,
          harm: HARM_INST.includes(p.inst) && HARMS.includes(p.harm) ? p.harm : 0,
          view: VIEWS.includes(p.view) ? p.view : "",
          temper: typeof p.temper === "string" && P.TEMPERAMENTS.some(t => t.id === p.temper) ? p.temper : "equal",
          temperKey: Number.isInteger(p.temperKey) && p.temperKey >= 0 && p.temperKey <= 11 ? p.temperKey : 0 };
      }).filter(Boolean);
    }
    return d;
  }
  function saveSet() {
    try { localStorage.setItem(SET_KEY, JSON.stringify(SET)); } catch (e) { /* nastavenie sa len nezapamätá */ }
  }
  function load() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(SET_KEY)); } catch (e) { /* poškodené = predvolené */ }
    const fresh = !s || typeof s !== "object";
    // nastavenia z verzie bez výberu jazyka: appka bola len po slovensky, slovenčina ostane
    if (!fresh && s.lang === undefined) s.lang = "sk";
    SET = cleanSettings(s);
    // nová inštalácia: názvy tónov podľa jazyka (H v strednej Európe, B inde)
    if (fresh) SET.notation = /^(sk|de)$/.test(SET.lang) ? "sk" : "en";
    I18.setLang(SET.lang);
  }
  // Jazyk: statická časť stránky (data-i18n), atribút lang a popis.
  function applyLang() {
    I18.setLang(SET.lang);
    document.documentElement.setAttribute("lang", I18.htmlLang());
    document.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = T(el.dataset.i18n); });
    document.querySelectorAll("[data-i18n-aria]").forEach(el => { el.setAttribute("aria-label", T(el.dataset.i18nAria)); el.setAttribute("title", T(el.dataset.i18nAria)); });
    const md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute("content", T("metaDesc"));
  }
  function setLanguage(code) {
    if (!I18.has(code)) return;
    SET.lang = code; saveSet();
    applyLang();
    render();
    openSettings();
  }

  // ---------- Nástroje ----------
  // Názvy nástrojov a ladení sú v slovníku (inst.<id>, tun.<…>); ladenia ako „Drop D“ sa neprekladajú a berú sa z pitch.js.
  function instruments(set) {
    set = set || SET;
    return P.INSTRUMENTS.map(i => Object.assign({}, i, { name: T("inst." + i.id), tunings: i.tunings.map(t => Object.assign({}, t, { name: tuningName(i.id, t) })) }))
      .concat([
        { id: "custom", name: T("inst.custom"), icon: "✏️", tunings: set.custom },
        { id: "chromatic", name: T("inst.chromatic"), icon: "🎼", tunings: [] }
      ]);
  }
  function tuningName(instId, t) {
    const k = instId === "ukulele" && t.id === "std" ? "tun.ukeStd" : instId === "dbass" && t.id === "std" ? "tun.orch" : "tun." + t.id;
    return hasKey(k) ? T(k) : t.name;
  }
  function instById(id, set) { return instruments(set).find(i => i.id === id) || null; }
  const curInst = () => instById(SET.inst) || P.INSTRUMENTS[0];
  function baseTuning() {
    const ins = curInst();
    return ins.tunings.find(t => t.id === SET.tuning) || ins.tunings[0] || null;   // null = chromatická
  }
  // Kapodaster posunie všetky struny o počet pražcov, flažolety o oktávu (12. pražec) alebo duodecimu (7. pražec).
  // Cieľové tóny, názvy strún aj Tóny potom zodpovedajú tomu, čo naozaj znie.
  const capoOf = () => (CAPO_INST.includes(SET.inst) && SET.capo[SET.inst]) || 0;
  const harmOf = () => (HARM_INST.includes(SET.inst) && SET.harm[SET.inst]) || 0;
  function curTuning() {
    const t = baseTuning(), sh = t ? capoOf() + harmOf() : 0;
    return sh ? Object.assign({}, t, { notes: t.notes.map(m => m + sh) }) : t;
  }
  const nopts = () => ({ notation: SET.notation, accidental: SET.accidental });
  function noteHtml(midi, tag) {
    const n = P.noteName(midi, nopts());
    return esc(n.letter) + "<" + (tag || "sub") + ">" + n.octave + "</" + (tag || "sub") + ">";
  }
  const noteText = midi => P.label(midi, nopts());
  // dlhé ladenie (cimbal) skrátene: „D2 – E6 · 51 tónov“
  const notesText = notes => notes.length > MAX_STRINGS ? noteText(notes[0]) + " – " + noteText(notes[notes.length - 1]) + " · " + Tn("notesCount", notes.length) : notes.map(noteText).join(" ");
  const transpose = () => P.TRANSPOSE.find(t => t.id === SET.transpose) || P.TRANSPOSE[0];
  // transpozícia: písmeno (C, B♭, E♭, F) z pitch.js, nástroje zo slovníka
  const transLetter = t => t.name.split(" – ")[0];
  const transName = t => transLetter(t) + " – " + T("trans." + t.id);
  // cieľová frekvencia tónu podľa A4 a temperovania (rovnomerné = bežné midiToHz)
  const tHz = midi => P.tempHz(midi, SET.a4, SET.temper, SET.temperKey);
  // doladenie strún: o koľko centov má struna i znieť inak, ako hovorí jej tón (len keď sedí počet strún)
  function offOf(i) {
    const o = SET.offs[SET.inst], tu = baseTuning();
    return o && tu && o.length === tu.notes.length && Number.isInteger(o[i]) ? o[i] : 0;
  }
  const sHz = (tu, i) => tHz(tu.notes[i]) * Math.pow(2, offOf(i) / 1200);
  const median = a => P.median(a);
  const keyName = k => P.noteName(60 + k, nopts()).letter;
  const temperLabel = () => SET.temper === "equal" ? "" : T("temp." + SET.temper) + " (" + keyName(SET.temperKey) + ")";
  const fmtHz = hz => dec(hz, 1) + " Hz";
  const fmtCents = c => { const r = Math.round(c); return (r > 0 ? "+" : r < 0 ? "−" : "±") + Math.abs(r) + " ¢"; };

  // ---------- Vzhľad ----------
  const lightQuery = matchMedia("(prefers-color-scheme: light)");
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", SET.theme);
    const light = SET.theme === "light" || (SET.theme === "system" && lightQuery.matches);
    $("#theme-color").setAttribute("content", light ? "#f6f7fb" : "#05060a");
  }
  lightQuery.addEventListener("change", applyTheme);

  // ---------- Stav obrazovky ----------
  const UI = { tab: "tune", lock: null, tuned: {}, open: null, octave: 4, edit: null, mode: "tune", modeOwn: false, resume: false, cal: null, ion: null, taps: [] };
  //   lock: index struny zvolenej ručne (null = rozpozná sa sama), tuned: struny naladené v tejto relácii,
  //   open: rozbalený nástroj v zozname, octave: oktáva klávesov v Tónoch, edit: rozpracované vlastné ladenie,
  //   mode: na čo mikrofón počúva (tune = ladenie, calib = kalibrácia A4, inton = kontrola intonácie),
  //   modeOwn: kalibrácia/intonácia si mikrofón zapla sama, resume: po návrate na Ladiť znova počúvať,
  //   cal/ion: stav kalibrácie a kontroly intonácie, taps: časy ťuknutí pre tempo metronómu
  function resetTuned() { UI.tuned = {}; UI.lock = null; if (L) { L.tracker.reset(); L.inTune = null; } resetVis(); }

  // ---------- Ladiť ----------
  // Stupnica: vodorovná, ±50 centov = ±140 bodov okolo stredu 160; kapsula (#t-needle) sa posúva do strán.
  const SX = 160, SPC = 2.8;
  function gaugeSvg() {
    let h = '<svg class="scale" viewBox="0 0 320 76" aria-hidden="true">';
    const z = SET.tol * SPC;
    h += '<rect class="zone" x="' + (SX - z).toFixed(1) + '" y="6" width="' + (2 * z).toFixed(1) + '" height="48" rx="10"/>';
    for (let c = -50; c <= 50; c += 5) {
      const major = c % 25 === 0, x = SX + c * SPC, hh = major ? 30 : 16;
      h += '<rect class="tick' + (major ? " major" : "") + '" x="' + (x - 1).toFixed(1) + '" y="' + (30 - hh / 2) + '" width="2" height="' + hh + '" rx="1"/>';
      if (major) h += '<text class="lbl" x="' + x.toFixed(1) + '" y="74">' + (c > 0 ? "+" + c : c < 0 ? "−" + -c : "0") + "</text>";
    }
    h += '<g class="needle" id="t-needle"><g class="cap"><rect class="body" x="146" y="4" width="28" height="52" rx="14"/><rect class="core" x="158.5" y="14" width="3" height="32" rx="1.5"/></g></g>';
    return h + "</svg>";
  }
  function stringsHtml(active) {
    const tu = curTuning();
    if (!tu) return "";
    // veľa strún (cimbal): mriežka po 6 tónoch, bez čísel strún (tóny sú zoradené od najnižšieho)
    const n = tu.notes.length, many = n > 7, grid = n > MAX_STRINGS;
    let h = '<div class="strings' + (grid ? " grid" : many ? " many" : "") + (SET.lefty && !grid ? " lefty" : "") + '" style="--n:' + n + ";--n2:" + Math.ceil(n / 2) + '">';
    tu.notes.forEach((m, i) => {
      const cls = ["str"];
      if (i === active) cls.push("on");
      if (UI.lock === i) cls.push("lock");
      if (UI.tuned[i]) cls.push("ok");
      const aria = T((grid ? "noteAria" : "stringAria") + (UI.tuned[i] ? "Tuned" : ""), { n: n - i, note: noteText(m) });
      h += '<button class="' + cls.join(" ") + '" data-str="' + i + '" type="button" aria-pressed="' + (UI.lock === i) + '" aria-label="' + esc(aria) + '"' + (UI.just === i ? " data-just" : "") + ">" +
        (grid ? "" : '<span class="num">' + (n - i) + ".</span>") + "<b>" + noteHtml(m) + "</b></button>";
    });
    return h + "</div>";
  }
  function stringsHint() {
    const tu = curTuning();
    if (!tu) return "";
    if (tu.notes.length > MAX_STRINGS) {
      const done = tu.notes.filter((m, i) => UI.tuned[i]).length;
      if (UI.lock !== null) return T("hintGridLock", { note: noteText(tu.notes[UI.lock]) });
      return T("hintGrid", { done, n: tu.notes.length });
    }
    if (harmOf()) return T("hintHarm" + harmOf());
    if (SET.noise && UI.lock === null) return T("hintNoise");
    if (SET.stringMode === "next" && UI.lock !== null) return T("hintNext", { n: tu.notes.length - UI.lock });
    if (UI.lock !== null) return T("hintLock", { n: tu.notes.length - UI.lock });
    return T("hintAuto");
  }
  // Graf odchýlky: posledné ~4 s (60 odčítaní po 70 ms), ±50 centov na výšku 50 bodov
  const TRACE_N = 60, TW = 300, TH = 56, TMID = 28;
  function traceSvg() {
    const z = SET.tol * 0.5;
    return '<svg class="trace" viewBox="0 0 ' + TW + " " + TH + '" aria-hidden="true"><rect class="band" x="0" y="' + (TMID - z) + '" width="' + TW + '" height="' + (2 * z) + '"/>' +
      '<line class="mid" x1="0" y1="' + TMID + '" x2="' + TW + '" y2="' + TMID + '"/><path id="t-trace" d=""/></svg>';
  }
  function tracePath(arr) {
    let d = "", pen = false;
    const off = TRACE_N - arr.length;
    arr.forEach((c, i) => {
      if (c === null) { pen = false; return; }
      const x = ((off + i) * TW / (TRACE_N - 1)).toFixed(1), y = (TMID - Math.max(-50, Math.min(50, c)) * 0.5).toFixed(1);
      d += (pen ? "L" : "M") + x + " " + y;
      pen = true;
    });
    return d;
  }

  // ---------- Kresba nástroja a kmitajúca struna ----------
  // Hlava nástroja s kolíkmi a strunami (canvas). Zvolená struna sa vlní ako na stroboskopickej ladičke:
  // vlna sa posúva tým rýchlejšie, čím je struna rozladenejšia (doprava = vysoko, doľava = nízko),
  // naladená struna stojí. Výchylka ide podľa hlasitosti z mikrofónu, takže pri doznievaní slabne.
  // Skutočné kmitanie (desiatky až stovky kmitov za sekundu) by displej nevedel ukázať.
  const SHAPES = { violin: "scroll", viola: "scroll", cello: "scroll", dbass: "scroll", gamba: "scroll", banjo: "banjo", mandolin: "mando", balalaika: "bala" };
  // tvar hlavy: mandolína má zdvojené struny (zbory, 2 kolíky na tón), balalajka špicatú hlavu
  const instShape = n => SHAPES[SET.inst] === "banjo" && n !== 5 ? "head" : SHAPES[SET.inst] || "head";
  // kresba sa dá pri každom nástroji so strunami (nie cimbal s 51 tónmi, nie chromatická ladička)
  const canInstView = () => { const tu = curTuning(); return !!tu && tu.notes.length <= MAX_STRINGS; };
  // stroboskop a ručička idú pri každom nástroji, kresba len pri strunových (predvolená tam, kde sa dá)
  const viewsFor = () => canInstView() ? VIEWS : ["gauge", "strobe"];
  const defView = () => canInstView() ? "instrument" : "gauge";
  const curView = () => { const v = SET.views[SET.inst]; return v && viewsFor().includes(v) ? v : defView(); };
  const instView = () => curView() === "instrument";
  const strobeView = () => curView() === "strobe";
  const canvasView = () => instView() || strobeView();
  // pri 12-strunovej gitare sú struny v pároch (zbory), pri mandolíne a buzuki má každý zbor 2 kolíky
  const PAIRED = { mandolin: 1, bouzouki: 1 };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const VIS = { active: -1, cents: 0, ok: false, live: false, amp: 0, target: 0, phase: 0, t: 0 };
  let raf = 0;
  // Výška plátna sa prispôsobí voľnému miestu na obrazovke (CSS), INST_H je náhradná hodnota.
  const INST_H = 290;
  const instH = cv => Math.round(cv.clientHeight || INST_H);
  // Rozloženie: kolíky, poloha strún, pražcová hmatník. n = počet strún, w × h = rozmer plátna (CSS px).
  function instLayout(n, shape, w, h = INST_H) {
    const cx = w / 2, nutY = Math.round(h * (shape === "scroll" ? 0.52 : 0.44)), botY = h - 8;
    // pri vyššom plátne širšie rozostupy strún a väčšie kolíky
    const g12 = SET.inst === "guitar12" && n === 12;
    const sp = Math.max(18, Math.min(24, h / 15)), fw = Math.min(w * 0.5, Math.max(56, sp * (g12 ? 6.6 : n)));
    const dd = Math.min(3, fw / 6 * 0.17);
    const sx0 = g12 ? i => cx - fw / 2 + fw * (Math.floor(i / 2) + 0.5) / 6 + (i % 2 ? dd : -dd) : i => cx - fw / 2 + fw * (i + 0.5) / n;
    // nástroj pre ľavákov je zrkadlový: struny aj kolíky sa preklopia okolo stredu
    const lf = SET.lefty, sx = lf ? i => 2 * cx - sx0(i) : sx0;
    const head = shape === "banjo" ? [1, 2, 3, 4] : Array.from({ length: n }, (_, i) => i);
    const tpc = shape === "mando" || PAIRED[SET.inst] ? 2 : 1;           // kolíkov na jeden tón (zbor)
    const nl = Math.ceil(head.length / 2), nr = head.length - nl, rows = Math.max(nl, nr) * tpc;
    const headW = fw + ({ scroll: 14, mando: 44, bala: 34 }[shape] || 54);
    // pri slimáku sú kolíky až pod ním
    const top = 30, ptop = shape === "scroll" ? top + Math.max(12, headW * 0.32) + 12 : top, step = rows > 1 ? Math.min(shape === "bala" ? 40 : 1e9, (nutY - ptop - 22) / (rows - 1)) : 0;   // balalajka: kolíky v rovnej časti hlavy
    const r = Math.max(7, Math.min(13, step * 0.4));
    const pegs = [];
    head.forEach((i, k) => {
      const left = k < nl, row = left ? nl - 1 - k : k - nl;           // ľavá strana: najhrubšia struna pri nultom pražci
      const y = rows === 1 ? (ptop + nutY - 22) / 2 : ptop + (left ? row + (rows / tpc - nl) : row) * tpc * step;
      const x = left ? cx - headW / 2 - (shape === "scroll" ? 26 : 12) : cx + headW / 2 + (shape === "scroll" ? 26 : 12);
      pegs[i] = { x, y, y2: tpc > 1 ? y + step : null, left, post: left ? cx - headW / 2 + 10 : cx + headW / 2 - 10 };
    });
    // 5. struna bendža má kolík na krku pri 5. pražci
    if (shape === "banjo") { const y = nutY + (botY - nutY) * 0.42; pegs[0] = { x: cx - fw / 2 - 16, y, left: true, post: sx(0), neck: true }; }
    if (lf) pegs.forEach(p => { if (!p) return; p.x = 2 * cx - p.x; if (!p.neck) p.post = 2 * cx - p.post; p.left = !p.left; });
    // koľko pražcov je vidno: pri vyššom hmatníku viac (aspoň 4,7, najviac 9)
    const fv = Math.max(4.7, Math.min(9, (botY - nutY) / 32));
    const L0 = { cx, nutY, botY, fw, sx, pegs, headW, r, top, shape, fv, capo: capoOf() };
    // kapodaster: struny kmitajú až od neho
    L0.capoY = L0.capo ? fretY(L0, L0.capo) - Math.min(7, (fretY(L0, L0.capo) - fretY(L0, L0.capo - 1)) * 0.35) : nutY;
    return L0;
  }
  // Na ktorú strunu sa ťuklo (kolík v hlave alebo struna na hmatníku); null = mimo
  function instHit(lay, px, py) {
    let best = null, bd = 1e9;
    lay.pegs.forEach((p, i) => {
      if (!p) return;
      const d = py < lay.nutY || p.neck ? Math.min(Math.hypot(px - p.x, py - p.y), p.y2 === null || p.y2 === undefined ? 1e9 : Math.hypot(px - p.x, py - p.y2)) : 1e9;
      if (d < bd && d < 30) { bd = d; best = i; }
    });
    if (best !== null || py < lay.nutY) return best;
    lay.pegs.forEach((p, i) => { const d = Math.abs(px - lay.sx(i)); if (d < bd && d < 24) { bd = d; best = i; } });
    return best;
  }
  function instColors() {
    const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
    return { good: v("--good"), warn: v("--warn"), lamp: v("--lamp"), ink: v("--lamp-ink"), font: v("--f-body") };
  }
  // Materiály kresby: drevo hlavy, hmatník, pražce. Farby sú pevné (drevo a kov vyzerajú rovnako v tmavej aj svetlej téme).
  const WOODS = { bass: ["#2b2522", "#16120f"], ukulele: ["#b06e33", "#7a451c"], mandolin: ["#5a3418", "#2e1a0c"], banjo: ["#6e4a2c", "#43291a"], tbanjo: ["#6e4a2c", "#43291a"],
    balalaika: ["#9a5a2a", "#5e3416"], violin: ["#a9521c", "#6a2c0c"], viola: ["#9a4a1a", "#5e280b"], cello: ["#8c4216", "#55240a"], dbass: ["#7a3c16", "#4a2209"], gamba: ["#8a5a2c", "#553416"] };
  const FRETLESS = { violin: 1, viola: 1, cello: 1, dbass: 1 };
  function hexMix(hex, to, f) {
    const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16), ch = (v, s) => (v >> s) & 255;
    const m = s => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * f);
    return "rgb(" + m(16) + "," + m(8) + "," + m(0) + ")";
  }
  // drevo: tmavšie okraje (zaoblenie) a jemné letokruhy
  function woodPaint(x, path, x0, x1, y0, y1, base, dark, seed) {
    const g = x.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, dark); g.addColorStop(0.3, hexMix(base, "#ffffff", 0.12)); g.addColorStop(0.55, base); g.addColorStop(1, dark);
    x.save(); path(); x.fillStyle = g; x.fill(); x.clip();
    x.lineWidth = 1;
    for (let k = 0; k < 14; k++) {
      const gx = x0 + (x1 - x0) * ((k * 0.618 + seed) % 1), amp = 1.5 + (k % 3);
      x.strokeStyle = k % 2 ? "rgba(0,0,0,.13)" : "rgba(255,235,200,.06)";
      x.beginPath();
      for (let y = y0; y <= y1; y += 6) { const X = gx + amp * Math.sin(y / (17 + k) + k); if (y === y0) x.moveTo(X, y); else x.lineTo(X, y); }
      x.stroke();
    }
    x.restore();
  }
  // poloha pražca f (skutočný pomer 2^(-f/12)); na plátne je vidno lay.fv pražcov
  const fretY = (lay, f) => lay.nutY + (lay.botY - lay.nutY) * (1 - Math.pow(2, -f / 12)) / (1 - Math.pow(2, -lay.fv / 12));
  // Statická časť (hlava, hmatník, pražce, mechaniky) sa kreslí raz do zásobníka, animuje sa len struna.
  let instCache = { key: "", cv: null };
  function drawInstStatic(x, lay, n) {
    const { cx, nutY, botY, fw, pegs, headW, top, shape } = lay, wood = WOODS[SET.inst] || ["#7a4526", "#4a2614"];
    const scroll = shape === "scroll", fl = Math.min(40, (nutY - top) * 0.55);
    // hlava s tieňom
    const head = () => {
      x.beginPath();
      const flare = side => { x.bezierCurveTo(cx + side * fw / 2, nutY - fl * 0.35, cx + side * headW / 2, nutY - fl * 0.6, cx + side * headW / 2, nutY - fl); };
      const back = () => { x.lineTo(cx + headW / 2, nutY - fl); x.bezierCurveTo(cx + headW / 2, nutY - fl * 0.6, cx + fw / 2, nutY - fl * 0.35, cx + fw / 2, nutY); x.closePath(); };
      if (scroll) {
        x.moveTo(cx - fw / 2, nutY); x.lineTo(cx - headW / 2, top + 14); x.lineTo(cx + headW / 2, top + 14); x.lineTo(cx + fw / 2, nutY); x.closePath();
      } else if (shape === "mando") {
        // mandolína: šikmá hlava so zatočeným rohom vľavo hore
        x.moveTo(cx - fw / 2, nutY); flare(-1);
        x.lineTo(cx - headW / 2, top);
        x.quadraticCurveTo(cx - headW / 2 - 6, top - 22, cx - headW / 2 + 14, top - 24);
        x.quadraticCurveTo(cx + headW * 0.1, top - 22, cx + headW / 2 - 8, top - 12);
        x.quadraticCurveTo(cx + headW / 2, top - 10, cx + headW / 2, top - 2);
        back();
      } else if (shape === "bala") {
        // balalajka: hlava sa zbieha do špice
        x.moveTo(cx - fw / 2, nutY); flare(-1);
        x.lineTo(cx - headW / 2, top + 4);
        x.bezierCurveTo(cx - headW / 2, top - 8, cx - 5, top - 10, cx, top - 24);
        x.bezierCurveTo(cx + 5, top - 10, cx + headW / 2, top - 8, cx + headW / 2, top + 4);
        back();
      } else {
        x.moveTo(cx - fw / 2, nutY);
        x.bezierCurveTo(cx - fw / 2, nutY - fl * 0.35, cx - headW / 2, nutY - fl * 0.6, cx - headW / 2, nutY - fl);
        x.lineTo(cx - headW / 2, top - 6);
        x.quadraticCurveTo(cx - headW / 2, top - 18, cx - headW / 2 + 10, top - 18);
        x.quadraticCurveTo(cx - headW / 4, top - 26, cx, top - 16);
        x.quadraticCurveTo(cx + headW / 4, top - 26, cx + headW / 2 - 10, top - 18);
        x.quadraticCurveTo(cx + headW / 2, top - 18, cx + headW / 2, top - 6);
        x.lineTo(cx + headW / 2, nutY - fl);
        x.bezierCurveTo(cx + headW / 2, nutY - fl * 0.6, cx + fw / 2, nutY - fl * 0.35, cx + fw / 2, nutY);
        x.closePath();
      }
    };
    const neck = () => { x.beginPath(); x.rect(cx - fw / 2 - 3, nutY - 2, fw + 6, botY - nutY + 10); };
    x.save(); x.shadowColor = "rgba(0,0,0,.45)"; x.shadowBlur = 14; x.shadowOffsetY = 5;
    head(); x.fillStyle = wood[1]; x.fill(); neck(); x.fill(); x.restore();
    woodPaint(x, neck, cx - fw / 2 - 3, cx + fw / 2 + 3, nutY, botY + 8, wood[0], wood[1], 0.21);
    woodPaint(x, head, cx - headW / 2, cx + headW / 2, top - 26, nutY, wood[0], wood[1], 0.47);
    x.save(); head(); x.strokeStyle = "rgba(0,0,0,.35)"; x.lineWidth = 1; x.stroke(); x.restore();
    if (scroll) {
      // dutina pre kolíky a slimák
      const iw = fw / 2 - 5, ow = headW / 2 - 5, ct = top + Math.max(12, headW * 0.32) * 0.8;
      x.beginPath(); x.moveTo(cx - iw, nutY - 6); x.lineTo(cx - ow, ct); x.quadraticCurveTo(cx, ct - 8, cx + ow, ct); x.lineTo(cx + iw, nutY - 6); x.closePath();
      const gc = x.createLinearGradient(cx - ow, 0, cx + ow, 0); gc.addColorStop(0, "#1c0e06"); gc.addColorStop(0.5, "#0b0503"); gc.addColorStop(1, "#1c0e06");
      x.fillStyle = gc; x.fill();
      const R = Math.max(12, headW * 0.32), sy = top + 2;
      const gs = x.createRadialGradient(cx - R * 0.3, sy - R * 0.35, R * 0.1, cx, sy, R);
      gs.addColorStop(0, hexMix(wood[0], "#ffffff", 0.25)); gs.addColorStop(0.6, wood[0]); gs.addColorStop(1, wood[1]);
      x.save(); x.shadowColor = "rgba(0,0,0,.4)"; x.shadowBlur = 8; x.shadowOffsetY = 3;
      x.beginPath(); x.arc(cx, sy, R, 0, Math.PI * 2); x.fillStyle = gs; x.fill(); x.restore();
      // závit slimáka
      x.strokeStyle = "rgba(0,0,0,.5)"; x.lineWidth = 1.4; x.beginPath();
      for (let t = 0; t <= Math.PI * 4.2; t += 0.08) { const rr = R * 0.92 * (1 - t / (Math.PI * 5)), a = -Math.PI / 2 + t; const X = cx + rr * Math.cos(a), Y = sy + rr * Math.sin(a); if (!t) x.moveTo(X, Y); else x.lineTo(X, Y); }
      x.stroke();
      x.beginPath(); x.arc(cx, sy, R * 0.16, 0, Math.PI * 2); x.fillStyle = wood[1]; x.fill();
      x.strokeStyle = "rgba(255,230,200,.18)"; x.lineWidth = 1.2; x.beginPath(); x.arc(cx, sy, R * 0.82, Math.PI * 1.05, Math.PI * 1.6); x.stroke();
    } else if (shape === "mando") {
      // zatočený roh (ako pri F-mandolíne)
      const qx = cx - headW / 2 + 9, qy = top - 12, qr = 9;
      const gq = x.createRadialGradient(qx - 3, qy - 3, 1, qx, qy, qr);
      gq.addColorStop(0, hexMix(wood[0], "#ffffff", 0.3)); gq.addColorStop(1, wood[1]);
      x.beginPath(); x.arc(qx, qy, qr, 0, Math.PI * 2); x.fillStyle = gq; x.fill();
      x.strokeStyle = "rgba(0,0,0,.5)"; x.lineWidth = 1.1; x.beginPath();
      for (let t = 0; t <= Math.PI * 3.4; t += 0.1) { const rr = qr * 0.9 * (1 - t / (Math.PI * 4)), a = Math.PI + t; const X = qx + rr * Math.cos(a), Y = qy + rr * Math.sin(a); if (!t) x.moveTo(X, Y); else x.lineTo(X, Y); }
      x.stroke();
      // perleťová intarzia v strede hlavy
      const iy = (top + nutY) / 2 - 4;
      x.fillStyle = "rgba(245,238,220,.8)"; x.beginPath(); x.moveTo(cx, iy - 9); x.quadraticCurveTo(cx + 5, iy, cx, iy + 9); x.quadraticCurveTo(cx - 5, iy, cx, iy - 9); x.fill();
    } else if (shape === "bala") {
      // gulička na špici
      const gb = x.createRadialGradient(cx - 1.5, top - 27, 0.5, cx, top - 25, 4);
      gb.addColorStop(0, hexMix(wood[0], "#ffffff", 0.35)); gb.addColorStop(1, wood[1]);
      x.fillStyle = gb; x.beginPath(); x.arc(cx, top - 25, 4, 0, Math.PI * 2); x.fill();
    } else if (shape !== "banjo" && n >= 6) {
      // kryt výstuhy krku
      const ty = nutY - Math.min(16, fl * 0.5);
      x.beginPath(); x.moveTo(cx - 6, nutY - 4); x.lineTo(cx - 4, ty); x.quadraticCurveTo(cx, ty - 5, cx + 4, ty); x.lineTo(cx + 6, nutY - 4); x.closePath();
      x.fillStyle = "#121212"; x.fill(); x.strokeStyle = "rgba(255,255,255,.35)"; x.lineWidth = 0.8; x.stroke();
    }
    // hmatník: palisander, pri sláčikových eben
    const fb = FRETLESS[SET.inst] || scroll ? ["#1d1a19", "#0a0908"] : ["#3f2a1c", "#1f130b"];
    woodPaint(x, () => { x.beginPath(); x.rect(cx - fw / 2, nutY, fw, botY - nutY + 8); }, cx - fw / 2, cx + fw / 2, nutY, botY + 8, fb[0], fb[1], 0.73);
    if (!scroll) { x.fillStyle = "rgba(240,230,205,.55)"; x.fillRect(cx - fw / 2, nutY, 1, botY - nutY + 8); x.fillRect(cx + fw / 2 - 1, nutY, 1, botY - nutY + 8); }
    if (!FRETLESS[SET.inst] && !scroll || SET.inst === "gamba") {
      // perleťové bodky (gitary 3., 5., 7., 9.; mandolína a balalajka 5., 7., 10.)
      (shape === "mando" || shape === "bala" ? [5, 7, 10] : [3, 5, 7, 9]).forEach(f => {
        const y = (fretY(lay, f - 1) + fretY(lay, f)) / 2;
        if (y > botY - 4) return;
        const rr = Math.max(2.5, Math.min(4.5, fw * 0.05)), gp = x.createRadialGradient(cx - 1, y - 1, 0, cx, y, rr);
        gp.addColorStop(0, "#fffaf0"); gp.addColorStop(1, "#cfc4ad");
        x.fillStyle = gp; x.beginPath(); x.arc(cx, y, rr, 0, Math.PI * 2); x.fill();
      });
      for (let f = 1; f <= 10; f++) {
        const y = fretY(lay, f);
        if (y > botY) break;
        x.fillStyle = "rgba(0,0,0,.45)"; x.fillRect(cx - fw / 2, y + 1, fw, 1.5);
        x.fillStyle = "#b9b6ae"; x.fillRect(cx - fw / 2, y - 1, fw, 2);
        x.fillStyle = "rgba(255,255,255,.75)"; x.fillRect(cx - fw / 2, y - 1, fw, 0.8);
      }
    }
    // nultý pražec (kosť)
    const gn = x.createLinearGradient(0, nutY - 4, 0, nutY + 2); gn.addColorStop(0, "#fbf5e4"); gn.addColorStop(1, "#c9bd9e");
    x.fillStyle = gn; x.fillRect(cx - fw / 2 - 1, nutY - 4, fw + 2, 5);
    // kapodaster: gumená lišta s kovovou svorkou cez celý hmatník
    if (lay.capo && lay.capoY < botY) {
      const y = lay.capoY, gc = x.createLinearGradient(0, y - 5, 0, y + 5);
      gc.addColorStop(0, "#4a4d52"); gc.addColorStop(0.5, "#1c1d20"); gc.addColorStop(1, "#090a0b");
      x.save(); x.shadowColor = "rgba(0,0,0,.5)"; x.shadowBlur = 6; x.shadowOffsetY = 2;
      x.fillStyle = gc; x.beginPath(); x.rect(cx - fw / 2 - 9, y - 5, fw + 18, 10); x.fill(); x.restore();
      const gm = x.createLinearGradient(0, y - 3, 0, y + 3); gm.addColorStop(0, "#f2f3f5"); gm.addColorStop(1, "#7b8188");
      x.fillStyle = gm; x.fillRect(cx - fw / 2 - 14, y - 3, 8, 6); x.fillRect(cx + fw / 2 + 6, y - 3, 8, 6);
    }
    // mandolína: mechaniky každej strany sú na spoločnej kovovej doštičke
    if (shape === "mando") [-1, 1].forEach(s => {
      const ys = pegs.filter(p => p && (p.left ? -1 : 1) === s).flatMap(p => [p.y, p.y2]);
      if (!ys.length) return;
      const hw = Math.max(5, lay.r * 0.75), y0 = Math.min.apply(null, ys) - hw - 3, y1 = Math.max.apply(null, ys) + hw + 3, ex = cx + s * headW / 2;
      const gpl = x.createLinearGradient(ex - 5, 0, ex + 5, 0); gpl.addColorStop(0, "#80868d"); gpl.addColorStop(0.5, "#e9ebee"); gpl.addColorStop(1, "#80868d");
      x.fillStyle = gpl; x.fillRect(s > 0 ? ex - 2 : ex - 8, y0, 10, y1 - y0);
    });
    // mechaniky: kolíky na hlave, prevody na boku, pri slimáku drieky naprieč dutinou
    pegs.forEach((p, i) => {
      if (!p) return;
      const s = p.left ? -1 : 1;
      if (p.neck) {
        const ex = cx + s * (fw / 2 + 3);
        x.fillStyle = "#8d9299"; x.fillRect(Math.min(p.x, ex), p.y - 1.5, Math.abs(ex - p.x), 3);
        return;
      }
      if (scroll) {
        const ct = top + Math.max(12, headW * 0.32) * 0.8, iw = (fw / 2 - 5) + ((headW - fw) / 2) * (nutY - 6 - p.y) / (nutY - 6 - ct), ex = cx + s * headW / 2;
        x.strokeStyle = "#2a1a12"; x.lineWidth = 4; x.beginPath(); x.moveTo(cx - s * iw, p.y); x.lineTo(p.x - s * lay.r, p.y); x.stroke();
        x.strokeStyle = "rgba(255,240,220,.18)"; x.lineWidth = 1; x.beginPath(); x.moveTo(cx - s * iw, p.y - 1.2); x.lineTo(p.x - s * lay.r, p.y - 1.2); x.stroke();
        x.fillStyle = "#1a110c"; x.beginPath(); x.ellipse(ex + s * 3, p.y, 2.5, 4.5, 0, 0, Math.PI * 2); x.fill();
        return;
      }
      const ex = cx + s * headW / 2, hw = Math.max(5, lay.r * 0.75);
      [p.y, p.y2].forEach(y => {
        if (y === null || y === undefined) return;
        const gh = x.createLinearGradient(0, y - hw, 0, y + hw); gh.addColorStop(0, "#f3f4f6"); gh.addColorStop(0.5, "#9ea4ab"); gh.addColorStop(1, "#5d636a");
        x.fillStyle = "#7d838a"; x.fillRect(Math.min(ex, p.x), y - 1.5, Math.abs(p.x - ex), 3);
        x.fillStyle = gh; x.beginPath(); x.rect(s > 0 ? ex - 1 : ex - 7, y - hw, 8, hw * 2); x.fill();
        // kolík na hlave
        const gp = x.createRadialGradient(p.post - 1, y - 1, 0, p.post, y, 4);
        gp.addColorStop(0, "#ffffff"); gp.addColorStop(0.6, "#b3b8be"); gp.addColorStop(1, "#5f656c");
        x.fillStyle = "rgba(0,0,0,.35)"; x.beginPath(); x.arc(p.post + 0.8, y + 1, 4.2, 0, Math.PI * 2); x.fill();
        x.fillStyle = gp; x.beginPath(); x.arc(p.post, y, 3.8, 0, Math.PI * 2); x.fill();
      });
    });
  }
  // Smer otáčania pri zvolenej strune. Gitarové mechaniky: struna ide z vnútornej strany kolíka, takže na ľavej strane
  // hlavy sa kolík pri priťahovaní točí proti smeru hodín, na pravej v smere (pri pohľade spredu). Sláčikové nástroje:
  // hlavička kolíka sa pri priťahovaní točí smerom k slimáku (hore), pri povoľovaní k sebe (dole).
  function turnArrow(x, lay, p, tighten, col) {
    x.save(); x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 2; x.lineCap = "round";
    const head = (hx, hy, ang) => { x.beginPath(); x.moveTo(hx, hy); x.lineTo(hx - 6 * Math.cos(ang - 0.5), hy - 6 * Math.sin(ang - 0.5)); x.lineTo(hx - 6 * Math.cos(ang + 0.5), hy - 6 * Math.sin(ang + 0.5)); x.closePath(); x.fill(); };
    if (lay.shape === "scroll" && !p.neck) {
      const ax = p.x + (p.left ? -1 : 1) * (lay.r * 1.2 + 9), dir = tighten ? -1 : 1, y1 = p.y - dir * 9, y2 = p.y + dir * 9;
      x.beginPath(); x.moveTo(ax, y1); x.lineTo(ax, y2); x.stroke();
      head(ax, y2 + dir * 2, dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    } else {
      // oblúk okolo kolíka na hlave (pri kolíku na krku bendža okolo hlavičky)
      const cx = p.neck ? p.x : p.post, rr = p.neck ? lay.r + 5 : 9;
      const ccw = p.left === tighten, a0 = -Math.PI * 0.85, a1 = Math.PI * 0.35;
      x.beginPath(); x.arc(cx, p.y, rr, ccw ? a1 : a0, ccw ? a0 : a1, ccw); x.stroke();
      const ae = ccw ? a0 : a1, hx = cx + rr * Math.cos(ae), hy = p.y + rr * Math.sin(ae);
      head(hx, hy, ae + (ccw ? -Math.PI / 2 : Math.PI / 2));
    }
    x.restore();
  }
  function drawInst() {
    const cv = $("#t-inst"), tu = curTuning();
    if (!cv || !cv.getContext || !tu) return;
    const w = Math.round(cv.clientWidth || 300), H = instH(cv), dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(H * dpr); }
    const x = cv.getContext("2d"), c = instColors(), n = tu.notes.length;
    const shape = instShape(n);
    const lay = instLayout(n, shape, w, H), { cx, nutY, botY, fw, sx, pegs, r } = lay;
    // statická časť zo zásobníka
    const key = [SET.inst, tu.notes.join(), w, H, dpr, shape, lay.capo, SET.lefty].join("|");
    if (instCache.key !== key || !instCache.cv) {
      const sc = document.createElement("canvas");
      sc.width = cv.width; sc.height = cv.height;
      const sx2 = sc.getContext && sc.getContext("2d");
      if (sx2) { sx2.setTransform(dpr, 0, 0, dpr, 0, 0); drawInstStatic(sx2, lay, n); instCache = { key, cv: sc }; } else instCache = { key: "", cv: null };
    }
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, cv.width, cv.height);
    if (instCache.cv) x.drawImage(instCache.cv, 0, 0);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const act = VIS.active, col = VIS.ok ? c.good : VIS.live ? c.warn : c.lamp, scroll = shape === "scroll";
    const top = Math.max.apply(null, tu.notes), bow = scroll || FRETLESS[SET.inst];
    x.textAlign = "center"; x.textBaseline = "middle"; x.lineCap = "round";
    tu.notes.forEach((m, i) => {
      const p = pegs[i], on = i === act, sX = sx(i), y0 = p.neck ? Math.max(p.y, lay.capoY) : nutY, yv = p.neck ? y0 : lay.capoY;
      // hrúbka podľa výšky tónu; hlboké struny sú opradené (bronz), pri sláčikových matný kov
      // balalajka: dve nižšie struny sú nylonové (hrubšie, svetlé)
      const nylon = shape === "bala" && m < top;
      const lw = nylon ? 1.7 : Math.max(0.7, Math.min(3.2, 0.7 + (top - m) * 0.055 + Math.max(0, 60 - top) * 0.03));
      const wound = !bow && !nylon && m < 55, base = bow ? "#cfc8ba" : nylon ? "#ece4cf" : wound ? "#c4ab78" : "#e4e7eb";
      // mandolína: zbor dvoch strún tesne vedľa seba, každá zo svojho kolíka
      const dd = Math.min(3, fw / n * 0.17), subs = p.y2 !== null && p.y2 !== undefined ? [[-dd, p.y], [dd, p.y2]] : [[0, p.y]];
      const strokeStr = (path, shadow) => {
        if (shadow && !on) { x.save(); x.translate(1.2, 1.4); path(); x.strokeStyle = "rgba(0,0,0,.4)"; x.lineWidth = lw; x.stroke(); x.restore(); }
        path();
        if (on) { x.save(); x.shadowColor = col; x.shadowBlur = 8; x.strokeStyle = col; x.lineWidth = Math.max(2, lw + 0.6); x.stroke(); x.restore(); return; }
        x.strokeStyle = base; x.lineWidth = lw; x.stroke();
        if (wound && lw > 1.3) { x.save(); x.setLineDash([0.9, 1.5]); x.strokeStyle = "rgba(60,40,15,.55)"; x.lineWidth = lw * 0.85; x.stroke(); x.restore(); }
      };
      // struna od kolíka k nultému pražcu
      subs.forEach(([o, py]) => strokeStr(() => {
        x.beginPath();
        if (p.neck) { x.moveTo(cx + (p.left ? -1 : 1) * (fw / 2 + 3), p.y); x.lineTo(sX, p.y); }
        else if (scroll) { x.moveTo(sX, p.y); x.lineTo(sX, nutY - 3); }
        else { x.moveTo(p.post, py); x.lineTo(sX + o, nutY - 3); }
      }, false));
      if (p.neck) { x.fillStyle = "#d9d4c6"; x.beginPath(); x.arc(sX, p.y, 2.2, 0, Math.PI * 2); x.fill(); }
      // hlavička kolíka s názvom tónu
      const kx = r * (scroll ? 1.2 : 1.08), ky = r * (scroll ? 1.02 : 1);
      subs.forEach(([, py]) => {
        if (on) { x.save(); x.shadowColor = col; x.shadowBlur = 10; x.fillStyle = col; x.beginPath(); x.ellipse(p.x, py, kx, ky, 0, 0, Math.PI * 2); x.fill(); x.restore(); }
        else {
          const gk = x.createLinearGradient(p.x, py - ky, p.x, py + ky);
          if (scroll) { gk.addColorStop(0, "#4a3a32"); gk.addColorStop(0.45, "#1d1512"); gk.addColorStop(1, "#0c0807"); }
          else { gk.addColorStop(0, "#fbfbfc"); gk.addColorStop(0.5, "#c3c8ce"); gk.addColorStop(1, "#80868d"); }
          x.save(); x.shadowColor = "rgba(0,0,0,.45)"; x.shadowBlur = 4; x.shadowOffsetY = 1.5;
          x.fillStyle = gk; x.beginPath(); x.ellipse(p.x, py, kx, ky, 0, 0, Math.PI * 2); x.fill(); x.restore();
        }
        if (UI.tuned[i] && !on) { x.strokeStyle = c.good; x.lineWidth = 2; x.beginPath(); x.ellipse(p.x, py, kx + 1.5, ky + 1.5, 0, 0, Math.PI * 2); x.stroke(); }
        x.fillStyle = on ? c.ink : scroll ? "#f3ede3" : "#1b1e23"; x.font = "700 " + Math.round(r * 0.95) + "px " + c.font;
        x.fillText(P.noteName(m, nopts()).letter, p.x, py + 0.5);
      });
      // pri zvolenej strune: kam otočiť
      if (on && VIS.live && !VIS.ok) {
        // nad kolíkom, ale celý text vždy v plátne
        const lbl = T(VIS.cents < 0 ? "pegUp" : "pegDown");
        x.fillStyle = col; x.font = "600 11px " + c.font;
        const tw = x.measureText(lbl).width;
        x.fillText(lbl, Math.max(tw / 2 + 2, Math.min(w - tw / 2 - 2, p.x)), p.y - r - 8);
        turnArrow(x, lay, p, VIS.cents < 0, col);
      }
      // struna na hmatníku; zvolená sa vlní
      const spacing = fw / n, A = on ? VIS.amp * Math.min(8, spacing * (subs.length > 1 ? 0.3 : 0.42)) : 0;
      subs.forEach(([o]) => strokeStr(() => {
        x.beginPath();
        x.moveTo(sX + o, y0);
        if (!A) x.lineTo(sX + o, botY + 8);
        else for (let s = 0; s <= 1.0001; s += 0.0125) {
          const off = A * Math.sin(Math.PI * s) * Math.sin(2 * Math.PI * 5 * s - VIS.phase), Y = yv + s * (botY + 8 - yv);
          x.lineTo(sX + o + off, Y);
        }
      }, true));
    });
  }
  // Animácia beží len počas ladenia na karte Ladiť.
  function animFrame(t) {
    raf = 0;
    if (!L || UI.tab !== "tune" || !($("#t-inst") || $("#t-strobe"))) return;
    const dt = Math.min(60, VIS.t ? t - VIS.t : 16);
    VIS.t = t;
    // výchylka sa plynulo blíži k hlasitosti; posun vlny podľa centov (±50 ¢ ≈ 2,5 vlny za sekundu)
    VIS.amp += (VIS.target - VIS.amp) * Math.min(1, dt / 120);
    if (!reduceMotion.matches && VIS.live) VIS.phase += Math.max(-50, Math.min(50, VIS.cents)) * 0.0011 * dt;
    if (reduceMotion.matches) VIS.amp = VIS.target ? 0.5 : 0;
    drawCanvas();
    raf = requestAnimationFrame(animFrame);
  }
  function animStart() {
    if (!raf && typeof requestAnimationFrame === "function" && canvasView()) { VIS.t = 0; raf = requestAnimationFrame(animFrame); }
  }
  // údaje z detektora (volá show() každých 70 ms)
  function feedInst(s, db, active, c, ok) {
    VIS.active = active; VIS.cents = c; VIS.ok = ok; VIS.live = !!(s && s.live);
    VIS.target = s ? Math.max(0.15, Math.min(1, (db + 62) / 40)) * (s.live ? 1 : 0.5) : 0;
    animStart();
  }
  function resetVis() { VIS.active = -1; VIS.live = false; VIS.target = 0; VIS.amp = 0; VIS.ok = false; }
  const drawCanvas = () => { if (instView()) drawInst(); else if (strobeView()) drawStrobe(); };
  // Stroboskop: tri rady pásov (hrubé, stredné, jemné) sa posúvajú rýchlosťou úmernou odchýlke –
  // doprava = vysoko, doľava = nízko. Naladený tón pásy zastaví; jemný rad ukáže aj malú odchýlku.
  function drawStrobe() {
    const cv = $("#t-strobe");
    if (!cv || !cv.getContext) return;
    const w = Math.round(cv.clientWidth || 300), H = instH(cv), dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(H * dpr); }
    const x = cv.getContext("2d"), c = instColors(), col = VIS.ok ? c.good : VIS.live ? c.warn : c.lamp;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, w, H);
    const rows = [[56, 1], [28, 2], [14, 4]], gap = 8, rh = Math.min(70, (H - 20 - gap * 2) / 3), y0 = (H - rh * 3 - gap * 2) / 2;
    const a = VIS.live ? 0.35 + 0.65 * Math.min(1, VIS.amp) : 0.18;
    rows.forEach(([per, mult], k) => {
      const y = y0 + k * (rh + gap), off = ((VIS.phase * 3 * mult) % per + per) % per;
      x.save(); x.beginPath(); x.rect(0, y, w, rh); x.clip();
      x.fillStyle = "rgba(127,127,127,.10)"; x.fillRect(0, y, w, rh);
      x.globalAlpha = a; x.fillStyle = col;
      for (let bx = -per + off; bx < w; bx += per) x.fillRect(bx, y, per / 2, rh);
      x.restore();
    });
    // stred a okraje
    x.fillStyle = "rgba(127,127,127,.55)"; x.fillRect(w / 2 - 1, y0 - 6, 2, rh * 3 + gap * 2 + 12);
  }

  // ikony zobrazení a kapodastra (čiary v štýle ikon lišty)
  const svgI = d => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + "</svg>";
  const VIEW_ICONS = {
    instrument: svgI('<path d="M15 3l6 6"/><path d="M13.5 10.5l4-4"/><path d="M11 9.5c-1.7-.9-4-.5-5.3.8-.9.9-.9 2-1.5 2.6-1.3 1.2-1.6 2.7-.5 4.3 1.6 1.9 4 1.7 5.2.5.6-.6 1.7-.6 2.6-1.5 1.3-1.3 1.7-3.6.8-5.3"/><path d="M8 13.5l2.5 2.5"/>'),
    gauge: svgI('<path d="M3 15h18"/><path d="M6 12v6M9 13.5v3M15 13.5v3M18 12v6"/><rect x="10.5" y="7" width="3" height="12" rx="1.5"/>'),
    strobe: svgI('<path d="M3 6h3M9 6h3M15 6h3M5 12h3M11 12h3M17 12h3M3 18h3M9 18h3M15 18h3"/>')
  };
  const CAPO_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16" style="stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round"><path d="M4 9h16"/><path d="M6 5v14M12 5v14M18 5v14"/></svg>';
  const STAGE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16" style="stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  // Pódium: len veľký tón, stupnica, struny a tlačidlo – čierne pozadie, všetko ostatné je skryté
  function viewStage() {
    const tu = curTuning();
    let h = '<div class="tune-a"><div class="view-row"><span></span><button class="capo-btn" data-act="stage" type="button" aria-pressed="true" aria-label="' + esc(T("stageOff")) + '" title="' + esc(T("stageOff")) + '">' + STAGE_ICON + "✕</button></div></div>";
    h += '<div class="gauge" id="t-gauge" data-state="' + (L ? "listen" : "idle") + '"><div class="note" id="t-note">–</div>' +
      '<div class="readout"><span id="t-cents"></span><span id="t-hz"></span></div>' + gaugeSvg() +
      '<p class="status" id="t-status" aria-live="polite">' + T(L ? (tu ? "playString" : "playNote") : "tapStart") + '</p><p class="heard" id="t-heard"></p>' +
      '<div class="level" aria-hidden="true"><i id="t-level"></i></div></div><div class="tune-b">';
    if (tu) h += '<div id="t-strings">' + stringsHtml(-1) + "</div>";
    return h + '<button class="btn big" data-act="listen" type="button" id="t-listen">' + T(L ? "stop" : "startTuning") + "</button></div>";
  }
  function sugCard() {
    const s = UI.sug, ins = s && instById(s.inst), t = ins && ins.tunings.find(x => x.id === s.tuning);
    if (!t) return "";
    return '<div class="card sug"><p class="small">' + T("sugText", { name: "<b>" + esc(ins.name + " · " + t.name) + "</b>" }) + "</p>" +
      '<div class="row"><button class="btn" data-act="sugYes" type="button" style="flex:1">' + T("sugYes") + '</button><button class="btn ghost" data-act="sugNo" type="button">' + T("sugNo") + "</button></div></div>";
  }
  function viewTune() {
    if (UI.stage) return viewStage();
    const ins = curInst(), tu = curTuning();
    // tune-a / tune-b: na výšku sa nezobrazia (display: contents), na šírku sú pravý stĺpec vedľa ladičky
    let h = '<div class="tune-a"><button class="inst-btn" data-goto="inst" type="button"><span class="ico">' + ins.icon + '</span><span class="txt"><span class="eyebrow">' + T("instrument") + '</span><b>' +
      esc(ins.name) + '</b><span class="small muted">' + (tu ? esc(tu.name) + " · " + esc(notesText(tu.notes)) : esc(T("transposeSummary", { t: transLetter(transpose()), hz: SET.a4 }))) +
      (temperLabel() ? " · " + esc(temperLabel()) : "") + (capoOf() ? " · " + esc(T("capoN", { n: capoOf() })) : "") + (harmOf() ? " · " + esc(T("harmShort" + harmOf())) : "") +
      '</span></span><span class="chev">›</span></button>';
    const iv = canvasView(), cur = curView(), vs = viewsFor();
    // prepínač zobrazenia pre tento nástroj (ikony, názov pre čítačku a ako tip)
    h += '<div class="view-row"><div class="seg view-seg" role="group" aria-label="' + esc(T("viewLabel")) + '" style="--n:' + vs.length + '">' +
      vs.map(v => { const t = T({ instrument: "viewInstrument", gauge: "viewGauge", strobe: "viewStrobe" }[v]);
        return '<button data-view="' + v + '" type="button" aria-pressed="' + (cur === v) + '" title="' + esc(t) + '">' + VIEW_ICONS[v] + '<span class="sr">' + t + "</span></button>"; }).join("") + "</div>";
    // kapodaster priamo pri nástroji: tlačidlo otvorí výber pražca
    h += '<span class="vr-r">';
    if (CAPO_INST.includes(SET.inst) && tu) h += '<button class="capo-btn" data-act="capoPick" type="button" aria-pressed="' + (capoOf() > 0) + '" aria-label="' +
      esc(capoOf() ? T("capoN", { n: capoOf() }) : T("capoOff")) + " – " + esc(T("capoLabel")) + '">' + CAPO_ICON + T("capoShort") + " " + (capoOf() || "–") + "</button>";
    h += '<button class="capo-btn" data-act="stage" type="button" aria-pressed="false" aria-label="' + esc(T("stageOn")) + '" title="' + esc(T("stageOn")) + '">' + STAGE_ICON + "</button></span>";
    h += "</div></div>";
    h += '<div class="gauge' + (iv ? " instview" : "") + (cur === "strobe" ? " strobe" : "") + '" id="t-gauge" data-state="' + (L ? "listen" : "idle") + '">' + (iv ? '<div class="iv-top">' : "") +
      '<div class="note" id="t-note">–</div>' + (iv ? "<div>" : "") +
      '<div class="readout"><span id="t-cents"></span><span id="t-hz"></span></div>' + (iv ? "" : gaugeSvg()) +
      '<p class="status" id="t-status" aria-live="polite">' + T(L ? (tu ? "playString" : "playNote") : "tapStart") + "</p>" + (iv ? "</div></div>" : "") +
      '<p class="heard" id="t-heard"></p>' +
      (L && !iv ? traceSvg() : "") +
      (cur === "instrument" ? '<canvas id="t-inst" class="inst-canvas" height="' + INST_H + '" role="img" aria-label="' + esc(T("instCanvas")) + '"></canvas>' : "") +
      (cur === "strobe" ? '<canvas id="t-strobe" class="inst-canvas" height="' + INST_H + '" role="img" aria-label="' + esc(T("strobeCanvas")) + '"></canvas>' : "") +
      '<div class="level" aria-hidden="true"><i id="t-level"></i></div></div><div class="tune-b">';
    h += sugCard();
    if (tu) h += '<div id="t-strings">' + stringsHtml(-1) + '</div><p class="small muted" id="t-hint">' + stringsHint() + "</p>";
    h += '<button class="btn big" data-act="listen" type="button" id="t-listen">' + T(L ? "stop" : "startTuning") + "</button>";
    h += '<div class="links">';
    if (canChords()) h += '<button class="link" data-act="chords" type="button">' + T("chLink") + "</button>";
    if (canIntonation()) h += '<button class="link" data-act="inton" type="button">' + T("intonLink") + "</button>";
    h += '<button class="link" data-act="sing" type="button">' + T("singLink") + "</button></div>";
    if (!L) h += stringsCard() + installCard();
    return h + "</div>";
  }

  // ---------- Mikrofón ----------
  let L = null;          // bežiace počúvanie: { ctx, stream, an, buf, tracker, range, timer, inTune, trace }
  let starting = false;
  let wake = null;
  // Počas ladenia a metronómu obrazovka nezhasne: v natívnej appke cez KeepAwake (WebView nepozná Wake Lock), inak cez Wake Lock API.
  async function requestWake() {
    if (wake) return;
    const KA = plugin("KeepAwake");
    if (KA) { try { wake = { release: () => KA.allowSleep() }; await KA.keepAwake(); } catch (e) { wake = null; } return; }
    try { if ("wakeLock" in navigator) { const w = await navigator.wakeLock.request("screen"); wake = w; w.addEventListener("release", () => { if (wake === w) wake = null; }); } } catch (e) { wake = null; }
  }
  // obrazovku pustíme, až keď nebeží ani ladenie, ani metronóm
  function releaseWake() {
    if (L || M || !wake) return;
    const w = wake; wake = null;
    Promise.resolve().then(() => w.release()).catch(() => {});
  }
  // Krátke zavibrovanie (struna naladená, meranie hotové): v natívnej appke plugin Haptics (funguje aj na iPhone), inak vibrate.
  function buzz() {
    const H = plugin("Haptics");
    if (H && H.impact) { Promise.resolve().then(() => H.impact({ style: "MEDIUM" })).catch(() => {}); return; }
    try { if (navigator.vibrate) navigator.vibrate(40); } catch (e) { /* nič */ }
  }
  function analysisRange() {
    if (UI.mode === "calib") return P.rangeFor(null, 440);
    if (UI.mode === "sing" || UI.mode === "ear") return { minHz: 65, maxHz: 1100 };     // ľudský hlas (C2 až C6)
    if (UI.mode === "inton") return UI.ion && UI.ion.midi ? P.rangeFor([UI.ion.midi + 12], SET.a4) : P.rangeFor(null, SET.a4);
    const tu = curTuning();
    return P.rangeFor(tu ? tu.notes : null, SET.a4);
  }
  async function startListening() {
    if (L || starting) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !P) {
      infoModal(T("micNoTitle"), T(NATIVE ? "micNoNative" : "micNoText"));
      return;
    }
    starting = true;
    let stream;
    try {
      // bez potlačenia šumu a automatickej hlasitosti: tie by tón struny skresľovali
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      starting = false;
      infoModal(T("micDeniedTitle"), T(NATIVE ? "micDeniedNative" : "micDeniedText"));
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      try { await ctx.resume(); } catch (e) { /* nič */ }
      const an = ctx.createAnalyser();
      const range = analysisRange();
      an.fftSize = range.minHz < 45 ? 8192 : 4096;   // basy potrebujú dlhší úsek zvuku
      an.smoothingTimeConstant = 0;
      const src = ctx.createMediaStreamSource(stream);
      src.connect(an);
      L = { ctx, stream, an, src, buf: new Float32Array(an.fftSize), tracker: new P.Tracker(), range, inTune: null, timer: null, trace: [] };
      L.timer = setInterval(tick, 70);
      requestWake();
    } catch (e) {
      stream.getTracks().forEach(t => t.stop());
      infoModal(T("startFailTitle"), T("startFailText"));
    } finally {
      starting = false;
    }
    if (UI.tab === "tune" && $("#sheet").hidden) render();
  }
  function stopListening() {
    if (!L) return;
    clearInterval(L.timer);
    try { L.src.disconnect(); } catch (e) { /* nič */ }
    L.stream.getTracks().forEach(t => t.stop());   // mikrofón sa hneď vypne (zhasne aj indikátor v systéme)
    L.ctx.close().catch(() => {});
    L = null;
    releaseWake();
    if (UI.tab === "tune" && $("#sheet").hidden) render();
  }
  // Mimo karty Ladiť sa tón nevyhodnocuje (šetrí batériu); mikrofón ostane otvorený len pri krátkom skoku do Nástroja.
  function pauseListening() {
    if (!L || !L.timer) return;
    clearInterval(L.timer); L.timer = null;
    L.tracker.reset(); L.inTune = null; L.trace = [];
  }
  function resumeListening() {
    if (L && !L.timer) L.timer = setInterval(tick, 70);
  }
  // Po zmene nástroja treba iný rozsah a dĺžku úseku – počúvanie reštartujeme.
  function restartListening() {
    if (!L) return;
    const range = analysisRange();
    L.range = range;
    const size = range.minHz < 45 ? 8192 : 4096;
    if (L.an.fftSize !== size) { L.an.fftSize = size; L.buf = new Float32Array(size); }
    L.tracker.reset(); L.inTune = null; L.trace = []; L.heard = []; L.sn = null;
  }
  // Dĺžka úseku zvuku: akord a ladenie v hluku potrebujú dlhší (presnejšie spektrum), basy stredný
  function sizeBuf(size) {
    if (L.an.fftSize === size && L.buf.length === size) return;
    L.an.fftSize = size; L.buf = new Float32Array(size);
  }

  const IN_TUNE_MS = 800;   // tak dlho musí struna znieť naladená, kým ju označíme ✓
  function tick() {
    if (!L) return;
    const now = Date.now();
    if (L.deaf && now < L.deaf) return;        // práve hrá pípnutie alebo hlas appky – nepočúvame samých seba
    // ladenie v hluku: pri zvolenej strune sa hľadá len tón okolo nej (v spektre dlhšieho úseku)
    const tu = UI.mode === "tune" ? curTuning() : null, focus = SET.noise && tu && UI.lock !== null && UI.lock < tu.notes.length;
    sizeBuf(UI.mode === "chord" ? 32768 : focus ? 16384 : L.range.minHz < 45 ? 8192 : 4096);
    L.an.getFloatTimeDomainData(L.buf);
    const db = P.levelDb(L.buf);
    if (UI.mode === "chord") { chordTick(db); return; }
    let r = null;
    if (db > GATE[SET.gate]) {
      if (focus) r = P.specPitch(L.buf, L.ctx.sampleRate, sHz(tu, UI.lock));
      else {
        r = P.detect(L.buf, L.ctx.sampleRate, L.range);
        if (r && r.clarity < 0.6) r = null;      // šum, viac tónov naraz
      }
    }
    const s = L.tracker.feed(now, r);
    if (UI.mode === "calib") calibTick(s);
    else if (UI.mode === "inton") intonTick(s);
    else if (UI.mode === "sing") singTick(s, now);
    else if (UI.mode === "ear") earTick(s, now);
    else show(s, db, now);
  }

  // Farba celej obrazovky podľa ladenia (ok / low / high); inak pozadie bez farby
  function tint(state) {
    const ph = $("#phone");
    if (!ph) return;
    const v = state === "ok" || state === "low" || state === "high" ? state : "";
    if ((ph.dataset.tune || "") === v) return;
    if (v) ph.dataset.tune = v; else delete ph.dataset.tune;
  }
  const setTxt = (sel, t) => { const e = $(sel); if (e && e.textContent !== t) e.textContent = t; };
  let lastStrKey = "";
  function show(s, db, now) {
    const g = $("#t-gauge");
    if (!g || !L) return;
    const lvl = $("#t-level");
    if (lvl) lvl.style.width = Math.max(0, Math.min(100, (db + 70) * 2)) + "%";
    const tu = curTuning();
    // struna po strune: bez zvolenej struny ladíme prvú nenaladenú
    if (tu && SET.stringMode === "next" && UI.lock === null) {
      const j = tu.notes.findIndex((m, i) => !UI.tuned[i]);
      if (j >= 0) UI.lock = j;
    }
    let state = "listen", note = "–", centsTxt = "", hzTxt = "", status = T(tu ? "playString" : "playNote"), heard = "", active = -1, c = 0;
    if (s) {
      const n = P.noteOf(s.hz, SET.a4);
      hzTxt = fmtHz(s.hz);
      if (tu) {
        if (UI.lock !== null) {
          // zvolená struna: oktáva (harmonická) sa prepočíta do oktávy struny
          active = UI.lock;
          const f = P.foldOctave(P.cents(s.hz, sHz(tu, active)));
          c = f.cents;
          heard = T(f.octaves ? "heardOctave" : "heard", { note: noteText(n.midi) });
        } else {
          active = P.nearestString(s.hz, tu.notes, SET.a4, (m, i) => sHz(tu, i)).index;
          c = P.cents(s.hz, sHz(tu, active));
          heard = T("heard", { note: noteText(n.midi) });
        }
        note = noteHtml(tu.notes[active]);
      } else {
        c = P.cents(s.hz, tHz(n.midi));
        note = noteHtml(n.midi + transpose().shift);
        if (transpose().shift) heard = T("sounding", { note: noteText(n.midi) });
      }
      centsTxt = Math.abs(c) >= 100 ? T("semitones", { v: (c > 0 ? "+" : "−") + dec(Math.abs(c) / 100, 1) }) : fmtCents(c);
      const ok = Math.abs(c) <= SET.tol;
      state = ok ? "ok" : c < 0 ? "low" : "high";
      status = T(ok ? "inTune" : tu ? (c < 0 ? "lowString" : "highString") : (c < 0 ? "low" : "high"));
      if (!s.live) heard = heard ? heard + " · " + T("fadingAfter") : T("fading");
      // struna naladená dostatočne dlho
      if (tu && ok && s.live) {
        if (!L.inTune || L.inTune.idx !== active) L.inTune = { idx: active, since: now };
        else if (now - L.inTune.since >= IN_TUNE_MS && !UI.tuned[active]) markTuned(active, tu);
      } else if (s.live) L.inTune = null;
    } else L.inTune = null;
    // graf odchýlky
    L.trace.push(s && s.live ? c : null);
    if (L.trace.length > TRACE_N) L.trace.shift();
    const tr = $("#t-trace");
    if (tr) tr.setAttribute("d", tracePath(L.trace));
    g.setAttribute("data-state", state);
    if (canvasView()) feedInst(s, db, active, c, Math.abs(c) <= SET.tol);
    const nd = $("#t-needle");
    if (nd) nd.style.transform = "translateX(" + (s ? Math.max(-50, Math.min(50, c)) * SPC : 0).toFixed(1) + "px)";
    tint(state);
    announce(state, !!(s && s.live), now);
    hearNote(s, tu);
    if (!L) return;
    const ne = $("#t-note");
    if (ne && ne.innerHTML !== note) ne.innerHTML = note;
    setTxt("#t-cents", centsTxt); setTxt("#t-hz", hzTxt); setTxt("#t-status", status); setTxt("#t-heard", heard);
    const key = active + "|" + UI.lock + "|" + Object.keys(UI.tuned).join(",");
    if (tu && key !== lastStrKey) {
      lastStrKey = key;
      const st = $("#t-strings");
      if (st) {
        const old = st.querySelector(".strings"), top = old ? old.scrollTop : 0;
        st.innerHTML = stringsHtml(active);
        UI.just = null;
        // cimbal: mriežka tónov sa posúva, posun zachováme a znejúci tón ukážeme
        const g = st.querySelector(".strings.grid"), on = g && g.querySelector(".str.on");
        if (g) {
          g.scrollTop = top;
          if (on && (on.offsetTop < g.scrollTop || on.offsetTop + on.offsetHeight > g.scrollTop + g.clientHeight)) g.scrollTop = on.offsetTop - g.clientHeight / 2;
        }
      }
      setTxt("#t-hint", stringsHint());
    }
  }
  // ---------- Hlásenie stavu zvukom (bez pozerania na displej) ----------
  // Pípnutie: hlboký tón = nízko, vysoký = vysoko, dva stúpajúce = naladené. Hlas: len hlasy uložené v zariadení
  // (localService), aby sa text neposielal na cudzí server; ak taký hlas nie je, appka pípa.
  function localVoice() {
    try {
      const ss = window.speechSynthesis, l = I18.htmlLang().toLowerCase().slice(0, 2);
      return ss ? ss.getVoices().find(v => v.localService && String(v.lang).toLowerCase().indexOf(l) === 0) || null : null;
    } catch (e) { return null; }
  }
  const canSpeak = () => { try { return !!window.speechSynthesis && typeof window.SpeechSynthesisUtterance === "function"; } catch (e) { return false; } };
  function blip(hz, at, len) {
    const ctx = audioOut(), g = ctx.createGain(), o = ctx.createOscillator(), t = ctx.currentTime + at;
    o.type = "triangle"; o.frequency.value = hz;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.3, t + 0.01); g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + len + 0.02);
  }
  function sayState(state, now) {
    const v = SET.say === "voice" && canSpeak() ? localVoice() : null;
    try {
      if (v) {
        const u = new window.SpeechSynthesisUtterance(T(state === "ok" ? "inTune" : state)), l = L;
        u.voice = v; u.lang = v.lang; u.rate = 1.15;
        u.onend = u.onerror = () => { if (L === l && l) l.deaf = Date.now() + 250; };
        L.deaf = now + 2500;
        window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
        return;
      }
      if (state === "ok") { blip(880, 0, 0.1); blip(1174.7, 0.13, 0.14); L.deaf = now + 480; }
      else { blip(state === "low" ? 293.7 : 587.3, 0, 0.14); L.deaf = now + 340; }
    } catch (e) { /* bez zvuku */ }
  }
  // stav musí vydržať 0,4 s; nízko/vysoko sa opakuje každých 1,6 s, naladené zaznie raz
  function announce(state, live, now) {
    if (SET.say === "off" || !L) return;
    if (!live || state === "listen") { L.sayS = null; return; }
    if (!L.sayS || L.sayS.state !== state) { L.sayS = { state, since: now, done: false }; return; }
    if (L.sayS.done || now - L.sayS.since < 400 || now - (L.sayAt || 0) < 1600) return;
    L.sayS.done = state === "ok"; L.sayAt = now;
    sayState(state, now);
  }

  // ---------- Rozpoznanie nástroja ----------
  // Appka si pamätá posledné zahrané tóny. Keď aspoň dva nesedia na struny zvoleného ladenia a všetky sedia
  // na iné ladenie, ponúkne prepnutie. Platí len pri automatickom rozpoznávaní struny.
  function hearNote(s, tu) {
    if (!SET.suggest || UI.sugOff || UI.sug || !tu || UI.lock !== null || !s || !s.live || !L) { if (L) L.sn = null; return; }
    const m = Math.round(P.hzToMidi(s.hz, SET.a4));
    if (!L.sn || L.sn.m !== m) { L.sn = { m, hz: [s.hz] }; return; }
    L.sn.hz.push(s.hz);
    if (L.sn.hz.length !== 6) return;        // tón znie asi 0,4 s
    const hz = median(L.sn.hz);
    L.heard = (L.heard || []).filter(h => Math.abs(P.cents(h, hz)) > 60);
    L.heard.push(hz);
    if (L.heard.length > 4) L.heard.shift();
    if (L.heard.length < 3) return;
    const far = L.heard.filter(h => Math.abs(P.nearestString(h, tu.notes, SET.a4).cents) > 80).length;
    if (far < 2) return;
    // kandidáti: najprv iné ladenia tohto nástroja, potom ostatné nástroje
    const list = [];
    instruments().slice().sort((a, b) => (b.id === SET.inst) - (a.id === SET.inst)).forEach(ins => ins.tunings.forEach(t => {
      if (t.notes.length <= MAX_STRINGS && !(ins.id === SET.inst && t.id === SET.tuning)) list.push({ inst: ins.id, tuning: t.id, notes: t.notes });
    }));
    const k = P.guessTuning(L.heard, list, SET.a4);
    if (k < 0) return;
    UI.sug = { inst: list[k].inst, tuning: list[k].tuning };
    if ($("#sheet").hidden) render();
  }

  function markTuned(i, tu) {
    UI.tuned[i] = true;
    UI.just = i;     // krátke „pulznutie“ práve naladenej struny (len pri najbližšom prekreslení strún)
    buzz();
    const same = tu.notes.map((m, j) => m === tu.notes[i] ? j : -1).filter(j => j >= 0);
    same.forEach(j => { UI.tuned[j] = true; });   // rovnaké struny (napr. balalajka) naraz
    const all = tu.notes.every((m, j) => UI.tuned[j]);
    // struna po strune: ďalšia nenaladená struna (za touto, potom od začiatku)
    if (SET.stringMode === "next") {
      const order = tu.notes.map((m, j) => (i + 1 + j) % tu.notes.length);
      const next = order.find(j => !UI.tuned[j]);
      UI.lock = next === undefined ? null : next;
      if (L) { L.tracker.reset(); L.inTune = null; }
    }
    if (all) toast(T("allTuned"));
  }

  // ---------- Merania s mikrofónom v samostatnom okne (kalibrácia A4, intonácia) ----------
  // Okno si mikrofón zapne samo; ak už ladenie bežalo, po zavretí sa vráti k ladeniu.
  function startMode(mode) {
    UI.modeOwn = !L && !starting;
    UI.mode = mode;
    if (L) { restartListening(); resumeListening(); } else startListening();
  }
  function endMode() {
    if (UI.mode === "tune") return;
    const own = UI.modeOwn;
    UI.mode = "tune"; UI.cal = null; UI.ion = null; UI.sing = null; UI.modeOwn = false;
    if (UI.ch) UI.ch.on = false;
    if (own) stopListening();
    else if (L) { restartListening(); if (UI.tab !== "tune") pauseListening(); }
  }
  // Ustálený tón: aspoň 10 odčítaní za sebou (~0,7 s), ktoré sa líšia najviac o 4 centy. Vráti medián alebo null.
  function steady(st, s) {
    if (!s || !s.live) { st.vals = []; return null; }
    st.vals.push(s.hz);
    if (st.vals.length > 12) st.vals.shift();
    if (st.vals.length < 10) return null;
    const v = st.vals.slice().sort((a, b) => a - b);
    return P.cents(v[v.length - 1], v[0]) <= 4 ? v[v.length >> 1] : null;
  }

  // Kalibrácia A4: zahrá sa ľubovoľný tón (napr. A na klavíri), appka vypočíta, na aké A4 je nástroj naladený.
  function openCalib() {
    UI.cal = { vals: [], hz: null, res: null, out: false };
    startMode("calib");
    renderCalib();
  }
  function renderCalib() {
    const c = UI.cal;
    if (!c) return;
    let h = '<div class="sheet-top"><button class="icon-btn" data-act="closeCalib" type="button" aria-label="' + esc(T("back")) + '">←</button><span class="eyebrow">' + T("a4Label") + '</span><span style="width:38px"></span></div><div class="scroll">';
    h += '<div class="head"><h2>' + T("calTitle") + '</h2></div><div class="card"><p class="small">' + T("calText") + "</p></div>";
    h += '<div class="card measure"><div class="note" id="cal-note">' + (c.res ? noteHtml(c.res.midi) : "–") + '</div><div class="readout"><span id="cal-hz">' + (c.hz ? fmtHz(c.hz) : "") + "</span></div>" +
      '<p class="status" id="cal-res" aria-live="polite">' + (c.res ? T("calResult", { hz: c.res.a4 }) : c.out ? T("calOut") : T("calListen")) + "</p></div>";
    h += '<button class="btn big" data-act="calApply" type="button"' + (c.res ? "" : " disabled") + ">" + (c.res ? T("calApply", { hz: c.res.a4 }) : T("calWait")) + "</button>";
    h += '<button class="btn ghost" data-act="calAgain" type="button">' + T("measureAgain") + "</button></div>";
    showSheet(h, true);
  }
  function calibTick(s) {
    const c = UI.cal;
    if (!c) return;
    if (s && s.live) setTxt("#cal-hz", fmtHz(s.hz));
    if (c.res) return;                     // výsledok drží, kým sa nezmeria znova
    const hz = steady(c, s);
    if (!hz) return;
    c.hz = hz;
    c.res = P.calibrateA4(hz);
    c.out = !c.res;
    if (c.res) buzz();
    renderCalib();
  }

  // Intonácia (nástroje s pražcami): flažolet na 12. pražci a tón pritlačený na 12. pražci majú byť rovnaké.
  const canIntonation = () => { const tu = curTuning(); return !!tu && tu.notes.length <= MAX_STRINGS && P.FRETTED.includes(SET.inst) && !capoOf() && !harmOf(); };
  function openInton() {
    if (!canIntonation()) return;
    UI.ion = { idx: null, midi: null, step: "pick", harm: null, fret: null, vals: [], res: null };
    startMode("inton");
    renderInton();
  }
  function intonPick(i) {
    const tu = curTuning();
    if (!UI.ion || !tu || !(i >= 0 && i < tu.notes.length)) return;
    Object.assign(UI.ion, { idx: i, midi: tu.notes[i], step: "harm", harm: null, fret: null, vals: [], res: null });
    restartListening();
    renderInton();
  }
  function renderInton() {
    const o = UI.ion, tu = curTuning();
    if (!o || !tu) return;
    const n = tu.notes.length;
    let h = '<div class="sheet-top"><button class="icon-btn" data-act="closeSheet" type="button" aria-label="' + esc(T("close")) + '">✕</button><span class="eyebrow">' + T("intonEyebrow") + '</span><span style="width:38px"></span></div><div class="scroll">';
    h += '<div class="head"><h2>' + T("intonTitle") + '</h2></div><div class="card"><p class="small">' + T("intonText") + "</p></div>";
    h += '<div class="card"><span class="set-label">' + T("intonPick") + '</span><div class="strings' + (n > 7 ? " many" : "") + '" style="--n:' + n + ";--n2:" + Math.ceil(n / 2) + '">';
    tu.notes.forEach((m, i) => {
      h += '<button class="str' + (o.idx === i ? " lock" : "") + '" data-ion="' + i + '" type="button" aria-pressed="' + (o.idx === i) + '" aria-label="' + esc(T("stringAria", { n: n - i, note: noteText(m) })) + '"><span class="num">' + (n - i) + ".</span><b>" + noteHtml(m) + "</b></button>";
    });
    h += "</div></div>";
    if (o.step !== "pick") {
      const sn = n - o.idx;
      h += '<div class="card measure">';
      if (o.step === "harm") h += '<span class="eyebrow">1 / 2</span><p class="status">' + T("intonHarm", { n: sn }) + "</p>";
      else if (o.step === "fret") h += '<span class="eyebrow">2 / 2</span><p class="status">' + T("intonFret", { n: sn }) + "</p>";
      else {
        const cTxt = fmtCents(Math.abs(o.res.cents)).replace(/^[±+−]/, "");
        h += '<p class="status ' + (o.res.verdict === "ok" ? "good" : "warn") + '" aria-live="polite">' + T("inton_" + o.res.verdict, { c: cTxt }) + "</p>" +
          '<p class="small muted">' + T("intonValues", { h: fmtHz(o.harm), f: fmtHz(o.fret) }) + "</p>";
      }
      if (o.step !== "done") h += '<div class="readout"><span id="ion-hz"></span></div>';
      h += "</div>";
      if (o.step === "done") h += '<button class="btn ghost" data-act="ionAgain" type="button">' + T("measureAgain") + "</button>";
    }
    showSheet(h, true);
  }
  function intonTick(s) {
    const o = UI.ion;
    if (!o || o.step === "pick" || o.step === "done") return;
    setTxt("#ion-hz", s && s.live ? fmtHz(s.hz) : "");
    // medzi flažoletom a tónom na pražci musí struna stíchnuť (oba tóny majú rovnakú výšku)
    if (o.quiet !== undefined) { o.quiet = s && s.live ? 0 : o.quiet + 1; if (o.quiet < 4) return; delete o.quiet; }
    const hz = steady(o, s);
    if (!hz) return;
    if (o.step === "harm") { o.harm = hz; o.step = "fret"; o.quiet = 0; }
    else { o.fret = hz; o.step = "done"; o.res = P.intonation(o.harm, o.fret, 3); }
    o.vals = [];
    if (L) L.tracker.reset();              // ďalšie meranie až z nového tónu
    buzz();
    renderInton();
  }

  // ---------- Spev: výška hlasu v čase nad mriežkou poltónov ----------
  // Ukazuje posledných 8 sekúnd; mriežka sa posúva za hlasom. Nič sa neukladá.
  const SING_MS = 8000;
  function openSing() {
    UI.sing = { pts: [], c: null, st: {}, sum: false, last: null };
    startMode("sing");
    renderSing();
  }
  // Vyhodnotenie: pri každom držanom tóne priemerná odchýlka a ako dlho znel (prechody medzi tónmi sa nerátajú)
  function singSummary() {
    const st = UI.sing.st, notes = Object.keys(st).map(Number).filter(m => st[m].k >= 8).sort((a, b) => a - b);
    const k = notes.reduce((a, m) => a + st[m].k, 0);
    if (k < 28) return '<p class="small muted">' + T("singFew") + "</p>";
    const abs = notes.reduce((a, m) => a + st[m].abs, 0) / k, okShare = Math.round(100 * notes.reduce((a, m) => a + st[m].ok, 0) / k);
    let worst = notes[0];
    notes.forEach(m => { if (Math.abs(st[m].sum / st[m].k) > Math.abs(st[worst].sum / st[worst].k)) worst = m; });
    let h = '<p class="status">' + T("singAvg", { c: Math.round(abs), p: okShare }) + '</p><div class="sing-rows">';
    notes.forEach(m => {
      const c = st[m].sum / st[m].k, good = Math.abs(c) <= SET.tol;
      h += '<div class="sing-row' + (good ? " good" : "") + '"><b>' + noteHtml(m) + '</b><span class="small muted">' + dec(st[m].k * 0.07, 1) + ' s</span><span class="small">' + fmtCents(c) + (m === worst && !good ? " · " + T(c < 0 ? "low" : "high") : "") + "</span></div>";
    });
    return h + "</div>";
  }
  function renderSing() {
    const g = UI.sing;
    if (!g) return;
    let h = sheetTop(T("singEyebrow")) + '<div class="scroll sing"><div class="head"><h2>' + T("singTitle") + '</h2></div><p class="small muted">' + T("singText") + "</p>";
    if (g.sum) h += '<div class="card"><h3>' + T("singSumTitle") + "</h3>" + singSummary() + '<div class="row"><button class="btn ghost" data-act="singReset" type="button" style="flex:1">' + T("singReset") + '</button><button class="btn" data-act="singSum" type="button" style="flex:1">' + T("singBack") + "</button></div></div>";
    else h += '<div class="card measure"><div class="iv-top"><div class="note" id="sing-note">–</div><div><div class="readout"><span id="sing-cents"></span><span id="sing-hz"></span></div>' +
      '<p class="status" id="sing-status" aria-live="polite">' + T("singListen") + "</p></div></div>" +
      '<canvas id="sing-cv" class="sing-canvas" role="img" aria-label="' + esc(T("singCanvas")) + '"></canvas></div><button class="btn ghost" data-act="singSum" type="button">' + T("singSumBtn") + "</button>";
    showSheet(h + cancelBtn() + "</div>", true);
  }
  function singTick(s, now) {
    const g = UI.sing;
    if (!g || g.sum) return;
    if (s && s.live) {
      const m = P.hzToMidi(s.hz, SET.a4), n = Math.round(m), c = (m - n) * 100;
      // do vyhodnotenia ide len držaný tón (oproti minulému odčítaniu sa nepohol o viac ako 30 centov)
      if (g.last !== null && Math.abs(m - g.last) < 0.3) {
        const o = g.st[n] || (g.st[n] = { k: 0, sum: 0, abs: 0, ok: 0 });
        o.k++; o.sum += c; o.abs += Math.abs(c); if (Math.abs(c) <= SET.tol) o.ok++;
      }
      g.last = m;
      g.pts.push({ t: now, m });
      g.c = g.c === null ? m : g.c + (m - g.c) * 0.08;
      const ne = $("#sing-note"), html = noteHtml(n);
      if (ne && ne.innerHTML !== html) ne.innerHTML = html;
      setTxt("#sing-cents", fmtCents(c)); setTxt("#sing-hz", fmtHz(s.hz));
      setTxt("#sing-status", T(Math.abs(c) <= SET.tol ? "inTune" : c < 0 ? "low" : "high"));
    } else { g.last = null; setTxt("#sing-status", T("singListen")); }
    while (g.pts.length && now - g.pts[0].t > SING_MS) g.pts.shift();
    drawSing(now);
  }
  function drawSing(now) {
    const cv = $("#sing-cv"), g = UI.sing;
    if (!cv || !cv.getContext || !g) return;
    const w = Math.round(cv.clientWidth || 300), H = Math.round(cv.clientHeight || 260), dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(H * dpr); }
    const x = cv.getContext("2d"), c = instColors(), center = g.c === null ? 60 : g.c, ps = H / 15;   // 15 poltónov na výšku
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, H);
    const yOf = m => H / 2 - (m - center) * ps;
    x.font = "600 10px " + c.font; x.textBaseline = "middle"; x.textAlign = "left";
    for (let m = Math.floor(center - 8); m <= Math.ceil(center + 8); m++) {
      const y = yOf(m), cnote = ((m % 12) + 12) % 12 === 0, sharp = [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
      x.fillStyle = sharp ? "rgba(127,127,127,.07)" : "rgba(127,127,127,.0)"; x.fillRect(0, y - ps / 2, w, ps);
      x.fillStyle = cnote ? "rgba(127,127,127,.55)" : "rgba(127,127,127,.22)"; x.fillRect(28, y - 0.5, w - 28, 1);
      x.fillStyle = "rgba(127,127,127,.9)"; x.fillText(noteText(m), 2, y);
    }
    // krivka hlasu: zelená, kde je tón čistý, inde oranžová; medzera pri prestávke
    x.lineWidth = 3; x.lineCap = "round"; x.lineJoin = "round";
    let prev = null;
    g.pts.forEach(p => {
      const px = 28 + (w - 28) * (1 - (now - p.t) / SING_MS), py = yOf(p.m), dev = Math.abs(p.m - Math.round(p.m)) * 100;
      if (prev && p.t - prev.t < 250) {
        x.strokeStyle = dev <= SET.tol ? c.good : c.warn;
        x.beginPath(); x.moveTo(prev.x, prev.y); x.lineTo(px, py); x.stroke();
      }
      prev = { t: p.t, x: px, y: py };
    });
    if (prev && now - prev.t < 250) { x.fillStyle = c.lamp; x.beginPath(); x.arc(prev.x, prev.y, 4.5, 0, Math.PI * 2); x.fill(); }
  }

  // ---------- Akordy a kontrola všetkých strún naraz ----------
  // Hmaty sa počítajú pre zvolené ladenie (aj vlastné a s kapodastrom). Kontrola: po zabrnkaní appka zmeria
  // každú strunu podľa jej vlastnej harmonickej zložky; struny v oktáve sa odlíšiť nedajú (ukážu „?“).
  const canChords = () => { const tu = curTuning(); return !!tu && tu.notes.length >= 3 && tu.notes.length <= 7 && P.FRETTED.includes(SET.inst) && !harmOf(); };
  const CH_TYPES = ["maj", "m", "7", "m7", "maj7", "sus4", "sus2", "dim"];
  const chordName = (root, type) => P.noteName(60 + root, nopts()).letter + P.CHORD_SUFFIX[type];
  const sheetTop = (eyebrow, act) => '<div class="sheet-top"><button class="icon-btn" data-act="' + (act || "closeSheet") + '" type="button" aria-label="' + esc(T("close")) + '">✕</button><span class="eyebrow">' + eyebrow + '</span><span style="width:38px"></span></div>';
  const cancelBtn = () => '<button class="btn ghost" data-act="closeSheet" type="button">' + T("cancel") + "</button>";
  function openChords() {
    if (!canChords()) return;
    UI.ch = { root: -1, type: "maj", v: 0, on: false, res: null, hist: [] };     // root −1 = prázdne struny
    renderChords();
  }
  function chList() { const c = UI.ch, tu = curTuning(); return c.root < 0 ? [] : P.voicings(tu.notes, c.root, c.type); }
  function chFrets() {
    const c = UI.ch, tu = curTuning();
    if (c.root < 0) return tu.notes.map(() => 0);
    const v = chList()[c.v];
    return v ? v.frets : null;
  }
  // diagram hmatu: struny zvislo (najhrubšia vľavo, pri ľavákoch vpravo), 4 pražce
  function chordSvg(frets) {
    const n = frets.length, gap = 30, x0 = 34, y0 = 34, fh = 34, W = x0 * 2 + gap * (n - 1), H = y0 + 4 * fh + 12;
    const fr = frets.filter(f => f > 0), maxF = fr.length ? Math.max.apply(null, fr) : 0, base = maxF <= 4 ? 1 : Math.min.apply(null, fr);
    const xs = i => x0 + (SET.lefty ? n - 1 - i : i) * gap;
    let h = '<svg class="chord" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" aria-hidden="true">';
    h += base === 1 ? '<rect class="nut" x="' + (x0 - 2) + '" y="' + (y0 - 5) + '" width="' + (gap * (n - 1) + 4) + '" height="6" rx="2"/>' : '<text class="lbl" x="' + (x0 - 14) + '" y="' + (y0 + fh / 2 + 4) + '" text-anchor="end">' + base + "</text>";
    for (let r = 0; r <= 4; r++) h += '<line x1="' + x0 + '" y1="' + (y0 + r * fh) + '" x2="' + (x0 + gap * (n - 1)) + '" y2="' + (y0 + r * fh) + '"/>';
    frets.forEach((f, i) => {
      const x = xs(i);
      h += '<line x1="' + x + '" y1="' + y0 + '" x2="' + x + '" y2="' + (y0 + 4 * fh) + '"/>';
      if (f < 0) h += '<text class="lbl" x="' + x + '" y="' + (y0 - 12) + '" text-anchor="middle">×</text>';
      else if (f === 0) h += '<circle class="open" cx="' + x + '" cy="' + (y0 - 16) + '" r="5"/>';
      else h += '<circle class="dot" cx="' + x + '" cy="' + (y0 + (f - base + 0.5) * fh) + '" r="10"/>';
    });
    return h + "</svg>";
  }
  function chResHtml() {
    const c = UI.ch, tu = curTuning(), fr = chFrets();
    if (!c || !tu || !fr) return "";
    const n = tu.notes.length;
    return '<div class="strings' + (SET.lefty ? " lefty" : "") + '" style="--n:' + n + '">' + fr.map((f, i) => {
      const r = c.res && c.res[i], m = tu.notes[i] + Math.max(0, f);
      let cls = "", txt = "–", say = T("chNoHear");
      if (f < 0) { txt = "×"; say = T("chMuted"); }
      else if (r && r.unknown) { txt = "?"; say = T("chUnknown"); }
      else if (r) { cls = Math.abs(r.cents) <= SET.tol ? " ok" : r.cents < 0 ? " lo" : " hi"; txt = fmtCents(r.cents).replace(" ¢", ""); say = fmtCents(r.cents); }
      return '<div class="str res' + cls + '" role="img" aria-label="' + esc(T("stringN", { n: n - i }) + " " + (f < 0 ? "" : noteText(m)) + ": " + say) + '"><b>' + (f < 0 ? "×" : esc(P.noteName(m, nopts()).letter)) + '</b><span class="num">' + esc(txt) + "</span></div>";
    }).join("") + "</div>";
  }
  function chStatus() {
    const c = UI.ch;
    if (!c.on) return T("chIdle");
    const got = (c.res || []).filter(r => r && !r.unknown && !r.mute);
    if (!got.length) return T("chListen");
    const bad = got.filter(r => Math.abs(r.cents) > SET.tol).length;
    return bad ? Tn("chBad", bad) : T("chAllOk");
  }
  function renderChords() {
    const c = UI.ch, tu = curTuning();
    if (!c || !tu) return;
    const list = chList();
    if (c.v >= list.length) c.v = 0;
    const fr = chFrets();
    let h = sheetTop(T("chEyebrow")) + '<div class="scroll"><div class="head"><h2>' + T("chTitle") + "</h2></div>";
    h += '<div class="card"><button class="opt" data-chroot="-1" type="button" aria-pressed="' + (c.root < 0) + '"><span class="nm">' + T("chOpen") + '</span><span class="nt">' + esc(notesText(tu.notes)) + "</span></button>" +
      '<div class="tone-grid keys">' + Array.from({ length: 12 }, (_, p) => '<button class="tone" data-chroot="' + p + '" type="button" aria-pressed="' + (c.root === p) + '">' + esc(P.noteName(60 + p, nopts()).letter) + "</button>").join("") + "</div>";
    if (c.root >= 0) h += '<div class="seg" style="--n:4">' + CH_TYPES.map(t => '<button data-chtype="' + t + '" type="button" aria-pressed="' + (c.type === t) + '">' + esc(chordName(c.root, t)) + "</button>").join("") + "</div>";
    h += "</div>";
    if (c.root >= 0) {
      h += '<div class="card measure"><h3>' + esc(chordName(c.root, c.type)) + (capoOf() ? " · " + esc(T("capoN", { n: capoOf() })) : "") + "</h3>";
      if (fr) {
        h += chordSvg(fr) + '<p class="small muted">' + esc(fr.map(f => f < 0 ? "×" : f).join(" ")) + "</p>";
        if (list.length > 1) h += '<div class="row"><button class="btn ghost" data-act="chVar" data-d="-1" type="button" aria-label="' + esc(T("chPrev")) + '">‹</button><span class="small">' + (c.v + 1) + " / " + list.length +
          '</span><button class="btn ghost" data-act="chVar" data-d="1" type="button" aria-label="' + esc(T("chNext")) + '">›</button></div>';
      } else h += '<p class="small muted">' + T("chNone") + "</p>";
      h += "</div>";
    }
    if (fr) h += '<div class="card measure"><p class="status" id="ch-status" aria-live="polite">' + chStatus() + '</p><div id="ch-res">' + chResHtml() + "</div>" +
      '<button class="btn big" data-act="chCheck" type="button" style="align-self:stretch">' + T(c.on ? "stop" : "chCheck") + "</button></div>";
    h += '<p class="small muted">' + T("chHint") + "</p>" + cancelBtn() + "</div>";
    showSheet(h, true);
  }
  function chReset() { const c = UI.ch; c.res = null; c.hist = []; }
  function chordTick(db) {
    const c = UI.ch, tu = curTuning(), fr = c && c.on && tu ? chFrets() : null;
    if (!fr || db <= GATE[SET.gate]) return;                 // po doznení ostane posledný výsledok
    const hz = fr.map((f, i) => f < 0 ? 0 : sHz(tu, i) * Math.pow(2, f / 12));
    c.hist.push(P.chordCheck(L.buf, L.ctx.sampleRate, hz));
    if (c.hist.length > 5) c.hist.shift();
    // medián posledných meraní (aspoň dve), aby jeden zlý odhad nerozhodol
    c.res = hz.map((f, i) => {
      if (!f) return { mute: true };
      const vals = c.hist.map(x => x[i]).filter(x => x && !x.unknown).map(x => x.cents);
      if (vals.length >= 2) return { cents: median(vals) };
      return c.hist.some(x => x[i] && x[i].unknown) ? { unknown: true } : null;
    });
    const el = $("#ch-res"), html = chResHtml();
    if (el && el.innerHTML !== html) el.innerHTML = html;
    setTxt("#ch-status", chStatus());
  }

  // ---------- Tréning sluchu ----------
  // Intervaly: appka zahrá dva tóny za sebou, hádaš interval. Spev: appka zahrá tón, ty ho zaspievaš (v ľubovoľnej oktáve).
  // Počíta sa len skóre do zavretia okna, nič sa neukladá.
  const EAR_LEVELS = [[4, 5, 7, 12], [2, 3, 4, 5, 7, 9, 12], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]];
  const rnd = n => Math.floor(Math.random() * n);
  function openEar() {
    stopTone();
    UI.ear = { kind: "int", level: 0, q: null, ans: null, right: 0, total: 0, vals: [], deaf: 0 };
    earNext();
  }
  function earNext() {
    const e = UI.ear;
    if (!e) return;
    e.ans = null; e.vals = [];
    if (e.kind === "int") { const set = EAR_LEVELS[e.level]; e.q = { lo: 48 + rnd(13), iv: set[rnd(set.length)] }; }
    else e.q = { midi: 48 + rnd(13) };
    renderEar(); earPlay();
  }
  function earPlay() {
    const e = UI.ear;
    if (!e || !e.q) return;
    try {
      if (e.kind === "int") { blip(P.midiToHz(e.q.lo, SET.a4), 0, 0.6); blip(P.midiToHz(e.q.lo + e.q.iv, SET.a4), 0.7, 0.7); e.deaf = Date.now() + 1600; }
      else { blip(P.midiToHz(e.q.midi, SET.a4), 0, 1.1); e.deaf = Date.now() + 1400; }     // kým tón hrá, mikrofón ho neberie ako odpoveď
    } catch (err) { toast(T("toneFail")); }
    e.vals = [];
  }
  function earAnswer(right, extra) {
    const e = UI.ear;
    e.ans = Object.assign({ right }, extra); e.total++; if (right) e.right++;
    if (right) buzz();
    renderEar();
  }
  function earTick(s, now) {
    const e = UI.ear;
    if (!e || e.kind !== "sing" || e.ans || !e.q) return;
    if (now < e.deaf || !s || !s.live) { e.vals = []; return; }
    e.vals.push(s.hz);
    if (e.vals.length < 8) return;                           // asi 0,6 s držaného tónu
    const v = e.vals.slice(-8).sort((a, b) => a - b);
    if (P.cents(v[7], v[0]) > 60) return;
    const hz = v[4], d = P.cents(hz, P.midiToHz(e.q.midi, SET.a4)), c = d - 1200 * Math.round(d / 1200);
    earAnswer(Math.abs(c) <= 50, { cents: c, midi: Math.round(P.hzToMidi(hz, SET.a4)) });
  }
  function renderEar() {
    const e = UI.ear;
    if (!e) return;
    let h = sheetTop(T("earEyebrow")) + '<div class="scroll"><div class="head"><h2>' + T("earTitle") + "</h2></div>";
    h += '<div class="card"><div class="seg" style="--n:2">' + [["int", T("earInt")], ["sing", T("earSing")]].map(([k, l]) => '<button data-earkind="' + k + '" type="button" aria-pressed="' + (e.kind === k) + '">' + l + "</button>").join("") + "</div>";
    if (e.kind === "int") h += '<span class="small muted">' + T("earLevel") + '</span><div class="seg" style="--n:3">' + [0, 1, 2].map(l => '<button data-earlv="' + l + '" type="button" aria-pressed="' + (e.level === l) + '">' + (l + 1) + "</button>").join("") + "</div>";
    h += '<p class="small muted">' + T(e.kind === "int" ? "earIntText" : "earSingText") + "</p></div>";
    h += '<div class="card measure"><p class="status' + (e.ans ? (e.ans.right ? " good" : " warn") : "") + '" id="ear-status" aria-live="polite">';
    if (!e.ans) h += T(e.kind === "int" ? "earAskInt" : "earAskSing");
    else if (e.kind === "int") h += e.ans.right ? T("earRight") : T("earWrongInt", { name: esc(T("iv." + e.q.iv)) });
    else h += e.ans.right ? T("earRight") + " (" + fmtCents(e.ans.cents) + ")" : T("earWrongSing", { note: esc(noteText(e.q.midi)), sung: esc(noteText(e.ans.midi)) });
    h += "</p>";
    if (e.kind === "int") h += '<div class="opts ear-opts">' + EAR_LEVELS[e.level].map(iv => {
      const cls = e.ans && iv === e.q.iv ? " right" : e.ans && e.ans.pick === iv ? " wrong" : "";
      return '<button class="opt' + cls + '" data-eariv="' + iv + '" type="button"' + (e.ans ? " disabled" : "") + '><span class="nm">' + esc(T("iv." + iv)) + "</span></button>";
    }).join("") + "</div>";
    h += '<p class="small muted">' + T("earScore", { r: e.right, n: e.total }) + "</p>" +
      '<div class="row" style="align-self:stretch"><button class="btn ghost" data-act="earPlay" type="button" style="flex:1">' + T("earAgain") + '</button><button class="btn" data-act="earNext" type="button" style="flex:1">' + T("earNext") + "</button></div></div>";
    h += cancelBtn() + "</div>";
    showSheet(h, true);
  }

  // ---------- Nástroj ----------
  function viewInst() {
    let h = '<div class="head"><span class="eyebrow">' + T("choose") + "</span><h2>" + T("whatTune") + "</h2></div>";
    h += profilesCard();
    instruments().forEach(ins => {
      const sel = SET.inst === ins.id, open = UI.open === ins.id || (UI.open === null && sel);
      h += '<div class="card"><button class="inst-btn" style="padding:0;background:none;border:0" data-open="' + ins.id + '" type="button" aria-expanded="' + open + '">' +
        '<span class="ico">' + ins.icon + '</span><span class="txt"><b>' + esc(ins.name) + "</b>" +
        '<span class="small muted">' + instSummary(ins) + "</span></span>" + (sel ? '<span class="pick">' + T("selected") + "</span>" : '<span class="chev">' + (open ? "⌄" : "›") + "</span>") + "</button>";
      if (open) h += instBody(ins) + (sel ? instExtras(ins) : "");
      h += "</div>";
    });
    h += '<p class="small muted">' + T("instFoot") + "</p>";
    return h;
  }
  function instSummary(ins) {
    if (ins.id === "chromatic") return esc(T("anyNote", { t: transLetter(transpose()) }));
    if (ins.id === "custom") return esc(ins.tunings.length ? Tn("tuningsCount", ins.tunings.length) : T("createOwn"));
    const t = ins.tunings.length;
    return esc(t === 1 ? notesText(ins.tunings[0].notes) : Tn("tuningsCount", t));
  }
  function instBody(ins) {
    let h = "";
    if (ins.id === "chromatic") {
      h += '<p class="small">' + T("chromaInfo") + '</p><div class="opts">';
      P.TRANSPOSE.forEach(t => {
        const on = SET.inst === "chromatic" && SET.transpose === t.id;
        h += '<button class="opt" data-chroma="' + t.id + '" type="button" aria-pressed="' + on + '"><span class="nm">' + esc(transName(t)) + "</span></button>";
      });
      return h + "</div>";
    }
    h += '<div class="opts">';
    ins.tunings.forEach(t => {
      const on = SET.inst === ins.id && SET.tuning === t.id;
      h += '<button class="opt" data-inst="' + ins.id + '" data-tuning="' + esc(t.id) + '" type="button" aria-pressed="' + on + '"><span class="nm">' + esc(t.name) +
        (on ? '<span class="pick">' + T("tuningNow") + "</span>" : "") + '</span><span class="nt">' + esc(notesText(t.notes)) + "</span></button>";
      if (ins.id === "custom") h += '<div class="row small" style="justify-content:flex-start;gap:18px;margin:-2px 0 4px 4px"><button class="link" data-act="editCustom" data-id="' + t.id + '" type="button">' + T("edit") + '</button><button class="link" style="color:var(--bad)" data-act="askDelCustom" data-id="' + t.id + '" type="button">' + T("remove") + "</button></div>";
      // vstavané ladenie sa dá skopírovať do vlastných a upraviť (nie cimbal, ten má priveľa tónov)
      else if (on && t.notes.length <= MAX_STRINGS && SET.custom.length < MAX_CUSTOM) h += '<div class="row small" style="justify-content:flex-start;margin:-2px 0 4px 4px"><button class="link" data-act="copyCustom" data-ci="' + ins.id + '" data-ct="' + esc(t.id) + '" type="button">' + T("copyCustom") + "</button></div>";
    });
    h += "</div>";
    if (ins.id === "custom") {
      h += SET.custom.length < MAX_CUSTOM ? '<button class="btn ghost" data-act="newCustom" type="button">' + T("newCustom") + "</button>" : '<p class="small muted">' + T("maxCustom", { n: MAX_CUSTOM }) + "</p>";
    }
    return h;
  }
  // Pri zvolenom nástroji: kapodaster, flažolety a výmena strún
  function instExtras(ins) {
    let h = "";
    if (CAPO_INST.includes(ins.id)) {
      h += '<span class="set-label">' + T("capoLabel") + '</span><div class="seg capo-seg" style="--n:' + (CAPO_MAX + 1) + '">' +
        Array.from({ length: CAPO_MAX + 1 }, (_, k) => '<button data-capo="' + k + '" type="button" aria-pressed="' + (capoOf() === k) + '" aria-label="' + esc(k ? T("capoN", { n: k }) : T("capoOff")) + '">' + (k || "–") + "</button>").join("") +
        '</div><p class="small muted">' + T("capoHint") + "</p>";
    }
    if (HARM_INST.includes(ins.id)) {
      h += '<span class="set-label">' + T("harmLabel") + "</span>" + '<div class="seg" style="--n:3">' +
        [[0, T("harmOff")], [12, T("harm12")], [19, T("harm19")]].map(([v, l]) => '<button data-harm="' + v + '" type="button" aria-pressed="' + (harmOf() === v) + '">' + l + "</button>").join("") +
        '</div><p class="small muted">' + T("harmHint") + "</p>";
    }
    const tb = baseTuning();
    if (tb && tb.notes.length <= MAX_STRINGS) {
      const any = tb.notes.some((m, i) => offOf(i));
      h += '<span class="set-label">' + T("offsLabel") + "</span>";
      if (!UI.offsOpen && !any) h += '<button class="btn ghost" data-act="offsOpen" type="button">' + T("offsOpen") + "</button>";
      else {
        const n = tb.notes.length;
        h += '<div class="offs">' + tb.notes.map((m, i) => '<div class="off"><span class="small">' + (n - i) + ". " + esc(noteText(m)) + '</span><button class="btn ghost" data-off="' + i + '" data-d="-1" type="button" aria-label="' + esc(T("offDown", { n: n - i })) + '">−</button><b>' +
          fmtCents(offOf(i)) + '</b><button class="btn ghost" data-off="' + i + '" data-d="1" type="button" aria-label="' + esc(T("offUp", { n: n - i })) + '">+</button></div>').join("") + "</div>" +
          '<div class="row small" style="justify-content:flex-start;gap:18px">' + (OFF_PRESET[ins.id] && n === OFF_PRESET[ins.id].length ? '<button class="link" data-act="offsPreset" type="button">' + T("offsPreset") + "</button>" : "") +
          (any ? '<button class="link" data-act="offsReset" type="button">' + T("offsReset") + "</button>" : "") + "</div>";
      }
      h += '<p class="small muted">' + T("offsHint") + "</p>";
    }
    if (ins.id !== "chromatic") {
      const d = SET.strDate[ins.id];
      h += '<span class="set-label">' + T("strLabel") + '</span><p class="small">' + (d ? T("strSince", { date: fmtDay(d), w: weeksSince(d) }) : T("strNever")) + "</p>" +
        '<button class="btn ghost" data-act="strNew" type="button">' + T("strToday") + "</button>" +
        '<span class="small muted">' + T("strRemind") + "</span>" + seg("strWeeks", STR_WEEKS.map(w => [w, w ? T("weeksN", { n: w }) : T("off")]), SET.strWeeks);
    }
    return h;
  }
  // predvoľba doladenia: hrubšie struny o pár centov nižšie (pri údere a stlačení stúpnu najviac)
  const OFF_PRESET = { guitar: [-4, -3, -2, -1, -2, 0], guitar7: [-5, -4, -3, -2, -1, -2, 0], bass: [-3, -2, -1, 0] };
  const fmtDay = d => new Date(d + "T12:00:00").toLocaleDateString(I18.htmlLang(), { day: "numeric", month: "numeric", year: "numeric" });
  const weeksSince = d => Math.max(0, Math.floor((new Date(isoDay(new Date()) + "T12:00:00") - new Date(d + "T12:00:00")) / (7 * 864e5)));
  // Pripomienka výmeny strún na Ladiť: keď od zapísanej výmeny ubehol nastavený počet týždňov
  function stringsDue() {
    const d = SET.strDate[SET.inst], sn = SET.strSnooze[SET.inst];
    if (!d || !SET.strWeeks || SET.inst === "chromatic") return 0;
    if (sn && sn > isoDay(new Date())) return 0;
    const w = weeksSince(d);
    return w >= SET.strWeeks ? w : 0;
  }
  function stringsCard() {
    const w = stringsDue();
    if (!w) return "";
    return '<div class="card"><h3>' + T("strDueTitle") + '</h3><p class="small muted">' + T("strDueText", { inst: esc(curInst().name), w }) + "</p>" +
      '<div class="row"><button class="btn" data-act="strNew" type="button" style="flex:1">' + T("strDone") + '</button><button class="btn ghost" data-act="strSnooze" type="button">' + T("strLater") + "</button></div></div>";
  }

  // Výber kapodastra z obrazovky Ladiť (malé okno s pražcami 1–7)
  function openCapoPick() {
    if (!CAPO_INST.includes(SET.inst)) return;
    const m = $("#modal");
    m.innerHTML = '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title"><h3 id="modal-title">' + T("capoLabel") + "</h3>" +
      '<div class="seg capo-seg" style="--n:' + (CAPO_MAX + 1) + '">' +
      Array.from({ length: CAPO_MAX + 1 }, (_, k) => '<button data-capo="' + k + '" type="button" aria-pressed="' + (capoOf() === k) + '" aria-label="' + esc(k ? T("capoN", { n: k }) : T("capoOff")) + '">' + (k || "–") + "</button>").join("") +
      '</div><p class="small muted">' + T("capoHint") + '</p><div class="row"><button class="btn ghost" data-act="modalCancel" type="button">' + T("close") + "</button></div></div>";
    m.hidden = false;
    modalOk = null;
    const f = m.querySelector('[aria-pressed="true"]'); if (f) f.focus();
  }

  // ---------- Moje nástroje (profily) ----------
  // Profil si pamätá nástroj, ladenie, A4, kapodaster, flažolety, zobrazenie a temperovanie.
  function curProfileData() {
    return { inst: SET.inst, tuning: SET.tuning, a4: SET.a4, capo: capoOf(), harm: harmOf(), view: SET.views[SET.inst] || "", temper: SET.temper, temperKey: SET.temperKey };
  }
  const sameProfile = p => { const c = curProfileData(); return Object.keys(c).every(k => c[k] === p[k]); };
  function profilesCard() {
    if (SET.inst === "chromatic" && !SET.profiles.length) return "";
    let h = '<div class="card"><h3>' + T("profilesTitle") + "</h3>";
    if (!SET.profiles.length) h += '<p class="small muted">' + T("profilesHint") + "</p>";
    else {
      h += '<div class="opts">';
      SET.profiles.forEach(p => {
        const ins = instById(p.inst), t = ins && ins.tunings.find(x => x.id === p.tuning), on = sameProfile(p);
        h += '<button class="opt" data-prof="' + p.id + '" type="button" aria-pressed="' + on + '"><span class="nm">' + esc(p.name) + (on ? '<span class="pick">' + T("selected") + "</span>" : "") + "</span>" +
          '<span class="nt">' + esc((ins ? ins.name : "") + (t ? " · " + t.name : "") + (p.capo ? " · " + T("capoN", { n: p.capo }) : "") + (p.a4 !== 440 ? " · A4 " + p.a4 : "")) + "</span></button>" +
          '<div class="row small" style="justify-content:flex-start;margin:-2px 0 4px 4px"><button class="link" style="color:var(--bad)" data-act="askDelProf" data-id="' + p.id + '" type="button">' + T("remove") + "</button></div>";
      });
      h += "</div>";
    }
    if (SET.inst !== "chromatic" && SET.profiles.length < MAX_PROFILES && !SET.profiles.some(sameProfile)) h += '<button class="btn ghost" data-act="newProf" type="button">' + T("profileSave") + "</button>";
    return h + "</div>";
  }
  function openProfileEditor() {
    const ins = curInst(), t = baseTuning();
    const full = ins.name + (t ? " – " + t.name : "");
    UI.prof = { name: cleanName(full.length <= 30 ? full : ins.name) };   // dlhý názov sa nereže v polovici slova
    const was = UI.prof.name;
    UI.guard = { dirty: () => !!UI.prof && UI.prof.name !== was, save: saveProfile };
    let h = '<div class="sheet-top"><button class="icon-btn" data-act="closeSheet" type="button" aria-label="' + esc(T("close")) + '">✕</button><span class="eyebrow">' + T("profilesTitle") + '</span><span style="width:38px"></span></div><div class="scroll">';
    h += '<div class="card"><label class="set-label" for="prof-name">' + T("nameLabel") + '</label><input id="prof-name" type="text" maxlength="30" autocomplete="off" value="' + esc(UI.prof.name) + '">' +
      '<p class="small muted">' + T("profileWhat") + "</p></div>";
    h += '<button class="btn big" data-act="saveProf" type="button">' + T("profileSaveBtn") + "</button>" + cancelBtn() + "</div>";
    showSheet(h, true);
  }
  function saveProfile() {
    if (!UI.prof || SET.profiles.length >= MAX_PROFILES || SET.inst === "chromatic") return;
    let id;
    do { id = "p" + Math.random().toString(36).slice(2, 10); } while (SET.profiles.some(x => x.id === id));
    const name = cleanName(UI.prof.name) || T("profileDefault");
    SET.profiles.push(Object.assign({ id, name }, curProfileData()));
    UI.prof = null; saveSet(); closeSheet(true);
    toast(T("profileSaved", { name }));
  }
  function applyProfile(id) {
    const p = SET.profiles.find(x => x.id === id);
    if (!p) return;
    const ins = instById(p.inst);
    if (!ins || !ins.tunings.some(t => t.id === p.tuning)) return;
    Object.assign(SET, { inst: p.inst, tuning: p.tuning, a4: p.a4, temper: p.temper, temperKey: p.temperKey });
    if (CAPO_INST.includes(p.inst)) { if (p.capo) SET.capo[p.inst] = p.capo; else delete SET.capo[p.inst]; }
    if (HARM_INST.includes(p.inst)) { if (p.harm) SET.harm[p.inst] = p.harm; else delete SET.harm[p.inst]; }
    if (p.view) SET.views[p.inst] = p.view; else delete SET.views[p.inst];
    saveSet(); resetTuned(); restartListening();
    UI.open = null; setTab("tune");
    toast(T("profileApplied", { name: p.name }));
  }

  function selectTuning(instId, tuningId) {
    const ins = instById(instId);
    if (!ins || !ins.tunings.some(t => t.id === tuningId)) return;
    const changed = SET.inst !== instId || SET.tuning !== tuningId;
    SET.inst = instId; SET.tuning = tuningId; saveSet();
    if (changed) { resetTuned(); restartListening(); }
    UI.open = null; setTab("tune");
  }

  // Vlastné ladenie: editor v samostatnom okne
  // preset: { name, notes } pri kopírovaní vstavaného ladenia
  function openEditor(id, preset) {
    const c = SET.custom.find(x => x.id === id), cur = baseTuning();
    UI.edit = c ? { id: c.id, name: c.name, notes: c.notes.slice() } : preset ? { id: null, name: preset.name, notes: preset.notes.slice() } :
      { id: null, name: "", notes: cur && cur.notes.length <= MAX_STRINGS ? cur.notes.slice() : [40, 45, 50, 55, 59, 64] };
    const sig = () => JSON.stringify([UI.edit.name, UI.edit.notes]), was = sig();
    UI.guard = { dirty: () => !!UI.edit && sig() !== was, save: saveEditor };
    renderEditor();
  }
  function noteSelect(i, val) {
    let h = '<select id="ed-n' + i + '" data-ed="' + i + '" aria-label="' + esc(T("stringNoteAria", { n: UI.edit.notes.length - i })) + '">';
    for (let m = MAX_NOTE; m >= MIN_NOTE; m--) h += '<option value="' + m + '"' + (m === val ? " selected" : "") + ">" + esc(noteText(m)) + " · " + fmtHz(P.midiToHz(m, SET.a4)) + "</option>";
    return h + "</select>";
  }
  function renderEditor() {
    const e = UI.edit, n = e.notes.length;
    let h = '<div class="sheet-top"><button class="icon-btn" data-act="closeEditor" type="button" aria-label="' + esc(T("close")) + '">✕</button><span class="eyebrow">' + T(e.id ? "editTuning" : "newTuning") + '</span><span style="width:38px"></span></div><div class="scroll">';
    h += '<div class="card"><label class="set-label" for="ed-name">' + T("nameLabel") + '</label><input id="ed-name" type="text" maxlength="30" autocomplete="off" placeholder="' + esc(T("namePh")) + '" value="' + esc(e.name) + '"></div>';
    h += '<div class="card"><h3>' + T("strings") + '</h3><p class="small muted">' + T("stringsHint") + "</p>";
    e.notes.forEach((m, i) => {
      h += '<div class="edit-row"><span class="small">' + T("stringN", { n: n - i }) + "</span>" + noteSelect(i, m) +
        '<button class="icon-btn" data-act="edDel" data-i="' + i + '" type="button" aria-label="' + esc(T("removeString", { n: n - i })) + '"' + (n <= 1 ? " disabled" : "") + ">✕</button></div>";
    });
    h += n < MAX_STRINGS ? '<button class="btn ghost" data-act="edAdd" type="button">' + T("addString") + "</button>" : "";
    h += "</div>";
    h += '<button class="btn big" data-act="edSave" type="button">' + T("saveAndTune") + "</button>" + cancelBtn() + "</div>";
    showSheet(h, true);
  }
  function saveEditor() {
    const e = UI.edit;
    const name = cleanName(e.name) || T("customN", { n: SET.custom.length + (e.id ? 0 : 1) });
    let id = e.id;
    if (id) { const c = SET.custom.find(x => x.id === id); if (c) { c.name = name; c.notes = e.notes.slice(); } }
    else {
      if (SET.custom.length >= MAX_CUSTOM) return;
      do { id = "c" + Math.random().toString(36).slice(2, 10); } while (SET.custom.some(x => x.id === id));
      SET.custom.push({ id, name, notes: e.notes.slice() });
    }
    UI.edit = null;
    closeSheet(true);
    if (SET.inst === "custom" && SET.tuning === id) { resetTuned(); restartListening(); }
    selectTuning("custom", id);
    toast(T("tuningSaved", { name }));
  }
  function copyCustom(instId, tuningId) {
    const ins = instById(instId), t = ins && ins.id !== "custom" && ins.tunings.find(x => x.id === tuningId);
    if (!t || t.notes.length > MAX_STRINGS || SET.custom.length >= MAX_CUSTOM) return;
    openEditor(null, { name: cleanName(ins.name + " – " + t.name), notes: t.notes });
  }
  function deleteCustom(id) {
    SET.custom = SET.custom.filter(c => c.id !== id);
    if (SET.inst === "custom" && SET.tuning === id) {
      if (SET.custom.length) SET.tuning = SET.custom[0].id; else { SET.inst = "guitar"; SET.tuning = "std"; }
      resetTuned(); restartListening();
    }
    saveSet();
  }

  // ---------- Tóny (referenčný tón z reproduktora) ----------
  let toneCtx = null, playing = null;   // playing: { midi, osc, gain, timer }
  // spoločný zvukový výstup pre tóny a metronóm
  function audioOut() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!toneCtx) toneCtx = new AC();
    if (toneCtx.state === "suspended") toneCtx.resume().catch(() => {});
    return toneCtx;
  }
  const TONE_MAX_MS = 300000;           // tón sa sám vypne po 5 minútach (bourdon na cvičenie)
  function playTone(midi, off) {
    const was = playing && playing.midi;
    stopTone();
    if (was === midi) { renderTones(); return; }
    const base = tHz(midi) * Math.pow(2, (off || 0) / 1200);
    try {
      audioOut();
      const gain = toneCtx.createGain(), t0 = toneCtx.currentTime;
      // vyššie harmonické, aby bolo počuť aj nízke tóny v malom reproduktore telefónu
      const real = new Float32Array([0, 0, 0, 0, 0, 0, 0]), imag = new Float32Array([0, 1, 0.55, 0.35, 0.22, 0.12, 0.07]);
      const wave = toneCtx.createPeriodicWave(real, imag);
      // bourdon: k tónu znie aj zvolený interval (čistý, v pomere 4:3, 3:2 alebo 2:1, nie temperovaný)
      const ratios = { 5: 4 / 3, 7: 3 / 2, 12: 2 }, freqs = [base].concat(SET.drone ? [base * ratios[SET.drone]] : []);
      const oscs = freqs.map(f => { const o = toneCtx.createOscillator(); o.setPeriodicWave(wave); o.frequency.value = f; o.connect(gain); return o; });
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(oscs.length > 1 ? 0.2 : 0.28, t0 + 0.04);
      gain.connect(toneCtx.destination);
      oscs.forEach(o => o.start());
      playing = { midi, osc: oscs[0], oscs, gain, timer: setTimeout(() => { stopTone(); renderTones(); }, TONE_MAX_MS) };
    } catch (e) { playing = null; toast(T("toneFail")); }
    renderTones();
  }
  function stopTone() {
    if (!playing) return;
    const p = playing;
    playing = null;
    clearTimeout(p.timer);
    try {
      const t = toneCtx.currentTime;
      p.gain.gain.cancelScheduledValues(t);
      p.gain.gain.setValueAtTime(p.gain.gain.value, t);
      p.gain.gain.linearRampToValueAtTime(0, t + 0.08);
      (p.oscs || [p.osc]).forEach(o => o.stop(t + 0.1));
    } catch (e) { /* nič */ }
  }
  function toneBtn(midi, si) {
    return '<button class="tone" data-tone="' + midi + '" type="button" aria-pressed="' + (playing && playing.midi === midi ? "true" : "false") + '" aria-label="' + esc(T("noteAria", { note: noteText(midi) })) + '"' + (Number.isInteger(si) ? ' data-ti="' + si + '"' : "") + ">" + noteHtml(midi) + "</button>";
  }
  function viewTones() {
    const tu = curTuning(), ins = curInst();
    let h = '<div class="head"><span class="eyebrow">' + T("byEar") + "</span><h2>" + T("refTones") + "</h2></div>";
    if (tu) {
      h += '<div class="card"><h3>' + esc(ins.name) + " · " + esc(tu.name) + '</h3><div class="tone-grid" style="--n:' + Math.min(tu.notes.length, 6) + '">' +
        tu.notes.map((m, i) => toneBtn(m, i)).join("") + '</div><p class="small muted">' + T("tonesHint") + "</p></div>";
    }
    h += '<div class="card"><h3>' + T("allNotes") + '</h3><span class="small muted">' + T("octave") + '</span><div class="seg" style="--n:6">';
    for (let o = 1; o <= 6; o++) h += '<button data-oct="' + o + '" type="button" aria-pressed="' + (UI.octave === o) + '" aria-label="' + esc(T("octaveN", { n: o })) + '">' + o + "</button>";
    h += '</div><div class="tone-grid keys">';
    for (let p = 0; p < 12; p++) h += toneBtn((UI.octave + 1) * 12 + p);
    h += '</div><p class="small muted">' + T("tonesFoot", { hz: SET.a4 }) + "</p></div>";
    h += '<div class="card"><span class="set-label">' + T("droneLabel") + "</span>" +
      seg("drone", [[0, T("droneOff")], [5, T("drone5")], [7, T("drone7")], [12, T("drone12")]], SET.drone) + '<p class="small muted">' + T("droneHint") + "</p></div>";
    if (playing) h += '<button class="btn ghost" data-act="stopTone" type="button">' + T("stopTone") + "</button>";
    h += '<button class="btn ghost" data-act="ear" type="button">' + T("earLink") + "</button>";
    return h;
  }
  function renderTones() { if (UI.tab === "tones" && $("#sheet").hidden) render(); }

  // ---------- Metronóm ----------
  // Údery sa plánujú vopred na hodinách Web Audio (presnejšie ako časovač): každých 25 ms sa naplánujú tie,
  // ktoré prídu v najbližších 120 ms. Bodky taktu sa rozsvietia, keď úder naozaj zaznie.
  let M = null;   // { timer, next (čas ďalšieho úderu), beat (jeho doba), sub (delenie doby), bars, queue: [{ t, b }] }
  // Prízvuky dôb: 2 = prízvuk, 1 = bežná doba, 0 = ticho (ťuknutím na bodku sa menia dookola)
  const accLevel = b => Number(SET.accent[b] || 0);
  const LOOKAHEAD = 0.12;
  const TEMPI = [[40, "Grave"], [60, "Largo"], [66, "Larghetto"], [76, "Adagio"], [108, "Andante"], [120, "Moderato"], [156, "Allegro"], [176, "Vivace"], [200, "Presto"], [BPM_MAX + 1, "Prestissimo"]];
  const tempoName = bpm => (TEMPI.find(([max]) => bpm < max) || TEMPI[TEMPI.length - 1])[1];
  function startMetro() {
    if (M) return;
    let ctx;
    try { ctx = audioOut(); } catch (e) { toast(T("toneFail")); return; }
    M = { next: ctx.currentTime + 0.06, beat: 0, sub: 0, bars: 0, queue: [], timer: null, pre: SET.countIn ? SET.beats : 0, pleft: 0, pnext: 0, pint: 0 };
    M.timer = setInterval(metroTick, 25);
    metroTick();
    requestWake();
    renderMetro();
  }
  function stopMetro() {
    if (!M) return;
    clearInterval(M.timer);
    M = null;
    releaseWake();
    renderMetro();
  }
  // kind: "acc" (prízvuk), "beat" (doba), "sub" (delenie doby, tichšie). Zvuky: pípnutie, drevo (krátky šum), zvonček.
  let noiseBuf = null;
  function metroClick(t, kind) {
    const vol = { acc: 0.6, beat: 0.42, sub: 0.22, pre: 0.4, poly: 0.45 }[kind];
    try {
      const ctx = toneCtx, gain = ctx.createGain();
      gain.connect(ctx.destination);
      if (SET.click === "wood") {
        if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.03), ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3); }
        const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter();
        bp.type = "bandpass"; bp.frequency.value = { acc: 2600, beat: 1900, sub: 1500, pre: 3300, poly: 950 }[kind]; bp.Q.value = 4;
        src.buffer = noiseBuf; src.connect(bp); bp.connect(gain);
        gain.gain.setValueAtTime(vol * 2.2, t);
        src.start(t); src.stop(t + 0.04);
        return;
      }
      const osc = ctx.createOscillator(), bell = SET.click === "bell", len = bell ? 0.18 : 0.05;
      if (bell) osc.type = "triangle";
      osc.frequency.value = (bell ? { acc: 1318.5, beat: 880, sub: 659.3, pre: 1568, poly: 523.3 } : { acc: 1760, beat: 1046.5, sub: 784, pre: 1318.5, poly: 587.3 })[kind];
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.002);
      gain.gain.linearRampToValueAtTime(0, t + len);
      osc.connect(gain);
      osc.start(t); osc.stop(t + len + 0.01);
    } catch (e) { /* jeden úder vynechá */ }
  }
  // Tréner tempa: po každých N taktoch zrýchli (alebo spomalí) o krok, kým nedosiahne cieľ
  function trainerBar() {
    if (!SET.trOn || !M || M.bars % SET.trBars || SET.bpm === SET.trTarget) return;
    const d = SET.trTarget > SET.bpm ? 1 : -1, v = SET.bpm + d * Math.min(SET.trStep, Math.abs(SET.trTarget - SET.bpm));
    setBpm(v, false);
    const r = $("#m-bpm"); if (r) r.value = String(SET.bpm);
  }
  function metroTick() {
    if (!M || !toneCtx) return;
    const now = toneCtx.currentTime;
    if (M.next < now - 0.2) M.next = now + 0.05;      // po prerušení (pozadie) nedobiehame zmeškané údery
    while (M.next < now + LOOKAHEAD) {
      // odpočítanie: jeden takt rovnakých úderov pred začiatkom
      if (M.pre > 0) { metroClick(M.next, "pre"); M.queue.push({ t: M.next, b: -1, pre: M.pre }); M.pre--; M.next += 60 / SET.bpm; continue; }
      const lvl = accLevel(M.beat);
      // polyrytmus: druhý hlas rozdelí celý takt na rovnaké diely (napr. 3 proti 4), začína s prvou dobou
      if (M.sub === 0 && M.beat === 0 && SET.poly) { M.pnext = M.next; M.pint = SET.beats * 60 / SET.bpm / SET.poly; M.pleft = SET.poly; }
      if (M.sub === 0) { if (lvl) metroClick(M.next, lvl === 2 ? "acc" : "beat"); M.queue.push({ t: M.next, b: M.beat }); }
      else if (lvl) metroClick(M.next, "sub");
      M.next += 60 / SET.bpm / SET.sub;
      if (++M.sub >= SET.sub) {
        M.sub = 0;
        M.beat = (M.beat + 1) % SET.beats;
        if (M.beat === 0) { M.bars++; trainerBar(); }
      }
    }
    while (M.pleft > 0 && M.pnext < now + LOOKAHEAD) { metroClick(M.pnext, "poly"); M.pnext += M.pint; M.pleft--; }
    let cur = -2, pre = 0;
    while (M.queue.length && M.queue[0].t <= now) { const q = M.queue.shift(); cur = q.b; pre = q.pre || 0; }
    if (cur >= 0) { const d = $("#m-dots"); if (d) d.innerHTML = dotsHtml(cur); }
    if (cur > -2) setTxt("#m-count", pre ? String(pre) : "");
  }
  // bodky taktu sú tlačidlá: ťuknutím sa mení prízvuk doby
  const dotsHtml = on => Array.from({ length: SET.beats }, (_, i) => {
    const l = accLevel(i);
    return '<button class="dot' + (l === 2 ? " acc" : l === 0 ? " mute" : "") + (i === on ? " on" : "") + '" data-acc="' + i + '" type="button" aria-label="' +
      esc(T("accentAria", { n: i + 1, what: T(["accMute", "accBeat", "accStrong"][l]) })) + '"></button>';
  }).join("");
  function setBpm(v, full) {
    v = Math.round(Number(v));
    if (!Number.isFinite(v)) return;
    SET.bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, v));
    saveSet();
    if (full) renderMetro();
    else { setTxt("#m-bpmv", String(SET.bpm)); setTxt("#m-tempo", tempoName(SET.bpm)); }
  }
  // Ťukanie tempa: priemer posledných intervalov, po 2 s pauze sa začína odznova
  function tapTempo() {
    const now = Date.now(), taps = UI.taps;
    if (taps.length && now - taps[taps.length - 1] > 2000) taps.length = 0;
    taps.push(now);
    if (taps.length > 5) taps.shift();
    if (taps.length >= 2) setBpm(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)), true);
  }
  function viewMetro() {
    let h = '<div class="head"><span class="eyebrow">' + T("rhythm") + "</span><h2>" + T("metronome") + "</h2></div>";
    h += '<div class="card metro"><div class="bpm"><button class="btn ghost" data-act="bpm" data-d="-1" type="button" aria-label="' + esc(T("bpmDown")) + '">−</button>' +
      '<div class="bpm-drag"><b id="m-bpmv">' + SET.bpm + '</b><span class="small muted">BPM · <span id="m-tempo">' + tempoName(SET.bpm) + "</span></span></div>" +
      '<button class="btn ghost" data-act="bpm" data-d="1" type="button" aria-label="' + esc(T("bpmUp")) + '">+</button></div>' +
      '<input type="range" id="m-bpm" min="' + BPM_MIN + '" max="' + BPM_MAX + '" step="1" value="' + SET.bpm + '" aria-label="' + esc(T("tempo")) + '">' +
      '<div class="beats" id="m-dots">' + dotsHtml(-1) + '</div><div class="m-count" id="m-count" aria-live="off"></div></div>';
    h += '<div class="row metro-go"><button class="btn ghost" data-act="tap" type="button" style="flex:1">' + T("tapTempo") + "</button>" +
      '<button class="btn" data-act="metro" type="button" style="flex:2">' + T(M ? "stop" : "metroStart") + "</button></div>";
    h += presetsCard();
    h += '<div class="card"><span class="set-label">' + T("beatsLabel") + "</span>" + seg("beats", BEATS.map(b => [b, String(b)]), SET.beats, 6) +
      '<p class="small muted">' + T("beatsHint") + "</p>" +
      '<span class="set-label">' + T("subLabel") + "</span>" + seg("sub", [[1, "♩"], [2, "♪♪"], [3, "3"], [4, "♬♬"]], SET.sub) +
      '<span class="set-label">' + T("clickLabel") + "</span>" + seg("click", [["beep", T("clickBeep")], ["wood", T("clickWood")], ["bell", T("clickBell")]], SET.click) +
      '<span class="set-label">' + T("polyLabel") + "</span>" + seg("poly", POLYS.map(p => [p, p ? p + " : " + SET.beats : T("off")]), SET.poly) + '<p class="small muted">' + T("polyHint") + "</p>" +
      '<span class="set-label">' + T("countInLabel") + "</span>" + seg("countIn", [["0", T("off")], ["1", T("on")]], SET.countIn ? "1" : "0") + "</div>";
    h += '<div class="card"><span class="set-label">' + T("trLabel") + "</span>" + seg("trOn", [["0", T("off")], ["1", T("on")]], SET.trOn ? "1" : "0") +
      (SET.trOn ? '<span class="small muted">' + T("trStepLabel") + "</span>" + seg("trStep", TR_STEPS.map(v => [v, "±" + v]), SET.trStep) +
        '<span class="small muted">' + T("trBarsLabel") + "</span>" + seg("trBars", TR_BARS.map(v => [v, String(v)]), SET.trBars) +
        '<span class="small muted">' + T("trTargetLabel") + '</span><div class="a4"><button class="btn ghost" data-act="trT" data-d="-5" type="button" aria-label="' + esc(T("bpmDown")) + '">−</button><b>' + SET.trTarget +
        '</b><button class="btn ghost" data-act="trT" data-d="5" type="button" aria-label="' + esc(T("bpmUp")) + '">+</button></div>' : "") +
      '<p class="small muted">' + T("trHint") + "</p></div>";
    return h;
  }
  function renderMetro() { if (UI.tab === "metro" && $("#sheet").hidden) render(); }
  // Uložené tempá: názov, tempo, takt, prízvuky, delenie a polyrytmus; prepnú sa jedným ťuknutím
  const presetNow = () => ({ bpm: SET.bpm, beats: SET.beats, sub: SET.sub, accent: SET.accent, poly: SET.poly });
  const samePreset = p => { const c = presetNow(); return Object.keys(c).every(k => c[k] === p[k]); };
  const presetText = p => p.bpm + " BPM · " + Tn("beatsN", p.beats) + (p.sub > 1 ? " · ÷" + p.sub : "") + (p.poly ? " · " + p.poly + ":" + p.beats : "");
  function presetsCard() {
    let h = '<div class="card"><span class="set-label">' + T("presetsTitle") + "</span>";
    if (SET.presets.length) {
      h += '<div class="opts">';
      SET.presets.forEach(p => {
        const on = samePreset(p);
        h += '<button class="opt" data-preset="' + p.id + '" type="button" aria-pressed="' + on + '"><span class="nm">' + esc(p.name) + '</span><span class="nt">' + esc(presetText(p)) + "</span></button>" +
          '<div class="row small" style="justify-content:flex-start;margin:-2px 0 4px 4px"><button class="link" style="color:var(--bad)" data-act="askDelPreset" data-id="' + p.id + '" type="button">' + T("remove") + "</button></div>";
      });
      h += "</div>";
    } else h += '<p class="small muted">' + T("presetsHint") + "</p>";
    if (SET.presets.length < MAX_PRESETS && !SET.presets.some(samePreset)) h += '<button class="btn ghost" data-act="newPreset" type="button">' + T("presetSave") + "</button>";
    return h + "</div>";
  }
  function openPresetEditor() {
    if (SET.presets.length >= MAX_PRESETS) return;
    stopMetro();
    const was = cleanName(tempoName(SET.bpm) + " " + SET.bpm);
    UI.preset = { name: was };
    UI.guard = { dirty: () => !!UI.preset && UI.preset.name !== was, save: savePreset };
    showSheet(sheetTop(T("presetsTitle")) + '<div class="scroll"><div class="card"><label class="set-label" for="preset-name">' + T("nameLabel") + '</label><input id="preset-name" type="text" maxlength="30" autocomplete="off" value="' + esc(was) + '">' +
      '<p class="small muted">' + esc(presetText(presetNow())) + '</p></div><button class="btn big" data-act="savePreset" type="button">' + T("profileSaveBtn") + "</button>" + cancelBtn() + "</div>", true);
  }
  function savePreset() {
    if (!UI.preset || SET.presets.length >= MAX_PRESETS) return;
    let id;
    do { id = "m" + Math.random().toString(36).slice(2, 10); } while (SET.presets.some(x => x.id === id));
    const name = cleanName(UI.preset.name) || T("presetDefault");
    SET.presets.push(Object.assign({ id, name }, presetNow()));
    UI.preset = null; saveSet(); closeSheet(true);
    toast(T("profileSaved", { name }));
  }
  function applyPreset(id) {
    const p = SET.presets.find(x => x.id === id);
    if (!p) return;
    Object.assign(SET, { bpm: p.bpm, beats: p.beats, sub: p.sub, accent: p.accent, poly: p.poly });
    saveSet();
    if (M) { M.beat = 0; M.sub = 0; M.pleft = 0; }
    renderMetro();
  }

  // ---------- Nastavenia ----------
  function seg(act, list, cur, cols) {
    return '<div class="seg" style="--n:' + (cols || list.length) + '">' + list.map(([v, l]) => '<button data-set="' + act + '" data-v="' + v + '" type="button" aria-pressed="' + (String(cur) === String(v)) + '">' + l + "</button>").join("") + "</div>";
  }
  function openSettings() {
    let h = '<div class="sheet-top"><button class="icon-btn" data-act="closeSheet" type="button" aria-label="' + esc(T("close")) + '">✕</button><span class="eyebrow">' + T("settings") + '</span><span style="width:38px"></span></div><div class="scroll">';
    // jazyk: názvy jazykov sú vždy v danom jazyku, aby sa dali nájsť aj v cudzom prostredí
    h += '<div class="card"><label class="set-label" for="set-lang">' + T("language") + (I18.lang() !== "en" ? " · Language" : "") + '</label><select id="set-lang">' +
      I18.languages().map(l => '<option value="' + l.code + '"' + (l.code === I18.lang() ? " selected" : "") + ">" + esc(l.flag + " " + l.name) + "</option>").join("") + "</select></div>";
    const onOff = k => seg(k, [["0", T("off")], ["1", T("on")]], SET[k] ? "1" : "0");
    h += '<div class="card"><span class="set-label">' + T("appearance") + "</span>" + seg("theme", [["dark", T("themeDark")], ["light", T("themeLight")], ["system", T("themeSystem")]], SET.theme) +
      '<span class="set-label">' + T("leftyLabel") + "</span>" + onOff("lefty") + '<p class="small muted">' + T("leftyHint") + "</p></div>";
    h += '<div class="card"><span class="set-label">' + T("a4Label") + '</span><div class="a4"><button class="btn ghost" data-act="a4" data-d="-1" type="button" aria-label="' + esc(T("a4Down")) + '">−</button><b id="a4v">' + SET.a4 +
      ' Hz</b><button class="btn ghost" data-act="a4" data-d="1" type="button" aria-label="' + esc(T("a4Up")) + '">+</button></div>' +
      '<p class="small muted">' + T("a4Hint") + (SET.a4 !== 440 ? ' <button class="link" data-act="a4reset" type="button">' + T("a4Reset") + "</button>" : "") + "</p>" +
      '<button class="btn ghost" data-act="calib" type="button">' + T("calBtn") + "</button></div>";
    h += '<div class="card"><span class="set-label">' + T("noteNames") + "</span>" + seg("notation", [["sk", "C D E F G A H"], ["en", "C D E F G A B"]], SET.notation) +
      '<p class="small muted">' + T("noteNamesHint") + "</p>" +
      '<span class="set-label">' + T("accidentals") + "</span>" + seg("accidental", [["sharp", T("sharps")], ["flat", T("flats")]], SET.accidental) + "</div>";
    h += '<div class="card"><span class="set-label">' + T("stringModeLabel") + "</span>" + seg("stringMode", [["auto", T("stringModeAuto")], ["next", T("stringModeNext")]], SET.stringMode) +
      '<p class="small muted">' + T("stringModeHint") + "</p>" +
      '<span class="set-label">' + T("suggestLabel") + "</span>" + onOff("suggest") + '<p class="small muted">' + T("suggestHint") + "</p></div>";
    h += '<div class="card"><span class="set-label">' + T("sayLabel") + "</span>" + seg("say", [["off", T("off")], ["beep", T("sayBeep")]].concat(canSpeak() ? [["voice", T("sayVoice")]] : []), SET.say) +
      '<p class="small muted">' + T("sayHint") + "</p></div>";
    h += '<div class="card"><label class="set-label" for="set-temper">' + T("temperLabel") + '</label><select id="set-temper">' +
      P.TEMPERAMENTS.map(t => '<option value="' + t.id + '"' + (t.id === SET.temper ? " selected" : "") + ">" + esc(T("temp." + t.id)) + "</option>").join("") + "</select>" +
      (SET.temper !== "equal" ? '<label class="set-label" for="set-tkey">' + T("temperKey") + '</label><select id="set-tkey">' +
        Array.from({ length: 12 }, (_, k) => '<option value="' + k + '"' + (k === SET.temperKey ? " selected" : "") + ">" + esc(keyName(k)) + "</option>").join("") + "</select>" : "") +
      '<p class="small muted">' + T("temperHint") + "</p></div>";
    h += '<div class="card"><span class="set-label">' + T("tolLabel") + "</span>" + seg("tol", TOLS.map(t => [t, "±" + t + " ¢"]), SET.tol) +
      '<p class="small muted">' + T("tolHint") + "</p></div>";
    h += '<div class="card"><span class="set-label">' + T("gateLabel") + "</span>" + seg("gate", [["low", T("gateLow")], ["medium", T("gateMedium")], ["high", T("gateHigh")]], SET.gate) +
      '<p class="small muted">' + T("gateHint") + "</p>" +
      '<span class="set-label">' + T("noiseLabel") + "</span>" + onOff("noise") + '<p class="small muted">' + T("noiseHint") + "</p></div>";
    h += '<div class="card"><h3>' + T("dataTitle") + '</h3><p class="small muted">' + T("dataHint") + "</p>" +
      '<div class="row"><button class="btn ghost" data-act="export" type="button" style="flex:1">' + T("downloadBackup") + '</button><button class="btn ghost" data-act="import" type="button" style="flex:1">' + T("restore") + "</button></div>" +
      '<input id="import-file" type="file" accept=".json,application/json" hidden>' +
      '<button class="btn danger" data-act="askReset" type="button">' + T("deleteAll") + "</button>" +
      '<button class="link" data-act="privacy" type="button">' + T("privacyLink") + "</button></div>";
    h += '<p class="small muted" style="text-align:center">' + T("footer") + "</p></div>";
    showSheet(h);
  }
  function openPrivacy() {
    let h = '<div class="sheet-top"><button class="icon-btn" data-act="settings" type="button" aria-label="' + esc(T("back")) + '">←</button><span class="eyebrow">' + T("privacyEyebrow") + '</span><span style="width:38px"></span></div><div class="scroll">';
    h += '<div class="head"><h2>' + T("privacyTitle") + "</h2></div>";
    h += '<div class="card"><h3>' + T("privMicTitle") + '</h3><p class="small">' + T("privMic") + "</p></div>";
    h += '<div class="card"><h3>' + T("privStoredTitle") + '</h3><ul class="small plain"><li>' + T("privStored1") + "</li><li>" + T("privStored2") + "</li><li>" + T("privStored3") + "</li></ul>" +
      '<p class="small">' + T("privStoredText") + "</p></div>";
    h += '<div class="card"><h3>' + T("privOptionsTitle") + '</h3><p class="small">' + T("privOptions") + "</p></div>";
    h += '<div class="card"><h3>' + T("privLicTitle") + '</h3><p class="small">' + T("privLic") + '</p><p class="small">' + T("privLicLibs") + "</p>" +
      '<button class="link" data-act="notices" type="button">' + T("noticesBtn") + "</button></div></div>";
    showSheet(h);
  }

  // Licencie tretích strán: súbor THIRD-PARTY-NOTICES.txt (zoznam knižníc a plné texty licencií MIT a Apache 2.0)
  // sa načíta z appky a vloží ako text (textContent), nie ako HTML.
  function openNotices() {
    showSheet('<div class="sheet-top"><button class="icon-btn" data-act="privacy" type="button" aria-label="' + esc(T("back")) + '">←</button><span class="eyebrow">' + T("privLicTitle") + '</span><span style="width:38px"></span></div>' +
      '<div class="scroll"><div class="head"><h2>' + T("noticesTitle") + '</h2></div><pre class="notices" id="notices-text">…</pre></div>');
    const show = s => { const el = $("#notices-text"); if (el) el.textContent = s; };
    try {
      fetch("THIRD-PARTY-NOTICES.txt").then(r => r.ok ? r.text() : Promise.reject(r.status)).then(show, () => show(T("noticesFail")));
    } catch (e) { show(T("noticesFail")); }
  }

  // Záloha: len nastavenia a vlastné ladenia
  function download(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  // V natívnej appke sa <a download> nedá použiť: súbor sa zapíše do súkromnej cache appky
  // a otvorí sa systémové Zdieľať (uložiť do Súborov, poslať…). Cache sa maže pri štarte.
  const EXPORT_DIR = "export";
  const toB64 = text => { const b = new TextEncoder().encode(text); let bin = ""; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(bin); };
  async function shareText(text, name) {
    const FS = plugin("Filesystem"), SH = plugin("Share");
    try {
      const f = await FS.writeFile({ path: EXPORT_DIR + "/" + name, data: toB64(text), directory: "CACHE", recursive: true });
      await SH.share({ title: name, files: [f.uri] });
    } catch (e) {
      if (!/cancel/i.test(String(e && (e.message || e)))) toast(T("saveFail"));
    }
  }
  function clearExports() {
    const FS = plugin("Filesystem");
    if (FS) FS.rmdir({ path: EXPORT_DIR, directory: "CACHE", recursive: true }).catch(() => { /* priečinok nie je */ });
  }
  function exportData() {
    const d = new Date(), iso = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const out = Object.assign({}, SET); delete out.installDismissed;
    const text = JSON.stringify({ app: "universal-tuner", version: 1, exported: iso, settings: out }, null, 2), name = T("backupFile") + "-" + iso + ".json";
    if (plugin("Filesystem") && plugin("Share")) { shareText(text, name); return; }
    download(new Blob([text], { type: "application/json" }), name);
    toast(T("backupDone"));
  }
  async function importFile(file) {
    if (!file) return;
    let j = null;
    try { j = JSON.parse(await file.text()); } catch (e) { j = null; }
    if (!j || j.app !== "universal-tuner" || !j.settings || typeof j.settings !== "object") {
      infoModal(T("notBackupTitle"), esc(T("notBackupText", { file: T("backupFile") })));
      return;
    }
    // jazyk a karta inštalácie zostanú z tohto zariadenia
    const keep = { installDismissed: SET.installDismissed, lang: SET.lang };
    SET = Object.assign(cleanSettings(j.settings), keep);
    saveSet(); applyTheme(); resetTuned(); restartListening();
    openSettings();
    toast(T("restored"));
  }
  function resetAll() {
    try { localStorage.removeItem(SET_KEY); } catch (e) { /* nič */ }
    // zvolený jazyk ostane do zatvorenia appky (uloží sa až pri ďalšej zmene nastavení)
    const lang = SET.lang;
    SET = defaults(); SET.lang = lang;
    if (!/^(sk|de)$/.test(lang)) SET.notation = "en";
    applyTheme(); resetTuned(); restartListening();
    closeModal(); closeSheet();
    toast(T("deletedAll"));
  }

  // ---------- Okná ----------
  function showSheet(h, keepFocus) {
    const el = $("#sheet");
    el.innerHTML = h; el.hidden = false;
    if (!keepFocus) { const f = el.querySelector("button"); if (f) f.focus({ preventScroll: true }); }
  }
  // Okno s úpravami (UI.guard) sa pri zmenených údajoch nezavrie hneď: najprv sa spýta, či ich uložiť.
  function closeSheet(force) {
    if (force !== true && UI.guard && UI.guard.dirty()) { askUnsaved(); return; }
    UI.guard = null;
    endMode(); $("#sheet").hidden = true; $("#sheet").innerHTML = ""; UI.edit = null; UI.prof = null; UI.preset = null; UI.ch = null; UI.ear = null; render();
  }
  function askUnsaved() {
    const m = $("#modal");
    m.innerHTML = '<div class="modal-card" role="alertdialog" aria-modal="true" aria-labelledby="modal-title"><h3 id="modal-title">' + T("unsavedMsg") + '</h3><div class="col">' +
      '<button class="btn" data-act="unsSave" type="button">' + T("profileSaveBtn") + '</button><button class="btn ghost" data-act="unsDiscard" type="button">' + T("unsavedDiscard") +
      '</button><button class="btn ghost" data-act="modalCancel" type="button">' + T("cancel") + "</button></div></div>";
    m.hidden = false; modalOk = null;
    const f = m.querySelector('[data-act="modalCancel"]'); if (f) f.focus();
  }
  let modalOk = null;
  function confirmModal(o, onOk) {
    const m = $("#modal");
    m.innerHTML = '<div class="modal-card" role="alertdialog" aria-modal="true" aria-labelledby="modal-title" aria-describedby="modal-text">' +
      '<h3 id="modal-title">' + o.title + '</h3><p id="modal-text" class="small">' + o.text + "</p>" +
      '<div class="row">' + (o.ok ? '<button class="btn ghost" data-act="modalCancel" type="button">' + T("cancel") + "</button>" : "") +
      '<button class="btn ' + (o.danger ? "danger-fill" : "") + '" data-act="' + (o.ok ? "modalOk" : "modalCancel") + '" type="button">' + (o.ok || T("understood")) + "</button></div></div>";
    m.hidden = false;
    modalOk = onOk || null;
    m.querySelector('[data-act="modalCancel"]').focus();
  }
  const infoModal = (title, text) => confirmModal({ title, text });
  function closeModal() { $("#modal").hidden = true; $("#modal").innerHTML = ""; modalOk = null; }
  let toastT;
  function toast(t) { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 2800); }

  // ---------- Vykreslenie a udalosti ----------
  function render() {
    const v = { tune: viewTune, inst: viewInst, tones: viewTones, metro: viewMetro }[UI.tab] || viewTune;
    $("#view").innerHTML = v();
    if (UI.tab !== "tune" || !L || UI.mode !== "tune") tint(null);
    const ph = $("#phone");
    if (ph) { if (UI.stage && UI.tab === "tune") ph.dataset.stage = "1"; else delete ph.dataset.stage; }
    if (UI.tab === "tune" && canvasView() && !UI.stage) { if (!L) resetVis(); drawCanvas(); animStart(); }
    lastStrKey = "";
    document.querySelectorAll(".tab").forEach(t => t.setAttribute("aria-current", t.dataset.tab === UI.tab ? "page" : "false"));
  }
  // Prepnutie karty: tón a metronóm hrajú len na svojej karte. Mikrofón sa mimo Ladiť nevyhodnocuje;
  // na Tónoch a Metronóme sa vypne úplne (reproduktor by ho rušil) a po návrate na Ladiť sa zapne znova.
  function setTab(tab) {
    UI.tab = tab;
    if (tab !== "tones") stopTone();
    if (tab !== "metro") stopMetro();
    if (tab === "tune") {
      if (L) resumeListening();
      else if (UI.resume) { UI.resume = false; startListening(); }
    } else if (L && UI.mode === "tune") {
      if (tab === "tones" || tab === "metro") { stopListening(); UI.resume = true; }
      else pauseListening();
    }
    render();
  }
  function goTab(tab) {
    if (tab !== UI.tab) $("#view").scrollTop = 0;
    setTab(tab);
  }

  function pickString(i) {
    const tu = curTuning();
    if (!tu || !(i >= 0 && i < tu.notes.length)) return;
    // struna po strune: ťuknutie len prepne na inú strunu
    UI.lock = UI.lock === i && SET.stringMode !== "next" ? null : i;
    if (L) { L.tracker.reset(); L.inTune = null; }
    render();
  }
  document.addEventListener("click", e => {
    // ťuknutie do kresby nástroja: kolík alebo struna
    if (e.target && e.target.id === "t-inst" && instView()) {
      const r = e.target.getBoundingClientRect(), tu = curTuning(), n = tu.notes.length;
      const shape = instShape(n);
      const i = instHit(instLayout(n, shape, e.target.clientWidth || 300, instH(e.target)), e.clientX - r.left, e.clientY - r.top);
      if (i !== null) pickString(i);
      return;
    }
    const b = e.target.closest("button");
    if (!b) return;
    const ds = b.dataset;
    if (ds.tab) { goTab(ds.tab); return; }
    if (ds.goto) { UI.open = null; goTab(ds.goto); return; }
    if (ds.str !== undefined) { pickString(Number(ds.str)); return; }
    if (ds.view) {
      if (!viewsFor().includes(ds.view)) return;
      if (ds.view === defView()) delete SET.views[SET.inst]; else SET.views[SET.inst] = ds.view;
      saveSet(); render(); return;
    }
    if (ds.open) { UI.open = UI.open === ds.open ? "" : ds.open; render(); return; }
    if (ds.tuning !== undefined && ds.inst) { selectTuning(ds.inst, ds.tuning); return; }
    if (ds.chroma) {
      SET.transpose = ds.chroma;
      if (SET.inst !== "chromatic") { SET.inst = "chromatic"; SET.tuning = ""; resetTuned(); restartListening(); }
      saveSet(); UI.open = null; setTab("tune"); return;
    }
    if (ds.ion !== undefined) { intonPick(Number(ds.ion)); return; }
    if (ds.capo !== undefined) {
      const v = Number(ds.capo);
      if (!CAPO_INST.includes(SET.inst) || !(Number.isInteger(v) && v >= 0 && v <= CAPO_MAX)) return;
      if (v) SET.capo[SET.inst] = v; else delete SET.capo[SET.inst];
      if (!$("#modal").hidden) closeModal();
      saveSet(); resetTuned(); restartListening(); render(); return;
    }
    if (ds.harm !== undefined) {
      const v = Number(ds.harm);
      if (!HARM_INST.includes(SET.inst) || !(v === 0 || HARMS.includes(v))) return;
      if (v) SET.harm[SET.inst] = v; else delete SET.harm[SET.inst];
      saveSet(); resetTuned(); restartListening(); render(); return;
    }
    if (ds.prof) { applyProfile(ds.prof); return; }
    if (ds.preset) { applyPreset(ds.preset); return; }
    if (ds.chroot !== undefined && UI.ch) {
      const r = Number(ds.chroot);
      if (!(Number.isInteger(r) && r >= -1 && r <= 11)) return;
      UI.ch.root = r; UI.ch.v = 0; chReset(); renderChords(); return;
    }
    if (ds.chtype && UI.ch) { if (!CH_TYPES.includes(ds.chtype)) return; UI.ch.type = ds.chtype; UI.ch.v = 0; chReset(); renderChords(); return; }
    if (ds.earkind && UI.ear) {
      if (ds.earkind !== "int" && ds.earkind !== "sing" || ds.earkind === UI.ear.kind) return;
      Object.assign(UI.ear, { kind: ds.earkind, right: 0, total: 0 });
      if (ds.earkind === "sing") startMode("ear"); else endMode();
      earNext(); return;
    }
    if (ds.earlv !== undefined && UI.ear) { const l = Number(ds.earlv); if (![0, 1, 2].includes(l)) return; Object.assign(UI.ear, { level: l, right: 0, total: 0 }); earNext(); return; }
    if (ds.eariv !== undefined && UI.ear) {
      const iv = Number(ds.eariv), e = UI.ear;
      if (e.kind !== "int" || e.ans || !e.q || !EAR_LEVELS[e.level].includes(iv)) return;
      earAnswer(iv === e.q.iv, { pick: iv }); return;
    }
    if (ds.tone) { playTone(Number(ds.tone), ds.ti !== undefined ? offOf(Number(ds.ti)) : 0); return; }
    if (ds.off !== undefined) {
      const tb = baseTuning(), i = Number(ds.off), d = Number(ds.d);
      if (!tb || tb.notes.length > MAX_STRINGS || !(Number.isInteger(i) && i >= 0 && i < tb.notes.length) || !(d === 1 || d === -1)) return;
      const o = tb.notes.map((m, k) => offOf(k));
      o[i] = Math.max(-OFF_MAX, Math.min(OFF_MAX, o[i] + d));
      if (o.some(v => v)) SET.offs[SET.inst] = o; else delete SET.offs[SET.inst];
      saveSet(); resetTuned(); render(); return;
    }
    if (ds.oct) { UI.octave = Number(ds.oct); render(); return; }
    if (ds.acc !== undefined) {
      const i = Number(ds.acc);
      if (!(Number.isInteger(i) && i >= 0 && i < SET.beats)) return;
      const a = SET.accent.split(""); a[i] = String((Number(a[i]) + 2) % 3);   // 2 → 1 → 0 → 2
      SET.accent = a.join(""); saveSet();
      const d = $("#m-dots"); if (d) d.innerHTML = dotsHtml(-1);
      return;
    }
    if (ds.set) {
      const k = ds.set, v = ["tol", "beats", "strWeeks", "sub", "trStep", "trBars", "drone", "poly"].includes(k) ? Number(ds.v) : BOOLS.includes(k) ? ds.v === "1" : ds.v;
      const next = cleanSettings(Object.assign({}, SET, { [k]: v }));
      if (next[k] !== v) return;
      SET[k] = v; saveSet();
      if (k === "theme") applyTheme();
      if (k === "stringMode") { UI.lock = null; if (L) { L.tracker.reset(); L.inTune = null; } }
      if (k === "beats") { SET.accent = defAccent(v); saveSet(); if (M) { M.beat = 0; M.sub = 0; } renderMetro(); return; }
      if (k === "strWeeks") { render(); return; }
      if (k === "lefty") instCache = { key: "", cv: null };
      if (k === "noise") { UI.lock = null; restartListening(); }
      if (k === "suggest") { UI.sug = null; UI.sugOff = false; }
      if (["sub", "click", "trOn", "trStep", "trBars", "poly", "countIn"].includes(k)) { if (k === "sub" && M) M.sub = 0; if (k === "trOn" && M) M.bars = 0; renderMetro(); return; }
      if (k === "drone") { if (playing) { const m = playing.midi; stopTone(); playTone(m); } else renderTones(); return; }
      openSettings(); return;
    }
    switch (ds.act) {
      case "listen": if (L) stopListening(); else startListening(); break;
      case "settings": openSettings(); break;
      case "closeSheet": closeSheet(); break;
      case "calib": openCalib(); break;
      case "closeCalib": endMode(); openSettings(); break;
      case "calAgain": if (UI.cal) { UI.cal = { vals: [], hz: null, res: null, out: false }; if (L) L.tracker.reset(); renderCalib(); } break;
      case "calApply":
        if (UI.cal && UI.cal.res) { SET.a4 = UI.cal.res.a4; saveSet(); endMode(); openSettings(); toast(T("calDone", { hz: SET.a4 })); }
        break;
      case "inton": openInton(); break;
      case "sing": openSing(); break;
      case "capoPick": openCapoPick(); break;
      case "stage": UI.stage = !UI.stage; render(); break;
      case "sugYes": if (UI.sug) { const s = UI.sug; UI.sug = null; selectTuning(s.inst, s.tuning); toast(T("profileApplied", { name: curInst().name })); } break;
      case "sugNo": UI.sug = null; UI.sugOff = true; render(); break;       // do zavretia appky sa už neponúka
      case "chords": openChords(); break;
      case "chVar": if (UI.ch) { const n = chList().length; if (n) { UI.ch.v = (UI.ch.v + Number(ds.d) + n) % n; chReset(); renderChords(); } } break;
      case "chCheck":
        if (!UI.ch) break;
        UI.ch.on = !UI.ch.on; chReset();
        if (UI.ch.on) startMode("chord"); else endMode();
        renderChords();
        break;
      case "ear": openEar(); break;
      case "earPlay": earPlay(); break;
      case "earNext": earNext(); break;
      case "singSum": if (UI.sing) { UI.sing.sum = !UI.sing.sum; UI.sing.last = null; renderSing(); } break;
      case "singReset": if (UI.sing) { Object.assign(UI.sing, { st: {}, sum: false, pts: [], last: null }); renderSing(); } break;
      case "offsOpen": UI.offsOpen = true; render(); break;
      case "offsPreset": if (OFF_PRESET[SET.inst] && baseTuning() && baseTuning().notes.length === OFF_PRESET[SET.inst].length) { SET.offs[SET.inst] = OFF_PRESET[SET.inst].slice(); saveSet(); resetTuned(); render(); } break;
      case "offsReset": delete SET.offs[SET.inst]; saveSet(); resetTuned(); render(); break;
      case "newPreset": openPresetEditor(); break;
      case "savePreset": savePreset(); break;
      case "askDelPreset": {
        const p = SET.presets.find(x => x.id === ds.id);
        if (!p) break;
        confirmModal({ title: T("profileRemoveQ", { name: esc(p.name) }), text: T("presetRemoveText"), ok: T("remove"), danger: true }, () => {
          SET.presets = SET.presets.filter(x => x.id !== p.id); saveSet(); closeModal(); render();
        });
        break;
      }
      case "unsSave": { const g = UI.guard; closeModal(); if (g) g.save(); break; }
      case "unsDiscard": closeModal(); closeSheet(true); break;
      case "ionAgain": if (UI.ion && UI.ion.idx !== null) intonPick(UI.ion.idx); break;
      case "copyCustom": copyCustom(ds.ci, ds.ct); break;
      case "newProf": openProfileEditor(); break;
      case "saveProf": saveProfile(); break;
      case "askDelProf": {
        const p = SET.profiles.find(x => x.id === ds.id);
        if (!p) break;
        confirmModal({ title: T("profileRemoveQ", { name: esc(p.name) }), text: T("profileRemoveText"), ok: T("remove"), danger: true }, () => {
          SET.profiles = SET.profiles.filter(x => x.id !== p.id); saveSet(); closeModal(); render();
        });
        break;
      }
      case "strNew": SET.strDate[SET.inst] = isoDay(new Date()); delete SET.strSnooze[SET.inst]; saveSet(); render(); toast(T("strSaved")); break;
      case "strSnooze": { const d = new Date(); d.setDate(d.getDate() + 7); SET.strSnooze[SET.inst] = isoDay(d); saveSet(); render(); break; }
      case "metro": if (M) stopMetro(); else startMetro(); break;
      case "bpm": setBpm(SET.bpm + Number(ds.d), true); break;
      case "tap": tapTempo(); break;
      case "trT": SET.trTarget = Math.max(BPM_MIN, Math.min(BPM_MAX, SET.trTarget + Number(ds.d))); saveSet(); renderMetro(); break;
      case "privacy": openPrivacy(); break;
      case "notices": openNotices(); break;
      case "a4": {
        const v = SET.a4 + Number(ds.d);
        if (v < 415 || v > 466) break;
        SET.a4 = v; saveSet(); restartListening(); openSettings(); break;
      }
      case "a4reset": SET.a4 = 440; saveSet(); restartListening(); openSettings(); break;
      case "export": exportData(); break;
      case "import": { const f = $("#import-file"); if (f) { f.value = ""; f.click(); } break; }
      case "askReset":
        confirmModal({ title: T("deleteAllQ"), text: T("deleteAllText"), ok: T("deleteBtn"), danger: true }, resetAll);
        break;
      case "newCustom": openEditor(null); break;
      case "editCustom": openEditor(ds.id); break;
      case "askDelCustom": {
        const c = SET.custom.find(x => x.id === ds.id);
        if (!c) break;
        confirmModal({ title: T("removeQ", { name: esc(c.name) }), text: T("removeText"), ok: T("remove"), danger: true }, () => {
          deleteCustom(c.id); closeModal(); render(); toast(T("tuningRemoved"));
        });
        break;
      }
      case "closeEditor": closeSheet(); break;
      case "edAdd": if (UI.edit && UI.edit.notes.length < MAX_STRINGS) { UI.edit.notes.push(UI.edit.notes[UI.edit.notes.length - 1] || 64); renderEditor(); } break;
      case "edDel": if (UI.edit && UI.edit.notes.length > 1) { UI.edit.notes.splice(Number(ds.i), 1); renderEditor(); } break;
      case "edSave": if (UI.edit) saveEditor(); break;
      case "stopTone": stopTone(); renderTones(); break;
      case "modalOk": if (modalOk) modalOk(); break;
      case "modalCancel": closeModal(); break;
      case "install":
        if (installPrompt) { installPrompt.prompt(); installPrompt.userChoice.finally(() => { installPrompt = null; render(); }); }
        break;
      case "installLater": SET.installDismissed = true; saveSet(); render(); break;
    }
  });
  $("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
  // Ťahanie prstom: po veľkom čísle tempa (hore/doprava = rýchlejšie, 6 bodov = 1 BPM)
  // a po spodnom paneli okna nadol (od 90 bodov sa zavrie, ako ťuknutie vedľa okna).
  let drag = null;
  document.addEventListener("pointerdown", e => {
    const t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    const bpm = t.closest(".bpm-drag"), card = t.closest(".modal-card");
    if (bpm) { drag = { kind: "bpm", el: bpm, x: e.clientX, y: e.clientY, v: SET.bpm }; bpm.classList.add("drag"); }
    else if (card && !t.closest("button, input, select, textarea, a")) drag = { kind: "sheet", el: card, y: e.clientY, dy: 0 };
    else return;
    try { drag.el.setPointerCapture(e.pointerId); } catch (err) { /* nič */ }
  });
  document.addEventListener("pointermove", e => {
    if (!drag) return;
    if (drag.kind === "bpm") {
      const v = drag.v + Math.round((drag.y - e.clientY + e.clientX - drag.x) / 6);
      if (v !== SET.bpm) { setBpm(v, false); const r = $("#m-bpm"); if (r) r.value = String(SET.bpm); }
    } else {
      drag.dy = Math.max(0, e.clientY - drag.y);
      drag.el.classList.add("drag");
      drag.el.style.transform = drag.dy ? "translateY(" + drag.dy + "px)" : "";
    }
  });
  const dragEnd = () => {
    if (!drag) return;
    const d = drag; drag = null;
    d.el.classList.remove("drag");
    if (d.kind === "sheet") { if (d.dy > 90) closeModal(); else d.el.style.transform = ""; }
  };
  document.addEventListener("pointerup", dragEnd);
  document.addEventListener("pointercancel", dragEnd);
  document.addEventListener("change", e => {
    const t = e.target;
    if (t.id === "import-file") { importFile(t.files && t.files[0]); return; }
    if (t.id === "set-lang") { setLanguage(t.value); return; }
    if (t.id === "set-temper" || t.id === "set-tkey") {
      const k = t.id === "set-temper" ? "temper" : "temperKey", v = k === "temperKey" ? Number(t.value) : t.value;
      const next = cleanSettings(Object.assign({}, SET, { [k]: v }));
      if (next[k] !== v) return;
      SET[k] = v; saveSet(); restartListening(); openSettings(); return;
    }
    if (t.id === "m-bpm") { setBpm(t.value, false); return; }
    if (t.dataset && t.dataset.ed !== undefined && UI.edit) {
      const v = Number(t.value), i = Number(t.dataset.ed);
      if (Number.isInteger(v) && v >= MIN_NOTE && v <= MAX_NOTE && i >= 0 && i < UI.edit.notes.length) UI.edit.notes[i] = v;
    }
  });
  document.addEventListener("input", e => {
    if (e.target.id === "ed-name" && UI.edit) UI.edit.name = e.target.value;
    if (e.target.id === "prof-name" && UI.prof) UI.prof.name = e.target.value;
    if (e.target.id === "preset-name" && UI.preset) UI.preset.name = e.target.value;
    if (e.target.id === "m-bpm") setBpm(e.target.value, false);
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (!$("#modal").hidden) closeModal();
    else if (!$("#sheet").hidden) closeSheet();
    else if (UI.stage) { UI.stage = false; render(); }
  });

  // ---------- Inštalácia ----------
  let installPrompt = null;
  const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function installCard() {
    if (NATIVE || isStandalone() || SET.installDismissed) return "";
    if (installPrompt) {
      return '<div class="card"><h3>' + T("installTitle") + '</h3><p class="small muted">' + T("installText") + "</p>" +
        '<div class="row"><button class="btn" data-act="install" type="button" style="flex:1">' + T("installBtn") + '</button><button class="btn ghost" data-act="installLater" type="button">' + T("later") + "</button></div></div>";
    }
    if (isIOS) {
      return '<div class="card"><h3>' + T("iosTitle") + '</h3><p class="small muted">' + T("iosText") + "</p>" +
        '<button class="btn ghost" data-act="installLater" type="button">' + T("understood") + "</button></div>";
    }
    return "";
  }
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    installPrompt = e;
    if (UI.tab === "tune" && !L && $("#sheet").hidden) render();
  });
  window.addEventListener("appinstalled", () => { installPrompt = null; toast(T("installed")); render(); });

  // Keď používateľ odíde z appky, mikrofón a tón hneď vypneme (súkromie aj batéria).
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") return;
    if (UI.mode !== "tune") closeSheet();          // kalibrácia či intonácia sa zavrie
    stopListening();
    stopTone();
    stopMetro();
    UI.resume = false;
    if (UI.tab === "tones") render();
  });
  // otočenie, zmena okna alebo načítanie písma mení voľné miesto pre kresbu nástroja
  const redrawInst = () => { if (UI.tab === "tune" && canvasView()) drawCanvas(); };
  window.addEventListener("resize", redrawInst);
  window.addEventListener("load", redrawInst);
  window.addEventListener("pagehide", () => { stopListening(); stopTone(); stopMetro(); });
  // Appka môže byť otvorená dvakrát (nainštalovaná + karta) – nastavenia z druhej kópie načítame.
  window.addEventListener("storage", e => {
    if (e.key !== SET_KEY && e.key !== null) return;
    load(); applyLang(); applyTheme(); restartListening();
    if ($("#sheet").hidden) render();
  });

  load();
  applyLang();
  applyTheme();
  render();

  // Tlačidlo Späť v Androide: zavrie okno, vráti sa na Ladiť, tam appku odloží do pozadia (mikrofón a tón sa vypnú).
  const APP = plugin("App");
  if (APP) APP.addListener("backButton", () => {
    if (!$("#modal").hidden) closeModal();
    else if (!$("#sheet").hidden) closeSheet();
    else if (UI.stage) { UI.stage = false; render(); }
    else if (UI.tab !== "tune") setTab("tune");
    else { stopListening(); stopTone(); stopMetro(); if (APP.minimizeApp) APP.minimizeApp().catch(() => {}); }
  });
  clearExports();

  // v natívnej appke sú súbory priamo v balíku, service worker netreba
  if (!NATIVE && "serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => { /* offline režim nie je dostupný */ });
  }
})();
