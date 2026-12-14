/* Spitalik Sleep – nočný záznam zvuku: mikrofón v prehliadači, služba v Androide, ukážky, automatické spustenie.
   Súbory appky (app.js, views.js, backup.js, record.js, main.js) sa načítajú v tomto poradí a zdieľajú
   jeden rozsah (klasické skripty, nie moduly). Spúšťací kód je až v main.js, keď sú načítané všetky funkcie.
   Content-Security-Policy v index.html nedovoľuje skripty vložené priamo do stránky. */
"use strict";

// ---------- Zvuk v noci ----------
// Ukážky zvuku sú v IndexedDB, v localStorage je len súhrn noci.
// Ukladáme ich ako ArrayBuffer + typ, nie ako Blob: Safari Blob v IndexedDB nie vždy spoľahlivo načíta.
// Spojenie s databázou sa môže cez noc zavrieť (systém, prepnutie appky) – vtedy ho otvoríme znova.
const IDB = (() => {
  let p = null;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open("sleep-detective", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("clips");
    r.onsuccess = () => {
      const db = r.result;
      db.onclose = () => { p = null; };
      db.onversionchange = () => { db.close(); p = null; };
      res(db);
    };
    r.onerror = () => { p = null; rej(r.error); };
    r.onblocked = () => { p = null; rej(new Error("blocked")); };
  }));
  const once = (mode, fn) => open().then(db => new Promise((res, rej) => {
    const t = db.transaction("clips", mode);
    const req = fn(t.objectStore("clips"));
    t.oncomplete = () => res(req ? req.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error("abort"));
  }));
  // pri chybe (zavreté spojenie) ešte raz s novým spojením
  const tx = (mode, fn) => once(mode, fn).catch(() => { p = null; return once(mode, fn); });
  return {
    put: (id, blob) => blob.arrayBuffer().then(buf => tx("readwrite", s => s.put({ type: blob.type, buf }, id))),
    get: id => tx("readonly", s => s.get(id)).then(v => !v ? null : v instanceof Blob ? v : new Blob([v.buf], { type: v.type })),
    has: ids => tx("readonly", s => s.getAllKeys()).then(keys => ids.filter(id => keys.includes(id))),
    keys: () => tx("readonly", s => s.getAllKeys()),
    del: id => tx("readwrite", s => s.delete(id)),
    clear: () => tx("readwrite", s => s.clear())
  };
})();
const dropClips = clips => (clips || []).forEach(c => IDB.del(c.id).catch(() => {}));
const nightFiles = s => (s && s.clips || []).concat(s && s.segs || []);   // ukážky + časti celej noci

const CLIP_SPACING = 60000, KEEP_CLIP_DAYS = 14, MIN_REC_MS = 60000;
const SEG_MS = 10 * 60000;   // celá noc sa ukladá po 10-minútových častiach (každá sa dá prehrať samostatne)
// Kvalita ukážok (kbit/s); 0 = predvolená prehliadača (zvyčajne ~128 kbit/s)
const CLIP_KBPS = [[16, "kbps16"], [32, "kbps32"], [64, "kbps64"], [128, "kbps128"], [0, "kbpsDefBrowser"]];   // kľúče v slovníku
// Počet a dĺžka ukážok podľa druhu zvuku (z nastavení; neplatná hodnota = predvolená).
const CLIP_SET = { snore: ["clipSnoreN", "clipSnoreSec", 4, 10], noise: ["clipNoiseN", "clipNoiseSec", 8, 10], talk: ["clipTalkN", "clipTalkSec", 4, 20] };
const CLIP_KINDS = Object.keys(CLIP_SET);
function clipConf(kind) {
  const c = CLIP_SET[kind] || CLIP_SET.noise, n = SET[c[0]], sec = SET[c[1]];
  return { n: !SET.soundAudio ? 0 : Number.isInteger(n) && n >= 0 ? n : c[2], ms: (Number.isInteger(sec) && sec > 0 ? sec : c[3]) * 1000 };
}
const anyClips = () => SET.soundAudio && CLIP_KINDS.some(k => clipConf(k).n > 0);
// druh uloženej ukážky: len známe hodnoty (údaje môžu pochádzať zo zálohy)
const clipKind = k => CLIP_KINDS.includes(k) ? k : "noise";
const KIND_CLS = { snore: "t-lamp", talk: "t-mid", noise: "muted" };
const KIND_KEY = { snore: "kindSnore", talk: "kindTalk", noise: "kindNoise" };
let rec = null;      // prebiehajúci nočný záznam
let wake = null;     // zámok obrazovky (Screen Wake Lock)

// Noc patrí k rannému dátumu: záznam ukončený po 15:00 patrí k nasledujúcemu ránu.
const nightKey = ms => { const d = new Date(ms); return d.getHours() >= 15 ? addDays(iso(d), 1) : iso(d); };

async function requestWake() {
  if (rec && rec.bg !== false && bgPlugin()) {
    // záznam beží na pozadí: obrazovka smie zhasnúť (zámok mohol zostať z pohotovosti)
    if (wake) { wake.release().catch(() => {}); wake = null; }
    updateNight(); updateStandby();
    return;
  }
  try {
    const KA = plugin("KeepAwake");
    if (KA) {
      await KA.keepAwake();
      wake = { release: () => KA.allowSleep() };   // natívny príznak obrazovky, pri prepnutí appky sa nestratí
    } else if ("wakeLock" in navigator) {
      wake = await navigator.wakeLock.request("screen");
      wake.addEventListener("release", () => { wake = null; updateNight(); updateStandby(); });
    }
  } catch (e) { wake = null; }
  updateNight();
  updateStandby();
}

let startingRec = false;
async function startRecording(auto) {
  if (rec) { showNight(); return; }
  if (startingRec) return;
  startingRec = true;
  try { await openRecording(auto); } finally { startingRec = false; }
}
// texty upozornenia v lište v jazyku appky
const notifTexts = () => ({ title: L("notifTitle"), text: L("notifText"), stop: L("btnStopRec"), channel: L("notifChannel") });
const micDenied = () => infoModal(L("micDeniedTitle"), L("micDeniedText") + " " + L(NATIVE ? "micDeniedNative" : "micDeniedWeb"));
const getMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
function newRec(start, o) {
  return Object.assign({
    stream: null, ctx: null, an: null, src: null, sr: 48000, start, auto: false, autoEnd: SET.autoOn ? nextAutoEnd(start) : Infinity,
    td: new Float32Array(FFT_N), fd: new Float32Array(FFT_N / 2),
    det: new SleepSound.Detector({ sensitivity: SET.soundSensitivity }),
    clips: [], clipRec: null, clipDone: null, lastClipT: 0, db: -100, n: 0, live: { snoreMin: 0, noise: 0, talk: 0 },
    full: !!(SET.soundAudio && SET.soundFull), segs: [], segRec: null, segFrom: 0, segDones: [],
    native: false, nIdx: 0, mIdx: 0, motion: [], hasMotion: false, lastT: 0, storedAt: start, segAsk: new Set(), segQ: Promise.resolve()
  }, o);
}
async function openRecording(auto) {
  let NC = nativeCap();
  if (!window.SleepSound || (!NC && (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia))) {
    infoModal(L("recUnavTitle"), L(NATIVE ? "recUnavNative" : "recUnavWeb"));
    return;
  }
  const now = Date.now();
  const full = !!(SET.soundAudio && SET.soundFull);
  let stream = null;
  if (NC) {
    // Android: mikrofón počúva služba appky, WebView len spracúva hotové snímky (pozri pollNative)
    try {
      const res = await NC.start(Object.assign(notifTexts(), { capture: true, rec: now, keep: !!SET.soundAudio, full, kbps: SET.clipKbps }));
      if (!res || !res.capture) throw new Error("no capture");
    } catch (e) {
      if (e && e.code === "mic") { micDenied(); return; }
      NC = null;   // stará služba bez počúvania: počúvame vo WebView ako doteraz
    }
  }
  if (!NC) {
    try { stream = await getMic(); } catch (e) { micDenied(); return; }
  }
  const w = autoWindow(now);
  if (w) markAuto(w.key);   // v tomto okne sa už automaticky znova nespustí
  standby = false;
  rec = newRec(now, { stream, auto: !!auto, full, native: !!NC, bg: NC ? true : undefined });
  if (rec.full && !NC) startSeg(rec);
  // požiadame, aby prehliadač ukážky nemazal pri nedostatku miesta
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* nič */ }
  const r = rec;
  const BG = bgPlugin();
  if (BG && !NC) {
    r.bg = "starting";
    BG.start(notifTexts()).then(() => { if (rec === r) { r.bg = true; updateNight(); } else BG.stop().catch(() => {}); })
      .catch(() => { r.bg = false; if (rec === r) requestWake(); });   // bez služby aspoň držíme obrazovku
  }
  showNight();
  requestWake();
  if (NC) pollNative(r);
  else if (!startDirect(r)) await startWebAudio(r);
}

