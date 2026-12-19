/* Spitalik AIO Tuner – rozpoznanie výšky tónu, názvy tónov a ladenia nástrojov.
   Čistá logika bez prehliadačových API, aby sa dala testovať v Node (tools/test.js).

   Postup:
   1. detect(): algoritmus YIN na časovom priebehu z mikrofónu (AnalyserNode.getFloatTimeDomainData).
      Nájde periódu, ktorej posunutý signál sa najviac podobá sám sebe, a spresní ju parabolou.
      Funguje aj pri slabom základnom tóne (malé mikrofóny v telefóne basy takmer nezachytia).
   2. Tracker: vyhladí odčítania (medián), ignoruje osamotené skoky a chvíľu podrží posledný tón.
   3. noteOf() / nearestString(): tón, odchýlka v centoch (100 centov = poltón) a najbližšia struna. */
(function (root) {
  'use strict';

  // ---------- Tóny ----------
  // Interné názvy sú anglické (H = B). Zobrazenie podľa nastavenia: slovenské (B = B♭, H) alebo anglické.
  const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  // midi 69 = A4. Výsledok: { letter: 'A♯', octave: 3 }
  function noteName(midi, opts) {
    opts = opts || {};
    const pc = ((midi % 12) + 12) % 12, octave = Math.floor(midi / 12) - 1;
    let letter = (opts.accidental === 'flat' ? FLAT : SHARP)[pc];
    if (opts.notation === 'sk') {
      if (pc === 11) letter = 'H';
      else if (pc === 10) letter = 'B';      // v slovenskom názvosloví je B to, čo je v anglickom B♭ (A♯)
    }
    return { letter, octave };
  }
  const label = (midi, opts) => { const n = noteName(midi, opts); return n.letter + n.octave; };

  // 'E2', 'F#3', 'Bb1' (anglické názvy) -> midi
  function parseNote(s) {
    const m = /^([A-G])([#b]?)(-?\d)$/.exec(String(s).trim());
    if (!m) return null;
    return PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
  }
  const midiToHz = (midi, a4) => (a4 || 440) * Math.pow(2, (midi - 69) / 12);
  const hzToMidi = (hz, a4) => 69 + 12 * Math.log2(hz / (a4 || 440));
  const cents = (hz, ref) => 1200 * Math.log2(hz / ref);

  // Najbližší tón: { midi, cents, hz (presná frekvencia tónu) }
  function noteOf(hz, a4) {
    const m = hzToMidi(hz, a4), midi = Math.round(m);
    return { midi, cents: (m - midi) * 100, hz: midiToHz(midi, a4) };
  }

  // Najbližšia struna podľa vzdialenosti v centoch. notes: midi čísla strún. Vráti { index, cents }.
  // toHz: voliteľná funkcia midi -> Hz (napr. s temperovaním)
  function nearestString(hz, notes, a4, toHz) {
    let best = -1, bestC = Infinity;
    notes.forEach((n, i) => {
      const c = cents(hz, toHz ? toHz(n, i) : midiToHz(n, a4));
      if (Math.abs(c) < Math.abs(bestC) - 1e-9) { best = i; bestC = c; }
    });
    return best < 0 ? null : { index: best, cents: bestC };
  }

  // ---------- Hlasitosť ----------
  function levelDb(samples) {
    let s = 0;
    for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i];
    const rms = Math.sqrt(s / samples.length);
    return rms > 0 ? 20 * Math.log10(rms) : -100;
  }

  // ---------- Výška tónu (YIN) ----------
  // buf: Float32Array, sr: vzorkovacia frekvencia. opts: { minHz, maxHz, threshold }.
  // Vráti { hz, clarity } (clarity 0–1, čím vyššie, tým čistejší periodický tón) alebo null.
  function detect(buf, sr, opts) {
    opts = opts || {};
    const minHz = opts.minHz || 30, maxHz = opts.maxHz || 2500, thr = opts.threshold || 0.15;
    let x = buf, rate = sr;
    // nízke tóny: polovičná vzorkovacia frekvencia = štvrtinový výpočet, presnosť stačí
    // (pred zahodením každej druhej vzorky jednoduchý dolnopriepustný filter 1-3-3-1)
    if (sr / minHz > 400 && maxHz < sr / 8) {
      const h = Math.floor((buf.length - 3) / 2);
      x = new Float32Array(h);
      for (let i = 0; i < h; i++) x[i] = (buf[2 * i] + 3 * buf[2 * i + 1] + 3 * buf[2 * i + 2] + buf[2 * i + 3]) / 8;
      rate = sr / 2;
    }
    const n = x.length;
    const maxTau = Math.min(Math.floor(rate / minHz), Math.floor(n * 2 / 3));
    const minTau = Math.max(2, Math.floor(rate / maxHz));
    if (maxTau <= minTau + 2) return null;
    const W = n - maxTau;
    // odstránime jednosmernú zložku
    let mean = 0;
    for (let i = 0; i < n; i++) mean += x[i];
    mean /= n;
    if (mean !== 0) { const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = x[i] - mean; x = y; }

    const d = new Float32Array(maxTau + 2);
    for (let tau = 1; tau <= maxTau + 1; tau++) {
      let s = 0;
      for (let i = 0; i < W; i++) { const v = x[i] - x[i + tau]; s += v * v; }
      d[tau] = s;
    }
    // kumulatívne normalizovaný rozdiel
    const c = new Float32Array(maxTau + 2);
    c[0] = 1;
    let run = 0;
    for (let tau = 1; tau <= maxTau + 1; tau++) {
      run += d[tau];
      c[tau] = run > 0 ? d[tau] * tau / run : 1;
    }
    let tau = -1;
    for (let t = minTau; t <= maxTau; t++) {
      if (c[t] < thr) {
        // najhlbšie miesto celej jamy pod prahom (šum robí na dne drobné falošné minimá)
        let best = t;
        while (t + 1 <= maxTau && c[t + 1] < thr) { t++; if (c[t] < c[best]) best = t; }
        tau = best;
        break;
      }
    }
    if (tau < 0) {
      // žiadne miesto pod prahom: vezmeme najhlbšie, ak je aspoň trochu periodické
      let best = minTau;
      for (let t = minTau + 1; t <= maxTau; t++) if (c[t] < c[best]) best = t;
      if (c[best] > 0.3 || best === maxTau) return null;
      tau = best;
    }
    if (tau >= maxTau) return null;
    // spresnenie polohy minima parabolou (na pôvodnom rozdiele, normalizovaný je pri krátkych periódach skreslený)
    const b = c[tau];
    const a = d[tau - 1], m = d[tau], e = d[tau + 1];
    const den = a - 2 * m + e;
    const shift = den > 0 ? Math.max(-0.5, Math.min(0.5, (a - e) / (2 * den))) : 0;
    const hz = rate / refine(x, W, maxTau, tau + shift);
    if (hz < minHz * 0.97 || hz > maxHz * 1.03) return null;
    return { hz, clarity: Math.max(0, Math.min(1, 1 - b)) };
  }

  // Spresnenie periódy: minimum hľadáme pri k-násobku periódy (čo najďalej), chyba paraboly sa vydelí k.
  function refine(x, W, maxTau, t0) {
    const k = Math.floor((maxTau - 3) / t0);
    if (k < 2) return t0;
    const dAt = L => { let s = 0; for (let i = 0; i < W; i++) { const v = x[i] - x[i + L]; s += v * v; } return s; };
    const c = Math.round(k * t0), w = Math.max(2, Math.ceil(k * 0.1));   // odhad t0 môže byť mimo o desatinu vzorky
    let best = c, vals = {};
    for (let L = c - w; L <= c + w; L++) { vals[L] = dAt(L); if (vals[L] < vals[best]) best = L; }
    if (best === c - w || best === c + w) return t0;          // minimum na okraji – necháme pôvodný odhad
    const a = vals[best - 1], m = vals[best], e = vals[best + 1], den = a - 2 * m + e;
    const shift = den > 0 ? Math.max(-0.5, Math.min(0.5, (a - e) / (2 * den))) : 0;
    return (best + shift) / k;
  }

  // ---------- Vyhladenie ----------
  const HOLD_MS = 1200;      // po stíchnutí ešte chvíľu ukazujeme posledný tón
  const JUMP_CENTS = 70;     // väčší skok = iný tón (alebo chybné odčítanie)
  const HIST = 5;

  function median(a) {
    const s = a.slice().sort((p, q) => p - q), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function Tracker() { this.reset(); }
  Tracker.prototype.reset = function () { this.hist = []; this.pending = []; this.hz = null; this.lastT = null; };
  // r: { hz } alebo null (ticho / šum). Vráti { hz, live } alebo null.
  //   live = true, keď tón práve znie; false počas krátkeho podržania po stíchnutí.
  Tracker.prototype.feed = function (t, r) {
    if (r && r.hz > 0) {
      const ref = this.hz;
      if (ref !== null && Math.abs(cents(r.hz, ref)) <= JUMP_CENTS) {
        this.hist.push(r.hz);
        if (this.hist.length > HIST) this.hist.shift();
        this.pending = [];
      } else {
        // nový tón prijmeme až po dvoch zhodných odčítaniach po sebe (osamotený skok je chyba)
        const p = this.pending[this.pending.length - 1];
        if (p && Math.abs(cents(r.hz, p)) <= JUMP_CENTS / 2) this.pending.push(r.hz);
        else this.pending = [r.hz];
        if (this.pending.length >= 2) { this.hist = this.pending.slice(); this.pending = []; }
        else if (ref === null) return null;
        else return { hz: this.hz, live: false };
      }
      this.hz = median(this.hist);
      this.lastT = t;
      return { hz: this.hz, live: true };
    }
    this.pending = [];
    if (this.hz === null) return null;
    if (t - this.lastT > HOLD_MS) { this.hist = []; this.hz = null; return null; }
    return { hz: this.hz, live: false };
  };

  // tóny stupnice (triedy tónov pcs) v rozsahu midi od–do
  function scale(lo, hi, pcs) {
    const out = [];
    for (let m = lo; m <= hi; m++) if (pcs.includes(m % 12)) out.push(m);
    return out;
  }

  // ---------- Nástroje a ladenia ----------
  // Struny v poradí, v akom sú na nástroji (u gitary od najhrubšej 6. struny). Názvy tónov anglické.
  const RAW = [
    { id: 'guitar', name: 'Gitara', icon: '🎸', tunings: [
      ['std', 'Štandardné', 'E2 A2 D3 G3 B3 E4'],
      ['dropd', 'Drop D', 'D2 A2 D3 G3 B3 E4'],
      ['half', 'O poltón nižšie', 'Eb2 Ab2 Db3 Gb3 Bb3 Eb4'],
      ['dstd', 'O celý tón nižšie', 'D2 G2 C3 F3 A3 D4'],
      ['dropc', 'Drop C', 'C2 G2 C3 F3 A3 D4'],
      ['dadgad', 'DADGAD', 'D2 A2 D3 G3 A3 D4'],
      ['opend', 'Open D', 'D2 A2 D3 F#3 A3 D4'],
      ['openg', 'Open G', 'D2 G2 D3 G3 B3 D4'],
      ['opene', 'Open E', 'E2 B2 E3 G#3 B3 E4'],
      ['openc', 'Open C', 'C2 G2 C3 G3 C4 E4']
    ] },
    // 12-strunová: páry strún (oktávová struna je v páre prvá, ako sa na nástroji udiera)
    { id: 'guitar12', name: 'Gitara 12-strunová', icon: '🎸', tunings: [
      ['std', 'Štandardné', 'E3 E2 A3 A2 D4 D3 G4 G3 B3 B3 E4 E4']
    ] },
    { id: 'guitar7', name: 'Gitara 7-strunová', icon: '🎸', tunings: [
      ['std', 'Štandardné', 'B1 E2 A2 D3 G3 B3 E4'],
      ['dropa', 'Drop A', 'A1 E2 A2 D3 G3 B3 E4']
    ] },
    { id: 'bass', name: 'Basgitara', icon: '🎸', tunings: [
      ['std4', '4 struny', 'E1 A1 D2 G2'],
      ['dropd4', '4 struny – Drop D', 'D1 A1 D2 G2'],
      ['std5', '5 strún', 'B0 E1 A1 D2 G2'],
      ['std5c', '5 strún – vysoké C', 'E1 A1 D2 G2 C3'],
      ['std6', '6 strún', 'B0 E1 A1 D2 G2 C3']
    ] },
    { id: 'ukulele', name: 'Ukulele', icon: '🪕', tunings: [
      ['std', 'Štandardné (vysoké G)', 'G4 C4 E4 A4'],
      ['lowg', 'Nízke G', 'G3 C4 E4 A4'],
      ['d', 'D ladenie', 'A4 D4 F#4 B4'],
      ['bari', 'Barytónové', 'D3 G3 B3 E4']
    ] },
    { id: 'violin', name: 'Husle', icon: '🎻', tunings: [['std', 'Štandardné', 'G3 D4 A4 E5']] },
    { id: 'viola', name: 'Viola', icon: '🎻', tunings: [['std', 'Štandardné', 'C3 G3 D4 A4']] },
    { id: 'cello', name: 'Violončelo', icon: '🎻', tunings: [['std', 'Štandardné', 'C2 G2 D3 A3']] },
    { id: 'gamba', name: 'Viola da gamba', icon: '🎻', tunings: [
      ['bass', 'Basová', 'D2 G2 C3 E3 A3 D4'],
      ['tenor', 'Tenorová', 'G2 C3 F3 A3 D4 G4']
    ] },
    { id: 'dbass', name: 'Kontrabas', icon: '🎻', tunings: [
      ['std', 'Orchestrálne', 'E1 A1 D2 G2'],
      ['solo', 'Sólové', 'F#1 B1 E2 A2']
    ] },
    { id: 'mandolin', name: 'Mandolína', icon: '🪕', tunings: [
      ['std', 'Štandardné', 'G3 D4 A4 E5'],
      ['mandola', 'Mandola', 'C3 G3 D4 A4'],
      ['mcello', 'Mandočelo', 'C2 G2 D3 A3']
    ] },
    { id: 'banjo', name: 'Bendžo 5-strunové', icon: '🪕', tunings: [
      ['openg', 'Open G', 'G4 D3 G3 B3 D4'],
      ['dblc', 'Double C', 'G4 C3 G3 C4 D4'],
      ['gmod', 'G modálne (Sawmill)', 'G4 D3 G3 C4 D4']
    ] },
    { id: 'tbanjo', name: 'Bendžo tenorové', icon: '🪕', tunings: [
      ['std', 'Štandardné', 'C3 G3 D4 A4'],
      ['irish', 'Írske', 'G2 D3 A3 E4']
    ] },
    { id: 'balalaika', name: 'Balalajka', icon: '🪕', tunings: [['prima', 'Prímová', 'E4 E4 A4']] },
    { id: 'bouzouki', name: 'Buzuki (írske)', icon: '🪕', tunings: [['gdad', 'GDAD', 'G2 D3 A3 D4']] },
    // Cimbal má zbory 3–5 strún na jeden tón a chromatický rozsah, ladí sa tón po tóne (od najnižšieho).
    { id: 'cimbal', name: 'Cimbal', icon: '🎶', tunings: [['concert', 'Koncertný', 38, 88]] },
    { id: 'lapsteel', name: 'Lap steel gitara', icon: '🎸', tunings: [
      ['c6', 'C6', 'C3 E3 G3 A3 C4 E4'],
      ['opene', 'Open E', 'E2 B2 E3 G#3 B3 E4'],
      ['opend', 'Open D', 'D2 A2 D3 F#3 A3 D4'],
      ['openg', 'Open G', 'D2 G2 D3 G3 B3 D4']
    ] },
    // charango: 5 zborov po dvoch strunách, stredný zbor je v oktáve (E5 a E4)
    { id: 'charango', name: 'Charango', icon: '🪕', tunings: [['std', 'Štandardné', 'G4 G4 C5 C5 E5 E4 A4 A4 E5 E5']] },
    { id: 'cavaquinho', name: 'Cavaquinho', icon: '🪕', tunings: [
      ['std', 'Štandardné', 'D4 G4 B4 D5'],
      ['dgbe', 'DGBE', 'D4 G4 B4 E5']
    ] },
    { id: 'dulcimer', name: 'Dulcimer', icon: '🪕', tunings: [
      ['dad', 'DAD', 'D3 A3 D4'],
      ['daa', 'DAA', 'D3 A3 A3']
    ] },
    // oud: zbory od najhrubšieho (arabské ladenie)
    { id: 'oud', name: 'Oud', icon: '🪕', tunings: [['std', 'Štandardné', 'C2 F2 A2 D3 G3 C4']] },
    // harfa (háčiková): diatonické struny, ladí sa struna po strune od najnižšej
    { id: 'harp', name: 'Harfa', icon: '🎶', tunings: [
      ['cmaj', 'C dur', scale(36, 93, [0, 2, 4, 5, 7, 9, 11])],
      ['ebmaj', 'Es dur', scale(36, 92, [3, 5, 7, 8, 10, 0, 2])]
    ] }
  ];
  // tóny ladenia: text 'E2 A2 …' alebo rozsah midi od–do (všetky poltóny)
  const notesOf = (a, b) => Array.isArray(a) ? a.slice() : typeof a === 'number' ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : a.split(' ').map(parseNote);
  const INSTRUMENTS = RAW.map(i => ({
    id: i.id, name: i.name, icon: i.icon,
    tunings: i.tunings.map(([id, name, a, b]) => ({ id, name, notes: notesOf(a, b) }))
  }));

  // Transpozícia chromatickej ladičky: koľko poltónov pripočítať k znejúcemu tónu, aby vyšiel zapísaný.
  const TRANSPOSE = [
    { id: 'c', name: 'C – klavír, flauta, spev', shift: 0 },
    { id: 'bb', name: 'B♭ – klarinet, trúbka, tenor saxofón', shift: 2 },
    { id: 'eb', name: 'E♭ – alt a barytón saxofón', shift: 9 },
    { id: 'a', name: 'A – klarinet in A', shift: 3 },
    { id: 'f', name: 'F – lesný roh', shift: 7 }
  ];

  // Nástroje s pražcami: pri nich má zmysel kontrola intonácie (flažolet a tón na 12. pražci).
  const FRETTED = ['guitar', 'guitar12', 'guitar7', 'bass', 'ukulele', 'mandolin', 'banjo', 'tbanjo', 'balalaika', 'bouzouki', 'cavaquinho', 'charango', 'custom'];

  // ---------- Temperovanie ----------
  // Odchýlka každého tónu od rovnomerného temperovania v centoch, od základného tónu (tóniny) nahor.
  // Rovnomerné = 0. Čisté (5-limitné) a pytagorejské sú pomery celých čísel, stredotónové je 1/4-koma,
  // Werckmeister III podľa jeho tabuľky (od C).
  const TEMPERAMENTS = [
    { id: 'equal', off: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { id: 'just', off: [0, 11.7, 3.9, 15.6, -13.7, -2.0, -9.8, 2.0, 13.7, -15.6, -3.9, -11.7] },
    { id: 'pyth', off: [0, -9.8, 3.9, -5.9, 7.8, -2.0, 11.7, 2.0, -7.8, 5.9, -3.9, 9.8] },
    { id: 'meantone', off: [0, -24.0, -6.8, 10.3, -13.7, 3.4, -20.5, -3.4, -27.4, -10.3, 6.8, -17.1] },
    { id: 'werck3', off: [0, -9.8, -7.8, -5.9, -9.8, -2.0, -11.7, -3.9, -7.8, -11.7, -3.9, -7.8] }
  ];
  // Odchýlka tónu midi v temperovaní temp (id) s tóninou key (0 = C … 11 = H)
  function temperOffset(midi, temp, key) {
    const t = TEMPERAMENTS.find(x => x.id === temp);
    if (!t) return 0;
    return t.off[(((midi - (key || 0)) % 12) + 12) % 12];
  }
  // Cieľová frekvencia tónu s temperovaním
  const tempHz = (midi, a4, temp, key) => midiToHz(midi, a4) * Math.pow(2, temperOffset(midi, temp, key) / 1200);

  // Pri zamknutej strune mikrofón často zachytí oktávu (2. alebo 4. harmonickú) namiesto základného tónu.
  // Odchýlka blízko celej oktávy (±1 alebo ±2, do 100 centov) sa prepočíta do oktávy struny.
  function foldOctave(c) {
    for (const k of [1, -1, 2, -2]) if (Math.abs(c - 1200 * k) <= 100) return { cents: c - 1200 * k, octaves: k };
    return { cents: c, octaves: 0 };
  }

  // Intonácia: rozdiel tónu pritlačeného na 12. pražci oproti flažoletu v centoch (kladný = pražec je vysoko).
  // Vráti { cents, verdict: 'ok' | 'sharp' | 'flat' }; tol = tolerancia v centoch.
  function intonation(harmHz, frettedHz, tol) {
    const c = cents(frettedHz, harmHz);
    return { cents: c, verdict: Math.abs(c) <= (tol || 3) ? 'ok' : c > 0 ? 'sharp' : 'flat' };
  }

  // Kalibrácia A4 podľa počutého tónu: aké A4 (celé Hz) by dalo tomuto tónu presne jeho názov. null = mimo 415–466 Hz.
  function calibrateA4(hz) {
    const midi = Math.round(hzToMidi(hz, 440));
    const a4 = Math.round(hz * Math.pow(2, (69 - midi) / 12));
    return a4 >= 415 && a4 <= 466 ? { a4, midi } : null;
  }

  // Rozsah, v ktorom hľadáme tón: pod najnižšou strunou (povolená struna) aj nad najvyššou.
  function rangeFor(notes, a4) {
    if (!notes || !notes.length) return { minHz: 27, maxHz: 2100 };
    const lo = Math.min.apply(null, notes), hi = Math.max.apply(null, notes);
    return { minHz: midiToHz(lo - 7, a4), maxHz: midiToHz(hi + 7, a4) };
  }

  // ---------- Spektrum (ladenie v hluku, kontrola akordu) ----------
  // Rýchla Fourierova transformácia s Hannovým oknom nad poslednými n vzorkami (n = mocnina 2). Vráti veľkosti zložiek.
  const fftCache = {};
  function spectrum(buf, n) {
    let c = fftCache[n];
    if (!c) {
      c = { rev: new Uint32Array(n), cos: new Float64Array(n / 2), sin: new Float64Array(n / 2), win: new Float64Array(n) };
      let bits = 0;
      while ((1 << bits) < n) bits++;
      for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); c.rev[i] = r; }
      for (let k = 0; k < n / 2; k++) { c.cos[k] = Math.cos(2 * Math.PI * k / n); c.sin[k] = Math.sin(2 * Math.PI * k / n); }
      for (let i = 0; i < n; i++) c.win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1));
      fftCache[n] = c;
    }
    const re = new Float64Array(n), im = new Float64Array(n), off = buf.length - n;
    for (let i = 0; i < n; i++) re[c.rev[i]] = buf[off + i] * c.win[i];
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half, tr = re[b] * c.cos[k] + im[b] * c.sin[k], ti = im[b] * c.cos[k] - re[b] * c.sin[k];
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
    }
    const mag = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) mag[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i]);
    return mag;
  }
  const pow2 = len => { let n = 1; while (n * 2 <= len) n *= 2; return n; };
  const magAt = (mag, bin) => { const i = Math.floor(bin); return i < 0 || i + 1 >= mag.length ? 0 : mag[i] + (mag[i + 1] - mag[i]) * (bin - i); };
  // hladina šumu: medián veľkostí medzi 60 Hz a 5 kHz (vrcholy tónov sú úzke, medián ich nevidí)
  function noiseFloor(mag, hzBin) {
    const a = [], lo = Math.max(1, Math.round(60 / hzBin)), hi = Math.min(mag.length - 1, Math.round(5000 / hzBin));
    for (let i = lo; i < hi; i += 3) a.push(mag[i]);
    return a.length ? median(a) : 0;
  }
  // prah, nad ktorým je vrchol tónom: 4× šum a aspoň 0,2 % najsilnejšej zložky (pod tým sú len bočné laloky okna)
  function peakFloor(mag, hzBin) {
    let top = 0;
    for (let i = 1; i < mag.length; i++) if (mag[i] > top) top = mag[i];
    return Math.max(noiseFloor(mag, hzBin) * 4, top * 0.002);
  }
  // najvyšší vrchol v okolí ±w zložiek, poloha spresnená parabolou (na logaritme veľkosti)
  function peakNear(mag, bin, w) {
    const lo = Math.max(1, Math.round(bin - w)), hi = Math.min(mag.length - 2, Math.round(bin + w));
    let best = -1;
    for (let i = lo; i <= hi; i++) if (best < 0 || mag[i] > mag[best]) best = i;
    if (best < 0 || mag[best] <= 0 || mag[best] < mag[best - 1] || mag[best] < mag[best + 1]) return null;   // len skutočný vrchol, nie svah cudzieho tónu
    const a = Math.log(mag[best - 1] + 1e-12), m = Math.log(mag[best]), e = Math.log(mag[best + 1] + 1e-12), den = a - 2 * m + e;
    const shift = den < 0 ? Math.max(-0.5, Math.min(0.5, (a - e) / (2 * den))) : 0;
    return { bin: best + shift, mag: mag[best] };
  }

  // Ladenie v hluku: hľadá len tón okolo zvolenej struny (targetHz, ±span centov). Sčíta harmonické zložky kandidáta
  // a vyžaduje, aby aspoň tri vyčnievali nad šum – cudzí tón či hluk tak za strunu nepovažuje.
  // Potrebuje dlhší úsek zvuku (aspoň 8192 vzoriek), vráti { hz, clarity } alebo null.
  function specPitch(buf, sr, targetHz, span) {
    const n = pow2(buf.length);
    if (n < 2048 || !(targetHz > 0)) return null;
    span = span || 500;
    const mag = spectrum(buf, n), hzBin = sr / n, floor = peakFloor(mag, hzBin), top = Math.min(sr / 2, 6000);
    const K = [];
    for (let k = 1; k <= 6; k++) if (k === 1 || k * targetHz * 1.34 < top) K.push(k);
    let best = -1, bc = 0;
    for (let c = -span; c <= span; c += 5) {
      const f = targetHz * Math.pow(2, c / 1200);
      let s = 0;
      // logaritmus: jeden veľmi silný cudzí tón nepreváži niekoľko slabších zložiek struny
      K.forEach(k => { s += Math.log(1 + magAt(mag, k * f / hzBin) / (floor || 1e-9)); });
      if (s > best) { best = s; bc = c; }
    }
    const f0 = targetHz * Math.pow(2, bc / 1200), est = [];
    K.forEach(k => {
      const p = peakNear(mag, k * f0 / hzBin, Math.max(1.5, k * f0 * 0.012 / hzBin));
      if (!p || p.mag <= floor) return;
      // zložka tesne vedľa silnejšieho cudzieho tónu je ním posunutá – do výpočtu výšky nejde
      const pb = Math.round(p.bin);
      let side = 0;
      for (let i = Math.max(1, pb - 10); i <= Math.min(mag.length - 1, pb + 10); i++) if (Math.abs(i - pb) > 2 && mag[i] > side) side = mag[i];
      est.push({ hz: p.bin * hzBin / k, w: k * p.mag, dirty: side > p.mag * 1.5 });
    });
    if (est.length < Math.min(3, K.length)) return null;
    const clean = est.filter(e => !e.dirty);
    if (clean.length >= 2) { est.length = 0; clean.forEach(e => est.push(e)); }
    // vyššie zložky určujú výšku presnejšie (chyba polohy vrcholu sa delí číslom zložky), silnejšie sú menej zašumené;
    // zložky ďaleko od mediánu (cudzí tón) sa vynechajú
    const med = median(est.map(e => e.hz));
    let sw = 0, sum = 0;
    est.forEach(e => { if (Math.abs(cents(e.hz, med)) > 25) return; const w = e.w * e.w; sw += w; sum += w * e.hz; });
    return { hz: sw ? sum / sw : med, clarity: 1, partials: est.length };
  }

  // Kontrola akordu (alebo všetkých prázdnych strún naraz): pre každú strunu nájde jej harmonickú zložku,
  // ktorú nemá žiadna iná struna, a zmeria jej odchýlku. hzList = cieľové frekvencie strún.
  // Vráti pole: { cents } = nameraná odchýlka, { unknown: true } = strunu sa nedá odlíšiť od ostatných, null = nepočuť.
  function chordCheck(buf, sr, hzList) {
    const n = pow2(buf.length), mag = spectrum(buf, n), hzBin = sr / n, floor = peakFloor(mag, hzBin);
    return hzList.map((f, i) => {
      if (!(f > 0)) return null;
      let any = false;
      for (let k = 1; k <= 6; k++) {
        const pf = k * f;
        if (pf > Math.min(sr / 2, 6000)) break;
        // zložka je jedinečná, ak k nej žiadna iná struna (s iným tónom) nemá zložku bližšie ako 80 centov
        const clash = hzList.some((g, j) => {
          if (j === i || !(g > 0) || Math.abs(cents(g, f)) < 40) return false;
          const m = Math.round(pf / g);
          return m >= 1 && m <= 8 && Math.abs(cents(pf, m * g)) < 80;
        });
        if (clash) continue;
        any = true;
        const p = peakNear(mag, pf / hzBin, Math.max(1.5, pf * 0.024 / hzBin));
        if (p && p.mag > floor) return { cents: cents(p.bin * hzBin, pf), k };
      }
      return any ? null : { unknown: true };
    });
  }

  // ---------- Akordy ----------
  // Typy akordov: intervaly od základného tónu v poltónoch
  const CHORDS = { maj: [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], sus4: [0, 5, 7], sus2: [0, 2, 7], dim: [0, 3, 6] };
  const CHORD_SUFFIX = { maj: '', m: 'm', '7': '7', m7: 'm7', maj7: 'maj7', sus4: 'sus4', sus2: 'sus2', dim: 'dim' };
  // Hmaty akordu pre ľubovoľné ladenie: open = tóny prázdnych strún (midi, od najhrubšej), rootPc 0–11, type z CHORDS.
  // Vráti najviac 5 hmatov od najľahšieho: { frets: [-1 = nehrá sa, 0 = prázdna, n = pražec], base (prvý pražec hmatu), fingers }.
  // Hmat sa zmestí do 4 pražcov a na 4 prsty (barré = 1 prst); tlmiť sa dajú len hrubé struny pri 5 a viac strunách.
  function voicings(open, rootPc, type, maxFret) {
    const iv = CHORDS[type];
    if (!iv || !open || open.length < 3 || open.length > 7) return [];
    const pcs = iv.map(i => (rootPc + i) % 12), n = open.length, pc = m => ((m % 12) + 12) % 12;
    const canMute = n >= 5 && open[0] === Math.min.apply(null, open), maxMute = n - 4, found = {};
    maxFret = maxFret || 12;
    for (let base = 1; base <= maxFret - 3; base++) {
      const opts = open.map((o, s) => {
        const a = [];
        if (pcs.includes(pc(o))) a.push(0);
        for (let f = base; f < base + 4; f++) if (pcs.includes(pc(o + f))) a.push(f);
        if (canMute && s < maxMute) a.push(-1);
        return a;
      });
      const cur = [];
      const walk = s => {
        if (s === n) {
          const key = cur.join(',');
          if (found[key]) return;
          // tlmené struny len súvisle od najhrubšej
          let muted = 0;
          while (muted < n && cur[muted] < 0) muted++;
          if (cur.some((f, k) => f < 0 && k >= muted)) return;
          const have = {};
          cur.forEach((f, k) => { if (f >= 0) have[pc(open[k] + f)] = 1; });
          const miss = pcs.filter(p => !have[p]);
          // kvintu možno vynechať len pri štvorzvuku
          if (miss.length > 1 || (miss.length === 1 && (iv.length < 4 || miss[0] !== pcs[2]))) return;
          const fr = cur.filter(f => f > 0), minF = fr.length ? Math.min.apply(null, fr) : 0;
          if (fr.length && !fr.includes(base) && minF !== base) return;       // hmat patrí do okna od jeho prvého pražca
          let fingers = 0;
          if (fr.length) {
            const atMin = cur.map((f, k) => f === minF ? k : -1).filter(k => k >= 0);
            const barre = atMin.length > 1 && cur.slice(atMin[0]).every(f => f >= minF);
            fingers = fr.length - atMin.length + (barre ? 1 : atMin.length);
          }
          if (fingers > 4) return;
          const bass = pc(open[muted] + cur[muted]);
          const maxF = fr.length ? Math.max.apply(null, fr) : 0;
          found[key] = { frets: cur.slice(), base: minF || 1, fingers,
            score: maxF * 0.6 + minF * 0.4 + fingers * 0.5 + muted * 1.5 + (canMute && bass !== pcs[0] ? 3 : 0) + miss.length };
          return;
        }
        for (const f of opts[s]) { cur[s] = f; walk(s + 1); }
        cur.length = s;
      };
      walk(0);
    }
    return Object.keys(found).map(k => found[k]).sort((a, b) => a.score - b.score).slice(0, 5);
  }

  // ---------- Rozpoznanie nástroja ----------
  // heard: frekvencie zahraných prázdnych strún; list: [{ notes }] kandidáti v poradí prednosti.
  // Vráti index ladenia, kde každý počutý tón sedí na inú strunu (do 60 centov), alebo -1.
  function guessTuning(heard, list, a4) {
    let best = -1, bestScore = Infinity;
    list.forEach((cand, ci) => {
      const used = {};
      let score = 0;
      for (const hz of heard) {
        let bi = -1, bc = 61;
        cand.notes.forEach((m, i) => { const c = Math.abs(cents(hz, midiToHz(m, a4))); if (!used[i] && c < bc) { bc = c; bi = i; } });
        if (bi < 0) return;
        used[bi] = 1; score += bc;
      }
      if (score < bestScore - 1) { bestScore = score; best = ci; }
    });
    return best;
  }

  const api = {
    spectrum, specPitch, chordCheck, CHORDS, CHORD_SUFFIX, voicings, guessTuning, median,
    detect, levelDb, Tracker, noteName, label, parseNote, midiToHz, hzToMidi, cents, noteOf, nearestString,
    rangeFor, INSTRUMENTS, TRANSPOSE, HOLD_MS, FRETTED, TEMPERAMENTS, temperOffset, tempHz, foldOctave, intonation, calibrateA4
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TunerPitch = api;
})(this);
