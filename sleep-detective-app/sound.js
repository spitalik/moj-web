/* Spitalik Sleep – rozpoznávanie chrápania a hluku zo zvuku v noci.
   Čistá logika bez prehliadačových API, aby sa dala testovať v Node (tools/test.js).

   Vstup: snímky približne každých 100 ms – čas (ms), hlasitosť v dBFS, podiel energie
   v nízkych frekvenciách (60–500 Hz z pásma 60–4000 Hz) a výška hlasu v Hz (0 = neznelý zvuk, pitchHz()).
   Postup:
   1. Hladina ticha (floor) sa priebežne prispôsobuje miestnosti: rýchlo klesá, pomaly stúpa.
   2. Zvuk = hlasitosť nad floor + citlivosť aspoň 150 ms; koniec po 400 ms ticha.
   3. Kandidát na chrápanie = hlboký zvuk (nízke frekvencie ≥ 55 %) dlhý 0,3–3,5 s.
   4. Chrápanie = aspoň 3 kandidáti po sebe v rytme dychu (začiatky 1,5–10 s od seba).
   5. Rozprávanie = zvuk dlhý aspoň 0,5 s, v ktorom je aspoň tretina snímok znelá (hlas 85–400 Hz)
      a výška hlasu sa mení (melódia reči, nie stály tón spotrebiča; skoky o oktávu sa zrovnajú).
      Chrápanie býva tiež znelé (okolo 85–120 Hz): zvuk v tvare chrápania sa preto najprv posudzuje ako chrápanie,
      rozprávanie do 30 s od chrápania sa neráta a reč musí mať energiu rozloženú ako reč: pod 500 Hz aspoň 25 % (nie budík ani melódia) a menej ako 85 % (nie hlboký výdych). Rozprávanie s pauzami do 20 s je jedna epizóda.
      Appka nerozlíši, kto hovorí: aj partner, televízor či rádio sa zarátajú.
   Ostatné zvuky sú hluk. Výsledok je odhad, nie meranie zdravotníckym prístrojom. */