// ---------- Počúvanie v službe Androidu ----------
// Proces WebView je izolovaný a nevzťahuje sa naň výnimka zo šetrenia batérie. HyperOS (Xiaomi) ho pri zhasnutej
// obrazovke ukončí, keď minie viac ako 2 % procesora, a už len odovzdávanie zvuku z mikrofónu do WebView stojí
// okolo 3 %. Preto mikrofón číta služba (NightCapture.java) a počíta hlasitosť aj spektrum rovnako ako sound.js;
// appka si snímky vyzdvihuje po dávkach (každú sekundu pri rozsvietenej obrazovke, inak každých 10 s)
// a spracuje ich tým istým detektorom. Ukážky a časti celej noci kóduje do AAC tiež služba.
const nativeCap = () => { const BG = bgPlugin(); return BG && typeof BG.drain === "function" ? BG : null; };
const CLIP_PRE = 500;   // ukážka začne kúsok pred zvukom
function b64Blob(data, mime) {
  const bin = atob(String(data || "")), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: /^audio\/[\w.+-]+$/.test(mime || "") ? mime : "audio/mp4" });
}
function pollNative(r) {
  const NC = nativeCap();
  if (rec !== r || !NC) return;
  NC.drain({ from: r.nIdx, mfrom: r.mIdx }).then(d => {
    if (rec !== r) return;
    feedNative(r, d);
    if (d && d.error && !r.heard) { webFallback(r); return; }
    r.poll = setTimeout(() => pollNative(r), d && d.screen ? 1000 : 10000);
  }, e => {
    if (rec !== r) return;
    if (e && e.code === "fgs" && !r.heard) { webFallback(r, true); return; }   // služba sa nespustila
    r.poll = setTimeout(() => pollNative(r), 5000);
  });
}
function feedNative(r, d) {
  if (!d || typeof d !== "object") return;
  const t = Array.isArray(d.t) ? d.t : [], db = Array.isArray(d.db) ? d.db : [], low = Array.isArray(d.low) ? d.low : [];
  const f0 = Array.isArray(d.f0) ? d.f0 : [];   // výška hlasu (staršia služba ju neposiela)
  const n = Math.min(t.length, db.length, low.length);
  if (Number(d.sr) > 0) r.sr = Number(d.sr);
  r.batch = true;
  for (let i = 0; i < n; i++) {
    const ti = Number(t[i]);
    if (Number.isFinite(ti) && ti >= r.lastT) { feedTick(r, ti, Number(db[i]) || -100, Number(low[i]) || 0, Number(f0[i]) || 0); r.lastT = ti; }
  }
  r.batch = false;
  r.nIdx += n;
  if (n) {
    r.heard = true;
    if (rec === r && r.lastT - r.storedAt >= 60000) { storeNight(r, r.lastT, true); r.storedAt = r.lastT; }   // každú minútu
  }
  r.nativeErr = d.error && !d.running ? String(d.error) : null;
  feedMotion(r, d);
  (Array.isArray(d.segs) ? d.segs : []).forEach(g => {
    const st = Number(g && g.t), end = Number(g && g.end);
    if (!Number.isFinite(st) || !Number.isFinite(end) || r.segAsk.has(st)) return;
    r.segAsk.add(st);
    const id = "full-" + st;
    r.segQ = r.segQ.then(() => nativeCap().segment({ t: st }))
      .then(x => IDB.put(id, b64Blob(x.data, x.mime)))
      .then(() => { if (!r.segs.some(g => g.id === id)) r.segs.push({ id, t: st, end }); r.segs.sort((a, b) => a.t - b.t); nativeSaved(r); })
      .catch(() => {});
  });
  updateNight();
}
// Pohyb z akcelerometra: 30 s epochy, ktoré služba zbiera popri zvuku (len appka pre Android).
const MAX_EPOCHS = 16 * 120;
function feedMotion(r, d) {
  if (d.motion) r.hasMotion = true;
  const t = Array.isArray(d.mt) ? d.mt : [], a = Array.isArray(d.mact) ? d.mact : [], p = Array.isArray(d.mpeak) ? d.mpeak : [], g = Array.isArray(d.mtilt) ? d.mtilt : [];
  const n = Math.min(t.length, a.length, p.length, g.length);
  const last = r.motion.length ? r.motion[r.motion.length - 1].t : -Infinity;
  for (let i = 0; i < n; i++) {
    const x = { t: Number(t[i]), act: Number(a[i]), peak: Number(p[i]), tilt: Number(g[i]) };
    if (Number.isFinite(x.t) && x.t > last && x.t >= r.start - 60000 && Number.isFinite(x.act) && Number.isFinite(x.peak) && r.motion.length < MAX_EPOCHS)
      r.motion.push({ t: x.t, act: Math.max(0, x.act), peak: Math.max(0, x.peak), tilt: Number.isFinite(x.tilt) ? Math.max(0, x.tilt) : 0 });
  }
  if (Number.isInteger(d.mfrom) && d.mfrom >= 0) r.mIdx = d.mfrom + n;
}
// Nová nahrávka je v IndexedDB: hneď ju zapíšeme aj do rozpracovanej noci, inak by sa po páde WebView stratila.
function nativeSaved(r) {
  if (rec === r && r.lastT) storeNight(r, r.lastT, true);
}
// Služba mikrofón neotvorila (napr. ho drží iná appka): skúsime počúvať vo WebView.
async function webFallback(r, noService) {
  r.native = false;
  if (noService) { r.bg = false; requestWake(); }   // bez služby aspoň držíme obrazovku
  try { r.stream = await getMic(); } catch (e) { if (rec === r) { abortRecording(); micDenied(); } return; }
  if (rec !== r) { r.stream.getTracks().forEach(tr => tr.stop()); return; }
  if (r.full) startSeg(r);
  if (!startDirect(r)) await startWebAudio(r);
}
// Na konci noci: služba prestane počúvať, appka spracuje zvyšné snímky a vyzdvihne nahrávky.
async function finishNative(r) {
  clearTimeout(r.poll);
  const NC = nativeCap();
  if (!NC) return;
  try { await NC.finish(); feedNative(r, await NC.drain({ from: r.nIdx, mfrom: r.mIdx })); } catch (e) { /* služba už nebeží */ }
}
// Appka sa znova otvorila (napr. systém ukončil proces WebView) a služba medzitým počúvala ďalej:
// nadviažeme na rozpracovaný záznam. Detektor znova prejde všetky snímky noci (služba si ich drží),
// nové ukážky vznikajú až od posledného uloženia; staršie ostávajú.
function resumeNative() {
  const NC = nativeCap();
  if (!NC || typeof NC.status !== "function" || !window.SleepSound) return;
  startingRec = true;
  NC.status().then(st => {
    if (!st || !st.capture || rec || !Number.isFinite(Number(st.rec))) return;
    const start = Number(st.rec);
    const key = Object.keys(D.sounds).find(k => D.sounds[k].rec === start);
    const old = key ? D.sounds[key] : null;
    if (old) { old.partial = true; delete old.interrupted; delete old.cause; delete old.causeAt; }
    standby = false;
    const r = rec = newRec(start, { native: true, bg: true, full: !!st.full });
    if (old) {
      r.clips = (old.clips || []).map(c => ({ id: c.id, t: c.t }));
      r.segs = (old.segs || []).map(g => ({ id: g.id, t: g.t, end: g.end }));
      r.lastClipT = Math.max(0, ...r.clips.map(c => c.t));
      r.replayUntil = old.end || 0;
      r.segs.forEach(g => r.segAsk.add(g.t));
    }
    showNight();
    requestWake();
    pollNative(r);
  }).catch(() => {}).then(() => { startingRec = false; });
}

