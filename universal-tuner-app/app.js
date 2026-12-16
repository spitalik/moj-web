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
  const defaults = () => ({ theme: "dark", lang: I18.DEFAULT, inst: "guitar", tuning: "std", a4: 440, notation: "sk", accidental: "sharp",
    tol: 10, gate: "medium", transpose: "c", custom: [], installDismissed: false,
    stringMode: "auto", views: {}, temper: "equal", temperKey: 0, bpm: 100, beats: 4 });
  const BPM_MIN = 30, BPM_MAX = 250, BEATS = [1, 2, 3, 4, 5, 6, 7];
  const VIEWS = ["instrument", "gauge"];   // kresba nástroja alebo ručička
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
  function curTuning() {
    const ins = curInst();
    return ins.tunings.find(t => t.id === SET.tuning) || ins.tunings[0] || null;   // null = chromatická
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
  const keyName = k => P.noteName(60 + k, nopts()).letter;
  const temperLabel = () => SET.temper === "equal" ? "" : T("temp." + SET.temper) + " (" + keyName(SET.temperKey) + ")";
  const fmtHz = hz => dec(hz, 1) + " Hz";
  const fmtCents = c => { const r = Math.round(c); return (r > 0 ? "+" : r < 0 ? "−" : "±") + Math.abs(r) + " ¢"; };

  // ---------- Vzhľad ----------
  const lightQuery = matchMedia("(prefers-color-scheme: light)");
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", SET.theme);
    const light = SET.theme === "light" || (SET.theme === "system" && lightQuery.matches);
    $("#theme-color").setAttribute("content", light ? "#f3f5fa" : "#141a2d");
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
  // Ručička: ±50 centov = ±60°. Stred kruhu (160, 170), polomer 140.
  const CX = 160, CY = 170, R = 140, DEG = 1.2;
  const pt = (deg, r) => { const a = deg * Math.PI / 180; return [(CX + r * Math.sin(a)).toFixed(1), (CY - r * Math.cos(a)).toFixed(1)]; };
  function gaugeSvg() {
    let h = '<svg viewBox="0 0 320 180" aria-hidden="true">';
    const z = SET.tol * DEG, [x1, y1] = pt(-z, R), [x2, y2] = pt(z, R);
    h += '<path class="zone" d="M' + x1 + " " + y1 + " A" + R + " " + R + " 0 0 1 " + x2 + " " + y2 + '"/>';
    for (let c = -50; c <= 50; c += 5) {
      const major = c % 25 === 0, [a, b] = pt(c * DEG, R - (major ? 22 : 12)), [e, f] = pt(c * DEG, R - 4);
      h += '<line class="tick' + (major ? " major" : "") + '" x1="' + a + '" y1="' + b + '" x2="' + e + '" y2="' + f + '"/>';
      if (major) { const [lx, ly] = pt(c * DEG, R + 14); h += '<text class="lbl" x="' + lx + '" y="' + ly + '">' + (c > 0 ? "+" + c : c < 0 ? "−" + -c : "0") + "</text>"; }
    }
    // ručička je len pri stupnici, stred ostáva pre veľký názov tónu
    h += '<g class="needle" id="t-needle"><line x1="' + CX + '" y1="' + (CY - R + 48) + '" x2="' + CX + '" y2="' + (CY - R - 4) + '"/><circle cx="' + CX + '" cy="' + (CY - R - 4) + '" r="5"/></g>';
    return h + "</svg>";
  }
  function stringsHtml(active) {
    const tu = curTuning();
    if (!tu) return "";
    // veľa strún (cimbal): mriežka po 6 tónoch, bez čísel strún (tóny sú zoradené od najnižšieho)
    const n = tu.notes.length, many = n > 7, grid = n > MAX_STRINGS;
    let h = '<div class="strings' + (grid ? " grid" : many ? " many" : "") + '" style="--n:' + n + ";--n2:" + Math.ceil(n / 2) + '">';
    tu.notes.forEach((m, i) => {
      const cls = ["str"];
      if (i === active) cls.push("on");
      if (UI.lock === i) cls.push("lock");
      if (UI.tuned[i]) cls.push("ok");
      const aria = T((grid ? "noteAria" : "stringAria") + (UI.tuned[i] ? "Tuned" : ""), { n: n - i, note: noteText(m) });
      h += '<button class="' + cls.join(" ") + '" data-str="' + i + '" type="button" aria-pressed="' + (UI.lock === i) + '" aria-label="' + esc(aria) + '">' +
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
  const viewOf = id => SET.views[id] || "instrument";
  const instView = () => canInstView() && viewOf(SET.inst) === "instrument";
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
    const sp = Math.max(18, Math.min(24, h / 15)), fw = Math.min(w * 0.5, Math.max(56, sp * n)), sx = i => cx - fw / 2 + fw * (i + 0.5) / n;
    const head = shape === "banjo" ? [1, 2, 3, 4] : Array.from({ length: n }, (_, i) => i);
    const tpc = shape === "mando" ? 2 : 1;                               // kolíkov na jeden tón (zbor)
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
    // koľko pražcov je vidno: pri vyššom hmatníku viac (aspoň 4,7, najviac 9)
    const fv = Math.max(4.7, Math.min(9, (botY - nutY) / 32));
    return { cx, nutY, botY, fw, sx, pegs, headW, r, top, shape, fv };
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
        const ex = cx - fw / 2 - 3;
        x.fillStyle = "#8d9299"; x.fillRect(p.x, p.y - 1.5, ex - p.x, 3);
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
  function drawInst() {
    const cv = $("#t-inst"), tu = curTuning();
    if (!cv || !cv.getContext || !tu) return;
    const w = Math.round(cv.clientWidth || 300), H = instH(cv), dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(H * dpr); }
    const x = cv.getContext("2d"), c = instColors(), n = tu.notes.length;
    const shape = instShape(n);
    const lay = instLayout(n, shape, w, H), { cx, nutY, botY, fw, sx, pegs, r } = lay;
    // statická časť zo zásobníka
    const key = [SET.inst, tu.notes.join(), w, H, dpr, shape].join("|");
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
      const p = pegs[i], on = i === act, sX = sx(i), y0 = p.neck ? p.y : nutY;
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
        if (p.neck) { x.moveTo(cx - fw / 2 - 3, p.y); x.lineTo(sX, p.y); }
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
      }
      // struna na hmatníku; zvolená sa vlní
      const spacing = fw / n, A = on ? VIS.amp * Math.min(8, spacing * (subs.length > 1 ? 0.3 : 0.42)) : 0;
      subs.forEach(([o]) => strokeStr(() => {
        x.beginPath();
        if (!A) { x.moveTo(sX + o, y0); x.lineTo(sX + o, botY + 8); }
        else for (let s = 0; s <= 1.0001; s += 0.0125) {
          const off = A * Math.sin(Math.PI * s) * Math.sin(2 * Math.PI * 5 * s - VIS.phase), Y = y0 + s * (botY + 8 - y0);
          if (s === 0) x.moveTo(sX + o + off, Y); else x.lineTo(sX + o + off, Y);
        }
      }, true));
    });
  }
  // Animácia beží len počas ladenia na karte Ladiť.
  function animFrame(t) {
    raf = 0;
    if (!L || UI.tab !== "tune" || !$("#t-inst")) return;
    const dt = Math.min(60, VIS.t ? t - VIS.t : 16);
    VIS.t = t;
    // výchylka sa plynulo blíži k hlasitosti; posun vlny podľa centov (±50 ¢ ≈ 2,5 vlny za sekundu)
    VIS.amp += (VIS.target - VIS.amp) * Math.min(1, dt / 120);
    if (!reduceMotion.matches && VIS.live) VIS.phase += Math.max(-50, Math.min(50, VIS.cents)) * 0.0011 * dt;
    if (reduceMotion.matches) VIS.amp = VIS.target ? 0.5 : 0;
    drawInst();
    raf = requestAnimationFrame(animFrame);
  }
  function animStart() {
    if (!raf && typeof requestAnimationFrame === "function" && instView()) { VIS.t = 0; raf = requestAnimationFrame(animFrame); }
  }
  // údaje z detektora (volá show() každých 70 ms)
  function feedInst(s, db, active, c, ok) {
    VIS.active = active; VIS.cents = c; VIS.ok = ok; VIS.live = !!(s && s.live);
    VIS.target = s ? Math.max(0.15, Math.min(1, (db + 62) / 40)) * (s.live ? 1 : 0.5) : 0;
    animStart();
  }
  function resetVis() { VIS.active = -1; VIS.live = false; VIS.target = 0; VIS.amp = 0; VIS.ok = false; }

  function viewTune() {
    const ins = curInst(), tu = curTuning();
    // tune-a / tune-b: na výšku sa nezobrazia (display: contents), na šírku sú pravý stĺpec vedľa ladičky
    let h = '<div class="tune-a"><button class="inst-btn" data-goto="inst" type="button"><span class="ico">' + ins.icon + '</span><span class="txt"><span class="eyebrow">' + T("instrument") + '</span><b>' +
      esc(ins.name) + '</b><span class="small muted">' + (tu ? esc(tu.name) + " · " + esc(notesText(tu.notes)) : esc(T("transposeSummary", { t: transLetter(transpose()), hz: SET.a4 }))) +
      (temperLabel() ? " · " + esc(temperLabel()) : "") + '</span></span><span class="chev">›</span></button>';
    const iv = instView();
    // prepínač zobrazenia pre tento nástroj
    if (canInstView()) h += '<div class="seg view-seg" role="group" aria-label="' + esc(T("viewLabel")) + '" style="--n:2">' +
      VIEWS.map(v => '<button data-view="' + v + '" type="button" aria-pressed="' + (viewOf(SET.inst) === v) + '">' + T(v === "instrument" ? "viewInstrument" : "viewGauge") + "</button>").join("") + "</div>";
    h += "</div>";
    h += '<div class="card gauge' + (iv ? " instview" : "") + '" id="t-gauge" data-state="' + (L ? "listen" : "idle") + '">' + (iv ? '<div class="iv-top">' : gaugeSvg()) +
      '<div class="note" id="t-note">–</div>' + (iv ? "<div>" : "") +
      '<div class="readout"><span id="t-cents"></span><span id="t-hz"></span></div>' +
      '<p class="status" id="t-status" aria-live="polite">' + T(L ? (tu ? "playString" : "playNote") : "tapStart") + "</p>" + (iv ? "</div></div>" : "") +
      '<p class="heard" id="t-heard"></p>' +
      (L && !iv ? traceSvg() : "") +
      (iv ? '<canvas id="t-inst" class="inst-canvas" height="' + INST_H + '" role="img" aria-label="' + esc(T("instCanvas")) + '"></canvas>' : "") +
      '<div class="level" aria-hidden="true"><i id="t-level"></i></div></div><div class="tune-b">';
    if (tu) h += '<div id="t-strings">' + stringsHtml(-1) + '</div><p class="small muted" id="t-hint">' + stringsHint() + "</p>";
    h += '<button class="btn big" data-act="listen" type="button" id="t-listen">' + T(L ? "stop" : "startTuning") + "</button>";
    if (canIntonation()) h += '<button class="link" data-act="inton" type="button">' + T("intonLink") + "</button>";
    if (!L) h += installCard();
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
    L.tracker.reset(); L.inTune = null; L.trace = [];
  }

  const IN_TUNE_MS = 800;   // tak dlho musí struna znieť naladená, kým ju označíme ✓
  function tick() {
    if (!L) return;
    const now = Date.now();
    L.an.getFloatTimeDomainData(L.buf);
    const db = P.levelDb(L.buf);
    let r = null;
    if (db > GATE[SET.gate]) {
      r = P.detect(L.buf, L.ctx.sampleRate, L.range);
      if (r && r.clarity < 0.6) r = null;      // šum, viac tónov naraz
    }
    const s = L.tracker.feed(now, r);
    if (UI.mode === "calib") calibTick(s);
    else if (UI.mode === "inton") intonTick(s);
    else show(s, db, now);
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
          const f = P.foldOctave(P.cents(s.hz, tHz(tu.notes[active])));
          c = f.cents;
          heard = T(f.octaves ? "heardOctave" : "heard", { note: noteText(n.midi) });
        } else {
          active = P.nearestString(s.hz, tu.notes, SET.a4, tHz).index;
          c = P.cents(s.hz, tHz(tu.notes[active]));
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
    if (instView()) feedInst(s, db, active, c, Math.abs(c) <= SET.tol);
    const nd = $("#t-needle");
    if (nd) nd.style.transform = "rotate(" + (s ? Math.max(-50, Math.min(50, c)) * DEG : 0).toFixed(1) + "deg)";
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
  function markTuned(i, tu) {
    UI.tuned[i] = true;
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
    UI.mode = "tune"; UI.cal = null; UI.ion = null; UI.modeOwn = false;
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
  const canIntonation = () => { const tu = curTuning(); return !!tu && tu.notes.length <= MAX_STRINGS && P.FRETTED.includes(SET.inst); };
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

  // ---------- Nástroj ----------
  function viewInst() {
    let h = '<div class="head"><span class="eyebrow">' + T("choose") + "</span><h2>" + T("whatTune") + "</h2></div>";
    instruments().forEach(ins => {
      const sel = SET.inst === ins.id, open = UI.open === ins.id || (UI.open === null && sel);
      h += '<div class="card"><button class="inst-btn" style="padding:0;background:none;border:0" data-open="' + ins.id + '" type="button" aria-expanded="' + open + '">' +
        '<span class="ico">' + ins.icon + '</span><span class="txt"><b>' + esc(ins.name) + "</b>" +
        '<span class="small muted">' + instSummary(ins) + "</span></span>" + (sel ? '<span class="pick">' + T("selected") + "</span>" : '<span class="chev">' + (open ? "⌄" : "›") + "</span>") + "</button>";
      if (open) h += instBody(ins);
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
    const c = SET.custom.find(x => x.id === id), cur = curTuning();
    UI.edit = c ? { id: c.id, name: c.name, notes: c.notes.slice() } : preset ? { id: null, name: preset.name, notes: preset.notes.slice() } :
      { id: null, name: "", notes: cur && cur.notes.length <= MAX_STRINGS ? cur.notes.slice() : [40, 45, 50, 55, 59, 64] };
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
    h += '<button class="btn big" data-act="edSave" type="button">' + T("saveAndTune") + "</button></div>";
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
    closeSheet();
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
  const TONE_MAX_MS = 60000;            // tón sa sám vypne po minúte
  function playTone(midi) {
    const was = playing && playing.midi;
    stopTone();
    if (was === midi) { renderTones(); return; }
    try {
      audioOut();
      const osc = toneCtx.createOscillator(), gain = toneCtx.createGain(), t0 = toneCtx.currentTime;
      // vyššie harmonické, aby bolo počuť aj nízke tóny v malom reproduktore telefónu
      const real = new Float32Array([0, 0, 0, 0, 0, 0, 0]), imag = new Float32Array([0, 1, 0.55, 0.35, 0.22, 0.12, 0.07]);
      osc.setPeriodicWave(toneCtx.createPeriodicWave(real, imag));
      osc.frequency.value = tHz(midi);
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(0.28, t0 + 0.04);
      osc.connect(gain); gain.connect(toneCtx.destination);
      osc.start();
      playing = { midi, osc, gain, timer: setTimeout(() => { stopTone(); renderTones(); }, TONE_MAX_MS) };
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
      p.osc.stop(t + 0.1);
    } catch (e) { /* nič */ }
  }
  function toneBtn(midi) {
    return '<button class="tone" data-tone="' + midi + '" type="button" aria-pressed="' + (playing && playing.midi === midi ? "true" : "false") + '" aria-label="' + esc(T("noteAria", { note: noteText(midi) })) + '">' + noteHtml(midi) + "</button>";
  }
  function viewTones() {
    const tu = curTuning(), ins = curInst();
    let h = '<div class="head"><span class="eyebrow">' + T("byEar") + "</span><h2>" + T("refTones") + "</h2></div>";
    if (tu) {
      h += '<div class="card"><h3>' + esc(ins.name) + " · " + esc(tu.name) + '</h3><div class="tone-grid" style="--n:' + Math.min(tu.notes.length, 6) + '">' +
        tu.notes.map(toneBtn).join("") + '</div><p class="small muted">' + T("tonesHint") + "</p></div>";
    }
    h += '<div class="card"><h3>' + T("allNotes") + '</h3><span class="small muted">' + T("octave") + '</span><div class="seg" style="--n:6">';
    for (let o = 1; o <= 6; o++) h += '<button data-oct="' + o + '" type="button" aria-pressed="' + (UI.octave === o) + '" aria-label="' + esc(T("octaveN", { n: o })) + '">' + o + "</button>";
    h += '</div><div class="tone-grid keys">';
    for (let p = 0; p < 12; p++) h += toneBtn((UI.octave + 1) * 12 + p);
    h += '</div><p class="small muted">' + T("tonesFoot", { hz: SET.a4 }) + "</p></div>";
    if (playing) h += '<button class="btn ghost" data-act="stopTone" type="button">' + T("stopTone") + "</button>";
    return h;
  }
  function renderTones() { if (UI.tab === "tones" && $("#sheet").hidden) render(); }

  // ---------- Metronóm ----------
  // Údery sa plánujú vopred na hodinách Web Audio (presnejšie ako časovač): každých 25 ms sa naplánujú tie,
  // ktoré prídu v najbližších 120 ms. Bodky taktu sa rozsvietia, keď úder naozaj zaznie.
  let M = null;   // { timer, next (čas ďalšieho úderu), beat (jeho doba), queue: [{ t, b }] }
  const LOOKAHEAD = 0.12;
  const TEMPI = [[40, "Grave"], [60, "Largo"], [66, "Larghetto"], [76, "Adagio"], [108, "Andante"], [120, "Moderato"], [156, "Allegro"], [176, "Vivace"], [200, "Presto"], [BPM_MAX + 1, "Prestissimo"]];
  const tempoName = bpm => (TEMPI.find(([max]) => bpm < max) || TEMPI[TEMPI.length - 1])[1];
  function startMetro() {
    if (M) return;
    let ctx;
    try { ctx = audioOut(); } catch (e) { toast(T("toneFail")); return; }
    M = { next: ctx.currentTime + 0.06, beat: 0, queue: [], timer: null };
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
  function metroClick(t, accent) {
    try {
      const ctx = toneCtx, osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = accent ? 1760 : 1046.5;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(accent ? 0.55 : 0.4, t + 0.002);
      gain.gain.linearRampToValueAtTime(0, t + 0.05);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t); osc.stop(t + 0.06);
    } catch (e) { /* jeden úder vynechá */ }
  }
  function metroTick() {
    if (!M || !toneCtx) return;
    const now = toneCtx.currentTime;
    if (M.next < now - 0.2) M.next = now + 0.05;      // po prerušení (pozadie) nedobiehame zmeškané údery
    while (M.next < now + LOOKAHEAD) {
      metroClick(M.next, M.beat === 0 && SET.beats > 1);
      M.queue.push({ t: M.next, b: M.beat });
      M.next += 60 / SET.bpm;
      M.beat = (M.beat + 1) % SET.beats;
    }
    let cur = -1;
    while (M.queue.length && M.queue[0].t <= now) cur = M.queue.shift().b;
    if (cur >= 0) { const d = $("#m-dots"); if (d) d.innerHTML = dotsHtml(cur); }
  }
  const dotsHtml = on => Array.from({ length: SET.beats }, (_, i) => '<i class="' + (i === 0 && SET.beats > 1 ? "acc" : "") + (i === on ? " on" : "") + '"></i>').join("");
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
      '<div><b id="m-bpmv">' + SET.bpm + '</b><span class="small muted">BPM · <span id="m-tempo">' + tempoName(SET.bpm) + "</span></span></div>" +
      '<button class="btn ghost" data-act="bpm" data-d="1" type="button" aria-label="' + esc(T("bpmUp")) + '">+</button></div>' +
      '<input type="range" id="m-bpm" min="' + BPM_MIN + '" max="' + BPM_MAX + '" step="1" value="' + SET.bpm + '" aria-label="' + esc(T("tempo")) + '">' +
      '<div class="beats" id="m-dots" aria-hidden="true">' + dotsHtml(-1) + "</div></div>";
    h += '<div class="card"><span class="set-label">' + T("beatsLabel") + "</span>" + seg("beats", BEATS.map(b => [b, String(b)]), SET.beats) +
      '<p class="small muted">' + T("beatsHint") + "</p></div>";
    h += '<div class="row"><button class="btn ghost" data-act="tap" type="button" style="flex:1">' + T("tapTempo") + "</button>" +
      '<button class="btn" data-act="metro" type="button" style="flex:2">' + T(M ? "stop" : "metroStart") + "</button></div>";
    return h;
  }
  function renderMetro() { if (UI.tab === "metro" && $("#sheet").hidden) render(); }

  // ---------- Nastavenia ----------
  function seg(act, list, cur) {
    return '<div class="seg" style="--n:' + list.length + '">' + list.map(([v, l]) => '<button data-set="' + act + '" data-v="' + v + '" type="button" aria-pressed="' + (String(cur) === String(v)) + '">' + l + "</button>").join("") + "</div>";
  }
  function openSettings() {
    let h = '<div class="sheet-top"><button class="icon-btn" data-act="closeSheet" type="button" aria-label="' + esc(T("close")) + '">✕</button><span class="eyebrow">' + T("settings") + '</span><span style="width:38px"></span></div><div class="scroll">';
    // jazyk: názvy jazykov sú vždy v danom jazyku, aby sa dali nájsť aj v cudzom prostredí
    h += '<div class="card"><label class="set-label" for="set-lang">' + T("language") + (I18.lang() !== "en" ? " · Language" : "") + '</label><select id="set-lang">' +
      I18.languages().map(l => '<option value="' + l.code + '"' + (l.code === I18.lang() ? " selected" : "") + ">" + esc(l.flag + " " + l.name) + "</option>").join("") + "</select></div>";
    h += '<div class="card"><span class="set-label">' + T("appearance") + "</span>" + seg("theme", [["dark", T("themeDark")], ["light", T("themeLight")], ["system", T("themeSystem")]], SET.theme) + "</div>";
    h += '<div class="card"><span class="set-label">' + T("a4Label") + '</span><div class="a4"><button class="btn ghost" data-act="a4" data-d="-1" type="button" aria-label="' + esc(T("a4Down")) + '">−</button><b id="a4v">' + SET.a4 +
      ' Hz</b><button class="btn ghost" data-act="a4" data-d="1" type="button" aria-label="' + esc(T("a4Up")) + '">+</button></div>' +
      '<p class="small muted">' + T("a4Hint") + (SET.a4 !== 440 ? ' <button class="link" data-act="a4reset" type="button">' + T("a4Reset") + "</button>" : "") + "</p>" +
      '<button class="btn ghost" data-act="calib" type="button">' + T("calBtn") + "</button></div>";
    h += '<div class="card"><span class="set-label">' + T("noteNames") + "</span>" + seg("notation", [["sk", "C D E F G A H"], ["en", "C D E F G A B"]], SET.notation) +
      '<p class="small muted">' + T("noteNamesHint") + "</p>" +
      '<span class="set-label">' + T("accidentals") + "</span>" + seg("accidental", [["sharp", T("sharps")], ["flat", T("flats")]], SET.accidental) + "</div>";
    h += '<div class="card"><span class="set-label">' + T("stringModeLabel") + "</span>" + seg("stringMode", [["auto", T("stringModeAuto")], ["next", T("stringModeNext")]], SET.stringMode) +
      '<p class="small muted">' + T("stringModeHint") + "</p></div>";
    h += '<div class="card"><label class="set-label" for="set-temper">' + T("temperLabel") + '</label><select id="set-temper">' +
      P.TEMPERAMENTS.map(t => '<option value="' + t.id + '"' + (t.id === SET.temper ? " selected" : "") + ">" + esc(T("temp." + t.id)) + "</option>").join("") + "</select>" +
      (SET.temper !== "equal" ? '<label class="set-label" for="set-tkey">' + T("temperKey") + '</label><select id="set-tkey">' +
        Array.from({ length: 12 }, (_, k) => '<option value="' + k + '"' + (k === SET.temperKey ? " selected" : "") + ">" + esc(keyName(k)) + "</option>").join("") + "</select>" : "") +
      '<p class="small muted">' + T("temperHint") + "</p></div>";
    h += '<div class="card"><span class="set-label">' + T("tolLabel") + "</span>" + seg("tol", TOLS.map(t => [t, "±" + t + " ¢"]), SET.tol) +
      '<p class="small muted">' + T("tolHint") + "</p></div>";
    h += '<div class="card"><span class="set-label">' + T("gateLabel") + "</span>" + seg("gate", [["low", T("gateLow")], ["medium", T("gateMedium")], ["high", T("gateHigh")]], SET.gate) +
      '<p class="small muted">' + T("gateHint") + "</p></div>";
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
    h += '<div class="card"><h3>' + T("privStoredTitle") + '</h3><ul class="small plain"><li>' + T("privStored1") + "</li><li>" + T("privStored2") + "</li></ul>" +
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
  function closeSheet() { endMode(); $("#sheet").hidden = true; $("#sheet").innerHTML = ""; UI.edit = null; render(); }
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
    if (UI.tab === "tune" && instView()) { if (!L) resetVis(); drawInst(); animStart(); }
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
      if (!VIEWS.includes(ds.view) || !canInstView()) return;
      if (ds.view === "instrument") delete SET.views[SET.inst]; else SET.views[SET.inst] = ds.view; saveSet(); render(); return;
    }
    if (ds.open) { UI.open = UI.open === ds.open ? "" : ds.open; render(); return; }
    if (ds.tuning !== undefined && ds.inst) { selectTuning(ds.inst, ds.tuning); return; }
    if (ds.chroma) {
      SET.transpose = ds.chroma;
      if (SET.inst !== "chromatic") { SET.inst = "chromatic"; SET.tuning = ""; resetTuned(); restartListening(); }
      saveSet(); UI.open = null; setTab("tune"); return;
    }
    if (ds.ion !== undefined) { intonPick(Number(ds.ion)); return; }
    if (ds.tone) { playTone(Number(ds.tone)); return; }
    if (ds.oct) { UI.octave = Number(ds.oct); render(); return; }
    if (ds.set) {
      const k = ds.set, v = k === "tol" || k === "beats" ? Number(ds.v) : ds.v;
      const next = cleanSettings(Object.assign({}, SET, { [k]: v }));
      if (next[k] !== v) return;
      SET[k] = v; saveSet();
      if (k === "theme") applyTheme();
      if (k === "stringMode") { UI.lock = null; if (L) { L.tracker.reset(); L.inTune = null; } }
      if (k === "beats") { if (M) M.beat = 0; renderMetro(); return; }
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
      case "ionAgain": if (UI.ion && UI.ion.idx !== null) intonPick(UI.ion.idx); break;
      case "copyCustom": copyCustom(ds.ci, ds.ct); break;
      case "metro": if (M) stopMetro(); else startMetro(); break;
      case "bpm": setBpm(SET.bpm + Number(ds.d), true); break;
      case "tap": tapTempo(); break;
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
      case "closeEditor": UI.edit = null; closeSheet(); break;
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
    if (e.target.id === "m-bpm") setBpm(e.target.value, false);
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (!$("#modal").hidden) closeModal();
    else if (!$("#sheet").hidden) closeSheet();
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
  const redrawInst = () => { if (UI.tab === "tune" && instView()) drawInst(); };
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
    else if (UI.tab !== "tune") setTab("tune");
    else { stopListening(); stopTone(); stopMetro(); if (APP.minimizeApp) APP.minimizeApp().catch(() => {}); }
  });
  clearExports();

  // v natívnej appke sú súbory priamo v balíku, service worker netreba
  if (!NATIVE && "serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => { /* offline režim nie je dostupný */ });
  }
})();
