/* Scenárový test appky Spitalik Sleep (index.html) s minimálnou náhradou DOM, času, mikrofónu a IndexedDB.
   Spustenie (z priečinka sleep-detective):  node tools/test-app.js   (spúšťa ho aj node tools/test.js) */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const INDEX = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(INDEX, 'utf8');
// skripty appky (app.js, views.js, backup.js, record.js, main.js) v poradí, v akom ich načíta index.html cez <script src>;
// zdieľajú jeden rozsah, preto ich test spojí do jednej funkcie (Content-Security-Policy nepovolí vložený skript)
const APP_FILES = Array.from(html.matchAll(/<script src="([a-z]+\.js)"><\/script>/g), m => m[1]).filter(f => !['boot.js', 'sound.js'].includes(f));
assert.deepStrictEqual(APP_FILES, ['app.js', 'views.js', 'backup.js', 'record.js', 'main.js'], 'index.html načíta skripty appky v inom poradí');
const script = APP_FILES.map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
assert.ok(!/<script>/.test(html), 'index.html obsahuje skript vložený priamo do stránky – CSP ho zablokuje');
assert.ok(/http-equiv="Content-Security-Policy"/.test(html), 'index.html nemá Content-Security-Policy');

// ---- falošný čas ----
const RealDate = Date;
let offsetDays = 0, hour = 8;
let fakeNow = null;
const clockNow = () => { if (fakeNow !== null) return fakeNow; const d = new RealDate(2026, 10, 16, hour, 0, 0); d.setDate(d.getDate() + offsetDays); return d.getTime(); };
class FakeDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(clockNow()); }
  static now() { return clockNow(); }
}
global.Date = FakeDate;
// intervaly spúšťame ručne
const intervals = new Map(); let iid = 0;
global.setInterval = (fn, ms) => { intervals.set(++iid, { fn, ms }); return iid; };
global.clearInterval = id => intervals.delete(id);

// ---- falošný DOM ----
function el(name) {
  return { name, innerHTML: '', hidden: true, textContent: '', scrollTop: 0, attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; },
    addEventListener(t, f) { this['on' + t] = f; },
    querySelector() { return { focus() {}, scrollTop: 0, disabled: false, textContent: '' }; } };
}
const els = { '#night': el('night'), '#n-clock': el('nc'), '#n-sub': el('ns'), '#n-lvl': Object.assign(el('nl'), { style: {} }), '#n-snore': el('nsn'), '#n-noise': el('nno'), '#n-talk': el('nta'), '#n-tip': el('nt'), '#view': el('view'), '#sheet': el('sheet'), '#modal': el('modal'), '#toast': el('toast'), '#theme-color': el('tc') };
['ci-bed', 'ci-off', 'ci-wake', 'ci-up', 'err-ci', 'ci-sug', 'ci-num', 'err-num', 'set-auto-from', 'set-auto-to', 'err-auto', 'set-clipn-snore', 'set-clips-snore', 'set-clipn-noise', 'set-clips-noise', 'set-clipn-talk', 'set-clips-talk', 'err-snore', 'err-noise', 'err-talk', 'set-rem-morning', 'set-rem-evening', 'err-rem'].forEach(id => { els['#' + id] = Object.assign(el(id), { id, value: '' }); });
const listeners = {};
const store = {};
global.localStorage = {
  getItem: k => {
    if (k === SET_KEY && forceSk) { const v = JSON.parse(store[k] || '{}') || {}; if (!v.lang) return JSON.stringify(Object.assign(v, { lang: 'sk' })); }
    return k in store ? store[k] : null;
  }, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }
};
global.document = {
  documentElement: el('html'), visibilityState: 'visible',
  querySelector: s => els[s] || null, querySelectorAll: () => [],
  addEventListener: (t, f) => { listeners[t] = f; },
  createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} }
};
const winListeners = {};
global.window = { addEventListener(t, f) { winListeners[t] = f; } };
global.matchMedia = () => ({ matches: false, addEventListener() {} });
// Node 21+ má vlastný navigator len na čítanie – nahradíme ho
Object.defineProperty(global, 'navigator', { value: { userAgent: 'node', platform: '', maxTouchPoints: 0 }, writable: true, configurable: true });
global.location = { protocol: 'file:' };
// mikrofón a Web Audio: hlasitosť a podiel nízkych frekvencií nastavuje test
const mic = { amp: 0.001, low: false };
const tracksStopped = [];
navigator.mediaDevices = { getUserMedia: async () => ({ getTracks: () => [{ stop() { tracksStopped.push(1); } }] }) };
global.AudioContext = function () {
  global.lastCtx = this;
  this.sampleRate = 48000;
  this.resume = () => Promise.resolve();
  this.close = () => Promise.resolve();
  this.createMediaStreamSource = () => ({ connect() {} });
  this.state = 'running';
  this.destination = {};
  this.createGain = () => ({ gain: { value: 1 }, connect() {} });
  if (global.workletOn) { this.audioWorklet = { addModule: async () => {} }; }
  this.createAnalyser = () => ({ fftSize: 2048, frequencyBinCount: 1024, smoothingTimeConstant: 0,
    // s mic.f0 hlas (pílovitý priebeh s danou výškou), inak stály signál
    getFloatTimeDomainData(a) { if (mic.f0) for (let i = 0; i < a.length; i++) a[i] = mic.amp * 2 * ((i * mic.f0 / 48000) % 1 - 0.5); else a.fill(mic.amp); },
    // mic.mix: reč (polovica energie pod 500 Hz, polovica vyššie), inak jeden tón nízko (chrápanie) alebo vysoko
    getFloatFrequencyData(a) { a.fill(-120); if (mic.mix) a[9] = -20; a[mic.low ? 9 : 60] = -20; } });
};
global.window.AudioContext = global.AudioContext;
// skutočný Blob z Node
global.Audio = function (url) { this.url = url; this.play = () => Promise.resolve(); this.pause = () => {}; };
let idbBreak = 0;   // koľkokrát má transaction zlyhať (zavreté spojenie)
// IndexedDB a MediaRecorder: ukážky sa ukladajú do mapy, nahrávky si pamätajú dĺžku
const idbStore = new Map();
global.indexedDB = { open() {
  const r = {};
  const db = { transaction() {
    if (idbBreak > 0) { idbBreak--; const e = new Error('closing'); e.name = 'InvalidStateError'; throw e; }
    const t = {};
    const st = { put(v, k) { idbStore.set(k, v); return {}; }, delete(k) { idbStore.delete(k); return {}; }, clear() { idbStore.clear(); return {}; }, get(k) { return { result: idbStore.get(k) }; }, getAllKeys() { return { result: [...idbStore.keys()] }; } };
    t.objectStore = () => st;
    queueMicrotask(() => t.oncomplete && t.oncomplete());
    return t;
  } };
  queueMicrotask(() => { r.result = db; r.onsuccess(); });
  return r;
} };
const recorded = [];
let mediaRecorderOn = false;
const mrOpts = [];
function FakeMR(stream, o) { mrOpts.push(o); this.state = 'inactive'; this.mimeType = 'audio/webm'; }
FakeMR.isTypeSupported = m => m === 'audio/webm;codecs=opus';
FakeMR.prototype.start = function () { this.state = 'recording'; this.from = Date.now(); };
FakeMR.prototype.stop = function () {
  if (this.state === 'inactive') return;
  this.state = 'inactive'; recorded.push(Date.now() - this.from);
  this.ondataavailable && this.ondataavailable({ data: new Blob(['zvuk']) });
  this.onstop && this.onstop();
};
// preklady: jadro a všetky slovníky (v prehliadači ich načítajú <script src="i18n/…">)
const I18N_DIR = path.join(__dirname, '..', 'i18n');
global.self = global;
['core'].concat(['sk', 'en', 'es', 'pt', 'de', 'fr', 'it', 'ru', 'tr', 'ja', 'ko', 'zh'])
  .forEach(f => new Function(fs.readFileSync(path.join(I18N_DIR, f + '.js'), 'utf8')).call(global));
// Scenáre kontrolujú slovenské texty: bez zvoleného jazyka appka dostane slovenčinu.
// Test predvoleného jazyka (angličtina po inštalácii) to vypne cez forceSk = false.
let forceSk = true;
const SET_KEY = 'sleepDetective.settings.v1';
const sound = fs.readFileSync(path.join(__dirname, '..', 'sound.js'), 'utf8');
new Function(sound).call(global);
window.SleepSound = global.SleepSound;

store['sleepDetective.state.v1'] = JSON.stringify({ nights: [{ date: '2026-10-26' }] }); // staré demo
new Function(script)();

const view = () => els['#view'].innerHTML, sheet = () => els['#sheet'].innerHTML, modal = () => els['#modal'];
const data = () => JSON.parse(store['sleepDetective.data.v2'] || 'null');
function type(id, value) { const e = els['#' + id]; e.value = value; listeners.input({ target: e }); }
function click(ds) {
  const btn = { dataset: ds, id: '', setAttribute() {} };
  listeners.click({ target: { closest: () => btn } });
}
let ok = 0;
function t(name, fn) { try { fn(); ok++; console.log('✓', name); } catch (e) { console.error('✗', name, '\n ', e.message); process.exitCode = 1; } }

t('staré demo dáta sú zmazané a appka je prázdna', () => {
  assert.ok(!('sleepDetective.state.v1' in store));
  assert.ok(view().includes('Ako to funguje'));
  assert.ok(!view().includes('Posledná noc'));
  click({ tab: 'case' });
  assert.ok(view().includes('Zatiaľ málo stôp'));
  click({ tab: 'exp' });
  assert.ok(!view().includes('Uzavreté prípady'));
  assert.ok(view().includes('Vyber experiment'));
});

function evening(coffee) {
  hour = 21;
  click({ tab: 'log' }); click({ mode: 'evening' });
  if (coffee) click({ chip: 'coffee' });
  click({ act: 'saveEvening' });
}
// Ranný check-in: kvalita, dĺžka spánku (možnosť bez časov, null = Ďalej s časmi), zaspávanie (možnosť alebo presne
// v minútach), prebudenia, bdenie v noci (len ak boli prebudenia), skoré prebudenie a energia.
function answers(q, dur, lat, wakes, en, o) {
  o = o || {};
  click({ ans: String(q) });
  if (dur === null) click({ act: 'ciNext' }); else click({ ans: String(dur) });
  if ([5, 10, 15, 20, 30, 45, 60, 90].includes(lat)) click({ ans: String(lat) }); else { type('ci-num', String(lat)); click({ act: 'ciNext' }); }
  click({ ans: String(wakes) });
  if (wakes) click({ ans: String(o.waso || 10) });
  click({ ans: String(o.early || 0) });
  click({ ans: String(en) });
}
function morning(lat) {
  hour = 8;
  click({ act: 'checkin' });
  answers(4, 7.5, lat, 0, 4);
  assert.ok(sheet().includes('stopa je v spise'), 'check-in sa nedokončil');
  click({ act: 'close' });
}

t('prvý check-in bez večerného záznamu sa pýta na včerajšok', () => {
  hour = 8;
  click({ act: 'checkin' });
  answers(3, 6.5, 22, 1, 3);
  assert.ok(sheet().includes('Čo platilo včera?'));
  click({ act: 'ciFactorsDone' });
  assert.ok(sheet().includes('stopa je v spise'));
  click({ act: 'close' });
  assert.strictEqual(data().nights.length, 1);
  assert.ok(data().evenings['2026-11-15']);
  click({ tab: 'today' });
  assert.ok(view().includes('Posledná noc'));
  assert.ok(view().includes('1 / 7'));
});

t('druhý check-in v ten istý deň nie je možný', () => {
  click({ act: 'checkin' });
  assert.ok(!sheet().includes('Otázka 1'));
});

t('po 10 nociach je káva hlavný podozrivý', () => {
  for (let d = 0; d < 10; d++) {
    offsetDays = d; evening(d % 2 === 0);
    offsetDays = d + 1; morning(d % 2 === 0 ? 45 : 10);
  }
  click({ tab: 'case' });
  const v = view();
  assert.ok(!v.includes('Zatiaľ málo stôp'), 'spis by mal byť odomknutý');
  const i = v.indexOf('Káva po 14:00');
  assert.ok(i > 0 && v.slice(i, i + 200).includes('Hlavný podozrivý'), 'káva nie je hlavný podozrivý');
  click({ tab: 'today' });
  assert.ok(view().includes('Zo spisu'));
});

t('experiment s kávou dá verdikt po 7 nociach', () => {
  click({ act: 'startExp', k: 'coffee' });
  assert.strictEqual(data().exp.k, 'coffee');
  assert.strictEqual(data().exp.length, 7);
  for (let d = 0; d < 7; d++) {
    evening(false);
    offsetDays++; morning(10);
  }
  assert.strictEqual(data().exp, null);
  assert.ok(data().verdicts.coffee && data().verdicts.coffee.confirmed, 'verdikt nie je potvrdený');
  click({ tab: 'exp' });
  assert.ok(view().includes('Uzavreté prípady') && view().includes('Vina potvrdená'));
});

t('nastavenia: vzhľad, oslovenie, dĺžka experimentu', () => {
  click({ act: 'settings' });
  assert.ok(sheet().includes('Vzhľad') && sheet().includes('Vymazať všetky dáta'));
  click({ themeSet: 'light' });
  assert.strictEqual(document.documentElement.attrs['data-theme'], 'light');
  click({ explen: '14' });
  listeners.input({ target: { id: 'set-name', value: '  Jana ' } });
  const s = JSON.parse(store['sleepDetective.settings.v1']);
  assert.strictEqual(s.theme, 'light'); assert.strictEqual(s.expLength, 14); assert.strictEqual(s.name, 'Jana');
  click({ act: 'close' });
  click({ tab: 'today' });
  assert.ok(view().includes(', Jana'));
});

t('reset: Zrušiť nič nezmaže, potvrdenie zmaže dáta a nechá nastavenia', () => {
  const before = data().nights.length;
  click({ act: 'settings' });
  click({ act: 'askReset' });
  assert.strictEqual(modal().hidden, false);
  assert.ok(modal().innerHTML.includes('Vymazať všetky dáta?') && modal().innerHTML.includes('nie je možné vrátiť'));
  click({ act: 'modalCancel' });
  assert.strictEqual(modal().hidden, true);
  assert.strictEqual(data().nights.length, before);
  click({ act: 'askReset' });
  click({ act: 'modalOk' });
  assert.ok(!('sleepDetective.data.v2' in store), 'dáta zostali v úložisku');
  assert.strictEqual(els['#sheet'].hidden, true);
  assert.ok(view().includes('Ako to funguje'));
  assert.strictEqual(JSON.parse(store['sleepDetective.settings.v1']).theme, 'light');
});

t('ukončenie experimentu vyžaduje potvrdenie', () => {
  click({ act: 'startExp', k: 'phone' });
  click({ act: 'cancelExp' });
  assert.ok(data().exp, 'experiment zmizol pred potvrdením');
  click({ act: 'modalOk' });
  assert.strictEqual(data().exp, null);
});

t('meno sa vypisuje bezpečne', () => {
  listeners.input({ target: { id: 'set-name', value: '<img src=x>' } });
  click({ tab: 'today' });
  assert.ok(!view().includes('<img') && view().includes('&lt;img'));
});