// Zvuk čítame priamo z mikrofónu (MediaStreamTrackProcessor), kde to prehliadač vie. Web Audio totiž
// spracúva zvuk len vtedy, keď beží aj (tichý) výstup do reproduktora – a ten niektoré telefóny pri
// zhasnutej obrazovke zastavia (Xiaomi PowerKeeper: „pause zero data process“), čím sa zastaví celý záznam.
// Priame čítanie od výstupu nezávisí: snímky poháňa samotný mikrofón, spektrum počítame sami (sound.js).
const FFT_N = 2048;
function startDirect(r) {
  const tr = r.stream.getAudioTracks ? r.stream.getAudioTracks()[0] : null;
  if (!tr || typeof window.MediaStreamTrackProcessor !== "function") return false;
  let reader;
  try { reader = new window.MediaStreamTrackProcessor({ track: tr }).readable.getReader(); } catch (e) { return false; }
  r.reader = reader;
  r.ring = new Float32Array(FFT_N); r.ringPos = 0; r.since = 0;
  (async () => {
    let buf = new Float32Array(0), got = 0;
    try {
      while (rec === r) {
        const { value: f, done } = await reader.read();
        if (done || !f) break;
        try {
          const n = f.numberOfFrames;
          if (buf.length < n) buf = new Float32Array(n);
          f.copyTo(buf, { planeIndex: 0, format: "f32-planar" });
          r.sr = f.sampleRate || r.sr;
          got++;
          for (let i = 0; i < n; i++) { r.ring[r.ringPos] = buf[i]; r.ringPos = (r.ringPos + 1) % FFT_N; }
          r.since += n;
          const step = Math.round(r.sr / 10);   // snímka každých 100 ms zvuku
          while (r.since >= step && rec === r) { r.since -= step; tick(); }
        } finally { f.close(); }
      }
    } catch (e) {
      // prehliadač priame čítanie nezvládol hneď na začiatku: použijeme Web Audio
      if (!got && rec === r) { r.ring = null; r.reader = null; startWebAudio(r); }
    }
  })();
  return true;
}

async function startWebAudio(r) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  r.ctx = ctx; r.sr = ctx.sampleRate;
  try { await ctx.resume(); } catch (e) { /* nič */ }
  const an = ctx.createAnalyser();
  an.fftSize = FFT_N; an.smoothingTimeConstant = 0;
  const src = ctx.createMediaStreamSource(r.stream);
  src.connect(an);
  r.an = an; r.src = src;
  // Systém môže zvuk pozastaviť (zhasnutá obrazovka, hovor, iná appka) – hneď ho znova spustíme,
  // inak by sa do rána nič nenahralo. V prehliadači bez dotyku resume() zlyhá, vtedy pomôže ťuknutie.
  ctx.onstatechange = () => {
    if (rec !== r) return;
    if (ctx.state === "suspended" || ctx.state === "interrupted") ctx.resume().catch(() => {});
    updateNight();
  };
  if (rec !== r) { ctx.close().catch(() => {}); return; }
  updateNight();
  // Snímky zvuku poháňa zvukové vlákno (AudioWorklet), nie časovač – časovače Chrome pri zamknutej
  // obrazovke spomalí, zvuk z mikrofónu beží ďalej. Bez AudioWorklet použijeme časovač.
  if (!(await startWorklet(r)) && rec === r) r.timer = setInterval(tick, 100);
}

const WORKLET_SRC = 'class SdTick extends AudioWorkletProcessor{constructor(){super();this.n=0;this.every=Math.max(1,Math.round(sampleRate/1280))}' +
  'process(){if(++this.n>=this.every){this.n=0;this.port.postMessage(0)}return true}}registerProcessor("sd-tick",SdTick)';
async function startWorklet(r) {
  try {
    if (!r.ctx.audioWorklet || !window.AudioWorkletNode) return false;
    const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: "application/javascript" }));
    try { await r.ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    if (rec !== r) return true;   // medzitým zastavené
    const node = new AudioWorkletNode(r.ctx, "sd-tick");
    const mute = r.ctx.createGain();
    mute.gain.value = 0;
    r.src.connect(node); node.connect(mute); mute.connect(r.ctx.destination);
    node.port.onmessage = () => { if (rec === r) tick(); };
    r.worklet = node;
    return true;
  } catch (e) { return false; }
}

function tick() {
  const r = rec; if (!r) return;
  if (r.ring) {
    // posledných FFT_N vzoriek z mikrofónu v správnom poradí, spektrum ako AnalyserNode
    r.td.set(r.ring.subarray(r.ringPos), 0); r.td.set(r.ring.subarray(0, r.ringPos), FFT_N - r.ringPos);
    SleepSound.spectrumDb(r.td, r.fd);
  } else if (r.an) {
    r.an.getFloatTimeDomainData(r.td);
    r.an.getFloatFrequencyData(r.fd);
  } else return;
  feedTick(r, Date.now(), SleepSound.levelDb(r.td), SleepSound.lowRatio(r.fd, r.sr, FFT_N), SleepSound.pitchHz(r.td, r.sr));
}
// Jedna snímka zvuku (každých 100 ms): now = čas snímky (pri počúvaní v službe prichádzajú po dávkach).
function feedTick(r, now, db, low, f0) {
  r.db = db;
  const ev = r.det.feed(now, db, low, f0);
  // po obnovení appky detektor znova prejde celú noc; ukážky starších zvukov už existujú
  if (ev && ev.type === "start" && !(now <= r.replayUntil)) maybeClip(r, ev.t, now);
  if (ev && ev.type === "end" && r.clipRec && ev.event.start === r.clipT) clipKnown(r, ev.event.kind);
  if (r.clipRec && now - r.clipFrom >= r.clipLen) stopClip(r, now);
  if (r.segRec && now - r.segFrom >= SEG_MS) { r.segRec.stop(); startSeg(r); }
  if (!r.native && r.n > 0 && r.n % 600 === 0) storeNight(r, now, true);   // každú minútu (služba: feedNative)
  if (++r.n % 10 === 0) {
    if (r.n % 100 === 0) { const s = r.det.summary(now); r.live = { snoreMin: s.snoreMin, noise: s.noise, talk: s.talk }; }
    if (!r.batch) updateNight();
  }
}