(function (root) {
  'use strict';

  const SENSITIVITY = { low: 15, medium: 10, high: 6 };   // o koľko dB nad tichom je už zvuk
  const BUCKET_MS = 5 * 60 * 1000;                         // časová os po 5 minútach
  const MIN_START_MS = 150, END_QUIET_MS = 400;
  const SNORE_MIN_DUR = 300, SNORE_MAX_DUR = 3500, SNORE_LOW = 0.55;
  const BREATH_MIN = 1500, BREATH_MAX = 10000, CHAIN = 3;
  const EPISODE_GAP = 15000;                               // chrápanie s pauzou do 15 s je jedna epizóda
  const GAP_MS = 5000;                                     // dlhšia pauza medzi snímkami = prerušený záznam
  const MAX_EVENT_MS = 60000;                              // dlhší „zvuk“ je zmena pozadia
  // rozprávanie: dĺžka zvuku, počet a podiel znelých snímok, rozptyl výšky hlasu (poltóny), najnižší priemerný hlas
  const TALK_MIN_DUR = 500, TALK_VOICED = 4, TALK_SHARE = 0.35, TALK_SPREAD = 1.5, TALK_MIN_HZ = 85, TALK_GAP = 20000;
  const TALK_NEAR_SNORE = 30000;   // reč tak blízko chrápania je skôr znelé chrápanie
  // reč má veľa energie aj nad 500 Hz (formanty, sykavky); osamotený výdych chrápania má skoro všetku pod 500 Hz
  const TALK_MAX_LOW = 0.85;
  // ...a zároveň dosť energie pod 500 Hz (hlas a prvý formant); budík či melódia z telefónu (tón nad 1 kHz)
  // má pod 500 Hz skoro nič, YIN v ňom len nájde skákajúce podtóny
  const TALK_MIN_LOW = 0.25;

  function Detector(opts) {
    opts = opts || {};
    this.delta = SENSITIVITY[opts.sensitivity] || SENSITIVITY.medium;
    this.start = null;
    this.lastT = null;
    this.floor = null;
    this.ev = null;            // práve prebiehajúci zvuk
    this.aboveSince = null;
    this.belowSince = null;
    this.chain = [];           // posledná séria kandidátov na chrápanie
    this.events = [];          // všetky ukončené zvuky
    this.peaks = {};           // index 5-min úseku -> najhlasnejší zvuk nad tichom (dB)
    this.gaps = [];            // prerušenia záznamu { from, to }
  }

  // Vráti { type: 'start', t } pri začiatku zvuku alebo { type: 'end', event } pri jeho konci, inak null.
  Detector.prototype.feed = function (t, db, low, f0) {
    if (!isFinite(db)) db = -100;
    f0 = Number.isFinite(f0) && f0 >= TALK_MIN_HZ && f0 <= 400 ? f0 : 0;
    if (this.start === null) { this.start = t; this.floor = db; }
    if (this.lastT !== null && t - this.lastT > GAP_MS) {
      this.gaps.push({ from: this.lastT, to: t });
      // zvuk rozbehnutý pred prerušením ukončíme v čase prerušenia
      if (this.ev) { const e = this.finish(this.lastT); this.lastT = t; return { type: 'end', event: e }; }
    }
    this.lastT = t;

    if (!this.ev) {
      // hladina ticha: rýchlo dole, pomaly hore (časová konštanta ~30 s pri 10 snímkach/s)
      const k = db < this.floor ? 0.05 : 0.003;
      this.floor += (db - this.floor) * k;
    } else if (t - this.ev.start > MAX_EVENT_MS) {
      // zvuk dlhší ako minúta je nové pozadie (ventilátor, dážď) – zvuk ukončíme a ticho posunieme
      const e = this.finish(t);
      this.floor = db;
      return { type: 'end', event: e };
    }
    const thr = this.floor + this.delta;
    const b = Math.floor((t - this.start) / BUCKET_MS);
    const over = Math.max(0, db - this.floor);
    if (!(b in this.peaks) || over > this.peaks[b]) this.peaks[b] = over;

    if (!this.ev) {
      if (db > thr) {
        if (this.aboveSince === null) this.aboveSince = t;
        if (t - this.aboveSince >= MIN_START_MS) {
          this.ev = { start: this.aboveSince, peak: db, lowSum: low || 0, n: 1, floor: this.floor, fs: [], loudLow: low || 0, loudN: 1 };
          this.voice(f0);
          this.aboveSince = null; this.belowSince = null;
          return { type: 'start', t: this.ev.start };
        }
      } else {
        this.aboveSince = null;
      }
      return null;
    }

    const ev = this.ev;
    ev.peak = Math.max(ev.peak, db);
    ev.lowSum += low || 0; ev.n++;
    this.voice(f0);
    if (db > thr) { this.belowSince = null; ev.loudLow += low || 0; ev.loudN++; }
    else {
      if (this.belowSince === null) this.belowSince = t;
      if (t - this.belowSince >= END_QUIET_MS) return { type: 'end', event: this.finish(this.belowSince) };
    }
    return null;
  };

  // znelá snímka: výška hlasu (na rozptyl melódie)
  Detector.prototype.voice = function (f0) {
    if (f0 && this.ev.fs.length < 1000) this.ev.fs.push(f0);
  };
  // Má zvuk znaky reči? Výšky hlasu sa najprv zrovnajú k mediánu (chyby o oktávu), potom rozptyl v poltónoch.
  function talky(ev, dur) {
    const fs = ev.fs, vn = fs.length;
    if (dur < TALK_MIN_DUR || vn < TALK_VOICED || vn / ev.n < TALK_SHARE ) return false;
    const low = ev.loudLow / ev.loudN;
    if (low < TALK_MIN_LOW || low >= TALK_MAX_LOW) return false;
    const med = fs.slice().sort((a, b) => a - b)[vn >> 1];
    let m = 0, m2 = 0;
    fs.forEach(f => {
      while (f > med * 1.7) f /= 2;
      while (f < med / 1.7) f *= 2;
      const st = 12 * Math.log2(f / 100);
      m += st; m2 += st * st;
    });
    m /= vn;
    const spread = Math.sqrt(Math.max(0, m2 / vn - m * m));
    return spread >= TALK_SPREAD && 100 * Math.pow(2, m / 12) >= TALK_MIN_HZ;
  }

  Detector.prototype.finish = function (end) {
    const ev = this.ev;
    this.ev = null; this.belowSince = null;
    const e = {
      start: ev.start, end: Math.max(end, ev.start), peak: Math.round((ev.peak - ev.floor) * 10) / 10,
      low: ev.lowSum / ev.n, kind: 'noise'
    };
    e.dur = e.end - e.start;
    e.talky = talky(ev, e.dur);
    if (e.dur >= SNORE_MIN_DUR && e.dur <= SNORE_MAX_DUR && e.low >= SNORE_LOW) {
      // tvar chrápania má prednosť (znelé chrápanie); osamotený znelý kandidát môže byť slovo
      e.kind = 'cand';
      const last = this.chain[this.chain.length - 1];
      const step = last ? e.start - last.start : -1;
      if (last && step >= BREATH_MIN && step <= BREATH_MAX) this.chain.push(e);
      else this.chain = [e];
      if (this.chain.length >= CHAIN) this.chain.forEach(c => { c.kind = 'snore'; });
    } else if (e.talky) {
      // reč preruší sériu chrápania
      e.kind = 'talk';
      this.chain = [];
    } else {
      this.chain = [];
    }
    this.events.push(e);
    return e;
  };

  // Ukončí prípadný rozbehnutý zvuk (pri zastavení záznamu).
  Detector.prototype.flush = function (t) {
    if (this.ev) return this.finish(t);
    return null;
  };

  // Zvuky, ktoré sa rátajú ako reč: znelé zvuky s melódiou (aj osamotený kandidát na chrápanie), ale nie do 30 s od chrápania.
  Detector.prototype.talkSet = function () {
    if (this._talk && this._talk.n === this.events.length) return this._talk.set;
    const sn = this.events.filter(e => e.kind === 'snore'), set = new Set();
    this.events.forEach(e => {
      if (!(e.kind === 'talk' || (e.kind === 'cand' && e.talky))) return;
      // binárne vyhľadanie najbližšieho chrápania (udalosti sú zoradené podľa začiatku)
      let lo = 0, hi = sn.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (sn[m].start < e.start) lo = m + 1; else hi = m; }
      const near = [sn[lo - 1], sn[lo]].some(x => x && x.end >= e.start - TALK_NEAR_SNORE && x.start <= e.end + TALK_NEAR_SNORE);
      if (!near) set.add(e);
    });
    this._talk = { n: this.events.length, set };
    return set;
  };

  Detector.prototype.summary = function (endT) {
    const end = endT || this.lastT || this.start;
    const snores = this.events.filter(e => e.kind === 'snore'), ts = this.talkSet();
    // osamotený kandidát, z ktorého nebolo chrápanie, je obyčajný hluk
    const noises = this.events.filter(e => e.kind !== 'snore' && !ts.has(e) && (e.dur >= 250 || e.peak >= 20));
    const talks = this.events.filter(e => ts.has(e)), talkEp = [];
    talks.forEach(e => {
      const ep = talkEp[talkEp.length - 1];
      if (ep && e.start - ep.end <= TALK_GAP) ep.end = e.end;
      else talkEp.push({ start: e.start, end: e.end });
    });
    const episodes = [];
    snores.forEach(e => {
      const ep = episodes[episodes.length - 1];
      if (ep && e.start - ep.end <= EPISODE_GAP) { ep.end = e.end; ep.n++; }
      else episodes.push({ start: e.start, end: e.end, n: 1 });
    });
    const snoreMs = episodes.reduce((s, ep) => s + (ep.end - ep.start), 0);
    const nb = Math.max(1, Math.ceil((end - this.start) / BUCKET_MS));
    const timeline = [];
    for (let i = 0; i < nb; i++) timeline.push({ peak: Math.round((this.peaks[i] || 0) * 10) / 10, snore: 0, noise: 0, talk: 0 });
    const bucket = t => Math.min(nb - 1, Math.max(0, Math.floor((t - this.start) / BUCKET_MS)));
    episodes.forEach(ep => {
      // sekundy chrápania rozdelíme do 5-min úsekov
      for (let t = ep.start; t < ep.end; t += 1000) timeline[bucket(t)].snore += 1;
    });
    noises.forEach(e => { timeline[bucket(e.start)].noise += 1; });
    // sekundy reči (bez páuz medzi slovami) do 5-min úsekov
    talks.forEach(e => { timeline[bucket(e.start)].talk += Math.max(1, Math.round(e.dur / 1000)); });
    const loud = noises.concat(snores, talks).sort((a, b) => b.peak - a.peak)[0] || null;
    const gapMs = this.gaps.reduce((s, g) => s + (g.to - g.from), 0);
    return {
      start: this.start, end,
      snoreMin: Math.round(snoreMs / 60000),
      episodes: episodes.length,
      noise: noises.length,
      talk: talkEp.length,
      talkSec: talks.reduce((a, e) => a + Math.max(1, Math.round(e.dur / 1000)), 0),
      loudest: loud ? { t: loud.start, peak: loud.peak, kind: loud.kind === 'snore' ? 'snore' : ts.has(loud) ? 'talk' : 'noise' } : null,
      gapMin: Math.round(gapMs / 60000),
      timeline
    };
  };

  // Druh zvuku, ktorý začal v čase t (na označenie uložených ukážok).
  Detector.prototype.kindAt = function (t) {
    const e = this.events.find(x => x.start === t);
    if (!e) return null;
    return e.kind === 'snore' ? 'snore' : this.talkSet().has(e) ? 'talk' : 'noise';
  };
  Detector.prototype.peakAt = function (t) {
    const e = this.events.find(x => x.start === t);
    return e ? e.peak : 0;
  };

  // Podiel energie v nízkych frekvenciách z frekvenčného spektra v dB (AnalyserNode.getFloatFrequencyData).
  function lowRatio(spectrumDb, sampleRate, fftSize) {
    const hz = sampleRate / fftSize;
    let lo = 0, all = 0;
    for (let i = Math.ceil(60 / hz); i < spectrumDb.length && i * hz <= 4000; i++) {
      const p = Math.pow(10, spectrumDb[i] / 10);
      all += p;
      if (i * hz <= 500) lo += p;
    }
    return all > 0 ? lo / all : 0;
  }

  // Výška hlasu v Hz (85–400 Hz) metódou YIN, alebo 0, keď zvuk nie je znelý (šum, hukot, šuchot, vysoký tón).
  // Zvuk sa najprv zníži na ~16 kHz (priemer susedných vzoriek), použije sa koniec okna: 20 ms + najdlhšia perióda.
  // Rovnaký výpočet robí NightCapture.java (tam už zo zvuku 16 kHz).
  const YIN_THR = 0.3;
  let yinX = new Float64Array(0), yinD = new Float64Array(0);
  function pitchHz(samples, sampleRate) {
    const k = Math.max(1, Math.round(sampleRate / 16000)), rate = sampleRate / k;
    const W = Math.round(rate * 0.02), maxLag = Math.floor(rate / TALK_MIN_HZ), minLag = Math.ceil(rate / 400);
    const n = W + maxLag, avail = Math.floor(samples.length / k);
    if (avail < n) return 0;
    if (yinX.length < n) yinX = new Float64Array(n);
    if (yinD.length < maxLag + 2) yinD = new Float64Array(maxLag + 2);
    const x = yinX, d = yinD, base = (avail - n) * k;
    let m = 0;
    for (let i = 0; i < n; i++) {
      let a = 0;
      for (let j = 0; j < k; j++) a += samples[base + i * k + j];
      x[i] = a / k; m += x[i];
    }
    m /= n;
    let en = 0;
    for (let i = 0; i < n; i++) { x[i] -= m; en += x[i] * x[i]; }
    if (en / n < 1e-10) return 0;   // takmer ticho (pod −100 dBFS)
    // rozdielová funkcia a jej kumulatívne normovaný tvar (YIN)
    let run = 0, tau = -1, last = maxLag;
    d[0] = 1;
    for (let t = 1; t <= maxLag; t++) {
      let s = 0;
      for (let i = 0; i < W; i++) { const v = x[i] - x[i + t]; s += v * v; }
      run += s;
      d[t] = run > 0 ? s * t / run : 1;
      if (tau < 0) { if (t >= 2 && d[t] < YIN_THR) tau = t; }
      else if (d[t] < d[tau]) tau = t;            // klesá ďalej k miestnemu minimu
      else { last = t; break; }                   // minimum je za nami
    }
    if (tau < minLag) return 0;   // nič znelé, alebo tón nad 400 Hz (pípanie)
    // spresnenie medzi susednými posunmi (parabola)
    let tt = tau;
    if (tau < last) {
      const a = d[tau - 1], b = d[tau], c = d[tau + 1], den = a - 2 * b + c;
      if (den > 0) tt = tau + 0.5 * (a - c) / den;
    }
    const hz = rate / tt;
    return hz >= TALK_MIN_HZ && hz <= 400 ? Math.round(hz * 10) / 10 : 0;
  }

  // Hlasitosť v dBFS z časového priebehu (AnalyserNode.getFloatTimeDomainData).
  function levelDb(samples) {
    let s = 0;
    for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i];
    const rms = Math.sqrt(s / samples.length);
    return rms > 0 ? 20 * Math.log10(rms) : -100;
  }

  // Spektrum v dB ako AnalyserNode.getFloatFrequencyData (Blackmanovo okno, |X|/N, bez vyhladzovania),
  // keď appka číta zvuk priamo z mikrofónu bez Web Audio. samples: N vzoriek (N = mocnina 2), out: N/2 hodnôt.
  const fftCache = {};
  function fftTables(n) {
    if (fftCache[n]) return fftCache[n];
    const win = new Float32Array(n), cos = new Float32Array(n / 2), sin = new Float32Array(n / 2), rev = new Uint32Array(n);
    const a0 = 0.42, a1 = 0.5, a2 = 0.08;
    for (let i = 0; i < n; i++) win[i] = a0 - a1 * Math.cos(2 * Math.PI * i / n) + a2 * Math.cos(4 * Math.PI * i / n);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = -Math.sin(2 * Math.PI * i / n); }
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
    return (fftCache[n] = { win, cos, sin, rev, re: new Float64Array(n), im: new Float64Array(n) });
  }
  function spectrumDb(samples, out) {
    const n = samples.length, t = fftTables(n), re = t.re, im = t.im;
    for (let i = 0; i < n; i++) { re[t.rev[i]] = samples[i] * t.win[i]; im[t.rev[i]] = 0; }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half;
          const tr = re[b] * t.cos[k] - im[b] * t.sin[k], ti = re[b] * t.sin[k] + im[b] * t.cos[k];
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
    }
    for (let i = 0; i < out.length; i++) {
      const m = Math.sqrt(re[i] * re[i] + im[i] * im[i]) / n;
      out[i] = m > 0 ? Math.max(-200, 20 * Math.log10(m)) : -200;
    }
    return out;
  }

  // ---- Pohyb z akcelerometra (aktigrafia) ----
  // Epochy po 30 s: { t, act, peak, tilt } (m/s², stupne) z NightMotion.java. Telefón leží na matraci,
  // pohyby tela sa prenášajú matracom. Prah pohybu sa prispôsobí šumu konkrétneho telefónu a matraca
  // (dolný štvrtinový kvantil noci). Bdenie = pohyb v aspoň 2 epochách z 5 (2,5 min) alebo zdvihnutý telefón;
  // jedno otočenie v spánku je len jedna epocha pohybu. Zaspanie = začiatok prvých 20 minút takmer bez bdenia,
  // prebudenie z rána = koniec posledných takých 20 minút. Fázy spánku sa z pohybu telefónu spoľahlivo určiť nedajú.
  const EPOCH_MS = 30000, MOVE_MIN_ACT = 0.012, MOVE_MIN_PEAK = 0.08, MOVE_FLOOR_X = 3, TILT_UP = 30;
  const SETTLE = 40, SETTLE_WAKE = 2, WAKE_BOUT = 6;   // 20 min, najviac 2 epochy bdenia; prebudenie od 3 min
  function quantile(a, q) {
    if (!a.length) return 0;
    const s = a.slice().sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.floor(q * s.length))];
  }
  function motionSummary(epochs, start, end) {
    const e = (Array.isArray(epochs) ? epochs : []).filter(x => x && Number.isFinite(x.t) && Number.isFinite(x.act) && Number.isFinite(x.peak))
      .sort((a, b) => a.t - b.t);
    if (e.length < 60) return null;   // menej ako 30 minút
    const thrA = Math.max(MOVE_MIN_ACT, MOVE_FLOOR_X * quantile(e.map(x => x.act), 0.25));
    const thrP = Math.max(MOVE_MIN_PEAK, MOVE_FLOOR_X * quantile(e.map(x => x.peak), 0.25));
    const up = e.map(x => (x.tilt || 0) >= TILT_UP);
    const moved = e.map((x, i) => x.act > thrA || x.peak > thrP || up[i]);
    const nb = Math.max(1, Math.ceil((end - start) / BUCKET_MS));
    const act = new Array(nb).fill(0);
    e.forEach((x, i) => { if (moved[i]) { const b = Math.floor((x.t - start) / BUCKET_MS); if (b >= 0 && b < nb) act[b]++; } });
    const nMoved = moved.filter(Boolean).length;
    const res = { n: e.length, act, ups: up.filter(Boolean).length, still: nMoved < Math.max(2, e.length * 0.01) };
    if (res.still) return res;   // telefón asi neležal na posteli: spánok z pohybu neodhadujeme
    const wake = e.map((x, i) => {
      if (up[i]) return true;
      let c = 0;
      for (let j = Math.max(0, i - 2); j <= Math.min(e.length - 1, i + 2); j++) if (moved[j]) c++;
      return c >= 2;
    });
    const wakeIn = (a, b) => { let c = 0; for (let i = Math.max(0, a); i < Math.min(e.length, b); i++) if (wake[i]) c++; return c; };
    let on = -1, off = -1;
    for (let i = 0; i + SETTLE <= e.length; i++) if (!wake[i] && wakeIn(i, i + SETTLE) <= SETTLE_WAKE) { on = i; break; }
    for (let j = e.length - 1; j - SETTLE + 1 >= 0; j--) if (!wake[j] && wakeIn(j - SETTLE + 1, j + 1) <= SETTLE_WAKE) { off = j; break; }
    if (on < 0 || off < on) return res;   // nijaký pokojný úsek: spánok neodhadujeme
    let wakes = 0, wakeEp = 0, run = 0;
    for (let i = on; i <= off + 1; i++) {
      if (i <= off && wake[i]) { run++; wakeEp++; continue; }
      if (run >= WAKE_BOUT) wakes++;
      run = 0;
    }
    res.onset = e[on].t;
    res.final = e[off].t + EPOCH_MS;
    res.latencyMin = Math.max(0, Math.round((res.onset - start) / 60000));
    res.wakes = wakes;
    res.wakeMin = Math.round(wakeEp * EPOCH_MS / 60000);
    res.sleepMin = Math.max(0, Math.round((res.final - res.onset) / 60000) - res.wakeMin);
    return res;
  }

  const api = { Detector, lowRatio, levelDb, spectrumDb, pitchHz, motionSummary, BUCKET_MS, SENSITIVITY, MOTION_EPOCH_MS: EPOCH_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SleepSound = api;
})(this);