const flush = () => new Promise(r => setImmediate(r));
async function asyncTests() {
  async function at(name, fn) { try { await fn(); ok++; console.log('✓', name); } catch (e) { console.error('✗', name, e.message); process.exitCode = 1; } }
  // 100 ms časovač každé volanie, minútový (priebežné ukladanie) každých 600 volaní
  let ticks = 0;
  const tickAll = () => { ticks++; intervals.forEach(v => { if (v.ms === 100 || (v.ms === 60000 && ticks % 600 === 0)) v.fn(); }); };

  await at('nočný záznam: chrápanie sa rozpozná a súhrn sa uloží k rannému dátumu', async () => {
    fakeNow = new RealDate(2026, 11, 1, 23, 0, 0).getTime();   // 1. 12. 23:00
    click({ act: 'startNight' });
    // pred prvým nahrávaním upozornenie na ďalších ľudí v izbe; bez potvrdenia sa nenahráva
    assert.ok(modal().innerHTML.includes('súhlasom'), 'chýba upozornenie pred prvým nahrávaním');
    assert.strictEqual(els['#night'].hidden, true, 'nahrávanie začalo pred potvrdením');
    click({ act: 'modalOk' });
    await flush(); await flush();
    assert.strictEqual(els['#night'].hidden, false, 'nočná obrazovka sa neotvorila');
    assert.ok(els['#n-tip'].textContent.includes('zamknúť'), 'chýba upozornenie bez zámku obrazovky');
    // 20 min: 5 min ticho, 5 min chrápanie (1,2 s každé 4 s), 10 min ticho, jedno buchnutie
    for (let i = 0; i < 12000; i++) {
      fakeNow += 100;
      const sec = i / 10;
      const snoring = sec >= 300 && sec < 600 && (sec % 4) < 1.2;
      const slam = sec >= 900 && sec < 900.4;
      mic.amp = slam ? 0.2 : snoring ? 0.02 : 0.001;
      mic.low = snoring;
      tickAll();
    }
    click({ act: 'askStopNight' });
    assert.strictEqual(modal().hidden, false);
    click({ act: 'modalOk' });
    await flush(); await flush();
    const s = data().sounds['2026-12-02'];
    assert.ok(s, 'súhrn noci chýba pod dátumom rána');
    assert.ok(s.snoreMin >= 4 && s.snoreMin <= 6, 'chrápanie ' + s.snoreMin + ' min');
    assert.strictEqual(s.noise, 1);
    assert.strictEqual(s.partial, false);
    assert.ok(tracksStopped.length > 0, 'mikrofón sa nevypol');
    assert.strictEqual(els['#night'].hidden, true);
    assert.ok(sheet().includes('Zvuková stopa') && sheet().includes('chrápanie'));
    click({ act: 'close' });
  });

  await at('krátky záznam (pod minútu) sa neuloží', async () => {
    const before = Object.keys(data().sounds).length;
    click({ act: 'startNight' }); await flush(); await flush();
    for (let i = 0; i < 300; i++) { fakeNow += 100; tickAll(); }
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await flush(); await flush();
    assert.strictEqual(Object.keys(data().sounds).length, before);
  });

  await at('ranný check-in ukáže zvuk noci a Záznam zoznam nocí', async () => {
    fakeNow = new RealDate(2026, 11, 2, 7, 30, 0).getTime();
    click({ act: 'checkin' });
    answers(4, 7.5, 10, 0, 4);
    if (sheet().includes('Čo platilo včera?')) click({ act: 'ciFactorsDone' });
    assert.ok(sheet().includes('Zvuk v noci'), 'check-in neukazuje zvuk');
    click({ act: 'close' });
    click({ tab: 'log' });
    // jeden spoločný prehľad: noc s check-inom aj zvukom je jeden riadok so zvukom, otvorí detail noci
    const v = view();
    assert.ok(!v.includes('>Zvuk v noci<'), 'samostatná karta Zvuk v noci ešte existuje');
    const r = v.indexOf('data-act="nightDetail" data-date="2026-12-02"');
    assert.ok(r > 0 && v.slice(r, v.indexOf('</button>', r)).includes('hist-sound'), 'riadok noci nemá zvuk');
  });

  await at('vymazanie jednej noci vyžaduje potvrdenie', async () => {
    click({ act: 'soundReport', key: '2026-12-02' });
    // tlačidlo je hneď pod súhrnom noci, nie na konci okna (tam ho na Androide prekrývajú systémové tlačidlá)
    const del = sheet().indexOf('data-act="askDelSound"'), clipsAt = sheet().indexOf('class="eyebrow">Ukážky');
    assert.ok(del > 0 && clipsAt > 0 && del < clipsAt, 'vymazanie nie je pri súhrne noci (pred ukážkami)');
    click({ act: 'askDelSound', key: '2026-12-02' });
    assert.ok(data().sounds['2026-12-02'], 'zmazané pred potvrdením');
    click({ act: 'modalOk' });
    assert.ok(!data().sounds['2026-12-02']);
  });

  await at('reset počas nahrávania zastaví mikrofón a nič neuloží', async () => {
    tracksStopped.length = 0;
    click({ act: 'startNight' }); await flush(); await flush();
    for (let i = 0; i < 1000; i++) { fakeNow += 100; tickAll(); }
    click({ act: 'askReset' }); click({ act: 'modalOk' });
    assert.ok(tracksStopped.length > 0);
    assert.strictEqual(els['#night'].hidden, true);
    assert.strictEqual([...intervals.values()].filter(v => v.ms !== 10000).length, 0, 'zostali bežať časovače');
    assert.ok(!('sleepDetective.data.v2' in store));
  });

  await at('nastavenia citlivosti a ukážok', async () => {
    click({ act: 'settings' });
    assert.ok(sheet().includes('Nočný záznam zvuku'));
    assert.ok(sheet().includes('Ukážky chrápania') && sheet().includes('Ukážky hluku') && sheet().includes('Ukážky rozprávania zo spánku'));
    assert.ok(sheet().includes('id="set-clipn-snore"') && sheet().includes('inputmode="numeric"'));
    click({ sens: 'high' }); type('set-clipn-snore', '2'); type('set-clips-snore', '5'); type('set-clipn-noise', '0'); type('set-clipn-talk', '0');
    // neplatné hodnoty sa neuložia a ukáže sa chyba
    type('set-clips-noise', 'abc');
    assert.strictEqual(els['#err-noise'].hidden, false); assert.ok(els['#err-noise'].textContent.includes('Dĺžka'));
    type('set-clipn-snore', '-1'); type('set-clipn-snore', '2.5'); type('set-clips-snore', '0');
    assert.strictEqual(els['#err-snore'].hidden, false);
    type('set-clipn-snore', ' 2 '); type('set-clips-snore', '5'); type('set-clips-noise', '10');
    assert.strictEqual(els['#err-snore'].hidden, true); assert.strictEqual(els['#err-noise'].hidden, true);
    const st = JSON.parse(store['sleepDetective.settings.v1']);
    assert.strictEqual(st.soundSensitivity, 'high');
    assert.deepStrictEqual([st.clipSnoreN, st.clipSnoreSec, st.clipNoiseN, st.clipNoiseSec], [2, 5, 0, 10]);
    click({ sens: 'medium' });
    click({ act: 'close' });
  });

  // 20 min: chrápanie od 5. do 10. minúty, buchnutie v 15. minúte
  async function clipNight(day) {
    fakeNow = new RealDate(2026, 11, day, 23, 0, 0).getTime();
    recorded.length = 0;
    click({ act: 'startNight' }); await flush(); await flush();
    for (let i = 0; i < 12000; i++) {
      fakeNow += 100;
      const sec = i / 10;
      const snoring = sec >= 300 && sec < 600 && (sec % 4) < 1.2;
      const slam = sec >= 900 && sec < 900.4;
      mic.amp = slam ? 0.2 : snoring ? 0.02 : 0.001; mic.low = snoring;
      tickAll();
      if (i % 50 === 0) await flush();
    }
    click({ act: 'askStopNight' }); click({ act: 'modalOk' });
    for (let i = 0; i < 5; i++) await flush();
    click({ act: 'close' });
    return data().sounds[Object.keys(data().sounds).sort().pop()];
  }

  await at('ukážky: len chrápanie, najviac 2 po 5 s', async () => {
    global.MediaRecorder = window.MediaRecorder = FakeMR;
    const s = await clipNight(5);
    assert.ok(recorded.length >= 2, 'nahrávok ' + recorded.length);
    assert.ok(recorded.every(ms => ms <= 5100), 'dĺžky ' + recorded.join(','));
    assert.strictEqual(s.clips.length, 2);
    assert.ok(s.clips.every(c => c.kind === 'snore'));
    assert.strictEqual(mrOpts[0].audioBitsPerSecond, 32000, 'predvolená kvalita 32 kbit/s');
    assert.deepStrictEqual([...idbStore.keys()].sort(), s.clips.map(c => c.id).sort());
  });

  await at('ukážka sa prehrá aj po zavretí spojenia s databázou', async () => {
    const key = Object.keys(data().sounds).sort().pop();
    const id = data().sounds[key].clips[0].id;
    assert.ok(!(idbStore.get(id) instanceof Blob) && idbStore.get(id).buf, 'ukážka nie je uložená ako ArrayBuffer');
    click({ act: 'soundReport', key }); await flush(); await flush();
    idbBreak = 1;
    const btn = { dataset: { act: 'playClip', id }, id: '', textContent: '▶', setAttribute() {} };
    listeners.click({ target: { closest: () => btn } });
    for (let i = 0; i < 5; i++) await flush();
    assert.strictEqual(btn.textContent, '■', 'neprehráva sa: ' + els['#toast'].textContent);
    listeners.click({ target: { closest: () => btn } });   // zastaví
    // chýbajúca ukážka hlási presnú príčinu
    idbStore.delete(id);
    listeners.click({ target: { closest: () => btn } });
    for (let i = 0; i < 5; i++) await flush();
    assert.strictEqual(els['#toast'].textContent, 'Ukážka v úložisku chýba.');
    click({ act: 'close' });
  });

  await at('ukážky: len hluk, 30 s', async () => {
    click({ act: 'settings' }); type('set-clipn-snore', '0'); type('set-clipn-noise', '4'); type('set-clips-noise', '30');
    assert.ok(sheet().includes('<option value="32" selected>'), 'v zozname nie je vybraná 32 kbit/s');
    click({ act: 'close' });
    listeners.input({ target: { id: 'set-kbps', value: '0' } });
    assert.strictEqual(JSON.parse(store['sleepDetective.settings.v1']).clipKbps, 0);
    mrOpts.length = 0;
    idbStore.clear();
    const s = await clipNight(8);
    assert.ok(!('audioBitsPerSecond' in mrOpts[0]), 'pri predvolenej kvalite sa nemá posielať bitrate');
    assert.strictEqual(s.clips.length, 1, 'ukážky ' + JSON.stringify(s.clips));
    assert.strictEqual(s.clips[0].kind, 'noise');
    assert.strictEqual(idbStore.size, 1);
    assert.ok(Math.max(...recorded) >= 29900 && Math.max(...recorded) <= 30100, 'dĺžky ' + recorded.join(','));
  });

  await at('zmena dát v druhej kópii appky sa načíta', async () => {
    click({ tab: 'today' });
    const d = data(); d.sounds = {}; d.nights = [];
    store['sleepDetective.data.v2'] = JSON.stringify(d);
    winListeners.storage({ key: 'sleepDetective.data.v2' });
    click({ act: 'settings' });
    assert.ok(sheet().includes('0 ranných záznamov') && sheet().includes('0 nocí so zvukom'), 'staré dáta zostali v pamäti');
    click({ act: 'close' });
    // druhá kópia všetko vymazala
    delete store['sleepDetective.data.v2'];
    winListeners.storage({ key: null });
    click({ act: 'settings' });
    assert.ok(sheet().includes('0 ranných záznamov'));
    click({ act: 'close' });
  });

  const check = (id, on) => listeners.change({ target: { id, checked: on } });

  await at('bez zaškrtnutia „Ukladať zvukové nahrávky“ sa nič nenahráva', async () => {
    click({ act: 'settings' });
    assert.ok(sheet().includes('id="set-audio" type="checkbox" checked'));
    check('set-audio', false);
    assert.ok(!sheet().includes('set-full') && !sheet().includes('set-clipn-snore'), 'pri vypnutom nahrávaní sa ukazujú ďalšie voľby');
    click({ act: 'close' });
    idbStore.clear();
    const s = await clipNight(10);
    assert.strictEqual(recorded.length, 0, 'nahrávalo sa: ' + recorded.length);
    assert.strictEqual(s.clips.length + s.segs.length, 0);
    assert.ok(s.snoreMin >= 4, 'chrápanie sa má stále rozpoznať');
    assert.strictEqual(idbStore.size, 0);
  });

  await at('„Nahrávať celú noc“ uloží časti po 10 minútach a dajú sa stiahnuť', async () => {
    click({ act: 'settings' });
    check('set-audio', true);
    assert.ok(sheet().includes('id="set-full" type="checkbox">'), 'celá noc má byť predvolene vypnutá');
    check('set-full', true);
    type('set-clipn-snore', '2'); type('set-clipn-noise', '2'); type('set-clipn-talk', '0');
    click({ act: 'close' });
    const st = JSON.parse(store['sleepDetective.settings.v1']);
    assert.strictEqual(st.soundAudio, true); assert.strictEqual(st.soundFull, true);
    idbStore.clear();
    const s = await clipNight(12);   // 20 min
    assert.strictEqual(s.segs.length, 2, 'časti ' + JSON.stringify(s.segs));
    assert.ok(s.segs.every(g => idbStore.has(g.id)), 'časti chýbajú v úložisku');
    assert.ok(Math.abs(s.segs[0].end - s.segs[0].t - 600000) <= 200, 'prvá časť nemá 10 min');
    assert.ok(s.clips.length >= 1 && s.clips.every(c => idbStore.has(c.id)), 'ukážky popri celej noci chýbajú');
    const key = Object.keys(data().sounds).sort().pop();
    click({ act: 'soundReport', key });
    assert.ok(sheet().includes('Celá noc') && sheet().includes('data-act="dlFile"'));
    assert.ok(/23:0\d–23:1\d · <span class="t-lamp">chrápanie [45] min/.test(sheet()), 'chrápanie v prvej časti nie je označené');
    let downloaded = null;
    const origCreate = document.createElement;
    document.createElement = () => ({ click() { downloaded = this.download; }, remove() {} });
    const id = s.segs[0].id;
    listeners.click({ target: { closest: () => ({ dataset: { act: 'dlFile', id, name: 'spitalik-sleep-' + key + '-2300' }, id: '' }) } });
    for (let i = 0; i < 5; i++) await flush();
    document.createElement = origCreate;
    assert.strictEqual(downloaded, 'spitalik-sleep-' + key + '-2300.webm');
    // vymazanie noci zmaže aj časti
    click({ act: 'askDelSound', key }); click({ act: 'modalOk' });
    for (let i = 0; i < 5; i++) await flush();
    assert.strictEqual(idbStore.size, 0, 'po vymazaní noci zostali súbory: ' + [...idbStore.keys()]);
  });

  await at('uchovávanie nahrávok celej noci: 1–14 dní, staršie časti sa zmažú', async () => {
    const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const daysAgo = n => { const d = new RealDate(Date.now()); d.setDate(d.getDate() - n); return iso(d); };
    click({ act: 'settings' });
    assert.ok(sheet().includes('id="set-keep"') && sheet().includes('value="14"'), 'chýba pole s predvolenými 14 dňami');
    els['#err-keep'] = Object.assign(el('err-keep'), { id: 'err-keep' });
    const keep = Object.assign(el('set-keep'), { id: 'set-keep', value: '' });
    const typeKeep = v => { keep.value = v; listeners.input({ target: keep }); };
    ['0', '15', 'abc', '2.5', ''].forEach(v => {
      typeKeep(v);
      assert.strictEqual(els['#err-keep'].hidden, false, 'hodnota ' + JSON.stringify(v) + ' prešla');
    });
    assert.strictEqual(JSON.parse(store['sleepDetective.settings.v1']).fullKeepDays, 14);
    typeKeep(' 3 ');
    assert.strictEqual(els['#err-keep'].hidden, true);
    assert.strictEqual(JSON.parse(store['sleepDetective.settings.v1']).fullKeepDays, 3);
    // noci staré 2 a 5 dní s časťami celej noci a ukážkami
    const d = data();
    const night = (k, n) => ({ start: 0, end: 1, snoreMin: 0, episodes: 0, noise: 0, loudest: null, gapMin: 0, timeline: [], rec: n,
      clips: [{ id: 'clip-' + n, t: n, kind: 'noise', peak: 20 }], segs: [{ id: 'full-' + n, t: n, end: n + 1 }] });
    d.sounds[daysAgo(2)] = night(daysAgo(2), 2); d.sounds[daysAgo(5)] = night(daysAgo(5), 5);
    ['clip-2', 'full-2', 'clip-5', 'full-5'].forEach(k => idbStore.set(k, { type: 'audio/webm', buf: new ArrayBuffer(1) }));
    store['sleepDetective.data.v2'] = JSON.stringify(d);
    winListeners.storage({ key: 'sleepDetective.data.v2' });
    click({ act: 'close' });   // zatvorenie nastavení uplatní nové uchovávanie
    for (let i = 0; i < 5; i++) await flush();
    assert.ok(!idbStore.has('full-5'), 'časť celej noci spred 5 dní nebola zmazaná');
    assert.ok(idbStore.has('full-2'), 'časť spred 2 dní sa nemala zmazať');
    assert.ok(idbStore.has('clip-5'), 'ukážka spred 5 dní sa nemala zmazať');
    assert.strictEqual(data().sounds[daysAgo(5)].segs.length, 0);
    assert.strictEqual(data().sounds[daysAgo(5)].clips.length, 1);
  });

  const runIv = ms => [...intervals.values()].filter(v => v.ms === ms).forEach(v => v.fn());
  const at2 = (d, h, m) => new RealDate(2026, 11, d, h, m, 0).getTime();
  const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };

  await at('automatické spustenie: nastavenie času Od–Do s kontrolou', async () => {
    click({ act: 'settings' });
    assert.ok(!sheet().includes('set-auto-from'), 'polia času sa ukazujú aj pri vypnutej automatike');
    check('set-auto', true);
    assert.ok(sheet().includes('id="set-auto-from"') && sheet().includes('value="22:30"') && sheet().includes('value="07:00"'));
    for (const [f, t, msg] of [['25:00', '07:00', 'HH:MM'], ['abc', '07:00', 'HH:MM'], ['22:30', '7:60', 'HH:MM'], ['07:00', '07:00', 'rovnaký']]) {
      type('set-auto-from', f); type('set-auto-to', t);
      assert.strictEqual(els['#err-auto'].hidden, false, f + '–' + t + ' prešlo');
      assert.ok(els['#err-auto'].textContent.includes(msg), els['#err-auto'].textContent);
    }
    type('set-auto-from', '22.30'); type('set-auto-to', '6:45');
    assert.strictEqual(els['#err-auto'].hidden, true);
    let st = JSON.parse(store['sleepDetective.settings.v1']);
    assert.deepStrictEqual([st.autoOn, st.autoFrom, st.autoTo], [true, '22:30', '06:45']);
    type('set-auto-to', '07:00');
    click({ act: 'close' });
  });

  await at('automatické spustenie o 22:30 a ukončenie o 07:00', async () => {
    store['sleepDetective.auto.v1'] = '';
    fakeNow = at2(14, 22, 29); runIv(10000); await settle();
    assert.strictEqual(els['#night'].hidden, true, 'spustilo sa pred 22:30');
    fakeNow = at2(14, 22, 31); runIv(10000); await settle();
    assert.strictEqual(els['#night'].hidden, false, 'o 22:31 sa nespustilo');
    assert.ok(els['#night'].innerHTML.includes('Ukončiť záznam'));
    for (let i = 0; i < 700; i++) { fakeNow += 100; tickAll(); }
    assert.strictEqual(data().sounds['2026-12-15'].partial, true, 'priebežné ukladanie z tick nefunguje');
    fakeNow = at2(15, 7, 0); tickAll(); runIv(10000); await settle();
    assert.strictEqual(els['#night'].hidden, true, 'o 07:00 sa záznam neukončil');
    const s = data().sounds['2026-12-15'];
    assert.strictEqual(s.partial, false);
    assert.ok(sheet().includes('Zvuková stopa'), 'po ukončení sa neukázal súhrn');
    click({ act: 'close' });
    fakeNow = at2(15, 7, 5); runIv(10000); await settle();
    assert.strictEqual(els['#night'].hidden, true, 'po 07:00 sa znova spustilo');
  });

  await at('po ručnom ukončení sa v tú istú noc znova nespustí; v poslednej hodine nespúšťa', async () => {
    fakeNow = at2(16, 23, 0); runIv(10000); await settle();
    assert.strictEqual(els['#night'].hidden, false, 'o 23:00 sa nespustilo (appka otvorená neskôr)');
    for (let i = 0; i < 700; i++) { fakeNow += 100; tickAll(); }
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle(); click({ act: 'close' });
    fakeNow = at2(16, 23, 30); runIv(10000); await settle();
    assert.strictEqual(els['#night'].hidden, true, 'po ručnom ukončení sa znova spustilo');
    fakeNow = at2(18, 6, 30); runIv(10000); await settle();
    assert.strictEqual(els['#night'].hidden, true, 'spustilo sa v poslednej hodine okna');
  });

  await at('pohotovosť: tmavá obrazovka do 22:30, potom sa spustí záznam', async () => {
    fakeNow = at2(19, 21, 0);
    click({ tab: 'today' });
    assert.ok(view().includes('data-act="standby"'), 'na Dnes chýba pohotovosť');
    click({ act: 'standby' });
    assert.strictEqual(els['#night'].hidden, false);
    assert.ok(els['#night'].innerHTML.includes('Pohotovosť') && els['#n-sub'].textContent.includes('22:30'));
    fakeNow = at2(19, 22, 30); runIv(10000); await settle();
    assert.ok(els['#night'].innerHTML.includes('Ukončiť záznam'), 'z pohotovosti sa záznam nespustil');
    for (let i = 0; i < 700; i++) { fakeNow += 100; tickAll(); }
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle(); click({ act: 'close' });
    click({ act: 'settings' }); check('set-auto', false); click({ act: 'close' });
  });

  await at('so zvukovým vláknom (AudioWorklet) beží záznam bez časovača', async () => {
    global.workletOn = true;
    let node = null;
    global.AudioWorkletNode = window.AudioWorkletNode = function () { node = this; this.port = {}; this.connect = () => {}; this.disconnect = () => {}; };
    global.URL.createObjectURL = global.URL.createObjectURL || (() => 'blob:x');
    fakeNow = at2(20, 23, 0);
    click({ act: 'startNight' }); await settle();
    assert.ok(node && typeof node.port.onmessage === 'function', 'AudioWorklet sa nepoužil');
    assert.strictEqual([...intervals.values()].filter(v => v.ms === 100).length, 0, 'beží aj 100 ms časovač');
    for (let i = 0; i < 3000; i++) {
      fakeNow += 100;
      const sec = i / 10, snoring = sec >= 30 && sec < 270 && (sec % 4) < 1.2;
      mic.amp = snoring ? 0.02 : 0.001; mic.low = snoring;
      node.port.onmessage({ data: 0 });
    }
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle();
    const s = data().sounds['2026-12-21'];
    assert.ok(s && s.snoreMin >= 3, 'chrápanie cez AudioWorklet ' + (s && s.snoreMin));
    assert.strictEqual(node.port.onmessage, null, 'po ukončení zostal AudioWorklet pripojený');
    click({ act: 'close' });
    global.workletOn = false; delete global.AudioWorkletNode; delete window.AudioWorkletNode;
  });

  await at('zvuk priamo z mikrofónu (MediaStreamTrackProcessor): bez Web Audio, chrápanie sa rozpozná', async () => {
    // Xiaomi zastaví tichý zvukový výstup pri zhasnutej obrazovke – priame čítanie od výstupu nezávisí
    let pending = null, cancelled = 0, ctxs = 0;
    const OldAC = global.AudioContext;
    global.AudioContext = window.AudioContext = function () { ctxs++; OldAC.call(this); };
    const realGum = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = async () => { const tr = { stop() { tracksStopped.push(1); } }; return { getTracks: () => [tr], getAudioTracks: () => [tr] }; };
    global.MediaStreamTrackProcessor = window.MediaStreamTrackProcessor = function () {
      this.readable = { getReader: () => ({ read: () => new Promise(res => { pending = res; }), cancel: async () => { cancelled++; if (pending) pending({ done: true }); } }) };
    };
    let ph = 0;
    const frame = () => ({ numberOfFrames: 4800, sampleRate: 48000, close() {},
      copyTo(buf) { const hz = mic.low ? 150 : 2500; for (let i = 0; i < 4800; i++) buf[i] = mic.amp * 1.41 * Math.sin(2 * Math.PI * hz * (ph++) / 48000); } });
    fakeNow = at2(21, 23, 0);
    click({ act: 'startNight' }); await settle();
    assert.strictEqual(typeof pending, 'function', 'mikrofón sa nečíta priamo');
    for (let i = 0; i < 3000; i++) {
      fakeNow += 100;
      const sec = i / 10, snoring = sec >= 30 && sec < 270 && (sec % 4) < 1.2;
      mic.amp = snoring ? 0.02 : 0.001; mic.low = snoring;
      const p = pending; pending = null; p({ value: frame(), done: false });
      await Promise.resolve(); await Promise.resolve();
    }
    assert.strictEqual(ctxs, 0, 'pri priamom čítaní sa nemá vytvárať AudioContext (zvukový výstup)');
    assert.ok(els['#n-snore'].textContent !== '' && els['#n-tip'].textContent.length > 0);
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle();
    const s = data().sounds['2026-12-21'];
    assert.ok(s && s.snoreMin >= 3, 'chrápanie pri priamom čítaní ' + (s && s.snoreMin));
    assert.strictEqual(cancelled, 1, 'čítanie mikrofónu sa po ukončení nezastavilo');
    click({ act: 'close' });
    // prehliadač priame čítanie nezvládne (chyba pri prvej snímke) → Web Audio
    click({ act: 'startNight' }); await settle();
    const p = pending; pending = null;
    p({ value: { numberOfFrames: 10, sampleRate: 48000, close() {}, copyTo() { throw new Error('nejde'); } }, done: false }); await settle();
    assert.strictEqual(ctxs, 1, 'po zlyhaní priameho čítania sa nepoužil Web Audio');
    for (let i = 0; i < 700; i++) { fakeNow += 100; tickAll(); }
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle(); click({ act: 'close' });
    delete global.MediaStreamTrackProcessor; delete window.MediaStreamTrackProcessor;
    global.AudioContext = window.AudioContext = OldAC;
    navigator.mediaDevices.getUserMedia = realGum;
  });

  await at('systém pozastaví zvuk (zhasnutá obrazovka, hovor) – záznam ho sám znova spustí', async () => {
    fakeNow = at2(22, 23, 0);
    click({ act: 'startNight' }); await settle();
    const ctx = global.lastCtx;
    let resumed = 0;
    ctx.resume = () => { resumed++; ctx.state = 'running'; return Promise.resolve(); };
    assert.strictEqual(typeof ctx.onstatechange, 'function', 'záznam nesleduje stav zvuku');
    ctx.state = 'suspended'; ctx.onstatechange();
    assert.strictEqual(resumed, 1, 'pozastavený zvuk sa znova nespustil');
    ctx.state = 'interrupted'; ctx.onstatechange();
    assert.strictEqual(resumed, 2, 'prerušený zvuk (iOS) sa znova nespustil');
    ctx.state = 'running'; ctx.onstatechange();
    assert.strictEqual(resumed, 2, 'bežiaci zvuk sa spúšťal zbytočne');
    for (let i = 0; i < 50; i++) { fakeNow += 100; tickAll(); }
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle(); click({ act: 'close' });
    ctx.state = 'suspended'; ctx.onstatechange();
    assert.strictEqual(resumed, 2, 'po ukončení záznamu sa zvuk znova spustil');
  });

  await at('obnovenie zo zálohy: zlý súbor nič nezmení, dobrý nahradí dáta a nastavenia', async () => {
    let picked = 0;
    els['#import-file'] = Object.assign(el('import-file'), { id: 'import-file', value: 'x', click() { picked++; } });
    click({ act: 'settings' });
    assert.ok(sheet().includes('data-act="import"') && sheet().includes('id="import-file"'), 'chýba tlačidlo obnovenia');
    click({ act: 'import' });
    assert.strictEqual(picked, 1, 'neotvoril sa výber súboru');
    const before = store['sleepDetective.data.v2'];
    const pick = async txt => { listeners.change({ target: { id: 'import-file', files: [{ text: async () => txt }] } }); for (let i = 0; i < 6; i++) await flush(); };
    for (const bad of ['nie je json', JSON.stringify({ app: 'iná appka', data: { nights: [] } }), JSON.stringify({ app: 'sleep-detective', data: {} })]) {
      await pick(bad);
      assert.ok(modal().innerHTML.includes('nepodarilo načítať'), 'zlý súbor bez hlásenia: ' + bad);
      click({ act: 'modalOk' });
      assert.strictEqual(store['sleepDetective.data.v2'], before, 'zlý súbor zmenil dáta');
    }
    // v zariadení: nahrávka známa zo zálohy, osirelá stará a osirelá čerstvá
    const now = Date.now(), old = now - 3 * 3600000;
    const dd = new RealDate(now); dd.setDate(dd.getDate() - 1);
    const K = dd.getFullYear() + '-' + String(dd.getMonth() + 1).padStart(2, '0') + '-' + String(dd.getDate()).padStart(2, '0');
    idbStore.clear();
    ['clip-' + old, 'clip-' + (old + 1), 'clip-' + now].forEach(k => idbStore.set(k, { type: 'audio/webm', buf: new ArrayBuffer(1) }));
    const night = { start: old, end: old + 1, snoreMin: 5, episodes: 1, noise: 0, loudest: null, gapMin: 0, timeline: [], rec: old, partial: true,
      clips: [{ id: 'clip-' + old, t: old, kind: 'snore', peak: 20 }, { id: 'clip-999', t: 999, kind: 'noise', peak: 9 }], segs: [] };
    const backup = { app: 'sleep-detective', exported: '2026-12-01T08:00:00Z', data: { nights: [{ date: '2026-11-30', quality: 4 }], evenings: {}, exp: null, verdicts: {}, closed: [], sounds: { [K]: night } },
      settings: { theme: 'light', clipSnoreN: 2, soundClips: false, installDismissed: false } };
    await pick(JSON.stringify(backup));
    assert.ok(modal().innerHTML.includes('Obnoviť zo zálohy?') && modal().innerHTML.includes('1 ranný záznam'), 'chýba potvrdenie');
    assert.strictEqual(store['sleepDetective.data.v2'], before, 'dáta sa zmenili pred potvrdením');
    click({ act: 'modalOk' });
    for (let i = 0; i < 8; i++) await flush();
    const d = data(), st = JSON.parse(store['sleepDetective.settings.v1']);
    assert.deepStrictEqual(d.nights.map(n => n.date), ['2026-11-30']);
    assert.deepStrictEqual(d.sounds[K].clips.map(c => c.id), ['clip-' + old], 'odkaz na chýbajúcu nahrávku ostal');
    assert.strictEqual(d.sounds[K].interrupted, true, 'rozpracovaná noc nie je označená ako prerušená');
    assert.strictEqual(st.theme, 'light'); assert.strictEqual(st.clipSnoreN, 2); assert.ok(!('soundClips' in st));
    assert.ok(idbStore.has('clip-' + old), 'zmazala sa nahrávka, ktorú záloha pozná');
    assert.ok(!idbStore.has('clip-' + (old + 1)), 'osirelá nahrávka ostala v zariadení');
    assert.ok(idbStore.has('clip-' + now), 'čerstvá nahrávka (iná karta) sa nemala zmazať');
  });

  await at('bezpečnosť: podvrhnutá záloha nevloží do stránky HTML ani kód', async () => {
    els['#import-file'] = Object.assign(el('import-file'), { id: 'import-file', value: 'x', click() {} });
    const pick = async txt => { listeners.change({ target: { id: 'import-file', files: [{ text: async () => txt }] } }); for (let i = 0; i < 6; i++) await flush(); };
    const X = '<img src=x onerror="alert(1)">';
    const evil = { app: 'sleep-detective', exported: X, data: {
      nights: [{ date: '2026-11-14', quality: X, duration: 7, latency: X, wakes: 0, energy: 3 }, { date: X, quality: 3 }],
      evenings: { '2026-11-13': { f: { coffee: true, [X]: true }, temp: X, saved: true }, [X]: { f: {}, saved: true } },
      exp: { k: 'constructor', start: '2026-11-10', length: 7 },
      verdicts: { alcohol: { confirmed: true, text: X, advice: X }, [X]: { confirmed: true } },
      closed: [{ k: '__proto__', icon: X, name: X, when: X, tone: '"><script>alert(1)</script>', lab: 'constructor', label: X, text: X },
        { k: 'coffee', icon: X, from: X, to: X, tone: 't-bad', lab: 'guilty', r: { c: 'fewKept', kept: X, total: X } }],
      sounds: { [X]: { clips: [] }, '2026-11-14': { start: 1, end: 2, snoreMin: X, clips: [{ id: X, t: 1, kind: X, peak: X }], segs: [] } },
      custom: [{ k: 'cabc', name: X, icon: X }],
      __proto__: { polluted: true } },
      settings: { name: X, autoFrom: X, autoTo: X, soundSensitivity: X, theme: X, lang: X, fullKeepDays: X } };
    await pick(JSON.stringify(evil));
    assert.ok(!/<img|<script/i.test(modal().innerHTML), 'potvrdenie obnovy obsahuje HTML zo zálohy');
    click({ act: 'modalOk' });
    for (let i = 0; i < 8; i++) await flush();
    const raw = store['sleepDetective.data.v2'];
    assert.ok(!/[<>"`]/.test(JSON.parse(raw).closed.map(c => c.name + c.icon + c.text + c.label).join('')), 'uložené texty obsahujú znaky HTML');
    assert.ok(!raw.includes('<img'), 'do úložiska sa dostal HTML kód');
    const d = data();
    assert.deepStrictEqual(d.nights.map(n => n.date), ['2026-11-14'], 'noc s neplatným dátumom ostala');
    assert.deepStrictEqual(Object.keys(d.evenings), ['2026-11-13']);
    assert.strictEqual(d.exp, null, 'experiment s neznámym faktorom ostal');
    assert.strictEqual(({}).polluted, undefined, 'záloha zmenila prototyp objektov');
    const seen = [];
    for (const tab of ['today', 'log', 'case', 'exp']) { click({ tab }); seen.push(view()); }
    click({ act: 'settings' }); seen.push(sheet()); click({ act: 'close' });
    const all = seen.join('\n');
    { const m = all.match(/.{0,120}(<img|<script|<svg).{0,80}/i); assert.ok(!m, 'v stránke je HTML zo zálohy: ' + (m && m[0])); }
    assert.ok(all.includes('&lt;img'), 'meno sa nezobrazilo ošetrené');
    // spustenie s takými dátami už v úložisku (napr. obnovené pred touto opravou)
    store['sleepDetective.data.v2'] = JSON.stringify(evil.data);
    winListeners.storage({ key: 'sleepDetective.data.v2' });
    click({ tab: 'exp' });
    assert.ok(!/<img|<script/i.test(view()), 'staré dáta v úložisku vložili HTML');
    click({ tab: 'today' });
    store['sleepDetective.settings.v1'] = JSON.stringify({ lang: 'sk' });
    winListeners.storage({ key: 'sleepDetective.settings.v1' });
  });

  await at('vymazať všetky dáta zmaže aj všetky nahrávky', async () => {
    idbStore.set('full-1', { type: 'audio/webm', buf: new ArrayBuffer(1) });
    click({ act: 'settings' }); click({ act: 'askReset' });
    assert.ok(modal().innerHTML.includes('celé noci'));
    click({ act: 'modalOk' });
    for (let i = 0; i < 6; i++) await flush();
    assert.strictEqual(idbStore.size, 0, 'zostali nahrávky: ' + [...idbStore.keys()]);
    assert.deepStrictEqual(data() ? data().nights : [], []);
  });

  await at('staré nastavenie „ukážky: nie“ znamená žiadne ukážky', async () => {
    store['sleepDetective.settings.v1'] = JSON.stringify({ soundClips: false });
    new Function(script)();
    click({ act: 'settings' });
    assert.ok(/id="set-clipn-snore"[^>]*value="0"/.test(sheet()), 'chrápanie nie je na 0');
    assert.ok(/id="set-clipn-noise"[^>]*value="0"/.test(sheet()), 'hluk nie je na 0');
  });

  // ---------- Doplnenie, vlastné faktory, záloha, analýza, výstupy ----------
  const day = (d, h, m) => new RealDate(2027, 0, d, h, m || 0, 0).getTime();   // január 2027
  const setData = d => { store['sleepDetective.data.v2'] = JSON.stringify(Object.assign({ nights: [], evenings: {}, exp: null, verdicts: {}, closed: [], sounds: {}, custom: [] }, d)); winListeners.storage({ key: 'sleepDetective.data.v2' }); };
  const iso2 = d => '2027-01-' + String(d).padStart(2, '0');
  let blobs = [];
  const realCreate = URL.createObjectURL;
  URL.createObjectURL = b => { blobs.push(b); return 'blob:x'; };

  await at('doplnenie včerajšieho rána a oprava dnešného', async () => {
    setData({});
    fakeNow = day(10, 8);
    click({ act: 'checkin' }); answers(4, 7.5, 10, 0, 4); click({ act: 'ciFactorsDone' }); click({ act: 'close' });
    click({ tab: 'log' }); click({ mode: 'morning' });
    assert.ok(view().includes('Doplniť včerajšie ráno'), 'chýba doplnenie včerajška');
    assert.ok(view().includes('Opraviť dnešný záznam'));
    click({ act: 'checkinFor', date: iso2(9) });
    assert.ok(sheet().includes('ráno 9. 1.'), 'otázka neukazuje dátum doplňovaného rána');
    answers(2, 5.5, 45, 2, 2); click({ act: 'ciFactorsDone' });
    assert.ok(sheet().includes('Zapísané · 9. 1.'));
    click({ act: 'close' });
    assert.deepStrictEqual(data().nights.map(n => n.date), [iso2(9), iso2(10)], 'noci nie sú zoradené');
    click({ act: 'checkinFor', date: iso2(10) });
    answers(5, 8.5, 10, 0, 5);
    assert.ok(sheet().includes('Opravené'));
    click({ act: 'close' });
    assert.strictEqual(data().nights.length, 2);
    assert.strictEqual(data().nights[1].quality, 5, 'oprava neprepísala záznam');
    click({ act: 'checkinFor', date: iso2(1) });
    assert.ok(!sheet().includes('Otázka'), 'staršie dni sa nemajú dať doplniť');
  });

  await at('doplnenie včerajšieho večera', async () => {
    setData({});
    fakeNow = day(10, 20);
    click({ tab: 'log' }); click({ mode: 'evening' });
    click({ act: 'evDay', date: iso2(9) });
    assert.ok(view().includes('Čo sa dialo včera (9. 1.)'));
    click({ chip: 'alcohol' }); click({ act: 'saveEvening' });
    assert.ok(data().evenings[iso2(9)].f.alcohol, 'včerajší večer sa neuložil');
    assert.ok(!data().evenings[iso2(10)], 'uložil sa dnešný večer namiesto včerajška');
    assert.ok(view().includes('Čo sa dnes dialo?'), 'po uložení sa nevrátil dnešný večer');
  });

  await at('teplá spálňa: faktor namiesto posuvníka teploty, staré teploty sa prevedú, vyhodnotí sa v spise', async () => {
    // staršie verzie ukladali teplotu z posuvníka (predvolene 20 °C), ktorá sa nevyhodnocovala
    const evenings = {}, nights = [];
    for (let d = 1; d <= 12; d++) {
      const warm = d % 2 === 0;
      evenings[iso2(d)] = { f: {}, temp: warm ? 24 : 20, saved: true };
      nights.push({ date: iso2(d + 1), quality: warm ? 2 : 4, duration: 7.5, latency: warm ? 45 : 10, wakes: warm ? 2 : 0, energy: warm ? 2 : 4 });
    }
    // podvrhnuté hodnoty zo zálohy: text, obrovské číslo, objekt
    evenings[iso2(20)] = { f: {}, temp: '25', saved: true };
    evenings[iso2(21)] = { f: {}, temp: { x: 1 }, saved: true };
    evenings[iso2(22)] = { f: {}, temp: 1e308, saved: true };
    evenings[iso2(23)] = { f: { coffee: true }, temp: 22, saved: true };
    setData({ evenings, nights });
    fakeNow = day(14, 20);
    click({ tab: 'log' }); click({ mode: 'evening' });
    assert.ok(!view().includes('type="range"') && !view().includes('°C'), 'večerný záznam má stále posuvník teploty');
    assert.ok(view().includes('data-chip="warmRoom"') && view().includes('Teplá spálňa'), 'chýba faktor Teplá spálňa');
    click({ chip: 'warmRoom' }); click({ act: 'saveEvening' });
    const D2 = data();
    assert.ok(D2.evenings[iso2(14)].f.warmRoom && !('temp' in D2.evenings[iso2(14)]), 'nový večer: faktor sa neuložil alebo sa ukladá teplota');
    assert.ok(Object.values(D2.evenings).every(e => !('temp' in e)), 'teplota zostala v uložených dátach');
    assert.ok(D2.evenings[iso2(2)].f.warmRoom && !D2.evenings[iso2(1)].f.warmRoom, '24 °C sa nepreviedlo na teplú spálňu alebo 20 °C áno');
    assert.ok(D2.evenings[iso2(23)].f.warmRoom && D2.evenings[iso2(23)].f.coffee, '22 °C: faktor chýba alebo zmizli ostatné faktory');
    assert.ok(!D2.evenings[iso2(20)].f.warmRoom && !D2.evenings[iso2(21)].f.warmRoom, 'z textu alebo objektu vznikla teplá spálňa');
    // spis: teplá spálňa je medzi podozrivými
    click({ tab: 'case' });
    assert.ok(view().includes('Teplá spálňa'), 'teplá spálňa chýba v spise');
    // CSV: bez stĺpca teploty, faktor v zozname večera
    blobs = [];
    click({ act: 'settings' }); click({ act: 'exportCsv' }); await settle();
    const csv = await blobs[blobs.length - 1].text();
    assert.ok(!csv.includes('Teplota') && csv.includes('Teplá spálňa'), 'CSV má stĺpec teploty alebo chýba faktor');
    click({ act: 'close' });
    // ochrana súkromia už teplotu nespomína
    click({ act: 'settings' }); click({ act: 'privacy' });
    assert.ok(!sheet().includes('teplota'), 'súkromie stále spomína teplotu v spálni');
    click({ act: 'close' });
  });

  await at('spojenci: dobré návyky v spise zvlášť, vyhodnotenie oboch smerov, experiment „každý deň“', async () => {
    const evenings = {}, nights = [];
    for (let d = 1; d <= 14; d++) {
      const out = d % 2 === 0;
      evenings[iso2(d)] = { f: out ? { outdoor: true } : {}, saved: true };
      nights.push({ date: iso2(d + 1), quality: out ? 4 : 3, duration: 7.5, latency: out ? 10 : 40, wakes: 1, energy: 3 });
    }
    setData({ evenings, nights, custom: [{ k: 'cyoga', name: 'Joga', icon: '🧘' }] });
    fakeNow = day(16, 20);
    // večerný záznam: čo mohlo uškodiť, čo si urobil pre spánok, vlastné stopy
    click({ tab: 'log' }); click({ mode: 'evening' });
    let v = view();
    const iH = v.indexOf('Čo mohlo uškodiť'), iG = v.indexOf('Čo si urobil pre spánok'), iO = v.indexOf('Tvoje vlastné stopy');
    assert.ok(iH > 0 && iG > iH && iO > iG, 'večerný záznam nie je rozdelený na skupiny');
    const at = k => v.indexOf('data-chip="' + k + '"');
    assert.ok(at('coffee') > iH && at('coffee') < iG && at('outdoor') > iG && at('warmShower') < iO && at('cyoga') > iO, 'faktory sú v nesprávnej skupine');
    // spis: pohyb vonku je spojenec (zaspávanie 10 vs. 40 min); káva bez dát je v zbalenej skupine „Čakajú na dôkazy“
    click({ tab: 'case' });
    v = view();
    const iA = v.indexOf('>Spojenci<'), iOut = v.indexOf('Pohyb vonku cez deň'), iFew = v.indexOf('Čakajú na dôkazy');
    assert.ok(iA > 0 && iOut > iA && iFew > iOut, 'spojenci nie sú v spise zvlášť alebo chýba skupina s málo dôkazmi');
    assert.ok(!v.includes('>Podozriví<'), 'prázdna skupina podozrivých má nadpis');
    assert.ok(v.indexOf('data-k="coffee"') > iFew, 'káva bez dát nie je medzi faktormi s málo dôkazmi');
    assert.ok(v.slice(iOut, iOut + 400).includes('Spojenec') && v.slice(iOut, iOut + 400).includes('rýchlejšie'), 'pohyb vonku nie je spojenec: ' + v.slice(iOut, iOut + 400));
    const iC = v.indexOf('Káva po 14:00');
    assert.ok(iC > iFew, 'káva nemá byť medzi spojencami');
    // detail spojenca a experiment „každý deň“
    click({ act: 'detail', k: 'outdoor' });
    assert.ok(sheet().includes('Spojenec') && sheet().includes('lepšie'), 'detail spojenca');
    assert.ok(sheet().includes('data-dir="do"') && sheet().includes('Aspoň 30 min pohybu vonku každý deň'), 'experiment spojenca nie je „každý deň“');
    click({ act: 'startExp', k: 'outdoor', dir: 'do' });
    assert.strictEqual(data().exp.dir, 'do', 'smer experimentu sa neuložil');
    assert.ok(view().includes('Aspoň 30 min pohybu vonku každý deň'));
    // 7 nocí experimentu (jeden večer zabudnutý = pravidlo porušené), posledné ráno dá verdikt
    const D2 = data();
    for (let d = 16; d <= 22; d++) D2.evenings[iso2(d)] = { f: d === 18 ? {} : { outdoor: true }, saved: true };
    for (let d = 17; d <= 22; d++) D2.nights.push({ date: iso2(d), quality: 4, duration: 7.5, latency: 10, wakes: 1, energy: 4 });
    setData(D2);
    click({ tab: 'exp' });
    assert.ok(view().includes('class="day broke"'), 'zabudnutý večer nie je porušenie pravidla');
    fakeNow = day(23, 8);
    click({ act: 'checkin' }); answers(4, 7.5, 10, 0, 4);
    assert.ok(sheet().includes('naozaj ti pomáha spať'), 'chýba verdikt spojenca: ' + sheet());
    click({ act: 'close' });
    const D3 = data();
    assert.ok(D3.verdicts.outdoor && D3.verdicts.outdoor.confirmed && D3.verdicts.outdoor.dir === 'do', 'verdikt „pomáha“ sa neuložil');
    assert.ok(D3.closed[0].lab === 'helps' && D3.closed[0].dir === 'do' && D3.closed[0].tone === 't-good');
    click({ tab: 'exp' });
    v = view();
    assert.ok(v.includes('Uzavreté prípady') && v.includes('>Pomáha<') && v.includes('v dňoch bez neho'), 'uzavretý prípad spojenca');
    click({ tab: 'case' });
    assert.ok(view().includes('Pomáha – overené'), 'spis neukazuje overeného spojenca');
    click({ act: 'detail', k: 'outdoor' });
    assert.ok(sheet().includes('Účinok potvrdený') && sheet().includes('pokračuj ďalej s pohybom vonku'), 'verdikt v detaile: ' + sheet());
    click({ act: 'close' });
    // podvrhnutý smer experimentu zo zálohy sa ignoruje (experiment „bez“)
    setData({ evenings, nights, exp: { k: 'coffee', start: iso2(20), length: 7, dir: '<b>x' }, verdicts: { phone: { confirmed: true, r: { c: 'res', m: 'latency', before: 40, during: 10 }, dir: 'zle' } } });
    click({ tab: 'exp' });
    assert.ok(view().includes('Bez kávy po 14:00') && !view().includes('<b>x'), 'neznámy smer experimentu');
    click({ tab: 'case' });
    v = view(); const iP = v.indexOf('Mobil v posteli');
    assert.ok(iP > 0 && v.slice(iP, iP + 200).includes('Potvrdené') && iP < v.indexOf('>Spojenci<'), 'verdikt s neznámym smerom má byť „bez“: ' + v.slice(iP, iP + 200));
  });

  await at('posledné noci: klik na riadok otvorí detail noci len na čítanie', async () => {
    setData({
      nights: [{ date: iso2(9), quality: 4, duration: 7.5, latency: 22, wakes: 1, energy: 3 },
        { date: iso2(10), quality: 'zlé', duration: 6.5, latency: 10, wakes: 0, energy: 5 }],
      evenings: { [iso2(8)]: { f: { coffee: true, outdoor: true }, saved: true } },
      sounds: { [iso2(9)]: { rec: day(8, 23), start: day(8, 23), end: day(9, 6), snoreMin: 12, noise: 3, partial: false, clips: [], segs: [], timeline: [] } }
    });
    fakeNow = day(11, 9);
    click({ tab: 'log' }); click({ mode: 'morning' });
    assert.ok(view().includes('data-act="nightDetail" data-date="' + iso2(9) + '"'), 'riadok poslednej noci sa nedá otvoriť');
    // noc len so zvukom (bez check-inu) je v tom istom zozname a otvorí rovno zvukovú stopu
    D_sound_only: {
      const d = data(); d.sounds[iso2(11)] = Object.assign({}, d.sounds[iso2(9)], { rec: day(10, 23), start: day(10, 23), end: day(11, 6) });
      setData(d); fakeNow = day(11, 9); click({ tab: 'log' }); click({ mode: 'morning' });
      const v = view(), i = v.indexOf('data-act="soundReport" data-key="' + iso2(11) + '"');
      assert.ok(i > 0 && v.slice(i, v.indexOf('</button>', i)).includes('bez ranného check-inu'), 'noc len so zvukom chýba v Posledných nociach');
      assert.ok(i < v.indexOf('data-date="' + iso2(9) + '"'), 'noci nie sú zoradené od najnovšej');
    }
    click({ act: 'nightDetail', date: iso2(9) });
    const s = sheet();
    assert.ok(s.includes('Ráno 9. 1.') && s.includes('Ranné odpovede') && s.includes('Večer pred tým (8. 1.)'), 'detail noci: nadpisy');
    assert.ok(s.includes('Kvalita spánku') && s.includes('4 – Dobre'), 'detail noci: kvalita');
    assert.ok(s.includes('≈ 22 min') && s.includes('≈ 7:30 h') && !s.includes('Bdenie v noci'), 'detail noci: starší záznam má byť označený ako odhad');
    assert.ok(s.includes('Káva po 14:00') && s.includes('Pohyb vonku cez deň'), 'detail noci: faktory večera');
    assert.ok(s.includes('Zvuk v noci') && s.includes('12'), 'detail noci: zvuk');
    assert.ok(!s.includes('Zvuková stopa →') && !s.includes('data-act="soundReport"'), 'detail noci: zvuková stopa má byť priamo v detaile, nie za odkazom');
    assert.ok(s.includes('Ukážky') && s.includes('Ťukni na graf') && s.includes('data-chart="' + iso2(9) + '"') && s.includes('data-act="askDelSound"'), 'detail noci: chýba zvuková stopa');
    assert.ok(!/data-(ans|chip|cichip)=|data-act="(saveEvening|checkin|checkinFor|ciFactorsDone)"/.test(s), 'detail noci sa dá upravovať');
    click({ act: 'close' });
    // noc bez večera a s podvrhnutou hodnotou: žiadny surový text, len pomlčka
    click({ act: 'nightDetail', date: iso2(10) });
    assert.ok(sheet().includes('bez večerného záznamu') && sheet().includes('<b>–</b>') && !sheet().includes('zlé'), 'neplatná hodnota v detaile noci');
    click({ act: 'close' });
    const before = sheet();
    click({ act: 'nightDetail', date: '<x>' });
    assert.strictEqual(sheet(), before, 'neplatný dátum otvoril detail');
  });

  await at('dĺžka spánku sa navrhne z nočného záznamu', async () => {
    setData({ sounds: { [iso2(10)]: { rec: day(9, 23), start: day(9, 23), end: day(10, 6, 45), snoreMin: 0, noise: 2, partial: false, clips: [], segs: [], timeline: [] } } });
    fakeNow = day(10, 8);
    click({ act: 'checkin' }); click({ ans: '4' });
    assert.ok(sheet().includes('value="23:00"') && sheet().includes('value="06:45"') && sheet().includes('predvyplnené z nočného záznamu'), 'časy sa nepredvyplnili zo záznamu');
    assert.ok(sheet().includes('V posteli 7:45 h') && sheet().includes('data-act="ciNext"') && !sheet().includes('data-ans="7.5"'), 's časmi sa nemá pýtať na dĺžku spánku');
    // bez časov: návrh dĺžky spánku z dĺžky záznamu
    type('ci-bed', ''); type('ci-up', '');
    assert.ok(els['#ci-sug'].innerHTML.includes('Nočný záznam bežal 7:45 h') && /opt sug" type="button" data-ans="7.5"/.test(els['#ci-sug'].innerHTML), 'navrhnutá nie je možnosť 7 až 8 h');
    click({ act: 'close' });
  });

  await at('vlastný faktor: pridanie, bezpečný názov, večer a odstránenie', async () => {
    setData({});
    fakeNow = day(10, 20);
    click({ act: 'settings' });
    click({ act: 'addFactor' });
    assert.ok(els['#toast'].textContent.includes('Napíš názov'));
    listeners.input({ target: { id: 'cf-name', value: 'Obrazovka <img src=x onerror=alert(1)>' } });
    click({ cficon: '🖥️' });
    click({ act: 'addFactor' });
    const c = data().custom[0];
    assert.ok(c && c.icon === '🖥️', 'faktor sa nepridal');
    assert.ok(!/[<>"']/.test(c.name), 'názov nie je očistený: ' + c.name);
    assert.ok(sheet().includes('Odstrániť'));
    listeners.input({ target: { id: 'cf-name', value: 'obrazovka img src=x onerror=alert(1)' } });
    click({ act: 'addFactor' });
    assert.strictEqual(data().custom.length, 1, 'duplicitný faktor sa pridal');
    click({ act: 'close' });
    click({ tab: 'log' }); click({ mode: 'evening' });
    assert.ok(view().includes('data-chip="' + c.k + '"'), 'vlastný faktor chýba vo večernom zázname');
    click({ chip: c.k }); click({ act: 'saveEvening' });
    assert.ok(data().evenings[iso2(10)].f[c.k]);
    click({ tab: 'exp' });
    assert.ok(view().includes('Bez: ' + c.name), 'vlastný faktor chýba v experimentoch');
    click({ act: 'settings' }); click({ act: 'askDelFactor', k: c.k });
    assert.strictEqual(modal().hidden, false, 'odstránenie bez potvrdenia');
    click({ act: 'modalOk' });
    assert.strictEqual(data().custom.length, 0);
    assert.ok(!(c.k in data().evenings[iso2(10)].f), 'faktor zostal vo večernom zázname');
    click({ act: 'close' });
  });

  await at('pripomienka zálohy, dátum poslednej zálohy a CSV', async () => {
    const nights = [5, 6, 7].map(d => ({ date: iso2(d), quality: 3, duration: 6.5, latency: 22, wakes: 1, energy: 3 }));
    setData({ nights, evenings: { [iso2(5)]: { f: { coffee: true }, temp: 21, saved: true } }, sounds: { [iso2(7)]: { rec: day(6, 23), end: day(7, 6), snoreMin: 12, noise: 3, partial: false } } });
    fakeNow = day(10, 9);
    click({ tab: 'today' });
    assert.ok(view().includes('Stiahni si zálohu'), 'chýba pripomienka zálohy');
    click({ act: 'backupLater' });
    assert.ok(!view().includes('Stiahni si zálohu'), 'Neskôr pripomienku neodložilo');
    fakeNow = day(18, 9); click({ tab: 'today' });
    assert.ok(view().includes('Stiahni si zálohu'), 'po 7 dňoch sa pripomienka nevrátila');
    blobs = [];
    click({ act: 'export' }); await settle();
    assert.ok(!view().includes('Stiahni si zálohu'), 'po stiahnutí zálohy pripomienka zostala');
    click({ act: 'settings' });
    assert.ok(sheet().includes('Posledná záloha: 18. 1. 2027'), 'nastavenia neukazujú poslednú zálohu');
    click({ act: 'askReset' });
    assert.ok(modal().innerHTML.includes('Posledná záloha: 18. 1. 2027'), 'potvrdenie mazania neukazuje zálohu');
    click({ act: 'modalCancel' });
    blobs = [];
    click({ act: 'exportCsv' });
    const bytes = new Uint8Array(await blobs[0].arrayBuffer());
    assert.deepStrictEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'CSV bez BOM (Excel zle zobrazí diakritiku)');
    const lines = (await blobs[0].text()).trim().split(/\r\n/);
    assert.ok(lines[0].startsWith('Ráno;Kvalita'));
    assert.ok(lines.includes('2027-01-06;3;6,5;;;;;;22;1;;;3;Káva po 14:00;;;;;;'), 'riadok s faktorom: ' + lines.join(' | '));
    assert.ok(lines.includes('2027-01-07;3;6,5;;;;;;22;1;;;3;;;;12;3;0;'), 'riadok so zvukom');
    click({ act: 'close' });
  });

  await at('prehľad pre lekára a tlač', async () => {
    els['#print'] = el('print');
    let printed = 0;
    window.print = () => { printed++; };
    click({ tab: 'case' });
    click({ act: 'report' });
    assert.ok(sheet().includes('Prehľad pre lekára') && sheet().includes('Noc po noci'));
    assert.ok(sheet().includes('Nocí so záznamom zvuku'), 'chýba chrápanie');
    click({ repdays: '14' });
    assert.ok(sheet().includes('(14 dní)'));
    click({ act: 'printReport' });
    assert.strictEqual(printed, 1, 'tlač sa nespustila');
    assert.ok(els['#print'].innerHTML.includes('nie je zdravotnícka pomôcka'));
    click({ act: 'close' });
  });

  await at('pravidelnosť: čas uloženia a vstávania v rannom zázname, karta v spise, CSV, prehľad a podvrhnuté časy', async () => {
    // časy sa predvyplnia z nočného záznamu a ich zmena prepočíta návrh dĺžky spánku
    setData({ sounds: { [iso2(10)]: { rec: day(9, 23), start: day(9, 23), end: day(10, 6, 45), snoreMin: 0, noise: 2, partial: false, clips: [], segs: [], timeline: [] } } });
    fakeNow = day(10, 8);
    click({ act: 'checkin' }); click({ ans: '4' });
    assert.ok(sheet().includes('id="ci-bed"') && sheet().includes('value="23:00"') && sheet().includes('value="06:45"'), 'časy sa nepredvyplnili zo záznamu');
    assert.ok(sheet().includes('id="ci-off"') && sheet().includes('id="ci-wake"'), 'chýba zhasnuté alebo posledné prebudenie');
    type('ci-bed', '22.15');
    assert.ok(els['#ci-sug'].innerHTML.includes('V posteli 8:30 h'), 'čas v posteli sa neprepočítal');
    type('ci-up', '7:9x');
    assert.ok(!els['#err-ci'].hidden && els['#err-ci'].textContent.includes('HH:MM'), 'chybný čas nehlási chybu');
    type('ci-up', '6:45');
    assert.ok(els['#err-ci'].hidden, 'chyba ostala po oprave');
    // časy musia ísť po sebe: zhasnuté po poslednom prebudení je chyba a Ďalej nepustí
    type('ci-off', '23:00'); type('ci-wake', '22:50');
    assert.ok(!els['#err-ci'].hidden && els['#err-ci'].textContent.includes('po sebe'), 'nezmyselné poradie časov nehlási chybu');
    click({ act: 'ciNext' });
    assert.ok(sheet().includes('id="ci-bed"'), 'Ďalej pustilo chybné časy');
    type('ci-wake', '06:15');
    assert.ok(els['#err-ci'].hidden && els['#ci-sug'].innerHTML.includes('data-act="ciNext"'), 'po oprave poradia ostala chyba');
    click({ act: 'ciNext' });
    // zaspávanie presne v minútach (neplatné číslo sa neprijme), 2 prebudenia, 25 min hore, o pol hodiny skôr
    assert.ok(sheet().includes('Ako dlho ti trvalo zaspať?') && sheet().includes('id="ci-num"'), 'chýba zaspávanie v minútach');
    type('ci-num', '9999'); click({ act: 'ciNext' });
    assert.ok(!els['#err-num'].hidden && sheet().includes('Ako dlho ti trvalo zaspať?'), 'neplatné minúty prešli');
    type('ci-num', '25'); click({ act: 'ciNext' });
    click({ ans: '2' });
    assert.ok(sheet().includes('Koľko minút si bol v noci spolu hore?'), 'chýba bdenie v noci');
    type('ci-num', '25'); click({ act: 'ciNext' });
    assert.ok(sheet().includes('Zobudil si sa skôr, ako si chcel?'), 'chýba skoré prebudenie');
    click({ ans: '30' }); click({ ans: '4' });
    if (sheet().includes('data-act="ciFactorsDone"')) click({ act: 'ciFactorsDone' });
    let n = data().nights.find(x => x.date === iso2(10));
    assert.deepStrictEqual([n.bed, n.off, n.wake, n.up, n.latency, n.wakes, n.waso, n.early, n.v], ['22:15', '23:00', '06:15', '06:45', 25, 2, 25, 30, 2]);
    // spánok = od zhasnutia (23:00) po posledné prebudenie (6:15) mínus zaspávanie a bdenie = 7:15 − 50 min = 6:25 h
    assert.strictEqual(Math.round(n.duration * 60), 385, 'dĺžka spánku sa nevypočítala z časov: ' + n.duration);
    click({ act: 'close' });
    click({ tab: 'log' }); click({ mode: 'morning' });
    click({ act: 'nightDetail', date: iso2(10) });
    assert.ok(sheet().includes('Zhasnuté</span><b>23:00') && sheet().includes('Posledné prebudenie</span><b>06:15') && sheet().includes('Čas v posteli</span><b>8:30 h') &&
      sheet().includes('Spánok</span><b>6:25 h') && sheet().includes('Podiel spánku z času v posteli</span><b>75 %') && sheet().includes('Bdenie v noci</span><b>25 min') && sheet().includes('o 30 min skôr'), 'detail noci nemá údaje spánkového denníka');
    assert.ok(!sheet().includes('≈'), 'presný záznam je označený ako odhad');
    click({ act: 'close' });
    // bez záznamu a bez zadaných časov sa nič neuloží a dĺžka spánku sa len odhadne
    fakeNow = day(11, 8);
    click({ act: 'checkin' }); click({ ans: '3' });
    assert.ok(sheet().includes('value=""') && sheet().includes('Nepamätáš si časy') && !sheet().includes('data-act="ciNext"'), 'prázdne časy alebo Ďalej bez časov');
    click({ ans: '6.5' }); click({ ans: '10' }); click({ ans: '0' });
    assert.ok(sheet().includes('Zobudil si sa skôr'), 'bez prebudení sa nemá pýtať na bdenie v noci');
    click({ ans: '0' }); click({ ans: '3' });
    if (sheet().includes('data-act="ciFactorsDone"')) click({ act: 'ciFactorsDone' });
    n = data().nights.find(x => x.date === iso2(11));
    assert.ok(!('bed' in n) && !('up' in n) && n.duration === 6.5 && n.waso === 0 && n.early === 0, 'uložili sa prázdne časy');
    click({ act: 'close' });

    // karta v spise len z ranných časov (bez nahrávania): cez týždeň 23:00–6:30, cez víkend 1:00–9:30
    const nights = [];
    for (let d = 2; d <= 15; d++) {
      const wk = [0, 6].includes(new RealDate(2027, 0, d).getDay());
      nights.push({ date: iso2(d), quality: 3, duration: 7.5, latency: 10, wakes: 1, energy: 3, bed: wk ? '01:00' : '23:00', up: wk ? '09:30' : '06:30' });
    }
    nights[1].bed = '<b>'; nights[2].up = '25:00'; nights[3].bed = 2300;   // podvrhnuté časy
    setData({ nights });
    fakeNow = day(15, 21);
    click({ tab: 'case' });
    const v = view();
    assert.ok(v.includes('Pravidelnosť · 11 nocí') && v.includes('Spať chodíš okolo'), 'chýba karta pravidelnosti z ranných časov: ' + (v.match(/Pravidelnosť[^<]*/) || [''])[0]);
    assert.ok(v.includes('nepravidelný') && v.includes('neskôr') && v.includes('Čas v posteli po nociach'), 'chýba hodnotenie, víkendový posun alebo graf');
    assert.ok(!v.includes('začiatok a koniec nočného záznamu'), 'poznámka o zázname pri nociach bez záznamu');
    assert.ok(!v.includes('<b>') || !/<title>[^<]*<b>/.test(v), 'podvrhnutý čas sa dostal do stránky');
    click({ act: 'nightDetail', date: iso2(6) });
    assert.ok(sheet().includes('Do postele</span><b>23:00') && sheet().includes('Vstávanie</span><b>06:30') && sheet().includes('Čas v posteli</span><b>7:30 h'), 'detail noci nemá časy');
    click({ act: 'close' });
    click({ act: 'report' });
    assert.ok(sheet().includes('Do postele (priemer)') && sheet().includes('Pravidelnosť') && sheet().includes('víkendový posun +'), 'prehľad pre lekára nemá pravidelnosť');
    click({ act: 'close' });
    blobs = [];
    click({ act: 'settings' }); click({ act: 'exportCsv' }); await settle();
    assert.ok((await blobs[blobs.length - 1].text()).includes(iso2(6) + ';3;7,5;23:00;;;06:30;7,5;10'), 'CSV nemá časy');
    click({ act: 'close' });
  });

  await at('ochrana súkromia', async () => {
    click({ act: 'settings' }); click({ act: 'privacy' });
    assert.ok(sheet().includes('Ochrana súkromia') && sheet().includes('MIT') && sheet().includes('súhlasom'));
    click({ act: 'settings' });
    assert.ok(sheet().includes('Vlastné faktory'), 'Späť nevedie do nastavení');
    click({ act: 'close' });
  });

  await at('spis: neistota, spolupáchatelia, trend a pravidelnosť', async () => {
    const nights = [], evenings = {}, sounds = {};
    for (let d = 1; d <= 16; d++) {
      const both = d % 2 === 0;                     // káva a alkohol vždy spolu
      const lat = both ? (d % 4 === 0 ? 75 : 10) : (d % 3 === 0 ? 45 : 10);   // veľký rozptyl
      nights.push({ date: iso2(d + 1), quality: 3, duration: 7.5, latency: lat, wakes: 1, energy: 3 });
      evenings[iso2(d)] = { f: both ? { coffee: true, alcohol: true } : {}, temp: 20, saved: true };
      const wk = [0, 6].includes(new RealDate(2027, 0, d + 1).getDay());
      sounds[iso2(d + 1)] = { rec: day(d, wk ? 23 : 22, 30) + (wk ? 3600000 : 0), end: day(d + 1, wk ? 9 : 6, 30), snoreMin: 0, noise: 1, partial: false };
    }
    setData({ nights, evenings, sounds });
    fakeNow = day(17, 21);
    click({ tab: 'case' });
    assert.ok(view().includes('Možno náhoda'), 'veľký rozptyl nedal stav Možno náhoda');
    assert.ok(view().includes('Často spolu s'), 'chýba upozornenie na faktory, ktoré prišli spolu');
    assert.ok(view().includes('Trend'), 'chýba trend');
    assert.ok(view().includes('Pravidelnosť'), 'chýba pravidelnosť');
    assert.ok(view().includes('neskôr'), 'chýba posun cez víkend');
    click({ act: 'detail', k: 'coffee' });
    assert.ok(sheet().includes('Spolupáchatelia?') && sheet().includes('Alkohol'));
    assert.ok(sheet().includes('približný 95 % interval'));
    click({ act: 'close' });
  });

  await at('spánkový denník: liek na spanie, dĺžka šlofíka, 14-dňová mriežka v prehľade a podvrhnuté údaje', async () => {
    setData({});
    fakeNow = day(14, 21);
    click({ tab: 'log' }); click({ mode: 'evening' });
    assert.ok(view().includes('Liek alebo prípravok na spanie') && !view().includes('Ako dlho trval šlofík?'), 'večer: chýba liek alebo sa ukazuje dĺžka šlofíka bez šlofíka');
    click({ aid: '1' });
    click({ chip: 'nap' });
    assert.ok(view().includes('Ako dlho trval šlofík?') && view().includes('Do 30 minút'), 'po zaškrtnutí šlofíka chýba jeho dĺžka');
    click({ nap: '45' }); click({ nap: '999' });   // neznáma dĺžka sa ignoruje
    click({ act: 'saveEvening' });
    let ev = data().evenings[iso2(14)];
    assert.ok(ev.aid === true && ev.napMin === 45 && ev.f.nap === true && !('aid' in ev.f), 'liek alebo šlofík sa neuložil: ' + JSON.stringify(ev));
    click({ chip: 'nap' });
    assert.ok(!('napMin' in data().evenings[iso2(14)]), 'bez šlofíka ostala jeho dĺžka');
    click({ chip: 'nap' }); click({ nap: '20' }); click({ act: 'saveEvening' });
    // liek sa nevyhodnocuje ako faktor ani z neho nevznikne experiment (appka neradí vynechať liek)
    assert.ok(!view().includes('data-chip="aid"') && !view().includes('data-chip="sleepAid"'), 'liek je medzi faktormi');
    // ráno s časmi
    fakeNow = day(15, 8);
    click({ act: 'checkin' }); click({ ans: '4' });
    type('ci-bed', '23:00'); type('ci-up', '07:00'); click({ act: 'ciNext' });
    click({ ans: '15' }); click({ ans: '0' }); click({ ans: '0' }); click({ ans: '4' });
    assert.ok(sheet().includes('7:45'), 'súhrn nemá vypočítaný spánok: ' + sheet().slice(0, 600));
    click({ act: 'close' });
    click({ tab: 'log' }); click({ mode: 'morning' });
    assert.ok(view().includes('aria-label="Liek alebo prípravok na spanie">💊'), 'v zozname nocí chýba liek');
    click({ act: 'nightDetail', date: iso2(15) });
    assert.ok(sheet().includes('Liek alebo prípravok na spanie') && sheet().includes('Šlofík do 30 minút'), 'detail noci nemá liek alebo šlofík');
    click({ act: 'close' });
    // prehľad pre lekára: mriežka 14 dní, nové riadky, liek a šlofík
    click({ act: 'report' });
    let r = sheet();
    assert.ok(r.includes('Spánkový denník – posledných 14 dní') && r.includes('<svg class="dgrid"') && r.includes('class="g-bed"') && r.includes('class="g-sleep"'), 'prehľad nemá mriežku spánkového denníka');
    assert.ok(r.includes('Čas v posteli (priemer)') && r.includes('Bdenie v noci (priemer)') && r.includes('Rána so skorším prebudením') && r.includes('0 z 1'), 'prehľad nemá údaje denníka');
    assert.ok(r.includes('Liek alebo prípravok na spanie: 1×') && r.includes('Šlofík trval priemerne 20 min') && r.includes('23:00–07:00') && r.includes('15. 1. 💊'), 'prehľad nemá liek, šlofík alebo časy');
    assert.ok(r.includes('Podiel spánku z času v posteli (priemer)') && r.includes('97 %') && !/pod 85|nespavos|insomn/i.test(r), 'podiel spánku: chýba alebo sa hodnotí');
    click({ act: 'close' });
    // podvrhnuté údaje v úložisku alebo zálohe: neznáme hodnoty preč, starý záznam je odhad
    setData({ nights: [{ date: iso2(15), quality: 4, duration: 7.5, latency: 15, wakes: 0, energy: 4, bed: '23:00', up: '07:00', off: '<b>', wake: '25:00', waso: -5, early: 'x', v: 3 }],
      evenings: { [iso2(14)]: { f: { nap: true }, saved: true, aid: 'áno', napMin: 999 } } });
    fakeNow = day(15, 9);
    click({ tab: 'log' }); click({ mode: 'morning' });
    assert.ok(!view().includes('💊'), 'podvrhnutý liek sa ukazuje');
    click({ act: 'nightDetail', date: iso2(15) });
    r = sheet();
    assert.ok(!r.includes('Zhasnuté') && !r.includes('Posledné prebudenie') && !r.includes('Skoré prebudenie') && !r.includes('Šlofík do') && !r.includes('Liek alebo'), 'podvrhnuté údaje denníka prešli');
    assert.ok(r.includes('≈ 7:30 h') && !r.includes('Podiel spánku'), 'neplatná značka presného záznamu prešla');
    click({ act: 'close' });
  });

  await at('výška a hmotnosť: optimálna hmotnosť, hodnotenie a odporúčania', async () => {
    const field = (id, value) => listeners.change({ target: { id, value, setAttribute() {} } });
    const sounds = {};
    [5, 6, 7, 8].forEach(d => { sounds[iso2(d)] = { rec: day(d - 1, 23), end: day(d, 7), snoreMin: 45, noise: 2, partial: false }; });
    setData({ sounds, nights: [5, 6, 7, 8].map(d => ({ date: iso2(d), quality: 3, duration: 7.5, latency: 22, wakes: 1, energy: 3 })) });
    fakeNow = day(10, 9);
    click({ tab: 'case' });
    assert.ok(view().includes('Zadať telesné údaje'), 'bez údajov chýba výzva na zadanie');
    click({ act: 'settings' });
    assert.ok(sheet().includes('Telesné údaje'));
    field('set-height', '180');
    field('set-weight', '20');
    assert.strictEqual(data().body.weights.length, 0, 'neplatná hmotnosť sa uložila');
    field('set-weight', '95,5');
    assert.deepStrictEqual(data().body, { height: 180, weights: [{ date: iso2(10), kg: 95.5 }], birthYear: null, sex: null });
    click({ act: 'settings' });
    assert.ok(sheet().includes('BMI 29,5. Optimálna hmotnosť pre výšku 180 cm je 60–81 kg, teraz máš o 14,8 kg viac.'), 'zlý výpočet: ' + sheet().match(/BMI[^<]*/));
    click({ act: 'close' });
    click({ tab: 'case' });
    assert.ok(view().includes('Hmotnosť a spánok') && view().includes('Chrápeš pravidelne (4 noci'), 'chýba hodnotenie chrápania pri nadváhe');
    assert.ok(view().includes('(5–10 kg)'), 'chýba odporúčaný úbytok');
    assert.ok(view().includes('môže pomôcť aj jej zníženie'), 'karta chrápania nespomína hmotnosť');
    assert.ok(!view().includes('Ukáž mu Prehľad'), 'pri BMI pod 30 netreba posielať k lekárovi');
    // ďalší deň vyššia hmotnosť (BMI nad 30): bez kategórie, história hmotnosti
    fakeNow = day(11, 9);
    click({ act: 'settings' }); field('set-weight', '100'); click({ act: 'close' });
    assert.strictEqual(data().body.weights.length, 2);
    click({ tab: 'case' });
    assert.ok(view().includes('BMI 30,9. Optimálna') && !/obezita|nadváha|podváh/.test(view()) && !view().includes('apnoe ('), 'appka nesmie BMI zaraďovať do kategórie ani hodnotiť riziko apnoe (MDR): ' + view().match(/BMI 30[^<]*/));
    click({ act: 'report' });
    assert.ok(sheet().includes('Optimálna hmotnosť (BMI 18,5–24,9)') && sheet().includes('+4,5 kg'), 'prehľad pre lekára bez hmotnosti');
    assert.ok(/<th>BMI<\/th><td>30,9<\/td>/.test(sheet()) && !/\((obezita|nadváha)\)/.test(sheet()), 'prehľad pre lekára nesmie BMI zaraďovať do kategórie (MDR): ' + sheet().match(/BMI<.{0,40}/));
    click({ act: 'close' });
    blobs = [];
    click({ act: 'exportCsv' });
    assert.ok((await blobs[0].text()).includes('2027-01-11' + ';'.repeat(19) + '100'), 'CSV bez hmotnosti');
    click({ act: 'settings' }); click({ act: 'privacy' });
    assert.ok(sheet().includes('výška, vývoj hmotnosti, rok narodenia a pohlavie'));
    click({ act: 'settings' }); click({ act: 'askDelBody' }); click({ act: 'modalOk' });
    assert.deepStrictEqual(data().body, { height: null, weights: [], birthYear: null, sex: null });
    click({ act: 'close' });
  });

  await at('vývoj hmotnosti a chrápania; optimálna hmotnosť', async () => {
    const sounds = {};
    [2, 3, 4].forEach(d => { sounds[iso2(d)] = { rec: day(d - 1, 23), end: day(d, 7), snoreMin: 50, noise: 1, partial: false }; });
    [11, 12, 13].forEach(d => { sounds[iso2(d)] = { rec: day(d - 1, 23), end: day(d, 7), snoreMin: 10, noise: 1, partial: false }; });
    setData({ sounds, body: { height: 175, weights: [{ date: iso2(1), kg: 80 }, { date: iso2(10), kg: 75 }, { date: 'zlý', kg: 5 }] } });
    fakeNow = day(14, 9);
    click({ tab: 'case' });
    assert.ok(view().includes('Od 1. 1. máš o 5 kg menej. Chrápanie predtým 50 min za noc, odvtedy 10 min.'), 'chýba vývoj: ' + (view().match(/Od 1\. 1\.[^<]*/) || [''])[0]);
    assert.ok(view().includes('v optimálnom rozmedzí'), '75 kg pri 175 cm je optimálna hmotnosť: ' + view().slice(view().indexOf('Hmotnosť a spánok'), view().indexOf('Hmotnosť a spánok') + 1200));
  });

  await at('vek a pohlavie: rozmedzie od 65 rokov, cieľ podľa pohlavia, bez hodnotenia apnoe, do 18 rokov', async () => {
    const field = (id, value) => listeners.change({ target: { id, value, setAttribute() {} } });
    const sounds = {};
    [5, 6, 7, 8].forEach(d => { sounds[iso2(d)] = { rec: day(d - 1, 23), end: day(d, 7), snoreMin: 45, noise: 2, partial: false }; });
    setData({ sounds, body: { height: 180, weights: [{ date: iso2(9), kg: 90 }] } });
    fakeNow = day(10, 9);
    click({ tab: 'case' });
    assert.ok(view().includes('Zadaj v nastaveniach aj rok narodenia a pohlavie'), 'chýba výzva na vek a pohlavie');
    assert.ok(!view().includes('Ukáž mu Prehľad'), 'nadváha bez ďalších rizík nemá posielať k lekárovi');
    click({ act: 'settings' });
    field('set-birth', '19');
    assert.ok(!data().body.birthYear, 'neplatný rok sa uložil');
    field('set-birth', '1965');
    click({ sex: 'm' });
    assert.strictEqual(data().body.sex, 'm');
    assert.ok(sheet().includes('pre výšku 180 cm (muž, 62 r.) je 60–81 kg') && sheet().includes('Orientačný cieľ: 75 kg.'), sheet().match(/BMI[^<]*/)[0]);
    click({ act: 'close' }); click({ tab: 'case' });
    assert.ok(!view().includes('rizikových faktorov') && !view().includes('Ukáž mu Prehľad'), 'appka nesmie hodnotiť riziko apnoe (MDR)');
    assert.ok(view().includes('dlhodobý cieľ je okolo 75 kg'));
    click({ act: 'report' });
    assert.ok(sheet().includes('62 rokov') && sheet().includes('muž') && !sheet().includes('STOP-BANG') && !sheet().includes('vek nad 50'), 'prehľad nesmie uvádzať rizikové faktory apnoe');
    click({ act: 'close' });
    // žena 72 rokov: vyššie rozmedzie BMI 22–27, cieľ nikdy pod rozmedzím
    setData({ sounds: {}, body: { height: 165, weights: [{ date: iso2(9), kg: 58 }], birthYear: 1955, sex: 'f' } });
    click({ tab: 'case' });
    assert.ok(view().includes('BMI 21,3. Optimálna hmotnosť pre výšku 165 cm (žena, 72 r.) je 60–74 kg, teraz máš o 1,9 kg menej. Orientačný cieľ: 60 kg.'), view().match(/BMI 21[^<]*/));
    assert.ok(view().includes('BMI 22–27') && view().includes('V tvojom veku je hmotnosť pod BMI 22'));
    click({ act: 'settings' }); click({ sex: '' });
    assert.strictEqual(data().body.sex, null, 'Neuvádzam nezmazalo pohlavie');
    click({ act: 'close' });
    // 15 rokov: BMI dospelých sa nepoužije
    setData({ body: { height: 165, weights: [{ date: iso2(9), kg: 70 }], birthYear: 2012, sex: 'f' } });
    click({ tab: 'case' });
    assert.ok(view().includes('rastových grafov') && !view().includes('nadváha'), 'u mladistvých sa nemá hodnotiť podľa BMI dospelých');
    // žena 56 rokov, nízka hmotnosť, pravidelné chrápanie: bez kategórie „podváha“ a bez zmienky o apnoe (MDR)
    setData({ sounds, body: { height: 170, weights: [{ date: iso2(9), kg: 50 }], birthYear: 1971, sex: 'f' } });
    click({ tab: 'case' });
    const wv = view().slice(view().indexOf('Hmotnosť a spánok')), wcard = wv.slice(0, (wv.indexOf('<div class="card"') + 1 || wv.length + 1) - 1);
    assert.ok(wcard.includes('BMI 17,3. Optimálna') && wcard.includes('Hmotnosť máš pod optimálnym rozmedzím'), 'chýba tip pri nízkej hmotnosti: ' + wcard.slice(0, 600));
    assert.ok(wcard.includes('U žien po 50 sa chrápanie objavuje častejšie'), 'chýba tip pre ženy po 50');
    assert.ok(!/podváh|nadváh|obezit|apnoe/.test(wcard), 'karta hmotnosti nesmie zaraďovať do kategórie ani spomínať apnoe: ' + wcard.slice(0, 800));
  });

  await at('záloha ZIP: stiahne aj nahrávky a obnoví ich; staršia záloha .json ide ďalej', async () => {
    // dve noci s ukážkou a časťou celej noci; nahrávky sú v IndexedDB
    const t1 = day(9, 2), t2 = day(10, 3);
    idbStore.clear();
    idbStore.set('clip-' + t1, { type: 'audio/webm', buf: new Uint8Array([1, 2, 3, 4, 5]).buffer });
    idbStore.set('full-' + t2, { type: 'audio/webm', buf: new Uint8Array(70000).fill(7).buffer });
    const sounds = {
      [iso2(9)]: { rec: day(8, 23), start: day(8, 23), end: day(9, 7), snoreMin: 12, noise: 3, partial: false, clips: [{ id: 'clip-' + t1, t: t1, kind: 'snore', peak: 20 }], segs: [], timeline: [] },
      [iso2(10)]: { rec: day(9, 23), start: day(9, 23), end: day(10, 7), snoreMin: 0, noise: 1, partial: false, clips: [], segs: [{ id: 'full-' + t2, t: t2, end: t2 + 600000 }], timeline: [] }
    };
    setData({ nights: [{ date: iso2(10), quality: 4, duration: 7.5, latency: 10, wakes: 0, energy: 4 }], sounds });
    fakeNow = day(11, 9);
    blobs = [];
    click({ act: 'settings' }); click({ act: 'export' }); await settle();
    const zip = blobs.find(b => b.type === 'application/zip');
    assert.ok(zip, 'záloha nie je ZIP');
    assert.ok(els['#toast'].textContent.includes('Obsahuje 2 nahrávky'), els['#toast'].textContent);
    const raw = Buffer.from(await zip.arrayBuffer());
    assert.strictEqual(raw.readUInt32LE(0), 0x04034b50, 'chýba hlavička ZIP');
    assert.ok(raw.includes('sleep-detective.json') && raw.includes('nahravky/' + iso2(9) + '/clip-' + t1 + '.webm') && raw.includes('nahravky/' + iso2(10) + '/full-' + t2 + '.webm'), 'v ZIP chýbajú súbory');
    // ZIP overíme aj nezávislým čítačom: CRC32 súborov musí sedieť (inak by ho iné programy odmietli)
    const zlib = require('zlib');
    let p = raw.length - 22; while (raw.readUInt32LE(p) !== 0x06054b50) p--;
    const n = raw.readUInt16LE(p + 10); let c = raw.readUInt32LE(p + 16);
    for (let i = 0; i < n; i++) {
      const crc = raw.readUInt32LE(c + 16), size = raw.readUInt32LE(c + 20), nl = raw.readUInt16LE(c + 28), lo = raw.readUInt32LE(c + 42);
      const start = lo + 30 + raw.readUInt16LE(lo + 26) + raw.readUInt16LE(lo + 28);
      if (zlib.crc32) assert.strictEqual(zlib.crc32(raw.subarray(start, start + size)), crc, 'zlá CRC32 pre ' + raw.toString('utf8', c + 46, c + 46 + nl));
      c += 46 + nl;
    }
    click({ act: 'close' });
    // dáta aj nahrávky zmizli (napr. nový telefón), obnova zo ZIP ich vráti
    setData({});
    idbStore.clear();
    listeners.change({ target: { id: 'import-file', files: [zip] } }); await settle();
    assert.ok(modal().innerHTML.includes('2 nahrávky'), 'potvrdenie neuvádza nahrávky: ' + modal().innerHTML);
    click({ act: 'modalOk' }); await settle(); await settle();
    assert.deepStrictEqual([...new Uint8Array(idbStore.get('clip-' + t1).buf)], [1, 2, 3, 4, 5], 'ukážka sa neobnovila');
    assert.strictEqual(idbStore.get('full-' + t2).buf.byteLength, 70000, 'časť celej noci sa neobnovila');
    assert.strictEqual(data().sounds[iso2(9)].clips.length, 1, 'odkaz na ukážku sa stratil');
    assert.strictEqual(data().sounds[iso2(10)].segs.length, 1, 'odkaz na časť noci sa stratil');
    assert.ok(els['#toast'].textContent.includes('Dáta sú obnovené zo zálohy, nahrávky: 2.'), els['#toast'].textContent);
    // staršia záloha .json (bez nahrávok) sa dá obnoviť ďalej
    const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'zaloha-test-7dni.json'), 'utf8'));
    listeners.change({ target: { id: 'import-file', files: [new Blob([JSON.stringify(old)], { type: 'application/json' })] } }); await settle();
    assert.ok(modal().innerHTML.includes('bez zvukových nahrávok'), 'staršia záloha sa neotvorila');
    click({ act: 'modalCancel' });
    // poškodený ZIP nič nezmení
    listeners.change({ target: { id: 'import-file', files: [new Blob(['PK-nie-je-zip'])] } }); await settle();
    assert.ok(modal().innerHTML.includes('nepodarilo načítať'), 'poškodený ZIP nevypísal chybu');
    click({ act: 'modalOk' });
    assert.strictEqual(data().sounds[iso2(9)].clips.length, 1);
  });
  URL.createObjectURL = realCreate;

  await at('natívna appka (Capacitor): zdieľanie súborov, zapnutá obrazovka, tlačidlo Späť', async () => {
    const calls = [];
    const docs = new Map();   // falošný súborový systém: "DIRECTORY:cesta" -> { data, mtime }
    let back = null;
    window.Capacitor = { isNativePlatform: () => true, Plugins: {
      Filesystem: {
        requestPermissions: async () => ({ publicStorage: 'granted' }),
        writeFile: async o => {
          calls.push(['write', o.path, o.directory, o.data.length > 0]);
          docs.set(o.directory + ':' + o.path, { data: o.data, mtime: Date.now() });
          return { uri: 'file:///' + o.directory + '/' + o.path };
        },
        readdir: async o => {
          const pre = o.directory + ':' + o.path + '/';
          const files = [...docs.entries()].filter(([k]) => k.startsWith(pre)).map(([k, v]) => ({ name: k.slice(pre.length), type: 'file', mtime: v.mtime, size: v.data.length }));
          if (!files.length) throw new Error('Directory does not exist');
          return { files };
        },
        appendFile: async o => { const f = docs.get(o.directory + ':' + o.path); f.data += o.data; f.mtime = Date.now(); },
        readFile: async o => { const f = docs.get(o.directory + ':' + o.path); if (!f) throw new Error('File does not exist'); return { data: f.data }; },
        rmdir: async o => { calls.push(['rmdir', o.path]); },
        getUri: async o => ({ uri: 'file:///storage/emulated/0/Documents/' + encodeURI(o.path) }),
        deleteFile: async o => { if (global.failDel) throw new Error('not allowed'); calls.push(['delete', o.path]); docs.delete(o.directory + ':' + o.path); }
      },
      Share: { share: async o => { calls.push(['share', o.files[0]]); } },
      KeepAwake: { keepAwake: async () => { calls.push(['awake']); }, allowSleep: async () => { calls.push(['sleep']); } },
      App: { addListener: (ev, fn) => { if (ev === 'backButton') back = fn; }, minimizeApp: async () => { calls.push(['minimize']); } }
    } };
    const ua = navigator.userAgent;
    navigator.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)';   // v natívnej appke na iPhone sa nemá ponúkať „Pridať na plochu“
    store['sleepDetective.settings.v1'] = JSON.stringify({ recNotice: true });
    new Function(script)();
    navigator.userAgent = ua;
    await settle();
    assert.ok(calls.some(c => c[0] === 'rmdir' && c[1] === 'export'), 'pri štarte sa nevyčistili staré exporty');
    assert.ok(!view().includes('Pridaj si appku na plochu'), 'natívna appka ponúka inštaláciu');
    assert.ok(typeof back === 'function', 'chýba obsluha tlačidla Späť');

    calls.length = 0;
    // Stiahnuť zálohu a Obnoviť zo zálohy používajú ten istý priečinok Dokumenty/SpitalikSleep
    store['sleepDetective.data.v2'] = JSON.stringify({ nights: [{ date: '2027-01-08', quality: 4, duration: 7.5, latency: 10, wakes: 0, energy: 4 }, { date: '2027-01-09', quality: 3, duration: 6.5, latency: 22, wakes: 1, energy: 3 }], evenings: {}, sounds: {} });
    winListeners.storage({ key: 'sleepDetective.data.v2' });
    click({ act: 'settings' });
    assert.ok(sheet().includes('Zálohy sa ukladajú do priečinka Dokumenty/SpitalikSleep'), 'nastavenia neuvádzajú priečinok záloh');
    click({ act: 'import' }); await settle();
    assert.ok(sheet().includes('V priečinku zatiaľ nie je žiadna záloha'), 'prázdny priečinok záloh');
    click({ act: 'settings' }); click({ act: 'export' }); await settle();
    const w = calls.find(c => c[0] === 'write');
    assert.ok(w && /^SpitalikSleep\/spitalik-sleep-\d{4}-\d\d-\d\d\.zip$/.test(w[1]) && w[2] === 'DOCUMENTS' && w[3], 'záloha sa nezapísala: ' + JSON.stringify(calls));
    assert.ok(!calls.some(c => c[0] === 'share'), 'záloha sa má uložiť do priečinka, nie zdieľať');
    assert.ok(els['#toast'].textContent.includes('Dokumenty/SpitalikSleep/spitalik-sleep-'), 'toast neuvádza, kam sa záloha uložila');
    const name = w[1].split('/')[1];
    const before = data().nights.length;
    assert.ok(before > 0, 'test potrebuje záznamy v zálohe');
    click({ act: 'import' }); await settle();
    assert.ok(sheet().includes('data-name="' + name + '"'), 'uložená záloha chýba v zozname na obnovenie');
    assert.ok(sheet().includes('Celá cesta:') && sheet().includes('/storage/emulated/0/Documents/SpitalikSleep'), 'chýba celá cesta k priečinku záloh');
    assert.ok(sheet().includes('data-act="delBackup" data-name="' + name + '"'), 'pri zálohe chýba vymazanie');
    assert.ok(sheet().includes('Vybrať súbor z iného miesta'));
    store['sleepDetective.data.v2'] = JSON.stringify({ nights: [], evenings: {}, sounds: {} });   // dáta sa medzitým zmenili
    winListeners.storage({ key: 'sleepDetective.data.v2' });
    click({ act: 'importNative', name }); await settle();
    assert.ok(modal().innerHTML.includes('Obnoviť zo zálohy?'), 'chýba potvrdenie obnovenia');
    click({ act: 'modalOk' }); await settle();
    assert.strictEqual(data().nights.length, before, 'záloha z priečinka sa neobnovila');
    click({ act: 'importNative', name: '../hack.json' }); await settle();
    assert.ok(modal().hidden, 'cesta mimo priečinka záloh sa nesmie otvoriť');
    // vymazanie zálohy: najprv systém nedovolí (záloha z predchádzajúcej inštalácie), potom áno
    click({ act: 'import' }); await settle();
    click({ act: 'delBackup', name: '../hack.zip' });
    assert.ok(modal().hidden, 'vymazanie mimo priečinka záloh');
    global.failDel = true;
    click({ act: 'delBackup', name }); await settle();
    assert.ok(modal().innerHTML.includes('Vymazať zálohu?') && modal().innerHTML.includes(name), 'chýba potvrdenie vymazania zálohy');
    click({ act: 'modalOk' }); await settle();
    assert.ok(modal().innerHTML.includes('Zálohu sa nepodarilo vymazať') && modal().innerHTML.includes('Dokumenty/SpitalikSleep'), 'chýba hláška o neúspešnom vymazaní');
    assert.ok(docs.has('DOCUMENTS:SpitalikSleep/' + name));
    click({ act: 'modalOk' });
    global.failDel = false;
    click({ act: 'delBackup', name }); await settle();
    click({ act: 'modalOk' }); await settle(); await settle();
    assert.ok(!docs.has('DOCUMENTS:SpitalikSleep/' + name) && calls.some(c => c[0] === 'delete' && c[1] === 'SpitalikSleep/' + name), 'záloha sa nevymazala');
    assert.ok(els['#toast'].textContent.includes('Záloha je vymazaná') && sheet().includes('V priečinku zatiaľ nie je žiadna záloha'), 'zoznam záloh sa po vymazaní neobnovil');
    // premenovanie (predtým Sleep Detective): zálohy zo starého priečinka SleepDetective sa dajú obnoviť aj vymazať
    const OLD = 'sleep-detective-2027-01-05.json';
    const oldJson = JSON.stringify({ app: 'sleep-detective', exported: '2027-01-05T08:00:00Z', data: { nights: [{ date: '2027-01-05', quality: 2, duration: 5.5, latency: 40, wakes: 2, energy: 2 }], evenings: {}, sounds: {} } });
    docs.set('DOCUMENTS:SleepDetective/' + OLD, { data: Buffer.from(oldJson).toString('base64'), mtime: Date.now() });
    click({ act: 'import' }); await settle();
    assert.ok(sheet().includes('data-name="' + OLD + '" data-dir="SleepDetective"'), 'stará záloha zo SleepDetective chýba v zozname');
    click({ act: 'importNative', name: OLD, dir: 'SleepDetective' }); await settle();
    assert.ok(modal().innerHTML.includes('Obnoviť zo zálohy?'), 'stará záloha sa neotvorila');
    click({ act: 'modalOk' }); await settle();
    assert.ok(data().nights.length === 1 && data().nights[0].date === '2027-01-05', 'stará záloha sa neobnovila');
    // podvrhnutý priečinok: použije sa priečinok záloh, nie cesta z tlačidla
    calls.length = 0;
    click({ act: 'import' }); await settle();
    click({ act: 'delBackup', name: OLD, dir: '../../Download' }); await settle();
    click({ act: 'modalOk' }); await settle(); await settle();
    click({ act: 'delBackup', name: OLD, dir: 'SleepDetective' }); await settle();
    click({ act: 'modalOk' }); await settle(); await settle();
    const dels = calls.filter(c => c[0] === 'delete').map(c => c[1]);
    assert.deepStrictEqual(dels, ['SpitalikSleep/' + OLD, 'SleepDetective/' + OLD], 'mazanie mimo priečinkov záloh: ' + JSON.stringify(dels));
    assert.ok(!docs.has('DOCUMENTS:SleepDetective/' + OLD), 'stará záloha sa nevymazala');
    click({ act: 'settings' });
    back();
    assert.strictEqual(els['#sheet'].hidden, true, 'Späť nezavrelo nastavenia');

    calls.length = 0;
    click({ tab: 'case' }); click({ act: 'report' });
    assert.ok(sheet().includes('Zdieľať prehľad') && !sheet().includes('Vytlačiť'), 'v natívnej appke nemá byť tlač');
    click({ act: 'printReport' }); await settle();
    assert.ok(calls.some(c => c[0] === 'write' && /prehlad-.*\.html$/.test(c[1])), 'prehľad sa nezapísal ako HTML');
    back(); back();
    assert.strictEqual(els['#sheet'].hidden, true);

    calls.length = 0;
    fakeNow = new RealDate(2027, 1, 3, 23, 0, 0).getTime();
    click({ tab: 'today' });
    click({ act: 'startNight' }); await settle();
    assert.ok(calls.some(c => c[0] === 'awake'), 'obrazovka sa nedrží zapnutá (KeepAwake)');
    assert.ok(els['#n-tip'].textContent.includes('obrazovka zostane zapnutá'), 'nočná obrazovka hlási chýbajúci zámok obrazovky: ' + els['#n-tip'].textContent);
    for (let i = 0; i < 700; i++) { fakeNow += 100; tickAll(); }
    back();
    assert.strictEqual(els['#night'].hidden, false, 'Späť počas záznamu zavrelo nočnú obrazovku');
    assert.ok(els['#toast'].textContent.includes('Ukončiť záznam'));
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle();
    assert.ok(calls.some(c => c[0] === 'sleep'), 'po skončení záznamu sa obrazovka neuvoľnila');
    click({ act: 'close' });
    back();
    assert.ok(calls.some(c => c[0] === 'minimize'), 'Späť na úvodnej obrazovke má appku odložiť');
    delete window.Capacitor;
  });

  await at('natívny Android: nočný záznam beží na pozadí (služba na popredí), ukončenie z upozornenia', async () => {
    const calls = [];
    let stopFromNotification = null, failStart = false, bgOpts = null;
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
      KeepAwake: { keepAwake: async () => { calls.push('awake'); }, allowSleep: async () => { calls.push('sleep'); } },
      BackgroundRecording: {
        start: async o => { calls.push('bg-start'); bgOpts = o; if (failStart) throw new Error('nejde'); },
        stop: async () => { calls.push('bg-stop'); },
        addListener: (ev, fn) => { if (ev === 'stop') stopFromNotification = fn; }
      }
    } };
    store['sleepDetective.settings.v1'] = JSON.stringify({ recNotice: true });
    new Function(script)();
    await settle();
    assert.strictEqual(typeof stopFromNotification, 'function', 'appka nepočúva na „Ukončiť záznam“ z upozornenia');
    fakeNow = new RealDate(2027, 1, 10, 23, 0, 0).getTime();
    click({ tab: 'today' });
    click({ act: 'startNight' }); await settle();
    assert.ok(calls.includes('bg-start'), 'služba na popredí sa nespustila');
    assert.ok(bgOpts && bgOpts.title === 'Nočný záznam beží' && bgOpts.stop === 'Ukončiť záznam', 'texty upozornenia nie sú v jazyku appky');
    assert.ok(!calls.includes('awake'), 'pri zázname na pozadí sa obrazovka nemá držať zapnutá');
    assert.ok(els['#n-tip'].textContent.includes('Telefón môžeš zamknúť'), els['#n-tip'].textContent);
    for (let i = 0; i < 700; i++) { fakeNow += 100; tickAll(); }
    stopFromNotification(); await settle();
    assert.ok(calls.includes('bg-stop'), 'služba sa po ukončení nezastavila');
    assert.strictEqual(els['#night'].hidden, true, 'záznam sa z upozornenia neukončil');
    assert.ok(data().sounds['2027-02-11'], 'noc ukončená z upozornenia sa neuložila');
    click({ act: 'close' });
    // keď sa služba nedá spustiť, appka aspoň drží obrazovku zapnutú
    calls.length = 0; failStart = true;
    fakeNow = new RealDate(2027, 1, 11, 23, 0, 0).getTime();
    click({ act: 'startNight' }); await settle();
    assert.ok(calls.includes('awake'), 'bez služby sa nedrží obrazovka');
    assert.ok(!els['#n-tip'].textContent.includes('Telefón môžeš zamknúť'), 'appka tvrdí, že beží na pozadí, hoci služba nebeží');
    for (let i = 0; i < 700; i++) { fakeNow += 100; tickAll(); }
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle();
    assert.ok(!calls.includes('bg-stop'), 'nespustená služba sa nemá zastavovať');
    click({ act: 'close' });
    click({ act: 'settings' }); click({ act: 'privacy' });
    assert.ok(sheet().includes('aj keď je obrazovka zamknutá'), 'súkromie nespomína záznam na pozadí');
    click({ act: 'close' });
    delete window.Capacitor;
  });

  await at('natívny Android: šetrenie batérie – pred prvým záznamom ponuka nastavenia, v nastaveniach a po prerušení', async () => {
    const calls = [];
    let ignoring = false, vendor = 'Xiaomi';
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
      KeepAwake: { keepAwake: async () => {}, allowSleep: async () => {} },
      BackgroundRecording: {
        start: async () => { calls.push('bg-start'); }, stop: async () => {}, addListener: () => {},
        power: async () => ({ ignoring, vendor }),
        askBattery: async () => { calls.push('ask'); ignoring = true; return { ignoring, vendor }; },
        vendorSettings: async () => { calls.push('vendor'); return { ignoring, vendor }; }
      }
    } };
    store['sleepDetective.settings.v1'] = JSON.stringify({ recNotice: true });
    new Function(script)();
    await settle();
    fakeNow = new RealDate(2027, 1, 12, 23, 0, 0).getTime();
    click({ tab: 'today' });
    click({ act: 'startNight' }); await settle();
    assert.strictEqual(els['#modal'].hidden, false, 'pred prvým záznamom sa neponúklo nastavenie batérie');
    assert.ok(els['#modal'].innerHTML.includes('Bez obmedzení') && els['#modal'].innerHTML.includes('Teraz nie'), 'Xiaomi: chýba návod pre nastavenia výrobcu');
    assert.ok(!calls.includes('bg-start'), 'záznam sa spustil pred odpoveďou');
    click({ act: 'modalOk' }); await settle();
    assert.deepStrictEqual(calls.slice(0, 3), ['ask', 'vendor', 'bg-start'], 'poradie: systémové okno, nastavenia výrobcu, potom záznam: ' + calls);
    assert.ok(JSON.parse(store['sleepDetective.settings.v1']).powerAsked, 'ponuka sa nezapamätala');
    // noc s prerušením: ranný prehľad ponúkne nastavenie batérie
    for (let i = 0; i < 3000; i++) fakeNow += 100, tickAll();
    fakeNow += 30 * 60000;   // appka spala pol hodiny
    for (let i = 0; i < 3000; i++) fakeNow += 100, tickAll();
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle();
    assert.ok(sheet().includes('prerušený') && sheet().includes('data-act="fixPower"'), 'ranný prehľad po prerušení neponúka nastavenie batérie');
    calls.length = 0;
    click({ act: 'fixPower' }); await settle();
    assert.deepStrictEqual(calls, ['vendor'], 'už povolené: otvoria sa len nastavenia výrobcu');
    click({ act: 'close' });
    // druhý záznam sa už nepýta; zrušenie ponuky záznam aj tak spustí
    calls.length = 0;
    click({ act: 'startNight' }); await settle();
    assert.strictEqual(els['#modal'].hidden, true, 'ponuka sa pýta každú noc');
    assert.ok(calls.includes('bg-start'));
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle(); click({ act: 'close' });
    click({ act: 'settings' });
    assert.ok(sheet().includes('data-act="fixPower"'), 'v nastaveniach chýba nastavenie batérie');
    click({ act: 'close' });
    // iný telefón, ešte bez povolenia: „Teraz nie“ spustí záznam bez nastavení
    store['sleepDetective.settings.v1'] = JSON.stringify({ recNotice: true });
    ignoring = false; vendor = 'Google'; calls.length = 0;
    new Function(script)();
    await settle();
    click({ tab: 'today' });
    click({ act: 'startNight' }); await settle();
    assert.ok(!els['#modal'].innerHTML.includes('Bez obmedzení'), 'Google: návod pre výrobcu navyše');
    click({ act: 'modalCancel' }); await settle();
    assert.deepStrictEqual(calls, ['bg-start'], '„Teraz nie“ nemá otvárať nastavenia: ' + calls);
    click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle(); click({ act: 'close' });
    delete window.Capacitor;
  });

  await at('rozprávanie zo spánku: rozpozná sa z hlasu, uloží sa ukážka, zvuková stopa, spis, prehľad, CSV a podvrhnuté údaje', async () => {
    // čistá webová appka (predchádzajúce scenáre mohli nechať načítanú natívnu)
    delete window.Capacitor;
    setData({});
    new Function(script)();
    await settle();
    global.MediaRecorder = window.MediaRecorder = FakeMR;
    click({ act: 'settings' });
    assert.ok(sheet().includes('Ukážky rozprávania zo spánku') && /id="set-clipn-talk"[^>]*value="4"/.test(sheet()), 'predvolene 4 ukážky rozprávania');
    type('set-clipn-snore', '0'); type('set-clipn-noise', '0'); type('set-clipn-talk', '2'); type('set-clips-talk', '15');
    type('set-clips-talk', '0');
    assert.strictEqual(els['#err-talk'].hidden, false, 'neplatná dĺžka ukážky rozprávania bez chyby');
    type('set-clips-talk', '15');
    assert.strictEqual(els['#err-talk'].hidden, true);
    const st = JSON.parse(store['sleepDetective.settings.v1']);
    assert.deepStrictEqual([st.clipTalkN, st.clipTalkSec], [2, 15]);
    click({ act: 'close' });
    // noc: ticho, veta (4 slová s melódiou hlasu), ticho, ďalšia veta, stály hukot (nie je reč)
    fakeNow = new RealDate(2027, 0, 19, 23, 0, 0).getTime();
    recorded.length = 0;
    click({ tab: 'today' });
    click({ act: 'startNight' }); await flush(); await flush();
    for (let i = 0; i < 9000; i++) {
      fakeNow += 100;
      const sec = i / 10, w = sec % 2.5;
      const talking = ((sec >= 120 && sec < 130) || (sec >= 600 && sec < 607.5)) && w < 2;
      const hum = sec >= 800 && sec < 804;
      mic.amp = talking || hum ? 0.03 : 0.001; mic.low = hum; mic.mix = talking;
      mic.f0 = talking ? 120 + 35 * Math.sin(sec * 3) : hum ? 100 : 0;
      tickAll();
      if (i % 50 === 0) await flush();
      if (i === 1400) assert.strictEqual(String(els['#n-talk'].textContent), '1', 'nočná obrazovka neukazuje rozprávanie: ' + els['#n-talk'].textContent);
    }
    mic.f0 = 0; mic.amp = 0.001; mic.low = false; mic.mix = false;
    click({ act: 'askStopNight' }); click({ act: 'modalOk' });
    for (let i = 0; i < 5; i++) await flush();
    click({ act: 'close' });
    const key = '2027-01-20', s = data().sounds[key];
    assert.ok(s, 'noc sa neuložila');
    assert.strictEqual(s.talk, 2, 'epizódy rozprávania: ' + s.talk);
    assert.ok(s.talkSec >= 12 && s.talkSec <= 18, 'sekundy reči: ' + s.talkSec);
    assert.strictEqual(s.snoreMin, 0);
    assert.ok(s.noise >= 1, 'hukot má byť hluk: ' + s.noise);
    assert.ok(s.timeline.some(b => b.talk > 0), 'časová os bez reči');
    assert.strictEqual(s.clips.length, 2, 'ukážky: ' + JSON.stringify(s.clips));
    assert.ok(s.clips.every(c => c.kind === 'talk'), 'ukážky nie sú označené ako rozprávanie');
    assert.ok(recorded.length >= 2 && recorded.every(ms => ms <= 15100), 'dĺžky ukážok ' + recorded.join(','));
    // dnes a zvuková stopa noci
    fakeNow = new RealDate(2027, 0, 20, 8, 0, 0).getTime();
    click({ tab: 'today' });
    assert.ok(view().includes('2 epizódy rozprávania'), 'dnešná karta zvuku bez rozprávania');
    click({ act: 'soundReport', key }); await flush();
    assert.ok(sheet().includes('Rozprávanie zo spánku: 2 epizódy rozprávania, spolu asi'), 'zvuková stopa bez rozprávania');
    assert.ok(sheet().includes('class="t-mid">rozprávanie</span>') && sheet().includes('b-talk'), 'ukážka alebo graf bez rozprávania');
    assert.ok(sheet().includes('nerozlíši, kto hovorí'), 'chýba upozornenie, že appka nerozlíši hovoriaceho');
    click({ act: 'close' });
    // spis: noci so zvukom za 30 dní, posledné noci s rozprávaním ako odkazy na zvukovú stopu
    const tl = n => Array.from({ length: n }, () => ({ peak: 5, snore: 0, noise: 1, talk: 0 }));
    const snd = (d, talk) => ({ rec: day(d - 1, 23), start: day(d - 1, 23), end: day(d, 7), snoreMin: 3, noise: 4, talk, talkSec: talk * 6, timeline: tl(96), partial: false, clips: [] });
    setData({ sounds: { [iso2(7)]: snd(7, 0), [iso2(8)]: snd(8, 2), [iso2(9)]: snd(9, 1),
      // podvrhnuté údaje (napr. zo zálohy)
      [iso2(10)]: Object.assign(snd(10, 0), { talk: '<img src=x onerror=alert(1)>', talkSec: -5, timeline: [{ peak: 1, snore: 0, noise: 0, talk: 'zle' }], clips: [{ id: 'clip-1', t: day(10, 2), kind: '<b>x</b>', peak: 3 }] }) } });
    fakeNow = day(10, 9);
    click({ tab: 'case' });
    assert.ok(view().includes('Rozprávanie zo spánku · 4 noci so zvukom'), 'chýba karta rozprávania v spise');
    assert.ok(view().includes('Appka zachytila rozprávanie v 2 z 4 nocí, spolu 3 epizódy rozprávania.'), view().match(/Appka zachytila[^<]*/));
    assert.ok(view().includes('data-act="soundReport" data-key="' + iso2(9) + '"'), 'chýba odkaz na noc s rozprávaním');
    assert.ok(!/<img|onerror/.test(view()), 'podvrhnutý text v spise');
    click({ act: 'soundReport', key: iso2(10) }); await flush();
    assert.ok(sheet().includes('class="muted">hluk</span>') && !sheet().includes('<b>x'), 'neznámy druh ukážky');
    assert.ok(!sheet().includes('Rozprávanie zo spánku:') && !sheet().includes('b-talk') && !/onerror|-5 s|zle/.test(sheet()), 'podvrhnuté údaje o rozprávaní sa zobrazili');
    click({ act: 'close' });
    // prehľad pre lekára a CSV
    click({ act: 'report' });
    assert.ok(/Nocí s rozprávaním zo spánku<\/th><td>2</.test(sheet()) && /Epizód rozprávania spolu<\/th><td>3</.test(sheet()), 'prehľad bez rozprávania: ' + (sheet().match(/rozpráv[^<]*<\/th><td>[^<]*/g) || []).join(' | '));
    assert.ok(sheet().includes('<th>Reč</th>'), 'tabuľka po nociach bez stĺpca reči');
    click({ act: 'close' });
    blobs = [];
    const realURL = URL.createObjectURL;
    URL.createObjectURL = b => { blobs.push(b); return 'blob:x'; };
    click({ act: 'exportCsv' }); await flush();
    URL.createObjectURL = realURL;
    const lines = (await blobs[0].text()).trim().split(/\r\n/);
    assert.ok(lines[0].includes(';Zvuky (počet);Rozprávanie (epizódy);Hmotnosť (kg)'), 'hlavička CSV');
    assert.ok(lines.some(l => l.startsWith(iso2(8)) && l.endsWith(';3;4;2;')), 'riadok CSV s rozprávaním: ' + lines.filter(l => l.startsWith(iso2(8))));
    click({ act: 'close' });
    // ochrana súkromia spomína rozprávanie
    click({ act: 'settings' }); click({ act: 'privacy' });
    assert.ok(sheet().includes('epizódy rozprávania zo spánku'), 'súkromie nespomína rozprávanie');
    click({ act: 'close' });
  });

  await at('natívny Android: mikrofón počúva služba (nie WebView), snímky po dávkach, ukážky a celá noc z AAC, obnova po páde WebView', async () => {
    // HyperOS ukončí proces WebView, ktorý pri zhasnutej obrazovke minie > 2 % procesora – mikrofón preto číta služba
    const S = window.SleepSound, N = 2048, td = new Float32Array(N), fd = new Float32Array(N / 2);
    // low: tón 150 Hz (chrápanie), 'mix': 150 Hz + 2,5 kHz (reč), inak 2,5 kHz
    const snap = (amp, low) => { for (let i = 0; i < N; i++) { const a = Math.sin(2 * Math.PI * 150 * i / 48000), b = Math.sin(2 * Math.PI * 2500 * i / 48000); td[i] = amp * 1.41 * (low === 'mix' ? (a + b) / 1.41 : low ? a : b); } S.spectrumDb(td, fd); return [S.levelDb(td), S.lowRatio(fd, 48000, N)]; };
    const QUIET = snap(0.001, false), SNORE = snap(0.02, true);
    const ticks = { t: [], db: [], low: [], f0: [] };
    const hear = (sec, snoring) => { for (let i = 0; i < sec * 10; i++) { fakeNow += 100; const v = snoring && (i / 10) % 4 < 1.2 ? SNORE : QUIET; ticks.t.push(fakeNow); ticks.db.push(v[0]); ticks.low.push(v[1]); ticks.f0.push(0); } };
    // reč: výšku hlasu počíta služba (f0 v Hz), slová po 2 s s krátkymi pauzami
    const SPEAK = snap(0.02, 'mix');
    const speak = sec => { for (let i = 0; i < sec * 10; i++) { fakeNow += 100; const on = (i / 10) % 2.5 < 2, v = on ? SPEAK : QUIET; ticks.t.push(fakeNow); ticks.db.push(v[0]); ticks.low.push(v[1]); ticks.f0.push(on ? 120 + 30 * Math.sin(i / 3) : 0); } };
    // vyzdvihovanie snímok ide cez setTimeout (1–10 s): spúšťame ho ručne
    const realST = global.setTimeout, polls = [];
    global.setTimeout = window.setTimeout = (fn, ms) => ms >= 1000 && ms <= 10000 ? (polls.push(fn), -1) : realST(fn, ms);
    const runPolls = async () => { polls.splice(0).forEach(f => f()); for (let i = 0; i < 4; i++) await settle(); };
    const realGum = navigator.mediaDevices.getUserMedia;
    let gum = 0;
    navigator.mediaDevices.getUserMedia = async () => { gum++; throw new Error('mikrofón nedostupný'); };
    let cap = null, segs = [], err = null, denyMic = false, fgsFail = false;
    const calls = [], clipsAsked = [];
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
      KeepAwake: { keepAwake: async () => { calls.push('awake'); }, allowSleep: async () => {} },
      BackgroundRecording: {
        start: async o => { calls.push('start'); if (denyMic) { const e = new Error('denied'); e.code = 'mic'; throw e; } cap = { rec: o.rec, keep: o.keep, full: o.full, kbps: o.kbps, capture: o.capture, title: o.title }; return { capture: true }; },
        stop: async () => { calls.push('stop'); cap = null; },
        addListener: () => {},
        status: async () => cap ? { capture: true, running: true, rec: cap.rec, full: cap.full } : { capture: false },
        drain: async ({ from }) => { if (fgsFail) { const e = new Error('fgs'); e.code = 'fgs'; throw e; } if (!cap) throw new Error('none'); return { from, t: ticks.t.slice(from), db: ticks.db.slice(from), low: ticks.low.slice(from), f0: ticks.f0.slice(from), sr: 48000, running: !err, error: err, screen: true, segs: segs.slice() }; },
        clip: async ({ from, to }) => { clipsAsked.push([from, to]); return { data: Buffer.from('m4a-ukazka').toString('base64'), mime: 'audio/mp4' }; },
        segment: async ({ t }) => { segs = segs.filter(g => g.t !== t); return { data: Buffer.from('m4a-cela-noc').toString('base64'), mime: 'audio/mp4' }; },
        finish: async () => { calls.push('finish'); }
      }
    } };
    try {
      store['sleepDetective.settings.v1'] = JSON.stringify({ recNotice: true, powerAsked: true, soundAudio: true, soundFull: true, clipKbps: 32, clipSnoreN: 12, clipTalkN: 0 });
      new Function(script)();
      await settle();
      fakeNow = new RealDate(2027, 2, 1, 23, 0, 0).getTime();
      click({ tab: 'today' });
      click({ act: 'startNight' }); await settle();
      assert.ok(cap && cap.capture === true && cap.keep === true && cap.full === true && cap.kbps === 32 && typeof cap.rec === 'number', 'služba nemá počúvať: ' + JSON.stringify(cap));
      assert.strictEqual(cap.title, 'Nočný záznam beží', 'texty upozornenia nie sú v jazyku appky');
      assert.strictEqual(gum, 0, 'mikrofón sa nemá otvárať vo WebView');
      assert.strictEqual(els['#night'].hidden, false);
      assert.ok(!calls.includes('awake'), 'so službou sa obrazovka nemá držať zapnutá');
      const start = cap.rec;
      hear(60, false); hear(300, true); hear(30, false); speak(10); hear(30, false);
      await runPolls();
      assert.strictEqual(String(els['#n-talk'].textContent), '1', 'rozprávanie z výšky hlasu zo služby: ' + els['#n-talk'].textContent);
      assert.ok(Number(els['#n-snore'].textContent) >= 3, 'nočná obrazovka neukazuje chrápanie zo služby: ' + els['#n-snore'].textContent);
      assert.ok(clipsAsked.length >= 1 && clipsAsked.every(([a, b]) => b > a && b - a <= 11000), 'ukážky sa nevypýtali zo služby: ' + JSON.stringify(clipsAsked));
      const clipIds = [...idbStore.keys()].filter(k => k.startsWith('clip-') && idbStore.get(k).type === 'audio/mp4');
      assert.ok(clipIds.length >= 1, 'ukážka zo služby sa neuložila');
      // hotová časť celej noci
      segs.push({ t: start, end: fakeNow });
      await runPolls();
      assert.ok(idbStore.get('full-' + start) && idbStore.get('full-' + start).type === 'audio/mp4', 'časť celej noci sa nevyzdvihla');
      assert.strictEqual(segs.length, 0);
      const key = '2027-03-02';
      assert.ok(data().sounds[key] && data().sounds[key].partial, 'rozpracovaná noc sa priebežne neukladá');
      // systém ukončil proces WebView: appka sa znova načíta, služba medzitým počúva ďalej
      polls.length = 0;
      hear(120, true);
      new Function(script)();
      await settle(); await runPolls();
      assert.strictEqual(els['#night'].hidden, false, 'appka po obnovení nenadviazala na záznam');
      assert.ok(data().sounds[key].partial && !data().sounds[key].interrupted, 'noc, ktorú služba ďalej počúva, je označená ako prerušená');
      assert.strictEqual(gum, 0);
      hear(60, false);
      await runPolls();
      click({ act: 'askStopNight' }); click({ act: 'modalOk' });
      for (let i = 0; i < 4; i++) await settle();
      assert.ok(calls.indexOf('finish') >= 0 && calls.indexOf('finish') < calls.lastIndexOf('stop'), 'služba sa neukončila v poradí finish → stop: ' + calls);
      const s = data().sounds[key];
      assert.ok(s && !s.partial && !s.interrupted && s.rec === start, 'noc sa neuložila ako jeden celý záznam');
      assert.ok(s.snoreMin >= 4, 'chrápanie pred aj po obnovení: ' + s.snoreMin);
      assert.strictEqual(s.talk, 1, 'rozprávanie zo služby sa neuložilo: ' + s.talk);
      assert.ok(s.end - start >= 9 * 60000, 'záznam nepokrýva celú noc: ' + (s.end - start));
      const ids = s.clips.map(c => c.id);
      assert.ok(ids.length >= 1 && new Set(ids).size === ids.length, 'ukážky sa po obnovení zdvojili: ' + ids);
      assert.ok(clipIds.every(id => ids.includes(id)), 'ukážky spred obnovenia sa stratili: ' + clipIds + ' / ' + ids + ' / ' + JSON.stringify(s.clips));
      assert.ok(s.segs.some(g => g.id === 'full-' + start), 'časť celej noci chýba v zázname');
      click({ act: 'close' });
      // mikrofón nepovolený
      denyMic = true;
      click({ act: 'startNight' }); await settle();
      assert.strictEqual(els['#night'].hidden, true, 'bez povolenia mikrofónu sa záznam spustil');
      assert.ok(els['#modal'].innerHTML.includes('mikrofón') || els['#modal'].innerHTML.includes('Mikrofón'), 'chýba hláška o mikrofóne');
      click({ act: 'modalOk' });
      // služba mikrofón neotvorila (drží ho iná appka): skúsi sa WebView, a keď ani to nejde, záznam sa zruší s hláškou
      denyMic = false; err = 'busy'; ticks.t.length = ticks.db.length = ticks.low.length = ticks.f0.length = 0;
      click({ act: 'startNight' }); await settle(); await runPolls();
      assert.strictEqual(gum, 1, 'pri chybe služby sa nepoužil mikrofón vo WebView');
      assert.strictEqual(els['#night'].hidden, true, 'záznam bez mikrofónu beží ďalej');
      assert.ok(calls[calls.length - 1] === 'stop', 'služba ostala bežať');
      click({ act: 'modalOk' });
      // Android nedovolil službu s mikrofónom (appka nebola na obrazovke): počúva sa vo WebView a drží sa obrazovka
      err = null; fgsFail = true; calls.length = 0;
      navigator.mediaDevices.getUserMedia = async () => { gum++; const tr = { stop() {} }; return { getTracks: () => [tr], getAudioTracks: () => [tr] }; };
      click({ act: 'startNight' }); await settle(); await runPolls();
      assert.strictEqual(gum, 2, 'bez služby sa nepoužil mikrofón vo WebView');
      assert.strictEqual(els['#night'].hidden, false, 'záznam bez služby nebeží');
      assert.ok(calls.includes('awake'), 'bez služby sa nedrží obrazovka');
      assert.ok(!els['#n-tip'].textContent.includes('Telefón môžeš zamknúť'), 'appka tvrdí, že beží na pozadí: ' + els['#n-tip'].textContent);
      for (let i = 0; i < 700; i++) { fakeNow += 100; tickAll(); }
      click({ act: 'askStopNight' }); click({ act: 'modalOk' }); await settle(); click({ act: 'close' });
    } finally {
      global.setTimeout = window.setTimeout = realST;
      navigator.mediaDevices.getUserMedia = realGum;
      delete window.Capacitor;
    }
  });

  await at('hlavička: nastavenia vľavo, vpravo „i“ s popisom aplikácie', async () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const bar = html.slice(html.indexOf('<header class="appbar">'), html.indexOf('</header>'));
    assert.ok(bar.indexOf('data-act="settings"') < bar.indexOf('class="brand"') && bar.indexOf('class="brand"') < bar.indexOf('data-act="about"'), 'poradie v hlavičke: nastavenia – názov – i');
    click({ act: 'about' });
    const s = sheet();
    assert.ok(s.includes('O aplikácii') && s.includes('Spitalik Sleep') && s.includes('Ako to funguje') && s.includes('Nočný záznam'), 'popis aplikácie: nadpisy');
    ['Dnes', 'Záznam', 'Spis', 'Experimenty'].forEach(t => assert.ok(s.includes('<b>' + t + '</b>'), 'popis záložky ' + t));
    assert.ok(s.includes('data-act="privacy"') && s.includes('nie je zdravotnícka pomôcka'), 'popis aplikácie: súkromie a upozornenie');
    click({ act: 'close' });
  });

  await at('texty v nastaveniach zodpovedajú správaniu appky', async () => {
    store['sleepDetective.settings.v1'] = JSON.stringify({ autoOn: true, soundAudio: true, soundFull: true, fullKeepDays: 3, recNotice: true });
    new Function(script)();
    await settle();
    click({ act: 'settings' });
    assert.ok(sheet().includes('ak v tú noc už nejaký záznam bežal'), 'chýba, že sa v tú istú noc znova nespustí');
    assert.ok(sheet().includes('mimo neho sú len v zálohe'), 'text o nahrávkach nespomína zálohu');
    assert.ok(sheet().includes('Predvolená prehliadača'), 'na webe má byť „prehliadača“');
    // staré časti celej noci sa zmažú aj pri odchode z nastavení cez Ochranu súkromia
    const old = 'full-' + new RealDate(2026, 0, 1).getTime();
    idbStore.set(old, { type: 'audio/webm', buf: new ArrayBuffer(4) });
    store['sleepDetective.data.v2'] = JSON.stringify({ nights: [], evenings: {}, sounds: { '2026-01-01': { rec: 1, end: 2, snoreMin: 0, noise: 0, partial: false, clips: [], segs: [{ id: old, t: 1, end: 2 }] } } });
    winListeners.storage({ key: 'sleepDetective.data.v2' });
    click({ act: 'settings' }); click({ act: 'privacy' }); click({ act: 'close' }); await settle();
    assert.strictEqual(data().sounds['2026-01-01'].segs.length, 0, 'staré časti celej noci sa po odchode z nastavení nezmazali');
  });

  await at('jazyky: úplné slovníky, po inštalácii jazyk telefónu (inak angličtina), výber jazyka v nastaveniach', async () => {
    // všetky slovníky majú všetky kľúče, rovnaké premenné, rovnako dlhé zoznamy a tvar „other“ v množnom čísle
    const sk = SDI18N.dict('sk');
    const ph = x => [...new Set(JSON.stringify(x).match(/\{\w+\}/g) || [])].sort().join();
    assert.strictEqual(SDI18N.languages().length, 12, 'má byť 12 jazykov');
    SDI18N.languages().forEach(({ code }) => {
      const d = SDI18N.dict(code);
      assert.ok(d._dec && d._name && d._htmlLang, code + ': chýba _dec/_name/_htmlLang');
      Object.keys(d).forEach(k => assert.ok(k in sk, code + ': kľúč navyše ' + k));
      Object.keys(sk).filter(k => k[0] !== '_').forEach(k => {
        assert.ok(k in d, code + ': chýba ' + k);
        if (Array.isArray(sk[k])) assert.strictEqual(d[k].length, sk[k].length, code + ': dĺžka ' + k);
        else if (typeof sk[k] === 'object') assert.ok(d[k].other && Object.values(d[k]).every(v => v.includes('{n}')), code + ': množné číslo ' + k);
        else assert.strictEqual(ph(d[k]), ph(sk[k]), code + ': premenné v ' + k);
      });
    });
    // jazyk telefónu: prvý podporovaný z preferovaných jazykov (xx alebo xx-…), inak angličtina
    assert.strictEqual(SDI18N.detect(['de-AT', 'en-US']), 'de', 'de-AT → de');
    assert.strictEqual(SDI18N.detect(['cs-CZ', 'zh-Hant-TW', 'sk']), 'zh', 'zh-Hant-TW → zh');
    assert.strictEqual(SDI18N.detect(['SK-sk']), 'sk', 'veľké písmená');
    assert.strictEqual(SDI18N.detect(['cs-CZ', 'hu', '']), 'en', 'nepodporovaný jazyk → angličtina');
    assert.strictEqual(SDI18N.detect(['english']), 'en', 'len kód jazyka, nie začiatok slova');
    assert.strictEqual(SDI18N.detect(['enx', 'pl']), 'en', 'nepodporovaný jazyk → angličtina');
    navigator.languages = []; navigator.language = 'it-IT';
    assert.strictEqual(SDI18N.detect(), 'it', 'bez navigator.languages rozhoduje navigator.language');
    navigator.languages = ['pt-BR', 'it']; 
    assert.strictEqual(SDI18N.detect(), 'pt', 'navigator.languages má prednosť');
    delete navigator.languages; delete navigator.language;
    // čistá inštalácia na nemeckom telefóne: appka začne po nemecky
    forceSk = false;
    Object.keys(store).forEach(k => delete store[k]);
    delete window.Capacitor;
    navigator.languages = ['de-AT', 'en-US'];
    SDI18N.setLang(SDI18N.DEFAULT);
    new Function(script)();
    await settle();
    assert.strictEqual(SDI18N.lang(), 'de', 'jazyk telefónu sa nepoužil');
    assert.ok(view().includes(SDI18N.dict('de').how1), 'úvod nie je po nemecky');
    // uložená voľba používateľa má prednosť pred jazykom telefónu
    store['sleepDetective.settings.v1'] = JSON.stringify({ lang: 'fr' });
    SDI18N.setLang(SDI18N.DEFAULT);
    new Function(script)();
    await settle();
    assert.strictEqual(SDI18N.lang(), 'fr', 'jazyk telefónu prepísal uloženú voľbu');
    delete navigator.languages;
    // čistá inštalácia, jazyk telefónu appka nepozná: angličtina
    Object.keys(store).forEach(k => delete store[k]);
    SDI18N.setLang(SDI18N.DEFAULT);   // ako pri skutočnom štarte: core.js začína v predvolenom jazyku
    new Function(script)();
    await settle();
    const en = SDI18N.dict('en'), de = SDI18N.dict('de');
    assert.strictEqual(SDI18N.lang(), 'en', 'po inštalácii nie je angličtina');
    assert.strictEqual(document.documentElement.attrs.lang, 'en');
    assert.ok(view().includes(en.how1), 'úvod nie je po anglicky');
    // výber jazyka v nastaveniach
    click({ act: 'settings' });
    assert.ok(sheet().includes('id="set-lang"') && sheet().includes('Slovenčina') && sheet().includes('Deutsch'), 'chýba výber jazyka');
    assert.ok(sheet().includes(en.appearance), 'nastavenia nie sú po anglicky');
    listeners.change({ target: { id: 'set-lang', value: 'de' } });
    assert.strictEqual(JSON.parse(store['sleepDetective.settings.v1']).lang, 'de', 'jazyk sa neuložil');
    assert.ok(sheet().includes(de.appearance) && !sheet().includes(en.appearance + '<'), 'nastavenia sa neprepli');
    click({ act: 'close' });
    assert.ok(view().includes(de.how1), 'obrazovka Dnes nie je po nemecky');
    // verdikt experimentu sa skladá v zvolenom jazyku; starší záznam s hotovým textom ostane
    setData({ closed: [
      { k: 'coffee', icon: '☕', name: 'x', from: '2027-01-01', to: '2027-01-07', tone: 't-bad', lab: 'guilty', r: { c: 'res', m: 'latency', before: 40, during: 15 } },
      { icon: '🍷', name: 'Bez alkoholu', when: '1. 1. – 7. 1.', tone: 't-good', label: 'Nepotvrdené', text: 'Starý text.' }
    ], verdicts: { coffee: { confirmed: true, r: { c: 'res', m: 'latency', before: 40, during: 15 } } } });
    click({ tab: 'exp' });
    assert.ok(view().includes(de['fac.coffee.exp']) && view().includes(de.labelGuilty), 'uzavretý prípad nie je po nemecky');
    assert.ok(view().includes('Starý text.') && view().includes('Nepotvrdené'), 'starší záznam s textom zmizol');
    // späť do slovenčiny: všetko po slovensky aj bez reštartu
    click({ act: 'settings' });
    listeners.change({ target: { id: 'set-lang', value: 'sk' } });
    click({ act: 'close' });
    assert.ok(view().includes('Bez kávy po 14:00') && view().includes('Vina potvrdená'), 'po prepnutí do slovenčiny ostali cudzie texty');
    click({ tab: 'today' });
    assert.strictEqual(document.documentElement.attrs.lang, 'sk');
    // ranný check-in po prepnutí jazyka: otázky aj možnosti v novom jazyku, nie v jazyku spustenia (angličtine)
    click({ act: 'checkin' });
    assert.ok(sheet().includes(sk.qQuality) && sheet().includes(sk.oQuality[0]), 'otázka check-inu nie je po slovensky');
    assert.ok(!sheet().includes(en.qQuality) && !sheet().includes(en.oQuality[0]), 'v check-ine ostala angličtina');
    click({ ans: '4' });
    assert.ok(sheet().includes(sk.qDuration) && sheet().includes(sk.oDuration[0]), 'druhá otázka nie je po slovensky');
    click({ act: 'close' });
    // neznámy jazyk v nastaveniach = angličtina
    store['sleepDetective.settings.v1'] = JSON.stringify({ lang: 'xx' });
    winListeners.storage({ key: 'sleepDetective.settings.v1' });
    assert.strictEqual(SDI18N.lang(), 'en');
    forceSk = true;
    store['sleepDetective.settings.v1'] = JSON.stringify({ lang: 'sk' });
    winListeners.storage({ key: 'sleepDetective.settings.v1' });
  });
  await at('úvod a záznam: check-in pred zálohou, staré dáta, doplnenie dňa, staršie noci, ikony pre čítačku', async () => {
    const evenings = {}, nights = [];
    for (let d = 1; d <= 12; d++) {
      evenings[iso2(d)] = { f: d % 3 === 0 ? { coffee: true } : {}, saved: true };
      nights.push({ date: iso2(d + 1), quality: d % 3 === 0 ? 2 : 4, duration: 7, latency: d % 3 === 0 ? 40 : 15, wakes: 1, energy: 3 });
    }
    setData({ evenings, nights });
    fakeNow = day(20, 8);   // posledný ranný záznam 13. 1., dnes 20. 1.
    store['sleepDetective.settings.v1'] = JSON.stringify({ lang: 'sk', lastBackup: null, backupSnooze: null });
    winListeners.storage({ key: 'sleepDetective.settings.v1' });
    click({ tab: 'today' });
    let v = view();
    const iCi = v.indexOf('data-act="checkin"'), iBk = v.indexOf('data-act="export"');
    assert.ok(iCi > 0 && (iBk < 0 || iCi < iBk), 'ranný check-in nie je nad zálohou');
    assert.ok(v.includes('Dní bez ranného záznamu: 7') && v.includes('data-act="pickDay"'), 'chýba upozornenie na staré dáta');
    // výber dňa: posledných 7 dní, chýbajúce označené, starší alebo budúci deň sa nedá otvoriť
    click({ act: 'pickDay' });
    assert.ok(sheet().includes('Ktoré ráno chceš zapísať?') && (sheet().match(/data-act="checkinFor"/g) || []).length === 7, 'výber dňa nemá 7 dní');
    assert.ok(sheet().includes('data-date="' + iso2(13) + '"') && sheet().includes('chýba'), 'výber dňa: chýba deň alebo označenie');
    click({ act: 'checkinFor', date: iso2(10) });
    assert.ok(!sheet().includes('class="opt'), 'otvoril sa check-in na deň mimo posledného týždňa');
    click({ act: 'checkinFor', date: iso2(21) });
    assert.ok(!sheet().includes('class="opt'), 'otvoril sa check-in na budúci deň');
    click({ act: 'checkinFor', date: iso2(16) });
    assert.ok(sheet().includes('class="opt') && sheet().includes('16. 1.'), 'check-in na doplnený deň sa neotvoril');
    answers(4, 6.5, 15, 1, 3);
    if (sheet().includes('data-act="ciFactorsDone"')) click({ act: 'ciFactorsDone' });
    click({ act: 'close' });
    assert.ok(data().nights.some(n => n.date === iso2(16)), 'doplnený deň sa neuložil');
    // záznam: odkaz na iný deň a staršie noci po 7
    click({ tab: 'log' }); click({ mode: 'morning' });
    v = view();
    assert.ok(v.includes('Iný deň') && v.includes('data-act="moreNights"'), 'chýba výber dňa alebo staršie noci');
    assert.strictEqual((v.match(/class="hist-row"/g) || []).length, 7);
    click({ act: 'moreNights' });
    assert.strictEqual((view().match(/class="hist-row"/g) || []).length, 13, 'staršie noci sa nezobrazili');
    assert.ok(!view().includes('data-act="moreNights"'), 'tlačidlo staršie noci ostalo, hoci už nie sú');
    assert.ok(view().includes('role="img" title="Káva po 14:00" aria-label="Káva po 14:00"'), 'ikona faktora nemá názov pre čítačku');
  });

  await at('spis: zbalené faktory s málo dôkazmi, istota, spolupáchatelia, trend 7/30/90', async () => {
    const evenings = {}, nights = [];
    for (let d = 1; d <= 20; d++) {
      const bad = d % 2 === 0;
      evenings[iso2(d)] = { f: bad ? (d % 4 === 0 ? { coffee: true, phone: true } : { coffee: true }) : (d % 5 === 0 ? { phone: true } : {}), saved: true };
      nights.push({ date: iso2(d + 1), quality: bad ? 2 : 4, duration: bad ? 6 : 7.5, latency: bad ? 45 : 12, wakes: bad ? 2 : 0, energy: bad ? 2 : 4 });
    }
    setData({ evenings, nights });
    fakeNow = day(22, 9);
    click({ tab: 'case' });
    const v = view();
    const iFew = v.indexOf('Čakajú na dôkazy');
    assert.ok(iFew > 0 && v.includes('<details class="few-group">'), 'faktory s málo dôkazmi nie sú zbalené');
    assert.ok(v.indexOf('data-k="alcohol"') > iFew && v.indexOf('data-k="coffee"') < iFew, 'káva (veľa dôkazov) je v zbalenej skupine alebo alkohol mimo nej');
    assert.ok(/Istota: (vysoká|stredná)/.test(v.slice(v.indexOf('data-k="coffee"'), iFew)), 'pri káve chýba istota');
    assert.ok(v.includes('rozhodne až experiment'), 'chýba upozornenie na faktory, ktoré chodia spolu');
    // trend: prepínač období
    assert.ok(v.includes('data-trend="7"') && v.includes('data-trend="30"') && v.includes('Trend · 20 nocí'), 'chýba prepínač trendu');
    assert.ok(!v.includes('data-trend="90"'), '90 nocí sa ponúka, hoci je nocí len 20');
    click({ trend: '7' });
    assert.ok(view().includes('Trend · 7 nocí') && view().includes('(predtým'), 'trend za 7 nocí nemá porovnanie');
    click({ trend: '30' });
    // detail: istota s vysvetlením
    click({ act: 'detail', k: 'coffee' });
    assert.ok(/Istota: (vysoká|stredná)/.test(sheet()) && sheet().includes('kolísanie'), 'detail nemá istotu');
    click({ act: 'close' });
  });

  await at('pripomienky v natívnej appke: povolenie, plánovanie, vynechanie zapísaných dní, jazyk, súkromie', async () => {
    let perm = 'granted';
    const scheduled = [];
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
      LocalNotifications: {
        requestPermissions: async () => ({ display: perm }),
        cancel: async o => { o.notifications.forEach(n => { const i = scheduled.findIndex(x => x.id === n.id); if (i >= 0) scheduled.splice(i, 1); }); },
        schedule: async o => { scheduled.push(...o.notifications); }
      }
    } };
    store['sleepDetective.settings.v1'] = JSON.stringify({ lang: 'sk', recNotice: true, powerAsked: true });
    setData({ nights: [{ date: iso2(10), quality: 4, duration: 7, latency: 10, wakes: 0, energy: 4 }] });
    fakeNow = day(10, 12);
    new Function(script)();
    await settle();
    assert.strictEqual(scheduled.length, 0, 'pripomienky sa plánujú bez zapnutia');
    click({ act: 'settings' });
    assert.ok(sheet().includes('id="set-remind"'), 'v nastaveniach chýbajú pripomienky');
    // zamietnuté povolenie: ostane vypnuté a appka vysvetlí prečo
    perm = 'denied';
    listeners.change({ target: { id: 'set-remind', checked: true } }); await settle();
    assert.ok(!JSON.parse(store['sleepDetective.settings.v1']).remindOn && els['#modal'].innerHTML.includes('Upozornenia sú vypnuté'), 'zamietnuté povolenie');
    click({ act: 'modalOk' });
    perm = 'granted';
    listeners.change({ target: { id: 'set-remind', checked: true } }); await settle();
    assert.ok(JSON.parse(store['sleepDetective.settings.v1']).remindOn, 'pripomienky sa nezapli');
    // 10. 1. ráno je zapísané a 8:00 už bolo: ranné od 11. 1. (6), večerné od dnes 21:30 (7)
    const morning = scheduled.filter(n => n.title === 'Ako sa ti spalo?'), evening = scheduled.filter(n => n.title === 'Čas na večerný záznam');
    assert.strictEqual(morning.length, 6, 'ranné pripomienky: ' + morning.length);
    assert.strictEqual(evening.length, 7, 'večerné pripomienky: ' + evening.length);
    assert.ok(morning.every(n => n.schedule.at.getHours() === 8) && evening.some(n => n.schedule.at.getTime() === day(10, 21, 30)), 'nesprávny čas pripomienky');
    // zmena času preplánuje
    listeners.input({ target: Object.assign(els['#set-rem-morning'], { value: '7:15' }) }); await settle();
    assert.strictEqual(JSON.parse(store['sleepDetective.settings.v1']).remindMorning, '07:15');
    assert.ok(scheduled.filter(n => n.title === 'Ako sa ti spalo?').every(n => n.schedule.at.getMinutes() === 15), 'zmena času sa neprejavila');
    listeners.input({ target: Object.assign(els['#set-rem-morning'], { value: '25:00' }) }); await settle();
    assert.strictEqual(JSON.parse(store['sleepDetective.settings.v1']).remindMorning, '07:15', 'neplatný čas sa uložil');
    listeners.input({ target: Object.assign(els['#set-rem-morning'], { value: '7:15' }) }); await settle();
    // uložený večer: dnešná večerná pripomienka odpadne
    click({ act: 'close' });
    click({ tab: 'log' }); click({ mode: 'evening' }); click({ act: 'saveEvening' }); await settle();
    assert.strictEqual(scheduled.filter(n => n.title === 'Čas na večerný záznam').length, 6, 'večerná pripomienka po zápise ostala');
    // jazyk: texty pripomienok po anglicky
    click({ act: 'settings' });
    listeners.change({ target: { id: 'set-lang', value: 'en' } }); await settle();
    assert.ok(scheduled.length && scheduled.every(n => /How did you sleep|evening log/.test(n.title)), 'pripomienky nie sú v jazyku appky');
    listeners.change({ target: { id: 'set-lang', value: 'sk' } }); await settle();
    click({ act: 'privacy' });
    assert.ok(sheet().includes('Pripomienky: časy rannej a večernej'), 'ochrana súkromia nespomína pripomienky');
    click({ act: 'close' });
    // vypnutie zruší všetky
    click({ act: 'settings' });
    listeners.change({ target: { id: 'set-remind', checked: false } }); await settle();
    assert.strictEqual(scheduled.length, 0, 'po vypnutí ostali naplánované pripomienky');
    click({ act: 'close' });
    store['sleepDetective.settings.v1'] = JSON.stringify({ lang: 'sk' });
    delete window.Capacitor;
    new Function(script)();
    await settle();
  });
  await at('licencie: knižnice tretích strán v appke, písma od IBM, nič mimo zoznamu súborov', async () => {
    const root = path.join(__dirname, '..');
    const notices = fs.readFileSync(path.join(root, 'THIRD-PARTY-NOTICES.txt'), 'utf8');
    ['Capacitor', 'AndroidX', 'Kotlin', 'Apache Cordova', 'MIT licence', 'Apache License', 'END OF TERMS AND CONDITIONS', 'Reserved Font Name "Plex"']
      .forEach(x => assert.ok(notices.includes(x), 'THIRD-PARTY-NOTICES.txt nespomína: ' + x));
    // každá knižnica natívnej appky z package.json je v zozname
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    Object.keys(pkg.dependencies).filter(d => !/\/(cli|ios|core)$/.test(d)).forEach(d => assert.ok(notices.includes(d.replace('@capacitor/android', 'Capacitor Android')), 'v licenciách chýba ' + d));
    // súbor ide do PWA (sw.js) aj do natívnej appky (build_www.js)
    assert.ok(fs.readFileSync(path.join(root, 'sw.js'), 'utf8').includes("'./THIRD-PARTY-NOTICES.txt'"), 'sw.js nemá licencie');
    assert.ok(fs.readFileSync(path.join(root, 'tools/build_www.js'), 'utf8').includes("'THIRD-PARTY-NOTICES.txt'"), 'build_www.js nemá licencie');
    // písma: každý súbor z fonts.css existuje, je v sw.js a Plex sú nezmenené súbory od IBM
    const css = fs.readFileSync(path.join(root, 'fonts/fonts.css'), 'utf8'), sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
    const urls = Array.from(css.matchAll(/url\(([^)]+)\)/g), m => m[1]);
    urls.forEach(u => { assert.ok(fs.existsSync(path.join(root, 'fonts', u)), 'chýba písmo ' + u); assert.ok(sw.includes("'./fonts/" + u + "'"), 'sw.js nemá ' + u); });
    assert.ok(urls.some(u => /^IBMPlexMono-/.test(u)) && !urls.some(u => /ibm-plex-mono-/.test(u)), 'Plex nie je zo súborov od IBM');
    // okno v appke: odkaz v Ochrane súkromia, text sa vkladá ako text (v teste bez fetch ukáže náhradnú vetu)
    click({ act: 'settings' }); click({ act: 'privacy' });
    assert.ok(sheet().includes('data-act="notices"') && sheet().includes('Capacitor, AndroidX, Kotlin'), 'v ochrane súkromia chýbajú licencie tretích strán');
    els['#notices-text'] = el('notices');
    const realFetch = global.fetch;
    global.fetch = async u => ({ ok: true, text: async () => u === 'THIRD-PARTY-NOTICES.txt' ? '<b>MIT</b>' : '' });
    click({ act: 'notices' }); await settle();
    assert.ok(sheet().includes('Licencie tretích strán') && els['#notices-text'].textContent === '<b>MIT</b>', 'licencie sa nezobrazili ako text');
    global.fetch = async () => { throw new Error('offline'); };
    click({ act: 'notices' }); await settle();
    assert.ok(els['#notices-text'].textContent.includes('THIRD-PARTY-NOTICES.txt'), 'chýba náhradná veta');
    global.fetch = realFetch;
    delete els['#notices-text'];
    click({ act: 'close' });
  });
  await at('veľkosť písma: zoznam v nastaveniach, uloží sa, hneď sa použije, podvrhnutá hodnota sa zahodí', async () => {
    click({ act: 'settings' });
    const s = sheet();
    assert.ok(s.includes('<select id="set-font">') && s.includes('Veľkosť písma'), 'v nastaveniach chýba veľkosť písma');
    assert.ok(s.includes('<option value="normal" selected>Normálne') && s.includes('>Väčšie<') && s.includes('>Najväčšie<'), 'zoznam nemá tri hodnoty');
    assert.ok(s.indexOf('set-font') > s.indexOf('data-theme-set'), 'veľkosť písma nie je pod vzhľadom');
    listeners.change({ target: { id: 'set-font', value: 'xlarge' } });
    assert.strictEqual(JSON.parse(store['sleepDetective.settings.v1']).fontSize, 'xlarge');
    assert.strictEqual(document.documentElement.attrs['data-font'], 'xlarge', 'veľkosť sa nepoužila hneď');
    listeners.change({ target: { id: 'set-font', value: '"><img src=x>' } });
    assert.strictEqual(document.documentElement.attrs['data-font'], 'normal', 'neznáma hodnota sa použila');
    click({ act: 'close' });
    // z úložiska (napr. po obnove zálohy): len známe hodnoty
    store['sleepDetective.settings.v1'] = JSON.stringify({ lang: 'sk', fontSize: 'large' });
    winListeners.storage({ key: 'sleepDetective.settings.v1' });
    assert.strictEqual(document.documentElement.attrs['data-font'], 'large', 'veľkosť z nastavení sa nenačítala');
    store['sleepDetective.settings.v1'] = JSON.stringify({ lang: 'sk', fontSize: 'huge' });
    winListeners.storage({ key: 'sleepDetective.settings.v1' });
    assert.strictEqual(document.documentElement.attrs['data-font'], 'normal', 'podvrhnutá veľkosť sa použila');
    // CSS zväčší obsah, nie lišty; boot.js ju nastaví pred vykreslením
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(/html\[data-font="large"\][^{]*#view[^{]*\{ zoom: 1\.15; \}/.test(html) && /html\[data-font="xlarge"\][^{]*\{ zoom: 1\.3; \}/.test(html), 'chýba CSS veľkosti písma');
    assert.ok(/data-font/.test(fs.readFileSync(path.join(__dirname, '..', 'boot.js'), 'utf8')), 'boot.js nenastaví veľkosť pred vykreslením');
    store['sleepDetective.settings.v1'] = JSON.stringify({ lang: 'sk' });
    winListeners.storage({ key: 'sleepDetective.settings.v1' });
  });

  await at('natívny Android: príčina prerušeného záznamu (aktualizácia WebView) a tip na noc bez internetu', async () => {
    const end = new RealDate(2027, 2, 10, 0, 14, 17).getTime();
    let asked = 0;
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
      KeepAwake: { keepAwake: async () => {}, allowSleep: async () => {} },
      BackgroundRecording: {
        start: async () => {}, stop: async () => {}, addListener: () => {}, status: async () => ({ capture: false }),
        power: async () => ({ ignoring: true, vendor: 'xiaomi' }),
        exits: async () => { asked++; return { list: [
          { t: end - 3 * 3600000, reason: 13, desc: 'OneKeyClean' },                                   // pred záznamom – nepatrí k nemu
          { t: end + 70000, reason: 16, desc: 'stop com.google.android.webview due to installPackageLI' }
        ] }; }
      }
    } };
    const night = (rec, e, extra) => Object.assign({ rec, start: rec, end: e, snoreMin: 0, episodes: 0, noise: 3, gapMin: 0, partial: true, clips: [], segs: [], timeline: [] }, extra);
    store['sleepDetective.data.v2'] = JSON.stringify({ nights: [], evenings: {}, exp: null, verdicts: {}, closed: [], custom: [], sounds: {
      '2027-03-10': night(new RealDate(2027, 2, 9, 23, 37).getTime(), end),
      '2027-03-09': night(new RealDate(2027, 2, 8, 23, 0).getTime(), new RealDate(2027, 2, 9, 6, 0).getTime(), { partial: false, interrupted: true, cause: '<img src=x>', causeAt: 'x' })
    } });
    store['sleepDetective.settings.v1'] = JSON.stringify({ recNotice: true, lang: 'sk' });
    fakeNow = new RealDate(2027, 2, 10, 8, 0).getTime();
    new Function(script)();
    await settle();
    assert.ok(asked >= 1, 'appka sa systému nespýtala na dôvod ukončenia');
    const s = data().sounds['2027-03-10'];
    assert.ok(s.interrupted && s.cause === 'webview' && s.causeAt === end + 70000, 'príčina sa neuložila: ' + JSON.stringify({ c: s.cause, t: s.causeAt }));
    const old = data().sounds['2027-03-09'];
    assert.ok(!('cause' in old) && !('causeAt' in old), 'podvrhnutá príčina prešla kontrolou');
    click({ tab: 'today' });
    assert.ok(view().includes('Záznam sa ukončil o 0:15: Obchod Play aktualizoval Android System WebView'), 'Dnes neukazuje príčinu');
    click({ act: 'soundReport', key: '2027-03-10' });
    assert.ok(sheet().includes('Android System WebView') && sheet().includes('režim lietadlo'), 'detail noci nemá príčinu alebo radu');
    assert.ok(!sheet().includes('Povoľ jej beh na pozadí'), 'pri aktualizácii nemá radiť šetrenie batérie');
    assert.ok(!sheet().includes('Appka bola asi zatvorená'), 'ostal všeobecný text');
    click({ act: 'close' });
    // večer: tip na noc bez internetu pri karte „Ideš spať?“
    fakeNow = new RealDate(2027, 2, 10, 22, 0).getTime();
    click({ tab: 'today' });
    assert.ok(view().includes('Ideš spať?') && view().includes('Tip: na noc vypni Wi-Fi a mobilné dáta'), 'chýba tip na noc');
    delete window.Capacitor;
    new Function(script)();
    await settle();
    click({ tab: 'today' });
    assert.ok(!view().includes('Tip: na noc vypni Wi-Fi'), 'tip sa ukazuje aj v PWA, kde sa na pozadí nenahráva');
  });

  await at('natívny Android: pohyb z akcelerometra – návrhy v rannom zázname, detail noci, súkromie a podvrhnutý súhrn', async () => {
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
      KeepAwake: { keepAwake: async () => {}, allowSleep: async () => {} },
      BackgroundRecording: { start: async () => {}, stop: async () => {}, addListener: () => {}, status: async () => ({ capture: false }),
        power: async () => ({ ignoring: true, vendor: 'xiaomi' }), exits: async () => ({ list: [] }) }
    } };
    const T = (d, h, m) => new RealDate(2027, 2, d, h, m || 0).getTime();
    const act = Array.from({ length: 96 }, (_, i) => i < 5 ? 6 : i === 40 ? 3 : 0);
    const snd = (rec, end, motion) => ({ rec, start: rec, end, snoreMin: 0, episodes: 0, noise: 2, gapMin: 0, partial: false, clips: [], segs: [], timeline: [], motion });
    store['sleepDetective.data.v2'] = JSON.stringify({ nights: [], evenings: {}, exp: null, verdicts: {}, closed: [], custom: [], sounds: {
      '2027-03-12': snd(T(11, 23), T(12, 7), { n: 960, act, ups: 1, still: false, onset: T(11, 23, 25), final: T(12, 6, 50), latencyMin: 25, wakes: 1, wakeMin: 5, sleepMin: 440 }),
      '2027-03-11': snd(T(10, 23), T(11, 7), { n: 'x', act: ['<b>'], ups: 0 }),
      '2027-03-10': snd(T(9, 23), T(10, 7), { n: 900, act: [1, 2, 99], ups: 0 }),
      '2027-03-09': snd(T(8, 23), T(9, 7), { n: 900, act: [0, 1], ups: 0, still: true, onset: 5 })
    } });
    store['sleepDetective.settings.v1'] = JSON.stringify({ recNotice: true, lang: 'sk' });
    fakeNow = T(12, 8);
    new Function(script)();
    await settle();
    // ranný záznam: návrhy podľa pohybu
    click({ act: 'checkin' }); click({ ans: '4' });
    assert.ok(sheet().includes('value="23:00"') && sheet().includes('value="06:50"') && sheet().includes('value="07:00"'), 'posledné prebudenie sa nepredvyplnilo z pohybu');
    type('ci-bed', ''); type('ci-up', '');
    assert.ok(els['#ci-sug'].innerHTML.includes('Podľa pohybu v noci trval spánok asi 7:20 h') && /opt sug" type="button" data-ans="7.5"/.test(els['#ci-sug'].innerHTML) && els['#ci-sug'].innerHTML.includes('podľa pohybu'), 'dĺžka spánku sa nenavrhla z pohybu');
    click({ ans: '7.5' });
    assert.ok(sheet().includes('Podľa pohybu trvalo zaspávanie asi 25 min') && /opt sug" type="button" data-ans="20"/.test(sheet()), 'zaspávanie sa nenavrhlo z pohybu');
    click({ ans: '20' });
    assert.ok(/opt sug" type="button" data-ans="1"/.test(sheet()) && sheet().includes('dlhšie ako 3 minúty: 1×'), 'prebudenia sa nenavrhli z pohybu');
    click({ ans: '1' });
    assert.ok(sheet().includes('Podľa pohybu si bol v noci hore asi 5 min') && /opt sug" type="button" data-ans="5"/.test(sheet()), 'bdenie v noci sa nenavrhlo z pohybu');
    click({ act: 'close' });
    // predvolená možnosť: Ďalej je vysvietené a zapíše ju (dĺžka, zaspávanie, prebudenia, bdenie)
    click({ act: 'checkin' }); click({ ans: '4' });
    type('ci-bed', ''); type('ci-up', '');
    assert.ok(els['#ci-sug'].innerHTML.includes('class="btn" data-act="ciNext"'), 'pri navrhnutej dĺžke spánku chýba vysvietené Ďalej');
    click({ act: 'ciNext' });
    type('ci-num', '');   // nové pole je prázdne (falošný DOM si pamätá starú hodnotu)
    assert.ok(sheet().includes('class="btn" data-act="ciNext"') && !sheet().includes('btn ghost" data-act="ciNext"'), 'pri navrhnutom zaspávaní nie je Ďalej vysvietené');
    click({ act: 'ciNext' });
    assert.ok(/opt sug" type="button" data-ans="1"/.test(sheet()) && sheet().includes('class="btn" data-act="ciNext"'), 'pri navrhnutých prebudeniach chýba Ďalej');
    click({ act: 'ciNext' });
    assert.ok(sheet().includes('hore asi 5 min'), 'Ďalej nezapísalo prebudenia');
    type('ci-num', '12'); click({ act: 'ciNext' });
    while (/data-ans="/.test(sheet()) && !sheet().includes('data-act="ciFactorsDone"')) click({ ans: (sheet().match(/data-ans="([^"]+)"/) || [])[1] });
    if (sheet().includes('data-act="ciFactorsDone"')) click({ act: 'ciFactorsDone' });
    {
      const n = data().nights.find(x => x.date === '2027-03-12');
      assert.ok(n && n.duration === 7.5 && n.latency === 20 && n.wakes === 1 && n.waso === 12, 'Ďalej nezapísalo predvolené hodnoty: ' + JSON.stringify(n));
      const d = data(); d.nights = []; store['sleepDetective.data.v2'] = JSON.stringify(d);
    }
    click({ act: 'close' });
    // detail noci: súhrn a graf pohybu
    click({ act: 'soundReport', key: '2027-03-12' });
    assert.ok(sheet().includes('spánok od <b>23:25</b> do <b>6:50</b>') && sheet().includes('zaspávanie asi 25 min') && sheet().includes('Pohyb na posteli'), 'detail noci nemá pohyb');
    click({ act: 'close' });
    click({ act: 'soundReport', key: '2027-03-09' });
    assert.ok(sheet().includes('asi neležal na posteli') && !sheet().includes('Pohyb počas noci po 5 minútach'), 'telefón mimo postele');
    click({ act: 'close' });
    // detail noci s ranným záznamom: zvuk, ukážky a pod nimi pohyb; os s celými hodinami; ťuknutie na úsek grafu
    {
      const d = data();
      d.nights.push({ date: '2027-03-12', quality: 4, duration: 7.5, latency: 22, wakes: 1, energy: 3 });
      d.sounds['2027-03-12'].timeline = Array.from({ length: 96 }, (_, i) => i === 40 ? { snore: 130, noise: 19, peak: 35.4 } : { snore: 0, noise: 0, peak: 0 });
      d.sounds['2027-03-12'].noise = 19; d.sounds['2027-03-12'].snoreMin = 2;
      d.sounds['2027-03-12'].clips = [{ id: 'clip-a', t: T(12, 2, 22), kind: 'noise', peak: 35.4 }];
      store['sleepDetective.data.v2'] = JSON.stringify(d);
      new Function(script)();
      await settle();
      click({ act: 'nightDetail', date: '2027-03-12' });
      const v = sheet();
      assert.ok(v.includes('Ranné odpovede') && v.includes('Zvuk v noci') && v.includes('Pohyb na posteli'), 'detail noci nemá zvuk alebo pohyb');
      assert.ok(v.indexOf('Ukážky') < v.indexOf('Pohyb na posteli'), 'pohyb má byť pod ukážkami zvuku');
      assert.ok(/<text[^>]*>1:00<\/text>/.test(v) && /<text[^>]*>5:00<\/text>/.test(v), 'grafy nemajú na osi celé hodiny');
      assert.ok(v.includes('<title>2:20–2:25 · chrápanie 2 min · 19 zvukov, najhlasnejšie +35 dB · pohyb počas 90 s · ukážky: 2:22</title>'), 'úsek grafu nemá podrobnosti: ' + (v.match(/<title>2:20[^<]*/) || [''])[0]);
      // ťuknutie: text pod oboma grafmi a zvýraznený úsek
      const info = { textContent: '' }, sel = { attrs: {}, setAttribute(k, x) { this.attrs[k] = x; }, parentNode: { querySelector: q => q === '[data-pick="40"]' ? { getAttribute: () => '146.0' } : null } };
      els['#sheet'].querySelectorAll = q => q === '.chart-info' ? [info] : q === '.chart .sel' ? [sel] : [];
      const tap = (pick, chart) => listeners.click({ target: { closest: q => q === '[data-pick]' ? { dataset: { pick }, closest: () => ({ dataset: { chart } }) } : null } });
      tap('40', '2027-03-12');
      assert.ok(info.textContent.startsWith('2:20–2:25 · chrápanie 2 min') && sel.attrs.x === '146.0' && sel.attrs.visibility === 'visible', 'ťuknutie neukázalo úsek: ' + info.textContent);
      info.textContent = '';
      tap('-1', '2027-03-12'); tap('x', '2027-03-12'); tap('3', '<b>'); tap('3', '__proto__');
      assert.strictEqual(info.textContent, '', 'neplatný úsek alebo noc niečo ukázali');
      delete els['#sheet'].querySelectorAll;
      click({ act: 'close' });
    }
    // podvrhnutý súhrn pohybu sa zahodí; telefón mimo postele nemá odhad spánku
    store['sleepDetective.data.v2'] = JSON.stringify(Object.assign(data(), {}));
    const D3 = data().sounds;
    click({ act: 'soundReport', key: '2027-03-11' });
    assert.ok(!sheet().includes('Podľa pohybu') && !sheet().includes('&lt;b'), 'podvrhnutý pohyb sa zobrazil');
    click({ act: 'close' });
    click({ act: 'soundReport', key: '2027-03-10' });
    assert.ok(!sheet().includes('Pohyb na posteli'), 'pohyb s nezmyselnými hodnotami sa zobrazil');
    click({ act: 'close' });
    assert.ok(D3 && D3['2027-03-12'].motion, 'platný pohyb sa stratil');
    // večer tip k polohe telefónu, v súkromí zmienka o pohybe
    fakeNow = T(12, 22);
    click({ tab: 'today' });
    assert.ok(view().includes('Polož telefón na matrac vedľa vankúša'), 'chýba tip k polohe telefónu');
    click({ act: 'settings' }); click({ act: 'privacy' });
    assert.ok(sheet().includes('súhrn pohybu počas noci z akcelerometra'), 'súkromie nespomína pohyb');
    click({ act: 'close' });
    delete window.Capacitor;
    new Function(script)();
    await settle();
  });

  await at('na šírku: appka nie je zamknutá na výšku a má rozloženie pre telefón na šírku', async () => {
    const root = path.join(__dirname, '..'), rd = p => fs.readFileSync(path.join(root, p), 'utf8');
    assert.ok(!/screenOrientation="portrait"/.test(rd('android/app/src/main/AndroidManifest.xml')), 'Android je zamknutý na výšku');
    assert.ok(/android:configChanges="[^"]*orientation[^"]*screenSize/.test(rd('android/app/src/main/AndroidManifest.xml')), 'otočenie by reštartovalo aktivitu (a nočný záznam)');
    assert.strictEqual(JSON.parse(rd('manifest.webmanifest')).orientation, 'any', 'PWA je zamknutá na výšku');
    const plist = rd('ios/App/App/Info.plist').split('UISupportedInterfaceOrientations~ipad')[0];
    assert.ok(/UIInterfaceOrientationLandscapeLeft/.test(plist) && /UIInterfaceOrientationLandscapeRight/.test(plist), 'iPhone nemá šírku');
    const html = rd('index.html');
    assert.ok(html.includes('@media (max-width: 520px), (max-height: 520px), (display-mode: standalone)'), 'telefón na šírku by ukázal rám telefónu');
    const land = html.split('@media (orientation: landscape) and (max-height: 520px) {')[1];
    assert.ok(land, 'chýba rozloženie na šírku');
    ['.tabbar { grid-column: 1', '.night-stop', 'safe-area-inset-left'].forEach(x => assert.ok(land.split('\n}')[0].includes(x), 'na šírku chýba ' + x));
  });

  await at('vzhľad: posledná noc ako veľké číslo so stĺpcami a štítkami, plávajúca lišta, podvrhnutá noc', async () => {
    const N = (date, duration, latency) => ({ date, quality: 3, duration, latency, wakes: 1, energy: 4 });
    setData({ nights: [N('2026-11-01', 6.5, 10), N('2026-11-02', 8, 15), N('2026-11-03', 7.5, 20)] });
    click({ tab: 'today' });
    let v = view();
    const hero = v.slice(v.indexOf('Posledná noc'));
    assert.ok(/<div class="hero-num">[^<]*7[^<]*<\/div>/.test(hero), 'dĺžka spánku ako veľké číslo');
    assert.strictEqual((hero.match(/<rect/g) || []).length, 3, 'stĺpec za každú noc');
    assert.strictEqual((hero.match(/<rect class="on"/g) || []).length, 1, 'zvýraznená je len posledná noc');
    assert.ok(hero.includes('<span class="tag"><b>20 min</b>') && hero.includes('<b>1×</b>') && hero.includes('<b>4/5</b>'), 'zaspávanie, budenia a energia ako štítky');
    assert.ok(!hero.includes('class="stats"'), 'stará mriežka čísel ostala');
    // jedna noc: stĺpce by nič neukázali
    setData({ nights: [N('2026-11-03', 7.5, 20)] });
    assert.ok(view().includes('hero-num') && !view().includes('class="mini"'), 'stĺpce pri jedinej noci');
    // podvrhnuté údaje zo zálohy sa do karty nedostanú ako HTML
    setData({ nights: [N('2026-11-02', 8, 15), { date: '2026-11-03', quality: 3, duration: '<img src=x onerror=alert(1)>', latency: '"><script>x</script>', wakes: 1, energy: 4 }] });
    v = view();
    assert.ok(!v.includes('<img') && !v.includes('<script') && !v.includes('onerror'), 'podvrhnutá noc sa vypísala ako HTML');
    setData({});
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(/\.tabbar \{[^}]*border-radius: 28px/.test(html) && !/\.tabbar \{[^}]*border-top: 1px/.test(html), 'spodná lišta nie je plávajúca');
    assert.ok(html.includes('.tab[aria-current="page"] svg { background: var(--lamp)'), 'aktívna záložka nemá vyplnenú pilulku');
    assert.ok(/\.q > h2 \{ margin-bottom: auto/.test(html), 'ranný záznam: možnosti a Ďalej nie sú dole');
    assert.ok(/prefers-reduced-motion: no-preference\) \{\s*\.btn, \.chip/.test(html), 'prechody musia rešpektovať obmedzenie pohybu');
  });
  console.log(ok + ' testov prešlo');
}
asyncTests();