function clipMime() {
  if (!window.MediaRecorder) return null;
  return ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"].find(m => MediaRecorder.isTypeSupported(m)) || "";
}
// Ukážka sa začne nahrávať so začiatkom zvuku. Druh zvuku ešte nepoznáme, preto beží
// najdlhšiu povolenú dĺžku a skráti sa, keď zvuk skončí a vieme, či je to hluk alebo chrápanie.
function recOpts(mime) {
  const opts = {};
  if (mime) opts.mimeType = mime;
  if (SET.clipKbps > 0) opts.audioBitsPerSecond = SET.clipKbps * 1000;
  return opts;
}
// Celá noc: samostatný MediaRecorder, ktorý sa každých 10 minút uzavrie a uloží ako jedna časť.
function startSeg(r) {
  const mime = clipMime();
  if (mime === null) return;
  let mr;
  try { mr = new MediaRecorder(r.stream, recOpts(mime)); } catch (e) { return; }
  const t = Date.now(), chunks = [];
  r.segRec = mr; r.segFrom = t;
  mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  r.segDones.push(new Promise(done => {
    mr.onstop = () => {
      const end = Date.now();
      if (r.segRec === mr) r.segRec = null;
      if (!chunks.length || end - t < 1000) { done(); return; }   // prázdna časť (stop hneď po začatí novej)
      const id = "full-" + t;
      IDB.put(id, new Blob(chunks, { type: mr.mimeType || mime || "audio/webm" }))
        .then(() => { r.segs.push({ id, t, end }); r.segs.sort((a, b) => a.t - b.t); }).catch(() => {}).then(done);
    };
  }));
  mr.start();
}
function maybeClip(r, t, now) {
  const mime = r.native ? "audio/mp4" : clipMime(), sn = clipConf("snore"), conf = CLIP_KINDS.map(clipConf);
  if (mime === null || !conf.some(c => c.n) || r.clipRec || t - r.lastClipT < CLIP_SPACING) return;
  let mr;
  if (r.native) mr = { native: true, state: "recording" };   // zvuk drží služba, ukážku si vypýtame v stopClip
  else try { mr = new MediaRecorder(r.stream, recOpts(mime)); } catch (e) { return; }
  r.lastClipT = t;
  r.clipRec = mr; r.clipT = t; r.clipFrom = now; r.clipDrop = false;
  r.clipLen = Math.max(...conf.map(c => c.n ? c.ms : 0));
  // počas chrápania (už rozpoznaná séria) bude aj ďalší zvuk pravdepodobne chrápanie
  const last = r.det.events[r.det.events.length - 1];
  if (last && last.kind === "snore" && t - last.end < 15000 && sn.n) r.clipLen = sn.ms;
  if (r.native) return;
  const chunks = [];
  mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  r.clipDone = new Promise(done => {
    mr.onstop = () => {
      r.clipRec = null;
      if (r.clipDrop || !chunks.length) { done(); return; }
      const blob = new Blob(chunks, { type: mr.mimeType || mime || "audio/webm" });
      const id = "clip-" + t;
      IDB.put(id, blob).then(() => { r.clips.push({ id, t }); trimClips(r); }).catch(() => {}).then(done);
    };
  });
  mr.start();
}
// Zvuk s ukážkou skončil: dĺžku ukážky nastavíme podľa jeho druhu.
// Kandidát na chrápanie ('cand') sa ešte môže stať chrápaním, preto beží ďalej.
function clipKnown(r, kind) {
  if (CLIP_KINDS.includes(kind)) { const c = clipConf(kind); r.clipLen = c.n ? c.ms : 0; }
  if (!r.clipLen) { r.clipDrop = true; stopClip(r); }
}
function stopClip(r, now) {
  const c = r.clipRec;
  if (!c) return;
  if (!c.native) { if (c.state !== "inactive") c.stop(); return; }
  r.clipRec = null;
  if (r.clipDrop) return;
  const t = r.clipT, id = "clip-" + t, from = Math.min(t, r.clipFrom) - CLIP_PRE;
  const to = Math.min(now || Date.now(), r.clipFrom + r.clipLen);
  r.clipDone = (r.clipDone || Promise.resolve())
    .then(() => nativeCap().clip({ from, to }))
    .then(x => IDB.put(id, b64Blob(x.data, x.mime)))
    .then(() => { if (!r.clips.some(c => c.id === id)) r.clips.push({ id, t }); trimClips(r); nativeSaved(r); })
    .catch(() => {});
}
// Počet ukážok podľa nastavení; pri prebytku zahodíme najtichšiu.
function trimClips(r) {
  const info = c => ({ c, kind: r.det.kindAt(c.t) || "noise", peak: r.det.peakAt(c.t) });
  const drop = c => { r.clips = r.clips.filter(x => x !== c); IDB.del(c.id).catch(() => {}); };
  CLIP_KINDS.forEach(kind => {
    const list = r.clips.map(info).filter(x => x.kind === kind).sort((a, b) => b.peak - a.peak);
    list.slice(clipConf(kind).n).forEach(x => drop(x.c));
  });
}

// Uloží súhrn noci do D.sounds (počas noci každú minútu ako rozpracovaný).
function storeNight(r, end, partial) {
  if (!r) return null;
  const s = r.det.summary(end);
  const key = nightKey(end);
  trimClips(r);   // druh zvuku sa mohol medzitým zmeniť (z kandidáta je chrápanie)
  const old = D.sounds[key];
  // Nový záznam tej istej noci nahradí starý. Porovnávame čas spustenia záznamu (rec), nie s.start –
  // to je čas prvej snímky zvuku a líši sa. Pre istotu nikdy nemažeme ukážky, ktoré má aktuálny záznam.
  const mine = r.clips.concat(r.segs);
  if (old && old.rec !== r.start) dropClips(nightFiles(old).filter(c => !mine.some(x => x.id === c.id)));
  const mv = r.motion && r.motion.length ? SleepSound.motionSummary(r.motion, s.start, s.end) : null;
  if (mv) s.motion = mv;
  D.sounds[key] = Object.assign(s, {
    rec: r.start, partial: !!partial, sensitivity: SET.soundSensitivity,
    clips: r.clips.map(c => ({ id: c.id, t: c.t, kind: r.det.kindAt(c.t) || "noise", peak: r.det.peakAt(c.t) })),
    segs: r.segs.map(g => ({ id: g.id, t: g.t, end: g.end }))
  });
  save();
  return key;
}

function closeAudio(r) {
  clearInterval(r.timer);
  clearTimeout(r.poll);
  if (r.worklet) { r.worklet.port.onmessage = null; try { r.worklet.disconnect(); } catch (e) { /* nič */ } }
  if (r.reader) { r.reader.cancel().catch(() => {}); r.reader = null; }
  if (r.stream) r.stream.getTracks().forEach(tr => tr.stop());
  if (r.ctx) r.ctx.close().catch(() => {});
  if (wake) { wake.release().catch(() => {}); wake = null; }
  const BG = bgPlugin();
  if (BG && r.bg !== false) BG.stop().catch(() => {});
}

async function stopRecording() {
  const r = rec; if (!r) return;
  standby = false;
  rec = null;
  if (r.native) await finishNative(r);
  const end = Date.now();
  r.det.flush(end);
  stopClip(r, end);
  if (r.segRec && r.segRec.state !== "inactive") r.segRec.stop();
  if (r.clipDone) await r.clipDone;
  await Promise.all(r.segDones);
  await r.segQ;
  closeAudio(r);
  hideNight();
  if (end - r.start < MIN_REC_MS) {
    dropClips(r.clips.concat(r.segs));
    const old = D.sounds[nightKey(end)];
    if (old && old.rec === r.start) { delete D.sounds[nightKey(end)]; save(); }
    render();
    toast(L("shortRec"));
    return;
  }
  const key = storeNight(r, end, false);
  pruneFiles();
  render();
  openSoundReport(key);
}

// Pri vymazaní všetkých dát: záznam zastavíme bez uloženia.
function abortRecording() {
  const r = rec; if (!r) return;
  rec = null;
  if (r.clipRec && !r.clipRec.native && r.clipRec.state !== "inactive") { r.clipRec.onstop = null; r.clipRec.stop(); }
  r.clipRec = null;
  if (r.segRec && r.segRec.state !== "inactive") { r.segRec.onstop = null; r.segRec.stop(); }
  closeAudio(r);
  hideNight();
}

function showNight() {
  $("#night").innerHTML =
    '<div class="night-top"><i></i>' + L("nightTop") + "</div>" +
    '<div class="night-main"><div class="night-clock" id="n-clock"></div><div id="n-sub" class="small"></div>' +
    '<div class="night-lvl" aria-hidden="true"><i id="n-lvl"></i></div>' +
    '<div class="night-stats"><div><b id="n-snore">0</b><span>' + L("minSnoring") + '</span></div><div><b id="n-noise">0</b><span>' + L("soundsLabel") + '</span></div><div><b id="n-talk">0</b><span>' + L("talkLabel") + "</span></div></div>" +
    '<p class="night-tip" id="n-tip"></p></div>' +
    '<button class="night-stop" data-act="askStopNight" type="button">' + L("btnStopRec") + "</button>";
  $("#night").hidden = false;
  updateNight();
}

// ---------- Automatické spustenie (funguje, len keď je appka otvorená) ----------
const AUTO_KEY = "sleepDetective.auto.v1";   // okno (dátum večera), v ktorom už záznam bežal
const AUTO_MIN_LEFT = 60 * 60000;            // v poslednej hodine okna sa už automaticky nespúšťa
let standby = false;
function hmMin(v) {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(v || "").trim());
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return +m[1] * 60 + +m[2];
}
const fmtHm = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
const atMin = (y, mo, d, min) => new Date(y, mo, d, Math.floor(min / 60), min % 60).getTime();
// Okno automatického záznamu, do ktorého patrí čas ms: { key, start, end }, inak null.
function autoWindow(ms) {
  const f = hmMin(SET.autoFrom), t = hmMin(SET.autoTo);
  if (!SET.autoOn || f === null || t === null || f === t) return null;
  const d = new Date(ms), m = d.getHours() * 60 + d.getMinutes();
  let back;   // o koľko dní dozadu sa okno začalo
  if (f < t) { if (m < f || m >= t) return null; back = 0; }
  else if (m >= f) back = 0;
  else if (m < t) back = 1;
  else return null;
  const s0 = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back);
  const start = atMin(s0.getFullYear(), s0.getMonth(), s0.getDate(), f);
  const end = atMin(s0.getFullYear(), s0.getMonth(), s0.getDate() + (f < t ? 0 : 1), t);
  return { key: iso(s0), start, end };
}
// Najbližší čas „Do“ po ms (vtedy sa záznam automaticky ukončí).
function nextAutoEnd(ms) {
  const t = hmMin(SET.autoTo);
  if (t === null) return Infinity;
  const d = new Date(ms);
  let e = atMin(d.getFullYear(), d.getMonth(), d.getDate(), t);
  if (e <= ms) e = atMin(d.getFullYear(), d.getMonth(), d.getDate() + 1, t);
  return e;
}
function autoDone() { try { return localStorage.getItem(AUTO_KEY); } catch (e) { return null; } }
function markAuto(key) { try { localStorage.setItem(AUTO_KEY, key); } catch (e) { /* nič */ } }

function autoCheck() {
  const now = Date.now();
  if (rec) {
    if (SET.autoOn && now >= rec.autoEnd) { rec.autoEnd = Infinity; stopRecording(); }
    return;
  }
  if (standby) updateStandby();
  if (!SET.autoOn || startingRec || document.visibilityState !== "visible") return;
  const w = autoWindow(now);
  if (!w || autoDone() === w.key || w.end - now < AUTO_MIN_LEFT) return;
  markAuto(w.key);
  startRecording(true);
}

// Pohotovosť: tmavá obrazovka, ktorá drží telefón zapnutý a v čase „Od“ spustí záznam.
function showStandby() {
  standby = true;
  $("#night").innerHTML =
    '<div class="night-top"><i></i>' + L("standbyTop") + "</div>" +
    '<div class="night-main"><div class="night-clock" id="n-clock"></div><div id="n-sub" class="small"></div>' +
    '<p class="night-tip" id="n-tip"></p></div>' +
    '<button class="night-stop" data-act="startNight" type="button">' + L("startNow") + "</button>" +
    '<button class="night-stop" data-act="cancelStandby" type="button" style="margin-top:10px">' + L("cancelStandby") + "</button>";
  $("#night").hidden = false;
  requestWake();
  updateStandby();
}
function updateStandby() {
  if (!standby || rec || $("#night").hidden) return;
  $("#n-clock").textContent = clock(Date.now());
  $("#n-sub").textContent = L("standbySub", { time: SET.autoFrom });
  const tip = $("#n-tip");
  tip.className = wake ? "night-tip" : "night-tip warn";
  tip.textContent = L(wake ? "standbyTipOk" : "standbyTipWarn");
}
function cancelStandby() {
  standby = false;
  hideNight();
  if (wake && !rec) { wake.release().catch(() => {}); wake = null; }
  render();
}
function hideNight() { $("#night").hidden = true; $("#night").innerHTML = ""; }
function updateNight() {
  const r = rec;
  if (!r || $("#night").hidden) return;
  const now = Date.now();
  $("#n-clock").textContent = clock(now);
  $("#n-sub").textContent = L("listeningSince", { time: clock(r.start), h: hmShort((now - r.start) / 3600000) }) + (r.full ? " · " + L("recordingFull") : "");
  $("#n-lvl").style.width = clamp((r.db - r.det.floor) / 40, 0, 1) * 100 + "%";
  $("#n-snore").textContent = r.live.snoreMin;
  $("#n-noise").textContent = r.live.noise;
  $("#n-talk").textContent = r.live.talk || 0;
  const tip = $("#n-tip");
  const st = r.ctx ? r.ctx.state : r.native && r.nativeErr ? "suspended" : "running";
  if (r.bg === true && st !== "suspended") {
    tip.className = "night-tip";
    tip.textContent = L("tipBg");
  } else if (st === "suspended") {
    tip.className = "night-tip warn";
    tip.textContent = L("tipSuspended");
  } else if (!wake && (r.worklet || r.ring)) {
    tip.className = "night-tip warn";
    tip.textContent = L("tipWorklet");
  } else if (!wake) {
    tip.className = "night-tip warn";
    tip.textContent = L("tipNoWake");
  } else {
    tip.className = "night-tip";
    tip.textContent = L("tipNightOk");
  }
}

// Spoločná kostra grafov noci (zvuk aj pohyb): 5-minútové stĺpce od začiatku záznamu, celé hodiny na osi,
// neviditeľné plochy na ťuknutie (data-pick = index úseku) a zvýraznenie vybraného úseku.
const CHART_W = 340, CHART_PL = 6, CHART_PR = 6;
function chartFrame(s, n, H, pt, pb, aria, bars) {
  const W = CHART_W, pl = CHART_PL, ih = H - pt - pb, bw = (W - pl - CHART_PR) / Math.max(n, 12), B = SleepSound.BUCKET_MS;
  const xOf = t => pl + (t - s.start) / B * bw, x1 = pl + n * bw;
  let svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + aria + '">';
  // celé hodiny: zvislá čiarka a čas (pri dlhej noci každé 2 hodiny), nie príliš blízko začiatku a konca
  const hours = (s.end - s.start) / 3600000, step = hours > 10 ? 2 : 1;
  const first = new Date(s.start); first.setMinutes(0, 0, 0); first.setHours(first.getHours() + 1);
  for (let t = first.getTime(); t < s.end; t += 3600000) {
    if (new Date(t).getHours() % step) continue;
    const x = xOf(t);
    if (x > x1) break;
    svg += '<line class="grid" x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + pt + '" y2="' + (pt + ih) + '"/>';
    if (x - pl >= 42 && x1 - x >= 36) svg += '<text x="' + x.toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle">' + clock(t) + "</text>";
  }
  svg += '<line class="grid" x1="' + pl + '" x2="' + (W - CHART_PR) + '" y1="' + (pt + ih) + '" y2="' + (pt + ih) + '"/>';
  svg += bars({ bw, ih, pt, B });
  svg += '<rect class="sel" x="0" y="' + pt + '" width="' + bw.toFixed(1) + '" height="' + ih + '" rx="1" visibility="hidden"/>';
  for (let i = 0; i < n; i++) svg += '<rect class="hit" data-pick="' + i + '" x="' + (pl + i * bw).toFixed(1) + '" y="0" width="' + bw.toFixed(1) + '" height="' + H + '"><title>' + pickText(s, i) + "</title></rect>";
  svg += '<text x="' + pl + '" y="' + (H - 4) + '">' + clock(s.start) + "</text>";
  svg += '<text x="' + x1.toFixed(1) + '" y="' + (H - 4) + '" text-anchor="end">' + clock(s.end) + "</text>";
  return svg + "</svg>";
}
const chartBar = (cls, x, w, y, h) => '<rect class="' + cls + '" x="' + x + '" y="' + y.toFixed(1) + '" width="' + w + '" height="' + h.toFixed(1) + '" rx="1"/>';

// Graf noci: sivá = najhlasnejší zvuk v 5-min úseku, žltá = koľko z úseku bolo chrápanie, fialová značka hore = rozprávanie.
function soundChart(s, key) {
  const tl = s.timeline, H = 120, top = Math.max(30, ...tl.map(b => b.peak));
  const svg = chartFrame(s, tl.length, H, 14, 20, L("soundChartAria"), ({ bw, ih, pt, B }) => tl.map((b, i) => {
    const x = (CHART_PL + i * bw + 0.6).toFixed(1), w = Math.max(1.5, bw - 1.2).toFixed(1), t0 = s.start + i * B;
    let r = "";
    if (b.peak > 0) { const h = Math.max(1, b.peak / top * ih); r += chartBar("b-off", x, w, pt + ih - h, h); }
    if (b.snore > 0) { const h = Math.max(1.5, Math.min(1, b.snore / 300) * ih); r += chartBar("b-on", x, w, pt + ih - h, h); }
    if (b.talk > 0) r += chartBar("b-talk", x, Math.max(3, Number(w)).toFixed(1), pt - 12, 8);   // značka nad grafom
    return r;
  }).join(""));
  return '<div class="chart" data-chart="' + key + '">' + svg + "</div>";
}

// Pohyb: koľko 30 s úsekov v každých 5 minútach malo pohyb (0–10).
function motionChart(s, key) {
  const m = s.motion;
  if (!m || !Array.isArray(m.act) || !m.act.length || m.still) return "";
  const svg = chartFrame(s, m.act.length, 60, 4, 16, L("moveChartAria"), ({ bw, ih, pt }) => m.act.map((v, i) => {
    if (!(v > 0)) return "";
    const h = Math.max(1.5, Math.min(1, v / 10) * ih);
    return chartBar("b-exp", (CHART_PL + i * bw + 0.6).toFixed(1), Math.max(1.5, bw - 1.2).toFixed(1), pt + ih - h, h);
  }).join(""));
  return '<div class="chart" data-chart="' + key + '">' + svg + "</div>";
}

// Čo sa dialo v 5-minútovom úseku i: čas od–do, chrápanie, zvuky, najhlasnejší zvuk, pohyb a ukážky v ňom.
function pickText(s, i) {
  const B = SleepSound.BUCKET_MS, t0 = s.start + i * B, t1 = Math.min(s.end, t0 + B);
  const b = (s.timeline || [])[i] || { snore: 0, noise: 0, peak: 0 };
  const parts = [L("pickRange", { from: clock(t0), to: clock(t1) })];
  parts.push(b.snore >= 60 ? L("snoreMinLine", { m: Math.round(b.snore / 60) }) : b.snore > 0 ? L("pickSnoreSec", { s: Math.round(b.snore) }) : L("noSnore"));
  if (b.talk > 0) parts.push(L("pickTalk", { s: Math.round(b.talk) }));
  parts.push(Ln("pl.sounds", b.noise || 0) + (b.peak > 0 ? ", " + L("pickLoud", { db: Math.round(b.peak) }) : ""));
  const m = s.motion;
  if (m && Array.isArray(m.act) && !m.still && i < m.act.length) parts.push(m.act[i] > 0 ? L("moveBar", { n: m.act[i] * 30 }) : L("pickNoMove"));
  const cl = (s.clips || []).filter(c => c.t >= t0 && c.t < t0 + B).sort((a, c) => a.t - c.t);
  if (cl.length) parts.push(L("pickClips", { list: cl.map(c => clock(c.t)).join(", ") }));
  return parts.join(" · ");
}
// Ťuknutie na graf: text pod grafom a zvýraznenie toho istého úseku v grafe zvuku aj pohybu.
function chartPick(el) {
  const ch = el.closest("[data-chart]"), key = ch && ch.dataset.chart;
  const s = okDate(key) && Object.prototype.hasOwnProperty.call(D.sounds, key) ? D.sounds[key] : null;
  const i = /^\d{1,4}$/.test(String(el.dataset.pick)) ? Number(el.dataset.pick) : -1;
  if (!s || i < 0 || i >= Math.max((s.timeline || []).length, (s.motion && s.motion.act || []).length)) return;
  const sheet = $("#sheet");
  sheet.querySelectorAll(".chart-info").forEach(p => { p.textContent = pickText(s, i); });
  sheet.querySelectorAll(".chart .sel").forEach(r => {
    const h = r.parentNode.querySelector('[data-pick="' + i + '"]');
    if (!h) { r.setAttribute("visibility", "hidden"); return; }
    r.setAttribute("x", h.getAttribute("x"));
    r.setAttribute("visibility", "visible");
  });
}
function motionLines(s) {
  const m = s.motion;
  if (!m) return "";
  if (m.still) return '<p class="small">' + L("moveStill") + "</p>";
  if (!Number.isFinite(m.onset)) return '<p class="small">' + L("moveNoSleep") + "</p>";
  return '<p class="small">' + L("moveLine", { on: clock(m.onset), off: clock(m.final), lat: m.latencyMin, sleep: hmShort(m.sleepMin / 60), wakes: m.wakes }) + "</p>";
}
function soundLine(s) {
  return (s.snoreMin ? L("snoreMinLine", { m: s.snoreMin }) : L("noSnore")) + (s.talk > 0 ? " · " + Ln("pl.talk", s.talk) : "") + " · " + Ln("pl.sounds", s.noise);
}

// Zvuková stopa noci ako karty: súhrn s grafom zvuku, ukážky, pohyb na posteli, časti celej noci.
// Ukazuje ju detail noci aj samostatné okno (noc bez ranného záznamu, hneď po skončení nahrávania).
function soundSections(key) {
  const s = D.sounds[key];
  if (!s) return "";
  const k = esc(key), info = '<p class="small muted chart-info" aria-live="polite">' + L("chartTapHint") + "</p>";
  let h = '<div class="card"><div class="eyebrow">' + L("soundNight") + '</div><div class="stats">' +
    stat(hmShort((s.end - s.start) / 3600000), L("statRec")) + stat(L("unitMin", { n: s.snoreMin }), L("statSnore")) +
    stat(s.noise, L("soundsLabel")) + stat(s.loudest ? clock(s.loudest.t) : "–", L("statLoudest")) + "</div>";
  if (s.talk > 0) h += '<p class="small">' + L("talkLine", { n: Ln("pl.talk", s.talk), s: Math.round(s.talkSec || 0) }) + "</p>";
  if (s.gapMin > 0) h += '<p class="small t-lamp">' + L("gapLine", { m: s.gapMin }) + "</p>";
  if (s.interrupted && s.cause) h += '<p class="small t-lamp">' + L("stop." + s.cause, { time: clock(s.causeAt || s.end) }) + "</p>";
  else if (s.interrupted) h += '<p class="small t-lamp">' + L("interruptedLine", { time: clock(s.end) }) + "</p>";
  if (s.interrupted && /^(webview|sysUpdate)$/.test(s.cause)) h += '<p class="small">' + L("stopUpdateTip") + "</p>";
  if ((s.gapMin > 0 || (s.interrupted && (!s.cause || /^(system|memory)$/.test(s.cause)))) && powerApi()) h += '<p class="small">' + L("powerHint") + '</p><button class="btn ghost" data-act="fixPower" type="button">' + L("powerFix") + "</button>";
  h += soundChart(s, k) +
    '<div class="legend"><span><i style="background:var(--lamp)"></i>' + L("legendSnore") + "</span>" +
    (s.talk > 0 ? '<span><i style="background:var(--mid)"></i>' + L("legendTalk") + "</span>" : "") +
    '<span><i style="background:var(--bar)"></i>' + L("legendLoud") + "</span></div>" + info +
    // vymazanie hneď pod súhrnom noci, nie na konci okna, kde ho na Androide prekrývajú systémové tlačidlá
    '<button class="btn danger del-night" data-act="askDelSound" data-key="' + key + '" type="button">' + L("btnDelSound") + "</button></div>";
  h += '<div class="card"><div class="eyebrow">' + L("clipsEyebrow") + "</div>";
  if (s.clips && s.clips.length) {
    s.clips.slice().sort((a, b) => a.t - b.t).forEach(c => {
      h += '<div class="clip"><button class="icon-btn" data-act="playClip" data-id="' + esc(c.id) + '" type="button" aria-label="' + L("playClipAria", { time: clock(c.t) }) + '">▶</button>' +
        "<span>" + clock(c.t) + ' · <span class="' + KIND_CLS[clipKind(c.kind)] + '">' + L(KIND_KEY[clipKind(c.kind)]) + "</span></span>" +
        '<span class="small muted">+' + Math.round(c.peak) + " dB</span></div>";
    });
  } else {
    h += '<p class="small muted">' + L(anyClips() ? "noClips" : "clipsOff") + "</p>";
  }
  h += "</div>";
  if (s.motion) {
    const mc = motionChart(s, k);
    h += '<div class="card"><div class="eyebrow">' + L("moveChartLabel") + "</div>" + motionLines(s) + (mc ? mc + info : "") + "</div>";
  }
  if (s.segs && s.segs.length) {
    h += '<div class="card"><div class="eyebrow">' + L("fullNight", { m: SEG_MS / 60000 }) + "</div>";
    s.segs.forEach(g => {
      // chrápanie v tejto časti podľa 5-minútových úsekov časovej osi
      let sn = 0;
      s.timeline.forEach((b, i) => { const b0 = s.start + i * SleepSound.BUCKET_MS; if (b0 >= g.t - SleepSound.BUCKET_MS / 2 && b0 < g.end) sn += b.snore; });
      const name = "spitalik-sleep-" + key + "-" + clock(g.t).replace(":", "");
      h += '<div class="clip"><button class="icon-btn" data-act="playClip" data-id="' + esc(g.id) + '" type="button" aria-label="' + L("playSegAria", { from: clock(g.t), to: clock(g.end) }) + '">▶</button>' +
        "<span>" + clock(g.t) + "–" + clock(g.end) + (sn >= 30 ? ' · <span class="t-lamp">' + L("snoreMinLine", { m: Math.max(1, Math.round(sn / 60)) }) + "</span>" : "") + "</span>" +
        '<span class="acts"><button class="icon-btn" data-act="dlFile" data-id="' + esc(g.id) + '" data-name="' + esc(name) + '" type="button" aria-label="' + L("dlSegAria", { time: clock(g.t) }) + '">⤓</button></span></div>';
    });
    h += '<p class="small muted">' + L("segHint") + "</p></div>";
  }
  return h + '<p class="small muted">' + L("soundDisclaimer") + "</p>";
}
function openSoundReport(key) {
  const s = D.sounds[key];
  if (!s) return;
  showSheet(sheetTop(L("soundNight")) + '<div class="scroll"><div class="head"><div class="eyebrow">' + L("nightOf", { date: longRaw(key) }) + "</div><h2>" + L("soundTrack") + "</h2></div>" +
    soundSections(key) + "</div>");
  markMissingClips(nightFiles(s));
}
// Ukážky, ktoré v úložisku chýbajú, označíme hneď, nie až po ťuknutí.
function markMissingClips(clips) {
  if (!clips.length) return;
  IDB.has(clips.map(c => c.id)).then(found => {
    clips.filter(c => !found.includes(c.id)).forEach(c => {
      $("#sheet").querySelectorAll('[data-id="' + c.id + '"]').forEach(b => {
        b.disabled = true; b.textContent = "–"; b.setAttribute("aria-label", L("missingAria")); b.title = L("missingTitle");
      });
    });
  }).catch(() => {});
}

let playing = null;
function stopPlaying() {
  if (!playing) return;
  playing.audio.pause();
  URL.revokeObjectURL(playing.url);
  if (playing.btn) playing.btn.textContent = "▶";
  playing = null;
}
async function playClip(btn) {
  const id = btn.dataset.id;
  const same = playing && playing.id === id;
  stopPlaying();
  if (same) return;
  let blob;
  try { blob = await IDB.get(id); } catch (e) {
    toast(L("clipLoadFail", { err: (e && (e.name || e.message)) || L("errWord") })); return;
  }
  if (!blob) { toast(L("clipMissing")); return; }
  if (!blob.size) { toast(L("clipEmpty")); return; }
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  playing = { id, audio, url, btn };
  btn.textContent = "■";
  audio.onended = stopPlaying;
  audio.play().catch(() => { stopPlaying(); toast(L("clipPlayFail")); });
}

// Stiahnutie časti celej noci ako zvukového súboru.
async function downloadFile(btn) {
  let blob = null;
  try { blob = await IDB.get(btn.dataset.id); } catch (e) { /* nižšie */ }
  if (!blob) { toast(L("missingTitle")); return; }
  const ext = /mp4/.test(blob.type) ? "m4a" : /ogg/.test(blob.type) ? "ogg" : "webm";
  saveFile(blob, btn.dataset.name + "." + ext);
}

// Po štarte: rozpracovaný záznam bez bežiaceho nahrávania = appka bola zatvorená; staré ukážky mažeme.
function tidySounds() {
  let changed = false;
  Object.keys(D.sounds).forEach(k => {
    const s = D.sounds[k];
    if (s.partial) { s.partial = false; s.interrupted = true; changed = true; }
  });
  if (changed) save();
  pruneFiles();
  explainStops();
}
// Prečo sa záznam prerušil: Android 11+ si pamätá, kedy a prečo ukončil proces appky. Hľadáme ukončenie
// tesne po poslednom uložení súhrnu (ukladá sa každú minútu). Ukladáme len kód príčiny, nie text systému.
function stopCause(e) {
  const r = Number(e && e.reason), d = String(e && e.desc || "").toLowerCase();
  if (r === 16) return d.includes("webview") ? "webview" : d.includes("sk.sleepdetective") ? "appUpdate" : "sysUpdate";
  if (r === 13 || r === 9 || r === 12) return "system";
  if (r === 3) return "memory";
  if (r === 4 || r === 5 || r === 6) return "crash";
  if (r === 10 || r === 11) return "user";
  if (r === 8) return "permission";
  return null;
}
async function explainStops() {
  const BG = bgPlugin();
  if (!BG || typeof BG.exits !== "function") return;
  const from = addDays(today(), -3);
  const keys = Object.keys(D.sounds).filter(k => k >= from && D.sounds[k].interrupted && !D.sounds[k].cause && typeof D.sounds[k].end === "number");
  if (!keys.length) return;
  let list = [];
  try { const r = await BG.exits(); list = Array.isArray(r && r.list) ? r.list : []; } catch (e) { return; }
  let changed = false;
  keys.forEach(k => {
    const s = D.sounds[k];
    if (!s) return;
    const hit = list.filter(e => e && typeof e.t === "number" && e.t >= s.end - 60000 && e.t <= s.end + 30 * 60000)
      .sort((a, b) => a.t - b.t).map(e => ({ t: e.t, c: stopCause(e) })).find(e => e.c);
    if (hit) { s.cause = hit.c; s.causeAt = hit.t; changed = true; }
  });
  if (changed) { save(); render(); }
}
// Ukážky mažeme po KEEP_CLIP_DAYS dňoch, časti celej noci podľa nastavenia (najviac KEEP_CLIP_DAYS).
function pruneFiles() {
  const keep = Number.isInteger(SET.fullKeepDays) ? Math.min(KEEP_CLIP_DAYS, Math.max(1, SET.fullKeepDays)) : KEEP_CLIP_DAYS;
  const clipLimit = addDays(today(), -KEEP_CLIP_DAYS), segLimit = addDays(today(), -keep);
  let changed = false;
  Object.keys(D.sounds).forEach(k => {
    const s = D.sounds[k];
    if (k < clipLimit && s.clips && s.clips.length) { dropClips(s.clips); s.clips = []; changed = true; }
    if (k < segLimit && s.segs && s.segs.length) { dropClips(s.segs); s.segs = []; changed = true; }
  });
  if (changed) save();
  dropOrphans();
}
// Nahrávky, ku ktorým nepatrí žiadna noc (appku zabil systém počas záznamu, zlyhalo uloženie...).
// Počas záznamu nemažeme nič a čerstvé súbory (do 15 min) necháme – môže ich práve zapisovať iná karta.
const ORPHAN_AGE = 15 * 60000;
let restoring = false;   // počas obnovy zo zálohy sa ešte zapisujú nahrávky
function dropOrphans() {
  if (rec || startingRec || restoring) return;
  const used = new Set();
  Object.keys(D.sounds).forEach(k => nightFiles(D.sounds[k]).forEach(c => used.add(c.id)));
  return IDB.keys().then(keys => {
    if (rec || startingRec || restoring) return;
    keys.forEach(id => {
      const t = Number(String(id).split("-")[1]);
      if (!used.has(id) && !(t > Date.now() - ORPHAN_AGE)) IDB.del(id).catch(() => {});
    });
  }).catch(() => {});
}

// Pred prvým nahrávaním: v izbe môžu byť aj iní ľudia a ich hlas je tiež osobný údaj.
const REC_NOTICE = { get title() { return L("recNoticeTitle"); }, get text() { return L("recNoticeText"); } };
function withRecNotice(go) {
  if (SET.recNotice) { go(); return; }
  confirmModal({ title: REC_NOTICE.title, text: REC_NOTICE.text, ok: L("recNoticeOk") }, () => { SET.recNotice = true; saveSet(); closeModal(); go(); });
}

// Šetrenie batérie: niektoré telefóny (najmä Xiaomi, Huawei, Oppo, Vivo, Samsung) uspia appku pri zhasnutej
// obrazovke aj so službou na popredí. Zakázať im to nevieme, len pred prvým záznamom zavedieme používateľa
// do systémového okna „beh na pozadí“ a do nastavení batérie výrobcu. Neskôr cez Nastavenia alebo ranný prehľad.
const STRICT_VENDORS = /xiaomi|redmi|poco|huawei|honor|oppo|realme|oneplus|vivo|iqoo|samsung|meizu|asus|tecno|infinix|itel|hmd|nokia|lenovo|motorola|zte|nubia/;
const powerApi = () => { const BG = bgPlugin(); return BG && typeof BG.power === "function" ? BG : null; };
async function powerState() {
  const BG = powerApi();
  if (!BG) return null;
  try { const p = await BG.power(); return { ignoring: !!(p && p.ignoring), strict: STRICT_VENDORS.test(String(p && p.vendor || "").toLowerCase()) }; } catch (e) { return null; }
}
async function withPower(go) {
  if (SET.powerAsked || !powerApi()) { go(); return; }
  const p = await powerState();
  if (!p || (p.ignoring && !p.strict)) { go(); return; }
  const done = () => { SET.powerAsked = true; saveSet(); };
  confirmModal({ title: L("powerTitle"), text: L("powerText") + (p.strict ? " " + L("powerVendor") : ""), ok: L("powerOk"), cancel: L("powerLater"),
    onCancel: () => { done(); go(); } }, async () => { done(); closeModal(); await fixPower(p); go(); });
}
async function fixPower(known) {
  const BG = powerApi();
  if (!BG) return;
  const p = known || await powerState();
  if (!p) return;
  try {
    if (!p.ignoring && typeof BG.askBattery === "function") await BG.askBattery();
    if (p.strict && typeof BG.vendorSettings === "function") await BG.vendorSettings();
  } catch (e) { /* nastavenia sa neotvorili */ }
}

function infoModal(title, text) {
  confirmModal({ title, text, ok: L("understood") }, closeModal);
  $("#modal").querySelector('[data-act="modalCancel"]').hidden = true;
  $("#modal").querySelector('[data-act="modalOk"]').focus();
}

// ---------- Akcie ----------
function startExp(k, dir) {
  if (!Object.prototype.hasOwnProperty.call(FMAP, k)) return;
  if (D.exp) {
    UI.msg = L("oneExp", { exp: expText(FMAP[D.exp.k], D.exp.dir) });
    UI.tab = "exp"; closeSheet(); return;
  }
  D.exp = { k, start: addDays(today(), 1), length: SET.expLength };
  if (dir === "do") D.exp.dir = "do";
  save();
  UI.msg = null;
  toast(L("expStarted", { exp: expText(FMAP[k], D.exp.dir) }));
  UI.tab = "exp"; closeSheet();
}
