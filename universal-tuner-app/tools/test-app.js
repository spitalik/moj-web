/* Scenárový test appky Spitalik AIO Tuner (index.html) s minimálnou náhradou DOM, času, mikrofónu a reproduktora.
   Spustenie (z priečinka universal-tuner-app):  node tools/test-app.js   (spúšťa ho aj node tools/test.js) */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
// hlavný skript appky je v app.js (index.html ho načíta cez <script src>, Content-Security-Policy nepovolí vložený skript)
const script = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
assert.ok(!/<script>/.test(html) && !/\son[a-z]+=/.test(html), 'index.html obsahuje skript vložený priamo do stránky – CSP ho zablokuje');
assert.ok(/http-equiv="Content-Security-Policy"/.test(html), 'index.html nemá Content-Security-Policy');
const LANGS = ['sk', 'en', 'es', 'pt', 'de', 'fr', 'it', 'ru', 'tr', 'ja', 'ko', 'zh'];
LANGS.forEach(l => assert.ok(html.includes('<script src="i18n/' + l + '.js"></script>'), 'index.html nenačíta i18n/' + l + '.js'));

// ---- falošný čas a časovače (spúšťame ich ručne) ----
const RealDate = Date;
let fakeNow = new RealDate(2026, 10, 19, 18, 0, 0).getTime();
class FakeDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(fakeNow); }
  static now() { return fakeNow; }
}
global.Date = FakeDate;
const intervals = new Map(); let iid = 0;
global.setInterval = (fn, ms) => { intervals.set(++iid, { fn, ms }); return iid; };
global.clearInterval = id => intervals.delete(id);
const timeouts = new Map(); let tid = 0;
global.setTimeout = (fn, ms) => { timeouts.set(++tid, { fn, at: fakeNow + ms }); return tid; };
global.clearTimeout = id => timeouts.delete(id);
function advance(ms) {
  const end = fakeNow + ms;
  while (fakeNow < end) {
    fakeNow = Math.min(end, fakeNow + 70);
    [...intervals.values()].forEach(i => i.fn());
    [...timeouts.entries()].forEach(([id, t]) => { if (t.at <= fakeNow) { timeouts.delete(id); t.fn(); } });
  }
}

// ---- falošný DOM ----
function el(name) {
  return { name, innerHTML: '', hidden: true, textContent: '', scrollTop: 0, attrs: {}, style: {}, dataset: {},
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; },
    addEventListener(t, f) { this['on' + t] = f; },
    querySelector(q) { return /button|data-act/.test(q) ? { focus() {} } : null; } };
}
const els = {};
['#view', '#sheet', '#modal', '#toast', '#theme-color', '#phone', '#t-gauge', '#t-level', '#t-needle', '#t-note', '#t-cents', '#t-hz',
  '#t-status', '#t-heard', '#t-strings', '#t-trace', '#t-hint', '#cal-hz', '#ion-hz', '#m-bpmv', '#m-tempo', '#m-dots', '#m-count', '#ch-res', '#ch-status'].forEach(s => { els[s] = el(s); });
let importClicked = 0;
els['#import-file'] = Object.assign(el('import'), { value: '', click() { importClicked++; } });
const listeners = {};
const store = {};
// Scenáre kontrolujú slovenské texty: bez zvoleného jazyka appka dostane slovenčinu.
// Test predvoleného jazyka (angličtina po inštalácii) to vypne cez forceSk = false.
let forceSk = true;
global.localStorage = {
  getItem: k => {
    if (k === 'universalTuner.settings.v1' && forceSk) { const v = JSON.parse(store[k] || '{}') || {}; if (!v.lang) return JSON.stringify(Object.assign(v, { lang: 'sk' })); }
    return k in store ? store[k] : null;
  }, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }
};
const downloads = [];
global.document = {
  documentElement: el('html'), visibilityState: 'visible',
  querySelector: s => els[s] || null, querySelectorAll: () => [],
  addEventListener: (t, f) => { listeners[t] = f; },
  createElement: () => { const a = { click() { downloads.push({ name: a.download, blob: blobs[a.href] }); }, remove() {} }; return a; },
  body: { appendChild() {} }
};
const blobs = {}; let bid = 0;
global.URL.createObjectURL = b => { const u = 'blob:' + (++bid); blobs[u] = b; return u; };
global.URL.revokeObjectURL = () => {};
const winListeners = {};
global.window = { addEventListener(t, f) { winListeners[t] = f; } };
global.matchMedia = () => ({ matches: false, addEventListener() {} });
Object.defineProperty(global, 'navigator', { value: { userAgent: 'node', platform: '', maxTouchPoints: 0 }, writable: true, configurable: true });
global.location = { protocol: 'file:' };

// ---- mikrofón: tón s harmonickými, frekvenciu a hlasitosť nastavuje test ----
const mic = { hz: 0, amp: 0.2, deny: false, more: [], sines: [] };   // more: ďalšie struny (akord), sines: cudzie čisté tóny { hz, amp }
let tracksStopped = 0, micOpened = 0;
navigator.mediaDevices = { getUserMedia: async () => {
  if (mic.deny) throw new Error('NotAllowedError');
  micOpened++;
  return { getTracks: () => [{ stop() { tracksStopped++; } }] };
} };
let phase = 0;
const oscillators = [];
global.AudioContext = function () {
  const born = fakeNow;
  this.sampleRate = 48000; this.state = 'running'; this.destination = {};
  Object.defineProperty(this, 'currentTime', { get: () => (fakeNow - born) / 1000 });
  this.resume = () => Promise.resolve();
  this.close = () => Promise.resolve();
  this.createMediaStreamSource = () => ({ connect() {}, disconnect() {} });
  this.createAnalyser = () => ({ fftSize: 2048, smoothingTimeConstant: 0,
    getFloatTimeDomainData(a) {
      for (let i = 0; i < a.length; i++) {
        let v = 0;
        if (mic.hz) [1, 0.6, 0.4, 0.25, 0.15].forEach((h, k) => { v += h * Math.sin(2 * Math.PI * mic.hz * (k + 1) * (phase + i) / 48000 + k); });
        for (let s = 0; s < mic.more.length; s++) for (let k = 0; k < 5; k++) v += [1, 0.6, 0.4, 0.25, 0.15][k] * Math.sin(2 * Math.PI * mic.more[s] * (k + 1) * (phase + i) / 48000 + k + s + 1);
        let x = 0;
        for (let s = 0; s < mic.sines.length; s++) x += mic.sines[s].amp * Math.sin(2 * Math.PI * mic.sines[s].hz * (phase + i) / 48000);
        a[i] = mic.amp * v / 2.4 + x + 0.0005 * Math.sin(i * 1.3);
      }
      phase += a.length;
    } });
  const param = () => ({ value: 0, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; }, cancelScheduledValues() {} });
  this.createGain = () => ({ gain: param(), connect() {} });
  this.createPeriodicWave = () => ({});
  this.createOscillator = () => {
    const o = { frequency: { value: 0 }, started: false, stopped: false, setPeriodicWave() {}, connect() {}, start() { o.started = true; }, stop() { o.stopped = true; } };
    oscillators.push(o); return o;
  };
};
global.window.AudioContext = global.AudioContext;

const pitch = fs.readFileSync(path.join(__dirname, '..', 'pitch.js'), 'utf8');
new Function(pitch).call(global);
window.TunerPitch = global.TunerPitch;
const P = global.TunerPitch;
// preklady: jadro a všetky slovníky (v prehliadači ich načítajú <script src="i18n/…">)
global.self = global;
['core'].concat(LANGS).forEach(f => new Function(fs.readFileSync(path.join(__dirname, '..', 'i18n', f + '.js'), 'utf8')).call(global));
window.UTI18N = global.UTI18N;
new Function(script)();

// ---- pomocníci ----
const view = () => els['#view'].innerHTML, sheet = () => els['#sheet'].innerHTML, modal = () => els['#modal'];
const settings = () => JSON.parse(store['universalTuner.settings.v1'] || 'null');
const flush = () => new Promise(r => setImmediate(r));
function click(ds) {
  const btn = { dataset: ds };
  listeners.click({ target: { closest: () => btn } });
}
const live = () => ({ note: els['#t-note'].innerHTML, status: els['#t-status'].textContent, cents: els['#t-cents'].textContent,
  hz: els['#t-hz'].textContent, heard: els['#t-heard'].textContent, state: els['#t-gauge'].attrs['data-state'], strings: els['#t-strings'].innerHTML });
const play = (midi, centsOff, ms) => { mic.hz = P.midiToHz(midi, settings() ? settings().a4 : 440) * Math.pow(2, (centsOff || 0) / 1200); advance(ms || 700); };

let ok = 0;
const tests = [];
function t(name, fn) { tests.push([name, fn]); }

t('úvodná obrazovka: gitara v štandardnom ladení so slovenskými názvami', () => {
  assert.ok(view().includes('Gitara'));
  assert.ok(view().includes('Štandardné'));
  assert.ok(view().includes('E2 A2 D3 G3 H3 E4'), 'slovenské H');
  assert.ok(view().includes('Spustiť ladenie'));
  assert.ok(view().includes('data-str="5"'));
});

t('zamietnutý mikrofón ukáže vysvetlenie', async () => {
  mic.deny = true;
  click({ act: 'listen' }); await flush();
  assert.ok(!modal().hidden && modal().innerHTML.includes('Mikrofón nie je povolený'));
  click({ act: 'modalCancel' });
  mic.deny = false;
});

t('spustenie ladenia, ticho = „Zahraj strunu“', async () => {
  click({ act: 'listen' }); await flush();
  assert.strictEqual(micOpened, 1);
  assert.ok(view().includes('Zastaviť'));
  mic.hz = 0; advance(500);
  assert.strictEqual(live().status, 'Zahraj strunu');
  assert.strictEqual(live().state, 'listen');
});

t('naladená struna A2 sa označí ✓', () => {
  play(45, 1, 1500);
  const l = live();
  assert.strictEqual(l.status, 'Naladené');
  assert.strictEqual(l.state, 'ok');
  assert.ok(l.note.startsWith('A<sub>2'), l.note);
  assert.ok(/110,\d Hz/.test(l.hz), l.hz);
  assert.ok(/class="str on ok" data-str="1"/.test(l.strings), 'A struna označená');
  assert.ok(!/data-str="0"[^>]*naladená/.test(l.strings));
  assert.strictEqual(els['#phone'].dataset.tune, 'ok', 'obrazovka zozelenie');
});

t('nízka struna D3 (−20 ¢): pritiahni', () => {
  // (farba obrazovky: oranžová pri nízkom tóne, po odchode z Ladiť bez farby – kontroluje sa nižšie)
  play(50, -20);
  const l = live();
  assert.strictEqual(l.state, 'low');
  assert.strictEqual(l.status, 'Nízko – pritiahni strunu');
  assert.ok(/^−(19|20|21) ¢$/.test(l.cents), l.cents);
  assert.ok(l.note.startsWith('D<sub>3'));
  assert.ok(/^translateX\(-5[3-9]\.\dpx\)$/.test(els['#t-needle'].style.transform), els['#t-needle'].style.transform);
});

t('vysoká struna H3 (+15 ¢): povoľ', () => {
  play(59, 15);
  assert.strictEqual(live().status, 'Vysoko – povoľ strunu');
  assert.ok(live().note.startsWith('H<sub>3'));
});

t('po stíchnutí tón chvíľu dozneje a potom zmizne', () => {
  mic.hz = 0; advance(300);
  assert.ok(live().heard.includes('oznelo'), live().heard);
  advance(P.HOLD_MS + 200);
  assert.strictEqual(live().status, 'Zahraj strunu');
  assert.strictEqual(live().note, '–');
});

t('tichý zvuk pod citlivosťou mikrofónu sa ignoruje', () => {
  mic.amp = 0.0008; play(45, 0);
  assert.strictEqual(live().status, 'Zahraj strunu');
  mic.amp = 0.2;
});

t('ručný výber struny: A2 hrané na 6. strune (E2) je o 5 poltónov vysoko', () => {
  click({ str: '0' });
  assert.ok(view().includes('Ladíš ručne 6. strunu'));
  play(45, 0);
  const l = live();
  assert.ok(l.note.startsWith('E<sub>2'), l.note);
  assert.strictEqual(l.cents, '+5,0 poltóna');
  assert.strictEqual(l.status, 'Vysoko – povoľ strunu');
  assert.ok(els['#t-needle'].style.transform === 'translateX(140.0px)');
  click({ str: '0' });
  assert.ok(view().includes('rozpozná strunu sama'));
});

t('všetky struny naladené = oznámenie', () => {
  [40, 45, 50, 55, 59, 64].forEach(m => play(m, 0, 1200));
  assert.ok(els['#toast'].textContent.includes('Všetky struny sú naladené'), els['#toast'].textContent);
});

t('výber huslí zmení struny, zruší ✓ a zapamätá sa', () => {
  click({ tab: 'inst' });
  assert.ok(view().includes('Čo ladíš?'));
  click({ open: 'violin' });
  assert.ok(view().includes('data-inst="violin"'));
  click({ inst: 'violin', tuning: 'std' });
  assert.strictEqual(settings().inst, 'violin');
  assert.ok(view().includes('G3 D4 A4 E5'));
  assert.ok(!view().includes('naladená'));
  play(76, 0, 1200);                                 // E5
  assert.strictEqual(live().status, 'Naladené');
  assert.ok(live().note.startsWith('E<sub>5'));
});

t('cimbal: 51 tónov D2–E6 v mriežke, ladenie tón po tóne', () => {
  click({ tab: 'inst' }); click({ open: 'cimbal' });
  assert.ok(view().includes('Koncertný') && view().includes('D2 – E6 · 51 tónov'));
  click({ inst: 'cimbal', tuning: 'concert' });
  assert.ok(view().includes('class="strings grid"'));
  assert.ok(!view().includes('class="num"'), 'bez čísel strún');
  assert.ok(view().includes('naladených je 0 z 51'));
  play(66, 2, 1500);                                 // F#4
  assert.ok(live().note.startsWith('F♯<sub>4'), live().note);
  assert.strictEqual(live().status, 'Naladené');
  assert.ok(/aria-label="Tón F♯4, naladený"/.test(live().strings));
  play(38, -30, 1500);                               // D2 nízko
  assert.ok(live().note.startsWith('D<sub>2') && live().state === 'low', live().note);
});

t('basgitara 5 strún: najnižšia struna H0 (30,9 Hz)', () => {
  click({ tab: 'inst' }); click({ open: 'bass' }); click({ inst: 'bass', tuning: 'std5' });
  play(23, -10, 1500);
  assert.ok(live().note.startsWith('H<sub>0'), live().note);
  assert.strictEqual(live().state, 'low');
});

t('chromatická ladička s transpozíciou B♭: koncertné A4 je zapísané H4', () => {
  click({ tab: 'inst' }); click({ open: 'chromatic' }); click({ chroma: 'bb' });
  assert.strictEqual(settings().inst, 'chromatic');
  assert.strictEqual(settings().transpose, 'bb');
  assert.ok(!view().includes('data-str='), 'bez strún');
  play(69, 0);
  assert.ok(live().note.startsWith('H<sub>4'), live().note);
  assert.ok(live().heard.includes('Znie A4'));
  assert.strictEqual(live().status, 'Naladené');
  click({ tab: 'inst' }); click({ open: 'chromatic' }); click({ chroma: 'c' });
  play(69, 0);
  assert.ok(live().note.startsWith('A<sub>4'));
});

t('ladenie A4 = 442 Hz', () => {
  click({ act: 'settings' });
  click({ act: 'a4', d: '1' }); click({ act: 'a4', d: '1' });
  assert.strictEqual(settings().a4, 442);
  assert.ok(sheet().includes('442 Hz') && sheet().includes('Späť na 440 Hz'));
  click({ act: 'closeSheet' });
  mic.hz = 442; advance(700);
  assert.strictEqual(live().status, 'Naladené');
  mic.hz = 440; advance(700);
  assert.ok(/^−(7|8) ¢$/.test(live().cents), live().cents);   // 440 Hz je pri A4 = 442 o ~8 centov nízko
  click({ act: 'settings' }); click({ act: 'a4reset' });
  assert.strictEqual(settings().a4, 440);
  click({ act: 'closeSheet' });
});

t('anglické názvy a béčka', () => {
  click({ tab: 'inst' }); click({ open: 'guitar' }); click({ inst: 'guitar', tuning: 'half' });
  assert.ok(view().includes('D♯2 G♯2 C♯3 F♯3 B3 D♯4'), 'slovenské: B = A♯');
  click({ act: 'settings' });
  click({ set: 'notation', v: 'en' }); click({ set: 'accidental', v: 'flat' });
  click({ act: 'closeSheet' });
  assert.ok(view().includes('E♭2 A♭2 D♭3 G♭3 B♭3 E♭4'), view().slice(0, 600));
  click({ act: 'settings' });
  click({ set: 'notation', v: 'sk' }); click({ set: 'accidental', v: 'sharp' });
  click({ set: 'notation', v: 'zle' });              // neplatná hodnota sa neuloží
  assert.strictEqual(settings().notation, 'sk');
  assert.ok(sheet().includes('data-set="tol" data-v="20"'), 'päť možností tolerancie');
  click({ set: 'tol', v: '20' });
  assert.strictEqual(settings().tol, 20);
  click({ set: 'tol', v: '7' });                     // neplatná hodnota sa neuloží
  assert.strictEqual(settings().tol, 20);
  click({ set: 'tol', v: '10' });
  assert.strictEqual(settings().tol, 10);
  click({ set: 'theme', v: 'light' });
  assert.strictEqual(document.documentElement.attrs['data-theme'], 'light');
  click({ act: 'closeSheet' });
});

t('tolerancia ±10 ¢: odchýlka 8 ¢ je ešte naladená', () => {
  click({ tab: 'inst' }); click({ open: 'guitar' }); click({ inst: 'guitar', tuning: 'std' });
  play(55, 8);
  assert.strictEqual(live().status, 'Naladené');
});

t('vlastné ladenie: vytvorenie, úprava strún, uloženie a ladenie', () => {
  click({ tab: 'inst' }); click({ open: 'custom' });
  assert.ok(view().includes('Vytvor si vlastné struny'));
  click({ act: 'newCustom' });
  assert.ok(sheet().includes('Nové ladenie'));
  listeners.input({ target: { id: 'ed-name', value: 'Citera <b>' } });
  click({ act: 'edDel', i: '0' }); click({ act: 'edDel', i: '0' });          // 6 -> 4 struny
  listeners.change({ target: { id: 'ed-n0', value: '48', dataset: { ed: '0' } } });   // C3
  listeners.change({ target: { id: 'ed-n1', value: '999', dataset: { ed: '1' } } });  // neplatné
  click({ act: 'edAdd' });
  click({ act: 'edSave' });
  const c = settings().custom;
  assert.strictEqual(c.length, 1);
  assert.strictEqual(c[0].name, 'Citera b');
  assert.deepStrictEqual(c[0].notes, [48, 55, 59, 64, 64]);
  assert.strictEqual(settings().inst, 'custom');
  assert.ok(view().includes('Citera b') && view().includes('C3 G3 H3 E4 E4'));
  assert.ok(sheet() === '');
  play(48, 0, 1200);
  assert.strictEqual(live().status, 'Naladené');
  // úprava
  click({ tab: 'inst' }); click({ act: 'editCustom', id: c[0].id });
  assert.ok(sheet().includes('Upraviť ladenie') && sheet().includes('value="Citera b"'));
  click({ act: 'edDel', i: '4' }); click({ act: 'edSave' });
  assert.deepStrictEqual(settings().custom[0].notes, [48, 55, 59, 64]);
  assert.strictEqual(settings().custom.length, 1);
});

t('referenčné tóny: zahrá, prepne a vypne', () => {
  click({ tab: 'tones' });
  assert.ok(view().includes('Referenčné tóny') && view().includes('Citera b'));
  click({ tone: '48' });
  assert.strictEqual(oscillators.length, 1);
  assert.ok(oscillators[0].started && Math.abs(oscillators[0].frequency.value - 130.81) < 0.01);
  assert.ok(view().includes('data-tone="48" type="button" aria-pressed="true"'));
  click({ tone: '69' });
  assert.ok(oscillators[0].stopped && oscillators[1].started);
  click({ tone: '69' });                              // druhé ťuknutie vypne
  assert.ok(oscillators[1].stopped);
  assert.ok(!view().includes('aria-pressed="true" aria-label="Tón'));
  click({ oct: '2' });
  assert.ok(view().includes('data-tone="36"'));
  click({ tone: '36' });
  advance(301000);                                    // po 5 minútach sa vypne sám
  assert.ok(oscillators[2].stopped);
  // bourdon: k tónu zaznie aj čistá kvinta (3 : 2)
  click({ set: 'drone', v: '7' });
  assert.strictEqual(settings().drone, 7);
  click({ tone: '57' });
  const two = oscillators.slice(-2);
  assert.ok(two[0].started && two[1].started && Math.abs(two[1].frequency.value / two[0].frequency.value - 1.5) < 1e-9, 'kvinta');
  click({ set: 'drone', v: '6' });                    // neplatný interval sa neuloží
  assert.strictEqual(settings().drone, 7);
  click({ tone: '57' });
  assert.ok(two[0].stopped && two[1].stopped, 'vypne oba tóny');
  click({ set: 'drone', v: '0' });
});

t('odstránenie vlastného ladenia vráti gitaru', () => {
  const id = settings().custom[0].id;
  click({ tab: 'inst' }); click({ open: 'custom' });
  click({ act: 'askDelCustom', id });
  assert.ok(modal().innerHTML.includes('Odstrániť'));
  click({ act: 'modalOk' });
  assert.strictEqual(settings().custom.length, 0);
  assert.strictEqual(settings().inst, 'guitar');
});

t('záloha a obnovenie', async () => {
  // vytvoríme ladenie, stiahneme zálohu, vymažeme všetko a obnovíme
  click({ tab: 'inst' }); click({ open: 'custom' }); click({ act: 'newCustom' });
  listeners.input({ target: { id: 'ed-name', value: 'Moje' } });
  click({ act: 'edSave' });
  click({ act: 'settings' }); click({ act: 'export' });
  const d = downloads[downloads.length - 1];
  assert.ok(/^spitalik-tuner-zaloha-2026-11-19\.json$/.test(d.name), d.name);
  const backup = await d.blob.text();
  assert.ok(JSON.parse(backup).settings.custom[0].name === 'Moje');
  click({ act: 'askReset' }); click({ act: 'modalOk' });
  assert.ok(!('universalTuner.settings.v1' in store));
  assert.ok(view().includes('Gitara'));
  click({ act: 'settings' }); click({ act: 'import' });
  assert.strictEqual(importClicked, 1);
  await listeners.change({ target: { id: 'import-file', files: [new Blob([backup])], dataset: {} } }); await flush();
  assert.strictEqual(settings().custom[0].name, 'Moje');
  assert.strictEqual(settings().theme, 'light');
  // chybný súbor
  await listeners.change({ target: { id: 'import-file', files: [new Blob(['{"app":"iny"}'])], dataset: {} } }); await flush();
  assert.ok(modal().innerHTML.includes('Toto nie je záloha'));
  click({ act: 'modalCancel' }); click({ act: 'closeSheet' });
});

t('podvrhnutá záloha s novými nastaveniami sa opraví', async () => {
  const bad = { app: 'universal-tuner', version: 1, settings: { bpm: 1e9, beats: '4', temper: '__proto__', temperKey: -1, stringMode: '<b>', a4: 440 } };
  click({ act: 'settings' });
  await listeners.change({ target: { id: 'import-file', files: [new Blob([JSON.stringify(bad)])], dataset: {} } }); await flush();
  const st = settings();
  assert.deepStrictEqual([st.bpm, st.beats, st.temper, st.temperKey, st.stringMode], [100, 4, 'equal', 0, 'auto']);
  click({ act: 'closeSheet' });
});

t('poškodené nastavenia sa opravia na predvolené', () => {
  store['universalTuner.settings.v1'] = JSON.stringify({ inst: 'nic', a4: 9999, tol: 7, custom: [{ id: 'x', notes: [1] }, { id: 'cok', name: 'OK', notes: [40, 45] }], theme: 'ruzova' });
  winListeners.storage({ key: 'universalTuner.settings.v1' });
  // storage udalosť načíta a opraví nastavenia
  click({ act: 'settings' });
  assert.ok(sheet().includes('data-v="10" type="button" aria-pressed="true"'), 'neplatná tolerancia → predvolených ±10 ¢');
  click({ act: 'closeSheet' });
  click({ tab: 'tune' });
  assert.ok(view().includes('Gitara'));
  click({ tab: 'inst' }); click({ open: 'custom' });
  assert.ok(view().includes('OK') && !view().includes('data-tuning="x"'));
});

t('odchod z appky vypne mikrofón', () => {
  click({ tab: 'tune' });
  const before = tracksStopped;
  document.visibilityState = 'hidden';
  listeners.visibilitychange();
  assert.strictEqual(tracksStopped, before + 1);
  assert.strictEqual(intervals.size, 0, 'žiadne počúvanie na pozadí');
  document.visibilityState = 'visible';
  assert.ok(view().includes('Spustiť ladenie'));
});

t('zvolená struna: oktáva (harmonická) sa porovná so strunou, graf odchýlky', async () => {
  click({ tab: 'inst' }); click({ open: 'guitar' }); click({ inst: 'guitar', tuning: 'std' });
  click({ act: 'listen' }); await flush();
  assert.ok(view().includes('id="t-inst"') && !view().includes('class="trace"'), 'pri kresbe nástroja graf nie je (ladenie sa zmestí bez posúvania)');
  click({ view: 'gauge' });
  assert.ok(view().includes('class="trace"'), 'graf odchýlky počas ladenia');
  click({ str: '0' });                                // 6. struna E2
  play(52, 3);                                        // mikrofón počuje E3
  assert.strictEqual(live().cents, '+3 ¢');
  assert.strictEqual(live().state, 'ok');
  assert.ok(live().heard.includes('o oktávu'), live().heard);
  assert.ok(/^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+)+$/.test(els['#t-trace'].attrs.d), els['#t-trace'].attrs.d);
  play(45, 0);                                        // kvarta (A2) ostane +5 poltónov
  assert.strictEqual(live().cents, '+5,0 poltóna');
  click({ str: '0' });
  click({ view: 'instrument' });
});

t('mimo karty Ladiť sa tón nevyhodnocuje, na Tónoch sa mikrofón vypne a po návrate zapne', async () => {
  const opened = micOpened, stopped = tracksStopped;
  assert.strictEqual(intervals.size, 1);
  click({ tab: 'inst' });
  assert.strictEqual(intervals.size, 0, 'pozastavené');
  assert.strictEqual(tracksStopped, stopped, 'mikrofón ostal pri krátkom skoku do Nástroja');
  click({ tab: 'tune' });
  assert.strictEqual(intervals.size, 1);
  click({ tab: 'tones' });
  assert.strictEqual(tracksStopped, stopped + 1, 'na Tónoch je mikrofón vypnutý');
  click({ tab: 'tune' }); await flush(); await flush();
  assert.strictEqual(micOpened, opened + 1, 'po návrate sa ladenie zapne');
  assert.ok(view().includes('Zastaviť'));
});

t('struna po strune: po naladení appka prejde na ďalšiu strunu', () => {
  click({ act: 'settings' }); click({ set: 'stringMode', v: 'next' }); click({ act: 'closeSheet' });
  assert.strictEqual(settings().stringMode, 'next');
  mic.hz = 0; advance(1500);
  assert.ok(/class="str lock" data-str="0"/.test(live().strings), 'začína sa 6. strunou');
  play(40, 0, 1500);
  assert.ok(/class="str[^"]*lock[^"]*" data-str="1"/.test(live().strings), 'prešlo na 5. strunu');
  assert.ok(els['#t-hint'].textContent.includes('ladíš 5. strunu'), els['#t-hint'].textContent);
  click({ str: '3' });                                // ťuknutie prepne
  play(55, 0, 1500);
  assert.ok(/class="str[^"]*lock[^"]*" data-str="4"/.test(live().strings));
  click({ act: 'settings' }); click({ set: 'stringMode', v: 'zle' });
  assert.strictEqual(settings().stringMode, 'next');
  click({ set: 'stringMode', v: 'auto' }); click({ act: 'closeSheet' });
});

t('temperovanie: čisté ladenie v C, platí pre struny aj referenčné tóny', () => {
  click({ act: 'settings' });
  assert.ok(sheet().includes('id="set-temper"') && !sheet().includes('id="set-tkey"'));
  listeners.change({ target: { id: 'set-temper', value: '__proto__', dataset: {} } });
  assert.strictEqual(settings().temper, 'equal', 'neplatná hodnota sa neuloží');
  listeners.change({ target: { id: 'set-temper', value: 'just', dataset: {} } });
  assert.ok(sheet().includes('id="set-tkey"'));
  listeners.change({ target: { id: 'set-tkey', value: '13', dataset: {} } });
  assert.strictEqual(settings().temperKey, 0);
  click({ act: 'closeSheet' });
  assert.ok(view().includes('Čisté ladenie (C)'));
  play(64, -13.7);                                    // E4 v čistom ladení od C
  assert.strictEqual(live().cents, '±0 ¢');
  play(64, 0);
  assert.strictEqual(live().cents, '+14 ¢');
  click({ tab: 'tones' }); click({ tone: '64' });
  const o = oscillators[oscillators.length - 1];
  assert.ok(Math.abs(P.cents(o.frequency.value, P.midiToHz(64)) + 13.7) < 0.01, 'tón v temperovaní');
  click({ tone: '64' });
  click({ act: 'settings' }); listeners.change({ target: { id: 'set-temper', value: 'equal', dataset: {} } }); click({ act: 'closeSheet' });
  click({ tab: 'tune' });
});

t('kalibrácia A4 podľa počutého tónu', async () => {
  await flush(); await flush();                       // ladenie sa po návrate z Tónov zaplo znova
  assert.ok(view().includes('Zastaviť'));
  click({ act: 'listen' }); await flush();           // ladenie vypneme, kalibrácia si mikrofón zapne sama
  assert.ok(view().includes('Spustiť ladenie'));
  click({ act: 'settings' }); click({ act: 'calib' }); await flush(); await flush();
  assert.ok(sheet().includes('Kalibrácia podľa nástroja') && sheet().includes('disabled'));
  assert.strictEqual(intervals.size, 1, 'kalibrácia počúva');
  mic.hz = P.midiToHz(60, 442); advance(1500);         // C4 z nástroja ladeného na 442 Hz
  assert.ok(sheet().includes('A4 = 442 Hz') && sheet().includes('Použiť 442 Hz'), sheet());
  click({ act: 'calApply' });
  assert.strictEqual(settings().a4, 442);
  assert.strictEqual(intervals.size, 0, 'mikrofón sa po kalibrácii vypol');
  assert.ok(sheet().includes('442 Hz') && els['#toast'].textContent.includes('442'));
  click({ act: 'a4reset' }); click({ act: 'closeSheet' });
});

t('kontrola intonácie: flažolet a tón na 12. pražci', async () => {
  assert.ok(view().includes('data-act="inton"'));
  click({ act: 'inton' }); await flush(); await flush();
  assert.ok(sheet().includes('Ktorú strunu meriaš?'));
  click({ ion: '0' });
  assert.ok(sheet().includes('flažolet na 12. pražci 6. struny'));
  play(52, 0, 1500);                                  // flažolet E3
  assert.ok(sheet().includes('Stlm strunu'), 'krok 2');
  play(52, 0, 1500);                                  // bez stíchnutia sa neberie ako tón na pražci
  assert.ok(sheet().includes('Stlm strunu'));
  mic.hz = 0; advance(500);
  play(52, 10, 1500);                                 // tón na pražci o 10 centov vyšší
  assert.ok(sheet().includes('o 10 ¢ vyšší') && sheet().includes('dozadu'), sheet());
  click({ act: 'ionAgain' });
  assert.ok(sheet().includes('1 / 2'));
  click({ act: 'closeSheet' });
  assert.strictEqual(intervals.size, 0, 'mikrofón sa po zavretí vypol');
  click({ tab: 'inst' }); click({ open: 'violin' }); click({ inst: 'violin', tuning: 'std' });
  assert.ok(!view().includes('data-act="inton"'), 'husle nemajú pražce');
});

t('vstavané ladenie sa dá upraviť ako vlastné; nové nástroje', () => {
  click({ tab: 'inst' }); click({ open: 'guitar' }); click({ inst: 'guitar', tuning: 'dropd' });
  click({ tab: 'inst' }); click({ open: 'guitar' });
  assert.ok(view().includes('data-act="copyCustom" data-ci="guitar" data-ct="dropd"'));
  click({ act: 'copyCustom', ci: 'guitar', ct: 'dropd' });
  assert.ok(sheet().includes('value="Gitara – Drop D"'), sheet().slice(0, 600));
  click({ act: 'edSave' });
  const c = settings().custom[settings().custom.length - 1];
  assert.deepStrictEqual(c.notes, [38, 45, 50, 55, 59, 64]);
  assert.strictEqual(settings().inst, 'custom');
  click({ act: 'copyCustom', ci: 'cimbal', ct: 'concert' });   // cimbal má priveľa tónov
  assert.ok(els['#sheet'].hidden);
  click({ tab: 'inst' }); click({ open: 'guitar12' }); click({ inst: 'guitar12', tuning: 'std' });
  assert.ok(view().includes('Gitara 12-strunová') && view().includes('E3 E2 A3 A2 D4 D3 G4 G3 H3 H3 E4 E4'));
  click({ tab: 'inst' }); click({ open: 'tbanjo' }); click({ inst: 'tbanjo', tuning: 'irish' });
  assert.ok(view().includes('Írske') && view().includes('G2 D3 A3 E4'));
});

t('metronóm: spustenie, tempo, ťukanie, takt, vypnutie pri odchode', () => {
  const before = oscillators.length;
  click({ tab: 'metro' });
  assert.ok(view().includes('Metronóm') && view().includes('Spustiť metronóm') && view().includes('Moderato') === false);
  click({ act: 'metro' });
  assert.ok(view().includes('Zastaviť'));
  assert.ok(oscillators.length > before && oscillators[before].frequency.value === 1760, 'prvá doba je zvýraznená');
  click({ act: 'bpm', d: '1' });
  assert.strictEqual(settings().bpm, 101);
  listeners.input({ target: { id: 'm-bpm', value: '999' } });
  assert.strictEqual(settings().bpm, 250);
  click({ act: 'tap' }); advance(500); click({ act: 'tap' }); advance(500); click({ act: 'tap' });
  assert.strictEqual(settings().bpm, 120);
  assert.ok(view().includes('>120<') && view().includes('Allegro'));
  click({ set: 'beats', v: '3' });
  assert.strictEqual(settings().beats, 3);
  click({ set: 'beats', v: '99' });
  assert.strictEqual(settings().beats, 3);
  click({ tab: 'tune' });
  assert.strictEqual(intervals.size, 0, 'metronóm sa pri odchode z karty vypne');
});

t('kresba nástroja: kolíky a struny sa dajú ťuknúť, ručička pri cimbale a v nastaveniach', () => {
  // posledný zvolený nástroj je tenorové bendžo (4 struny, hlava 2+2)
  assert.ok(view().includes('id="t-inst"') && !view().includes('class="needle"'), 'predvolene kresba nástroja');
  const canvasClick = (x, y) => listeners.click({ target: { id: 't-inst', clientWidth: 300, getBoundingClientRect: () => ({ left: 0, top: 0 }), closest: () => null }, clientX: x, clientY: y });
  canvasClick(159, 250);                              // 3. struna zľava na hmatníku = 2. struna
  assert.ok(view().includes('Ladíš ručne 2. strunu'), 'ťuknutie na strunu');
  canvasClick(75, 106);                               // ľavý dolný kolík = najhrubšia struna
  assert.ok(view().includes('Ladíš ručne 4. strunu'), 'ťuknutie na kolík');
  canvasClick(5, 5);                                  // mimo nástroja sa nič nezmení
  assert.ok(view().includes('Ladíš ručne 4. strunu'));
  click({ str: '0' });
  // výber zobrazenia priamo na Ladiť, pri každom nástroji zvlášť
  assert.ok(view().includes('data-view="instrument" type="button" aria-pressed="true"') && view().includes('data-view="gauge"'));
  click({ view: 'zle' });
  assert.deepStrictEqual(settings().views, {});
  click({ view: 'gauge' });
  assert.deepStrictEqual(settings().views, { tbanjo: 'gauge' });
  assert.ok(view().includes('class="needle"') && !view().includes('id="t-inst"'));
  click({ tab: 'inst' }); click({ open: 'violin' }); click({ inst: 'violin', tuning: 'std' });
  assert.ok(view().includes('id="t-inst"'), 'husle si drží vlastné zobrazenie (kresbu)');
  click({ tab: 'inst' }); click({ open: 'tbanjo' }); click({ inst: 'tbanjo', tuning: 'irish' });
  assert.ok(view().includes('class="needle"'), 'bendžo si pamätá ručičku');
  click({ tab: 'inst' }); click({ open: 'cimbal' }); click({ inst: 'cimbal', tuning: 'concert' });
  assert.ok(view().includes('class="needle"') && !view().includes('id="t-inst"') && !view().includes('data-view="instrument"'), 'cimbal nemá kresbu');
  click({ view: 'instrument' });
  assert.ok(!('cimbal' in settings().views), 'pri cimbale sa kresba nedá zvoliť');
  click({ view: 'strobe' });
  assert.deepStrictEqual(settings().views.cimbal, 'strobe');
  assert.ok(view().includes('id="t-strobe"') && !view().includes('class="needle"'), 'stroboskop');
  click({ view: 'gauge' });
  assert.ok(!('cimbal' in settings().views));
  // podvrhnuté hodnoty v úložisku sa zahodia
  const st = settings();
  store['universalTuner.settings.v1'] = JSON.stringify(Object.assign(st, { views: { guitar: 'gauge', violin: '<b>', __proto__: { x: 1 }, nic: 'gauge' } }));
  winListeners.storage({ key: 'universalTuner.settings.v1' });
  click({ tab: 'inst' }); click({ open: 'violin' }); click({ inst: 'violin', tuning: 'std' });   // uloží opravené nastavenia
  assert.deepStrictEqual(settings().views, { guitar: 'gauge' });
  assert.ok(view().includes('id="t-inst"'));
});

t('kresba nástroja: mandolína má zbory (2 kolíky na tón), balalajka vlastnú hlavu', () => {
  const canvasClick = (x, y) => listeners.click({ target: { id: 't-inst', clientWidth: 300, getBoundingClientRect: () => ({ left: 0, top: 0 }), closest: () => null }, clientX: x, clientY: y });
  click({ tab: 'inst' }); click({ open: 'mandolin' }); click({ inst: 'mandolin', tuning: 'std' }); click({ tab: 'tune' });
  assert.ok(view().includes('id="t-inst"'), 'mandolína má kresbu');
  canvasClick(77, 81);                                // horný kolík zboru G
  assert.ok(view().includes('Ladíš ručne 4. strunu'), 'prvý kolík zboru');
  click({ str: '0' });
  canvasClick(77, 106);                               // druhý kolík toho istého zboru
  assert.ok(view().includes('Ladíš ručne 4. strunu'), 'druhý kolík zboru zvolí ten istý tón');
  canvasClick(77, 55);                                // kolík zboru D
  assert.ok(view().includes('Ladíš ručne 3. strunu'));
  click({ str: '1' });
  click({ tab: 'inst' }); click({ open: 'balalaika' }); click({ inst: 'balalaika', tuning: 'prima' }); click({ tab: 'tune' });
  canvasClick(208, 30);                               // jediný kolík vpravo = struna A
  assert.ok(view().includes('Ladíš ručne 1. strunu'), 'balalajka: kolík vpravo');
  click({ str: '2' });
  click({ tab: 'inst' }); click({ open: 'violin' }); click({ inst: 'violin', tuning: 'std' }); click({ tab: 'tune' });
});

t('kapodaster: posunie cieľové tóny gitary, neplatné hodnoty sa zahodia', async () => {
  click({ tab: 'tune' });
  if (view().includes('Zastaviť')) click({ act: 'listen' });   // ladenie z predošlých scenárov vypni
  click({ tab: 'inst' }); click({ open: 'guitar' }); click({ inst: 'guitar', tuning: 'std' });
  click({ tab: 'inst' });
  assert.ok(view().includes('Kapodaster') && view().includes('data-capo="7"'));
  click({ capo: '2' });
  assert.deepStrictEqual(settings().capo, { guitar: 2 });
  click({ capo: '9' }); click({ capo: 'x' });
  assert.deepStrictEqual(settings().capo, { guitar: 2 }, 'neplatný pražec');
  click({ tab: 'tune' });
  assert.ok(view().includes('kapodaster 2'), 'súhrn ukazuje kapodaster');
  // kapodaster priamo pri nástroji na Ladiť
  assert.ok(view().includes('data-act="capoPick"') && view().includes('Kapo 2'));
  click({ act: 'capoPick' });
  assert.ok(!modal().hidden && modal().innerHTML.includes('data-capo="5" type="button" aria-pressed="false"') && modal().innerHTML.includes('data-capo="2" type="button" aria-pressed="true"'));
  click({ capo: '5' });
  assert.ok(modal().hidden, 'výber sa zavrie');
  assert.deepStrictEqual(settings().capo, { guitar: 5 });
  assert.ok(view().includes('Kapo 5'));
  click({ act: 'capoPick' }); click({ act: 'modalCancel' });
  // spodný panel sa zavrie aj potiahnutím nadol (krátke potiahnutie ho nechá otvorený)
  const card = { classList: { add() {}, remove() {} }, style: {}, setPointerCapture() {} };
  const grab = { closest: q => q === '.modal-card' ? card : null };
  click({ act: 'capoPick' });
  listeners.pointerdown({ target: grab, clientX: 0, clientY: 300 }); listeners.pointermove({ clientX: 0, clientY: 340 }); listeners.pointerup({});
  assert.ok(!modal().hidden && card.style.transform === '', 'krátke potiahnutie');
  listeners.pointerdown({ target: grab, clientX: 0, clientY: 300 }); listeners.pointermove({ clientX: 0, clientY: 420 }); listeners.pointerup({});
  assert.ok(modal().hidden, 'potiahnutie nadol zavrie okno');
  assert.ok(modal().hidden);
  click({ act: 'capoPick' }); click({ capo: '2' });
  assert.ok(!view().includes('data-act="inton"'), 'intonácia sa s kapodastrom nekontroluje');
  click({ act: 'listen' }); await flush();
  play(42, 0, 1500);                                  // F♯2 = najhrubšia struna s kapodastrom na 2. pražci
  assert.strictEqual(live().status, 'Naladené');
  assert.ok(/class="str on ok" data-str="0"/.test(live().strings), live().strings);
  click({ act: 'listen' });
  click({ tab: 'inst' }); click({ capo: '0' });
  assert.deepStrictEqual(settings().capo, {});
  click({ open: 'bass' }); click({ inst: 'bass', tuning: 'std4' }); click({ tab: 'inst' });
  assert.ok(!view().includes('data-capo='), 'basa nemá kapodaster');
  click({ tab: 'tune' });
  assert.ok(!view().includes('data-act="capoPick"'), 'basa nemá tlačidlo Kapo');
  click({ act: 'capoPick' });
  assert.ok(modal().hidden);
  click({ tab: 'inst' });
  click({ capo: '3' });
  assert.deepStrictEqual(settings().capo, {});
});

t('flažolety: basa ladí na 12. pražci o oktávu vyššie', async () => {
  assert.ok(view().includes('Ladenie flažoletmi'));
  click({ harm: '12' });
  assert.deepStrictEqual(settings().harm, { bass: 12 });
  click({ harm: '5' });
  assert.deepStrictEqual(settings().harm, { bass: 12 });
  click({ tab: 'tune' });
  assert.ok(view().includes('flažolety 12') && view().includes('Hraj flažolet na 12. pražci'));
  click({ act: 'listen' }); await flush();
  play(40, 0, 1500);                                  // E2 = flažolet struny E1
  assert.ok(/class="str on ok" data-str="0"/.test(live().strings), live().strings);
  click({ act: 'listen' });
  click({ tab: 'inst' }); click({ harm: '0' });
  assert.deepStrictEqual(settings().harm, {});
});

t('moje nástroje: uloženie, prepnutie jedným ťuknutím, odstránenie, podvrhnuté profily', () => {
  click({ open: 'guitar' }); click({ inst: 'guitar', tuning: 'dropd' }); click({ tab: 'inst' }); click({ capo: '3' });
  click({ tab: 'inst' });
  assert.ok(view().includes('Moje nástroje') && view().includes('Pridať vybraný nástroj'));
  click({ act: 'newProf' });
  listeners.input({ target: { id: 'prof-name', value: 'Moja <b>akustika</b>' } });
  click({ act: 'saveProf' });
  const p = settings().profiles;
  assert.strictEqual(p.length, 1);
  assert.strictEqual(p[0].name, 'Moja bakustika/b');
  assert.ok(p[0].inst === 'guitar' && p[0].tuning === 'dropd' && p[0].capo === 3);
  assert.ok(!view().includes('Pridať vybraný nástroj'), 'rovnaký profil sa neukladá dvakrát');
  click({ open: 'violin' }); click({ inst: 'violin', tuning: 'std' });
  assert.strictEqual(settings().inst, 'violin');
  click({ tab: 'inst' });
  click({ prof: p[0].id });
  assert.ok(settings().inst === 'guitar' && settings().tuning === 'dropd' && settings().capo.guitar === 3);
  assert.ok(view().includes('kapodaster 3'), 'prepne na Ladiť');
  click({ prof: 'pnic' });
  // podvrhnuté profily: neznámy nástroj, zlé ladenie, __proto__, HTML v názve, zlé A4
  const st = settings();
  store['universalTuner.settings.v1'] = JSON.stringify(Object.assign(st, { profiles: st.profiles.concat([
    { id: 'px1', name: 'Zlý', inst: 'nic', tuning: 'std' }, { id: 'px2', name: 'x', inst: 'guitar', tuning: 'zle' },
    { id: '__proto__', name: 'x', inst: 'guitar', tuning: 'std' }, { id: 'px3', name: '<img src=x onerror=alert(1)>', inst: 'violin', tuning: 'std', a4: 9999, capo: 5, harm: 12, view: '<b>' },
    { id: p[0].id, name: 'duplikát', inst: 'guitar', tuning: 'std' }, 'text', null]) }));
  winListeners.storage({ key: 'universalTuner.settings.v1' });
  click({ tab: 'inst' });
  click({ set: 'strWeeks', v: '12' });                // uloží opravené nastavenia
  const q = settings().profiles;
  assert.deepStrictEqual(q.map(x => x.id), [p[0].id, 'px3']);
  assert.ok(!/[<>]/.test(q[1].name) && q[1].a4 === 440 && q[1].capo === 0 && q[1].harm === 0 && q[1].view === '');
  assert.ok(!view().includes('<img'));
  click({ act: 'askDelProf', id: 'px3' });
  click({ act: 'modalOk' });
  assert.strictEqual(settings().profiles.length, 1);
  click({ capo: '0' });
});

t('výmena strún: zápis dátumu, pripomienka po nastavených týždňoch, odklad', () => {
  assert.ok(view().includes('Výmenu strún si ešte nezapísal'));
  click({ act: 'strNew' });
  const d0 = settings().strDate.guitar;
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(d0));
  click({ set: 'strWeeks', v: '4' });
  click({ set: 'strWeeks', v: '5' });
  assert.strictEqual(settings().strWeeks, 4);
  click({ tab: 'tune' });
  assert.ok(!view().includes('Čas na nové struny'));
  fakeNow += 30 * 864e5;
  click({ tab: 'inst' }); click({ tab: 'tune' });
  assert.ok(view().includes('Čas na nové struny') && view().includes('ubehlo 4 týž.'));
  click({ act: 'strSnooze' });
  assert.ok(!view().includes('Čas na nové struny'), 'odložené o týždeň');
  fakeNow += 8 * 864e5;
  click({ tab: 'inst' }); click({ tab: 'tune' });
  assert.ok(view().includes('Čas na nové struny'));
  click({ act: 'strNew' });
  assert.ok(!view().includes('Čas na nové struny') && !('guitar' in settings().strSnooze));
  // dátum v budúcnosti alebo nezmyselný sa zahodí
  const st = settings();
  store['universalTuner.settings.v1'] = JSON.stringify(Object.assign(st, { strDate: { guitar: '2999-01-01', violin: '2026-13-45', bass: '<b>', nic: '2026-01-01', ukulele: '2026-01-02' } }));
  winListeners.storage({ key: 'universalTuner.settings.v1' });
  click({ tab: 'inst' }); click({ set: 'strWeeks', v: '8' });
  assert.deepStrictEqual(settings().strDate, { ukulele: '2026-01-02' });
});

t('metronóm: prízvuky, delenie doby, zvuk a tréner tempa', () => {
  click({ tab: 'metro' });
  assert.ok(!els['#phone'].dataset.tune, 'mimo Ladiť obrazovka bez farby');
  // tempo ťahaním po veľkom čísle: 60 bodov nahor = +10 BPM, ťahanie mimo neho nič nemení
  const bpmD = settings().bpm, cls = { add() {}, remove() {} };
  const bpmEl = { classList: cls, setPointerCapture() {} };
  listeners.pointerdown({ target: { closest: q => q === '.bpm-drag' ? bpmEl : null }, clientX: 0, clientY: 100, pointerId: 1 });
  listeners.pointermove({ clientX: 0, clientY: 40 });
  listeners.pointerup({});
  assert.strictEqual(settings().bpm, bpmD + 10);
  listeners.pointermove({ clientX: 0, clientY: -500 });
  assert.strictEqual(settings().bpm, bpmD + 10);
  // tempo naspäť
  for (let i = 0; i < 10; i++) click({ act: 'bpm', d: '-1' });
  assert.strictEqual(settings().bpm, bpmD);
  click({ set: 'beats', v: '4' });
  assert.strictEqual(settings().accent, '2111');
  click({ acc: '1' });                                // doba → ticho
  assert.strictEqual(settings().accent, '2011');
  click({ acc: '0' });                                // prízvuk → doba
  assert.strictEqual(settings().accent, '1011');
  click({ acc: '9' });
  assert.strictEqual(settings().accent, '1011');
  click({ set: 'sub', v: '2' }); click({ set: 'sub', v: '5' });
  assert.strictEqual(settings().sub, 2);
  click({ set: 'click', v: 'bell' }); click({ set: 'click', v: 'zle' });
  assert.strictEqual(settings().click, 'bell');
  click({ set: 'trOn', v: '1' });
  assert.ok(settings().trOn && view().includes('Cieľové tempo'));
  click({ set: 'trBars', v: '2' }); click({ set: 'trStep', v: '5' });
  click({ act: 'trT', d: '-5' });
  click({ act: 'bpm', d: '-999' });
  const bpm0 = settings().bpm;
  while (settings().trTarget < bpm0 + 10) click({ act: 'trT', d: '5' });
  const before = oscillators.length;
  click({ act: 'metro' });
  advance(Math.ceil(2 * 4 * 60 / bpm0 * 1000) + 300);  // 2 takty
  assert.strictEqual(settings().bpm, bpm0 + 5, 'po 2 taktoch +5 BPM');
  const n = oscillators.length - before;
  assert.ok(n >= 2 * 4 * 2 - 4, 'ozývajú sa aj osminy: ' + n);
  click({ act: 'metro' });
  click({ set: 'trOn', v: '0' }); click({ set: 'sub', v: '1' }); click({ set: 'click', v: 'beep' });
  // podvrhnuté hodnoty metronómu
  const st = settings();
  store['universalTuner.settings.v1'] = JSON.stringify(Object.assign(st, { accent: '29<1', sub: 7, click: '<b>', trStep: 3, trTarget: 9999, trOn: 'ano' }));
  winListeners.storage({ key: 'universalTuner.settings.v1' });
  click({ set: 'beats', v: '4' });
  const c = settings();
  assert.ok(c.accent === '2111' && c.sub === 1 && c.click === 'beep' && c.trStep === 5 && c.trTarget === 140 && c.trOn === false);
});

t('spev: graf výšky hlasu, mikrofón sa po zavretí vypne', async () => {
  click({ tab: 'tune' });
  const opened = micOpened;
  click({ act: 'sing' }); await flush();
  assert.ok(sheet().includes('Ako čisto spievaš') && sheet().includes('id="sing-cv"'));
  assert.strictEqual(micOpened, opened + 1);
  play(57, 0, 1000);
  click({ act: 'closeSheet' });
  assert.strictEqual(intervals.size, 0, 'mikrofón vypnutý');
  click({ tab: 'inst' }); click({ open: 'violin' }); click({ inst: 'violin', tuning: 'std' }); click({ tab: 'tune' });
});

t('doladenie strún: cieľ struny sa posunie o centy, neplatné hodnoty sa zahodia', async () => {
  click({ tab: 'inst' }); click({ inst: 'guitar', tuning: 'std' });
  click({ tab: 'inst' });
  assert.ok(view().includes('data-act="offsOpen"'), 'pri zvolenom nástroji je doladenie strún');
  click({ act: 'offsOpen' });
  for (let i = 0; i < 4; i++) click({ off: '0', d: '-1' });
  click({ off: '99', d: '-1' }); click({ off: '1', d: '5' });
  assert.deepStrictEqual(settings().offs, { guitar: [-4, 0, 0, 0, 0, 0] });
  assert.ok(view().includes('<b>−4 ¢</b>') && view().includes('data-act="offsPreset"') && view().includes('data-act="offsReset"'));
  click({ tab: 'tune' }); click({ view: 'gauge' });
  click({ act: 'listen' }); await flush();
  play(40, -4, 1200);
  assert.ok(live().state === 'ok' && /^[±+−][01] ¢$/.test(live().cents), 'E2 o 4 centy nižšie je s doladením naladené: ' + live().cents);
  click({ act: 'listen' });
  // referenčný tón struny hrá tiež s doladením
  click({ tab: 'tones' });
  const b = oscillators.length;
  assert.ok(view().includes('data-tone="40" type="button" aria-pressed="false"') && view().includes('data-ti="0"'));
  click({ tone: '40', ti: '0' });
  assert.ok(Math.abs(P.cents(oscillators[b].frequency.value, P.midiToHz(40)) + 4) < 0.01, 'tón 6. struny je o 4 centy nižšie');
  click({ act: 'stopTone' });
  click({ tab: 'inst' }); click({ act: 'offsPreset' });
  assert.deepStrictEqual(settings().offs.guitar, [-4, -3, -2, -1, -2, 0]);
  click({ act: 'offsReset' });
  assert.deepStrictEqual(settings().offs, {});
  // podvrhnutá záloha: veľké čísla, zlý nástroj, __proto__ ani texty neprejdú
  const bad = { app: 'universal-tuner', version: 1, settings: { inst: 'guitar', tuning: 'std', offs: JSON.parse('{"guitar":[99,0,0,0,0,0],"bass":[-3,2,0,1],"zle":[1],"__proto__":[1],"violin":"<b>"}'),
    noise: 'áno', say: '<script>', lefty: 1, poly: 7, countIn: 'x', presets: [{ id: 'm1', name: '<b>Valčík</b>', bpm: 92, beats: 3, accent: '2xx', sub: 9, poly: 3 }, { id: 'm2', bpm: 1e9, beats: 4 }, { id: '<i>', bpm: 100, beats: 4 }, null] } };
  click({ act: 'settings' });
  await listeners.change({ target: { id: 'import-file', files: [new Blob([JSON.stringify(bad)])], dataset: {} } }); await flush();
  const st = settings();
  assert.deepStrictEqual(st.offs, { bass: [-3, 2, 0, 1] });
  assert.deepStrictEqual([st.noise, st.say, st.lefty, st.poly, st.countIn], [false, 'off', false, 0, false]);
  assert.deepStrictEqual(st.presets, [{ id: 'm1', name: 'bValčík/b', bpm: 92, beats: 3, sub: 1, accent: '211', poly: 3 }]);
  click({ act: 'askDelPreset', id: 'm1' }); click({ act: 'modalOk' });
  click({ act: 'closeSheet' }); click({ tab: 'tune' });
  assert.deepStrictEqual(settings().presets, []);
});

t('ladenie v hluku: pri zvolenej strune appka nájde jej tón aj popri hlasnejšom cudzom tóne', async () => {
  click({ tab: 'inst' }); click({ inst: 'guitar', tuning: 'std' });
  click({ act: 'listen' }); await flush();
  click({ str: '0' });
  mic.sines = [{ hz: 392, amp: 0.3 }]; mic.amp = 0.08;
  play(40, -20, 1500);
  assert.ok(!/^−(1[89]|2[0-2]) ¢$/.test(live().cents), 'bez ladenia v hluku cudzí tón prekryje strunu: ' + live().cents);
  click({ act: 'settings' }); click({ set: 'noise', v: '1' });
  assert.ok(sheet().includes('Ladenie v hluku') && settings().noise === true);
  click({ act: 'closeSheet' });
  assert.ok(view().includes('Ladenie v hluku: ťukni na strunu'), 'bez zvolenej struny appka poradí ťuknúť na strunu');
  click({ str: '0' });
  play(40, -20, 2000);
  assert.ok(/^−(1[6-9]|2[0-4]) ¢$/.test(live().cents) && live().state === 'low' && live().note.startsWith('E'), 'v hluku nameria strunu E2 asi o 20 centov nízko: ' + live().cents);
  mic.hz = 0; advance(2500);
  assert.strictEqual(live().state, 'listen', 'samotný cudzí tón sa za strunu nepovažuje');
  mic.sines = []; mic.amp = 0.2;
  click({ act: 'listen' });
  click({ act: 'settings' }); click({ set: 'noise', v: '0' }); click({ act: 'closeSheet' });
});

t('hlásenie zvukom: hlboké pípnutie = nízko, dve stúpajúce = naladené', async () => {
  click({ act: 'settings' });
  assert.ok(sheet().includes('data-set="say" data-v="beep"') && !sheet().includes('data-v="voice"'), 'hlas sa ponúka len tam, kde ho zariadenie vie');
  click({ set: 'say', v: 'zle' }); click({ set: 'say', v: 'beep' });
  assert.strictEqual(settings().say, 'beep');
  click({ act: 'closeSheet' });
  click({ act: 'listen' }); await flush();
  const b = oscillators.length;
  play(45, -25, 1500);
  const low = oscillators.slice(b).map(o => o.frequency.value);
  assert.ok(low.length === 1 && low[0] === 293.7, 'nízko = jedno hlboké pípnutie: ' + low);
  play(45, 0, 1500);
  const all = oscillators.slice(b).map(o => o.frequency.value);
  assert.deepStrictEqual(all.slice(-2), [880, 1174.7], 'naladené = dve stúpajúce pípnutia: ' + all);
  const n = oscillators.length;
  advance(3000);
  assert.strictEqual(oscillators.length, n, 'naladené zaznie len raz');
  mic.hz = 0; advance(2000);
  click({ act: 'listen' });
  click({ act: 'settings' }); click({ set: 'say', v: 'off' }); click({ act: 'closeSheet' });
});

t('rozpoznanie nástroja: struny ukulele pri zvolenej gitare ponúknu prepnutie', async () => {
  click({ act: 'listen' }); await flush();
  play(67, 0, 700); mic.hz = 0; advance(300);
  play(60, 5, 700); mic.hz = 0; advance(300);
  assert.ok(!view().includes('data-act="sugYes"'), 'dva tóny ešte nestačia');
  play(64, -5, 700); mic.hz = 0; advance(300);
  assert.ok(view().includes('data-act="sugYes"') && view().includes('Znie to ako <b>Ukulele · Štandardné (vysoké G)</b>'), 'po troch strunách ponuka ukulele');
  click({ act: 'sugYes' });
  assert.deepStrictEqual([settings().inst, settings().tuning], ['ukulele', 'std']);
  assert.ok(!view().includes('data-act="sugYes"'));
  // struny huslí pri ukulele: ponuka, odmietnutie platí do zavretia appky
  play(55, 0, 700); mic.hz = 0; advance(300); play(62, 0, 700); mic.hz = 0; advance(300); play(69, 0, 700); mic.hz = 0; advance(300);
  assert.ok(view().includes('Znie to ako <b>Husle · Štandardné</b>'), 'ponuka huslí');
  click({ act: 'sugNo' });
  assert.ok(!view().includes('data-act="sugYes"') && settings().inst === 'ukulele');
  play(55, 0, 700); mic.hz = 0; advance(300); play(62, 0, 700); mic.hz = 0; advance(300); play(76, 0, 700); mic.hz = 0; advance(300);
  assert.ok(!view().includes('data-act="sugYes"'), 'po odmietnutí sa už neponúka');
  click({ act: 'listen' });
  click({ act: 'settings' });
  assert.ok(sheet().includes('Rozpoznať nástroj'));
  click({ set: 'suggest', v: '0' });
  assert.strictEqual(settings().suggest, false);
  click({ act: 'closeSheet' });
  click({ tab: 'inst' }); click({ inst: 'guitar', tuning: 'std' });
});

t('akordy: hmaty pre zvolené ladenie a kontrola všetkých strún naraz', async () => {
  assert.ok(view().includes('data-act="chords"'), 'pri gitare je odkaz na akordy');
  click({ act: 'chords' });
  assert.ok(sheet().includes('Akordy a kontrola strún') && sheet().includes('Prázdne struny (všetky naraz)') && sheet().includes('data-act="closeSheet" type="button">Zrušiť'));
  click({ chroot: '0' });
  assert.ok(sheet().includes('class="chord"') && sheet().includes('× 3 2 0 1 0') && sheet().includes('1 / 5'), 'C dur = x32010');
  click({ chtype: 'm7' }); click({ chtype: 'zle' });
  assert.ok(sheet().includes('<h3>Cm7</h3>'));
  click({ chroot: '11' }); click({ chtype: 'maj' });
  assert.ok(sheet().includes('<h3>H</h3>'), 'slovenské názvy: H');
  click({ act: 'chVar', d: '1' });
  assert.ok(sheet().includes('2 / '));
  click({ chroot: '-1' }); click({ chroot: '55' });
  const opened = micOpened, stopped = tracksStopped;
  click({ act: 'chCheck' }); await flush();
  assert.strictEqual(micOpened, opened + 1);
  assert.ok(sheet().includes('Zabrnkaj a nechaj znieť'));
  // všetky prázdne struny naraz, 5. struna (A2) je o 30 centov vysoko
  mic.amp = 0.08; mic.hz = P.midiToHz(40);
  mic.more = [45, 50, 55, 59, 64].map(m => P.midiToHz(m) * (m === 45 ? Math.pow(2, 30 / 1200) : 1));
  advance(700);
  const res = els['#ch-res'].innerHTML;
  assert.strictEqual((res.match(/str res ok/g) || []).length, 5, res);
  assert.ok(/str res hi" role="img" aria-label="5\. struna A2: \+(29|30|31) ¢"/.test(res), res);
  assert.strictEqual(els['#ch-status'].textContent, '1 struna neladí');
  mic.more = [45, 50, 55, 59, 64].map(m => P.midiToHz(m));
  advance(700);
  assert.strictEqual(els['#ch-status'].textContent, 'Všetky zmerané struny ladia');
  mic.more = []; mic.hz = 0; mic.amp = 0.2;
  click({ act: 'closeSheet' });
  assert.strictEqual(tracksStopped, stopped + 1, 'po zavretí okna sa mikrofón vypne');
  assert.ok(els['#sheet'].hidden);
  // husle nemajú pražce: bez akordov
  click({ tab: 'inst' }); click({ inst: 'violin', tuning: 'std' });
  assert.ok(!view().includes('data-act="chords"'));
  click({ tab: 'inst' }); click({ inst: 'guitar', tuning: 'std' });
});

t('tréning sluchu: intervaly a zaspievanie tónu, skóre len do zavretia okna', async () => {
  const realRandom = Math.random;
  Math.random = () => 0;                      // spodný tón C3, prvý interval úrovne (veľká tercia)
  try {
    click({ tab: 'tones' });
    assert.ok(view().includes('data-act="ear"'));
    const b = oscillators.length;
    click({ act: 'ear' });
    assert.ok(sheet().includes('Aký je to interval?') && sheet().includes('data-eariv="4"') && sheet().includes('veľká tercia') && !sheet().includes('data-eariv="1"'));
    assert.ok(Math.abs(oscillators[b].frequency.value - P.midiToHz(48)) < 0.01 && Math.abs(oscillators[b + 1].frequency.value - P.midiToHz(52)) < 0.01, 'zahrá C3 a E3');
    click({ eariv: '5' });
    assert.ok(sheet().includes('Správne: veľká tercia') && sheet().includes('Správne 0 z 1') && sheet().includes('opt wrong" data-eariv="5"') && sheet().includes('opt right" data-eariv="4"'));
    click({ eariv: '4' });
    assert.ok(sheet().includes('Správne 0 z 1'), 'druhá odpoveď na tú istú otázku sa neráta');
    click({ act: 'earNext' }); click({ eariv: '4' });
    assert.ok(sheet().includes('Správne ✓') && sheet().includes('Správne 1 z 2'));
    click({ earlv: '2' });
    assert.ok(sheet().includes('data-eariv="1"') && sheet().includes('tritonus') && sheet().includes('Správne 0 z 0'));
    // zaspievaj tón: mikrofón sa zapne, oktáva nerozhoduje
    const opened = micOpened, stopped = tracksStopped;
    click({ earkind: 'sing' }); await flush();
    assert.strictEqual(micOpened, opened + 1);
    assert.ok(sheet().includes('Zaspievaj tento tón'));
    play(60, 12, 600);
    assert.ok(sheet().includes('Zaspievaj tento tón'), 'kým tón z reproduktora hrá, mikrofón ho neberie ako odpoveď');
    advance(1000);
    play(60, 12, 1200);
    assert.ok(sheet().includes('Správne ✓ (+12 ¢)') && sheet().includes('Správne 1 z 1'), 'C4 je správna odpoveď na C3');
    mic.hz = 0; advance(1500);
    click({ act: 'earNext' }); advance(1600);
    play(62, 0, 1200);
    assert.ok(sheet().includes('Vedľa: znel C3, ty D4') && sheet().includes('Správne 1 z 2'));
    mic.hz = 0;
    click({ act: 'closeSheet' });
    assert.strictEqual(tracksStopped, stopped + 1);
    assert.ok(settings().ear === undefined, 'skóre sa neukladá');
    click({ tab: 'tune' });
  } finally { Math.random = realRandom; }
});

t('spev: vyhodnotenie držaných tónov', async () => {
  click({ act: 'sing' }); await flush();
  assert.ok(sheet().includes('data-act="singSum"'));
  click({ act: 'singSum' });
  assert.ok(sheet().includes('Najprv chvíľu spievaj'));
  click({ act: 'singSum' });
  play(57, 0, 1800); mic.hz = 0; advance(400);
  play(60, 30, 1800); mic.hz = 0; advance(400);
  click({ act: 'singSum' });
  assert.ok(/Priemerná odchýlka 1[3-6] ¢ · (4\d|5\d) % času čisto/.test(sheet()), sheet().match(/Priemerná[^<]*/));
  assert.ok(/sing-row good"><b>A<sub>3<\/sub><\/b>/.test(sheet()) && /sing-row"><b>C<sub>4<\/sub><\/b>.*\+(29|30|31) ¢ · Vysoko/.test(sheet()), 'A3 čisto, C4 vysoko');
  click({ act: 'singReset' });
  click({ act: 'singSum' });
  assert.ok(sheet().includes('Najprv chvíľu spievaj'));
  click({ act: 'closeSheet' });
});

t('metronóm: uložené tempá, 7 dôb, polyrytmus a odpočítanie', () => {
  click({ tab: 'metro' });
  click({ set: 'beats', v: '7' }); click({ set: 'poly', v: '3' }); click({ set: 'poly', v: '9' }); click({ set: 'countIn', v: '1' });
  listeners.input({ target: { id: 'm-bpm', value: '140' } });
  const st = settings();
  assert.deepStrictEqual([st.beats, st.accent, st.poly, st.countIn, st.bpm], [7, '2111111', 3, true, 140]);
  assert.ok(view().includes('data-set="beats" data-v="12"') && view().includes('3 : 7') && view().includes('Uložené tempá'));
  // uloženie pod názvom; zavretie so zmeneným názvom sa najprv spýta
  click({ act: 'newPreset' });
  assert.ok(sheet().includes('id="preset-name"') && sheet().includes('140 BPM · 7 dôb · 3:7') && sheet().includes('>Zrušiť<'));
  click({ act: 'closeSheet' });
  assert.ok(els['#sheet'].hidden, 'bez zmeny sa okno zavrie hneď');
  click({ act: 'newPreset' });
  listeners.input({ target: { id: 'preset-name', value: 'Sedemosminová <b>' } });
  click({ act: 'closeSheet' });
  assert.ok(!els['#sheet'].hidden && modal().innerHTML.includes('Údaje boli zmenené. Chceš ich uložiť?') && modal().innerHTML.includes('Neukladať'));
  click({ act: 'modalCancel' });
  assert.ok(!els['#sheet'].hidden && modal().hidden, 'Zrušiť = ostať v okne');
  listeners.keydown({ key: 'Escape' });
  assert.ok(!modal().hidden, 'aj Esc sa najprv spýta');
  click({ act: 'unsSave' });
  assert.ok(els['#sheet'].hidden && modal().hidden);
  const p = settings().presets[0];
  assert.deepStrictEqual([p.name, p.bpm, p.beats, p.poly, p.accent], ['Sedemosminová b', 140, 7, 3, '2111111']);
  assert.ok(view().includes('data-preset="' + p.id + '" type="button" aria-pressed="true"') && !view().includes('data-act="newPreset"'));
  click({ set: 'beats', v: '4' }); click({ set: 'poly', v: '0' }); click({ act: 'bpm', d: '-20' });
  assert.ok(view().includes('aria-pressed="false"><span class="nm">Sedemosminová b'));
  click({ preset: 'zle' }); click({ preset: p.id });
  assert.deepStrictEqual([settings().bpm, settings().beats, settings().poly], [140, 7, 3]);
  // Neukladať zahodí rozpracovaný názov
  click({ act: 'bpm', d: '1' }); click({ act: 'newPreset' });
  listeners.input({ target: { id: 'preset-name', value: 'Iné' } });
  click({ act: 'closeSheet' }); click({ act: 'unsDiscard' });
  assert.ok(els['#sheet'].hidden && settings().presets.length === 1);
  click({ act: 'bpm', d: '-1' });
  // odpočítanie: jeden takt rovnakých úderov, potom takt s prízvukom a tromi údermi druhého hlasu
  const b = oscillators.length;
  click({ act: 'metro' });
  advance(Math.ceil(7 * 60000 / 140) - 200);
  assert.ok(oscillators.slice(b).every(o => o.frequency.value === 1318.5) && oscillators.length - b === 7, 'odpočítanie 7 úderov: ' + oscillators.slice(b).map(o => o.frequency.value));
  assert.ok(/^[1-7]$/.test(els['#m-count'].textContent), 'počas odpočítania je vidno číslo');
  advance(Math.ceil(7 * 60000 / 140) + 100);
  const bar = oscillators.slice(b + 7).map(o => o.frequency.value);
  assert.strictEqual(bar[0], 1760, 'po odpočítaní prvá doba s prízvukom');
  assert.ok(bar.filter(f => f === 587.3).length >= 3 && bar.filter(f => f === 587.3).length <= 4, 'tri údery druhého hlasu na takt: ' + bar);
  assert.strictEqual(els['#m-count'].textContent, '');
  click({ act: 'metro' });
  click({ act: 'askDelPreset', id: p.id }); click({ act: 'modalOk' });
  assert.deepStrictEqual(settings().presets, []);
  click({ set: 'beats', v: '4' }); click({ set: 'poly', v: '0' }); click({ set: 'countIn', v: '0' });
  click({ tab: 'tune' });
});

t('neuložené zmeny: vlastné ladenie a profil sa pri zmene najprv spýtajú', () => {
  click({ tab: 'inst' }); click({ act: 'newCustom' });
  click({ act: 'closeEditor' });
  assert.ok(els['#sheet'].hidden, 'bez zmeny sa editor zavrie hneď');
  click({ act: 'newCustom' });
  listeners.input({ target: { id: 'ed-name', value: 'Skúška' } });
  click({ act: 'closeEditor' });
  assert.ok(!els['#sheet'].hidden && modal().innerHTML.includes('Údaje boli zmenené'));
  click({ act: 'unsDiscard' });
  assert.ok(els['#sheet'].hidden && settings().custom.length === 0);
  click({ act: 'newCustom' });
  click({ act: 'edAdd' });
  click({ act: 'closeSheet' });
  assert.ok(!modal().hidden, 'aj pridaná struna je zmena');
  click({ act: 'unsSave' });
  assert.ok(els['#sheet'].hidden && settings().custom.length === 1 && settings().custom[0].notes.length === 7 && settings().inst === 'custom');
  click({ tab: 'inst' }); click({ act: 'newProf' });
  listeners.input({ target: { id: 'prof-name', value: 'Sedmička' } });
  click({ act: 'closeSheet' });
  assert.ok(!modal().hidden);
  click({ act: 'unsSave' });
  assert.strictEqual(settings().profiles[settings().profiles.length - 1].name, 'Sedmička');
  // upratanie
  const pid = settings().profiles[settings().profiles.length - 1].id, cid = settings().custom[0].id;
  click({ act: 'askDelProf', id: pid }); click({ act: 'modalOk' });
  click({ act: 'askDelCustom', id: cid }); click({ act: 'modalOk' });
  assert.deepStrictEqual([settings().custom.length, settings().inst], [0, 'guitar']);
  click({ tab: 'tune' });
});

t('ľaváci: zrkadlová kresba a poradie strún; pódium: len veľký tón', async () => {
  click({ view: 'instrument' });
  const canvasClick = (x, y) => listeners.click({ target: { id: 't-inst', clientWidth: 300, getBoundingClientRect: () => ({ left: 0, top: 0 }), closest: () => null }, clientX: x, clientY: y });
  canvasClick(115, 250);
  const right = view().match(/Ladíš ručne (\d)\. strunu/)[1];
  click({ str: String(6 - Number(right)) });
  click({ act: 'settings' }); click({ set: 'lefty', v: '1' }); click({ act: 'closeSheet' });
  assert.ok(settings().lefty === true && view().includes('class="strings lefty"'));
  canvasClick(300 - 115, 250);
  assert.ok(view().includes('Ladíš ručne ' + right + '. strunu'), 'tá istá struna je pri ľavákoch na opačnej strane');
  click({ str: String(6 - Number(right)) });
  click({ act: 'chords' }); click({ chroot: '0' });
  const xs = [...sheet().matchAll(/<text class="lbl" x="(\d+)" y="22"/g)].map(m => Number(m[1]));
  assert.deepStrictEqual(xs, [184], 'tlmená 6. struna je v diagrame vpravo');
  click({ act: 'closeSheet' });
  click({ act: 'settings' }); click({ set: 'lefty', v: '0' }); click({ act: 'closeSheet' });
  // pódium
  assert.ok(view().includes('data-act="stage"') && view().includes('class="inst-btn"'));
  click({ act: 'stage' });
  assert.strictEqual(els['#phone'].dataset.stage, '1');
  assert.ok(!view().includes('class="inst-btn"') && !view().includes('data-act="sing"') && !view().includes('id="t-inst"') && view().includes('id="t-note"') && view().includes('class="needle"') && view().includes('Ukončiť režim pódium'));
  click({ act: 'listen' }); await flush();
  play(45, 0, 1200);
  assert.ok(live().state === 'ok' && els['#phone'].dataset.tune === 'ok');
  click({ act: 'listen' });
  click({ tab: 'tones' });
  assert.strictEqual(els['#phone'].dataset.stage, undefined, 'mimo Ladiť je obrazovka bežná');
  click({ tab: 'tune' });
  listeners.keydown({ key: 'Escape' });
  assert.ok(els['#phone'].dataset.stage === undefined && view().includes('class="inst-btn"'), 'Esc režim ukončí');
  click({ view: 'gauge' });
});

t('nové nástroje: harfa po strunách, charango, lap steel, klarinet in A', async () => {
  click({ tab: 'inst' });
  ['Harfa', 'Charango', 'Cavaquinho', 'Dulcimer', 'Oud', 'Lap steel gitara'].forEach(n => assert.ok(view().includes(n), n));
  click({ inst: 'harp', tuning: 'cmaj' });
  assert.ok(view().includes('class="strings grid"') && view().includes('C2 – A6 · 34 tónov') && !view().includes('data-act="chords"'));
  click({ tab: 'inst' }); click({ inst: 'charango', tuning: 'std' });
  assert.ok((view().match(/data-str=/g) || []).length === 10);
  click({ tab: 'inst' }); click({ inst: 'cavaquinho', tuning: 'std' });
  assert.ok(view().includes('data-act="chords"') && view().includes('data-act="capoPick"'));
  click({ tab: 'inst' }); click({ chroma: 'a' });
  assert.strictEqual(settings().transpose, 'a');
  click({ act: 'listen' }); await flush();
  play(69, 0, 900);
  assert.ok(live().note.startsWith('C<sub>5') && live().heard.includes('A4'), 'znejúce A4 je pre klarinet in A zapísané C5: ' + live().note);
  click({ act: 'listen' });
  click({ tab: 'inst' }); click({ inst: 'guitar', tuning: 'std' });
});

t('jazyky: úplné slovníky, po inštalácii jazyk telefónu (inak angličtina), výber jazyka v nastaveniach', () => {
  const I = global.UTI18N, sk = I.dict('sk');
  const ph = x => [...new Set(JSON.stringify(x).match(/\{\w+\}/g) || [])].sort().join();
  assert.strictEqual(I.languages().length, 12, 'má byť 12 jazykov');
  I.languages().forEach(({ code }) => {
    const d = I.dict(code);
    assert.ok(d._dec && d._name && d._htmlLang && d._flag, code + ': chýba _dec/_name/_htmlLang/_flag');
    Object.keys(d).forEach(k => assert.ok(k in sk, code + ': kľúč navyše ' + k));
    Object.keys(sk).filter(k => k[0] !== '_').forEach(k => {
      assert.ok(k in d, code + ': chýba ' + k);
      if (typeof sk[k] === 'object') assert.ok(d[k].other && Object.values(d[k]).every(v => v.includes('{n}')), code + ': množné číslo ' + k);
      else assert.strictEqual(ph(d[k]), ph(sk[k]), code + ': premenné v ' + k);
    });
    assert.ok(/^[a-z0-9-]+$/.test(d.backupFile), code + ': názov súboru zálohy');
  });
  // jazyk telefónu: prvý podporovaný z preferovaných jazykov (xx alebo xx-…), inak angličtina
  assert.strictEqual(I.detect(['de-AT', 'en-US']), 'de', 'de-AT → de');
  assert.strictEqual(I.detect(['cs-CZ', 'zh-Hant-TW', 'sk']), 'zh', 'zh-Hant-TW → zh');
  assert.strictEqual(I.detect(['SK-sk']), 'sk', 'veľké písmená');
  assert.strictEqual(I.detect(['cs-CZ', 'hu', '']), 'en', 'nepodporovaný jazyk → angličtina');
  assert.strictEqual(I.detect(['english']), 'en', 'len kód jazyka, nie začiatok slova');
  assert.strictEqual(I.detect(['enx', 'pl']), 'en', 'nepodporovaný jazyk → angličtina');
  navigator.languages = []; navigator.language = 'it-IT';
  assert.strictEqual(I.detect(), 'it', 'bez navigator.languages rozhoduje navigator.language');
  navigator.languages = ['pt-BR', 'it']; 
  assert.strictEqual(I.detect(), 'pt', 'navigator.languages má prednosť');
  delete navigator.languages; delete navigator.language;
  // čistá inštalácia na nemeckom telefóne: po nemecky a s H; uložená voľba má prednosť
  forceSk = false;
  Object.keys(store).forEach(k => delete store[k]);
  navigator.languages = ['de-AT', 'en-US'];
  winListeners.storage({ key: null });
  assert.strictEqual(I.lang(), 'de', 'jazyk telefónu sa nepoužil');
  click({ tab: 'tune' });
  assert.ok(view().includes('H3'), 'v nemčine má byť H');
  store['universalTuner.settings.v1'] = JSON.stringify({ lang: 'fr', theme: 'dark' });
  winListeners.storage({ key: null });
  assert.strictEqual(I.lang(), 'fr', 'jazyk telefónu prepísal uloženú voľbu');
  delete navigator.languages;
  // čistá inštalácia, jazyk telefónu appka nepozná: angličtina a anglické názvy tónov
  Object.keys(store).forEach(k => delete store[k]);
  winListeners.storage({ key: null });
  click({ tab: 'tune' });
  const en = I.dict('en'), de = I.dict('de');
  assert.strictEqual(I.lang(), 'en');
  assert.strictEqual(document.documentElement.attrs.lang, 'en');
  assert.ok(view().includes(en['inst.guitar']) && view().includes(en.startTuning), 'úvod nie je po anglicky');
  assert.ok(view().includes('E2 A2 D3 G3 B3 E4'), 'v angličtine sú anglické názvy tónov');
  // výber jazyka v nastaveniach
  click({ act: 'settings' });
  assert.ok(sheet().includes('id="set-lang"') && sheet().includes('Slovenčina') && sheet().includes('Deutsch') && sheet().includes('日本語'), 'chýba výber jazyka');
  listeners.change({ target: { id: 'set-lang', value: 'de', dataset: {} } });
  assert.strictEqual(settings().lang, 'de', 'jazyk sa neuložil');
  assert.ok(sheet().includes(de.appearance), 'nastavenia sa neprepli');
  click({ act: 'closeSheet' });
  assert.ok(view().includes(de['inst.guitar']) && view().includes(de.startTuning), 'Ladiť nie je po nemecky');
  click({ tab: 'inst' });
  assert.ok(view().includes(de.whatTune));
  // neplatný jazyk (aj zo zálohy či úložiska) = angličtina, nič sa nerozbije
  store['universalTuner.settings.v1'] = JSON.stringify({ lang: '__proto__', theme: 'dark' });
  winListeners.storage({ key: 'universalTuner.settings.v1' });
  assert.strictEqual(I.lang(), 'en');
  // staré nastavenia bez jazyka (verzia len po slovensky) = slovenčina
  store['universalTuner.settings.v1'] = JSON.stringify({ theme: 'dark', notation: 'sk' });
  winListeners.storage({ key: 'universalTuner.settings.v1' });
  assert.strictEqual(I.lang(), 'sk');
  click({ tab: 'tune' });
  assert.ok(view().includes('Spustiť ladenie') && view().includes('H3'));
  forceSk = true;
});

t('natívna appka (Capacitor): zdieľanie zálohy, zapnutá obrazovka, tlačidlo Späť', async () => {
  // appku spustíme znova s falošnými pluginmi
  const writes = [], shares = [], rmdirs = [], appL = {};
  let minimized = 0, awake = 0, sleep = 0, haptic = 0;
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
    Filesystem: { writeFile: async o => { writes.push(o); return { uri: 'file:///cache/' + o.path }; }, rmdir: async o => { rmdirs.push(o); } },
    Share: { share: async o => { shares.push(o); } },
    KeepAwake: { keepAwake: async () => { awake++; }, allowSleep: async () => { sleep++; } },
    App: { addListener: (ev, f) => { appL[ev] = f; }, minimizeApp: async () => { minimized++; } },
    Haptics: { impact: async o => { if (o.style === 'MEDIUM') haptic++; } }
  } };
  try {
    const dl0 = downloads.length;
    new Function(script)();
    assert.strictEqual(rmdirs.length, 1, 'pri štarte sa vymaže priečinok s exportmi');
    click({ act: 'listen' }); await flush();
    assert.strictEqual(awake, 1, 'počas ladenia obrazovka nezhasne');
    play(45, 0, 1500); await flush();
    assert.ok(haptic >= 1, 'naladená struna zavibruje cez plugin Haptics');
    click({ act: 'listen' }); await flush();
    assert.strictEqual(sleep, 1, 'po ladení môže obrazovka zhasnúť');
    mic.deny = true;
    click({ act: 'listen' }); await flush();
    assert.ok(modal().innerHTML.includes('nastaveniach telefónu'), 'v natívnej appke sa radí nastavenie telefónu, nie prehliadača');
    click({ act: 'modalCancel' });
    mic.deny = false;
    click({ act: 'settings' }); click({ act: 'export' }); await flush(); await flush();
    assert.strictEqual(downloads.length, dl0, 'v natívnej appke sa nič nesťahuje cez <a download>');
    assert.ok(/^export\/spitalik-tuner-zaloha-\d{4}-\d\d-\d\d\.json$/.test(writes[0].path) && writes[0].directory === 'CACHE', writes[0].path);
    assert.strictEqual(JSON.parse(Buffer.from(writes[0].data, 'base64').toString('utf8')).app, 'universal-tuner');
    assert.deepStrictEqual(shares[0].files, ['file:///cache/' + writes[0].path]);
    // Späť: zavrie okno, potom vráti na Ladiť, tam appku odloží
    assert.ok(!els['#sheet'].hidden);
    appL.backButton();
    assert.ok(els['#sheet'].hidden);
    click({ tab: 'tones' });
    appL.backButton();
    assert.ok(view().includes('Spustiť ladenie') && minimized === 0);
    click({ act: 'listen' }); await flush();
    appL.backButton(); await flush();
    assert.strictEqual(minimized, 1);
    assert.ok(view().includes('Spustiť ladenie'), 'pri odložení appky sa mikrofón vypne');
  } finally {
    delete window.Capacitor;
  }
});

t('licencie: knižnice tretích strán v appke, súbor v sw.js aj v natívnej appke', async () => {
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
    // okno v appke: odkaz v Ochrane súkromia, text sa vkladá ako text (textContent), offline náhradná veta
    click({ act: 'settings' }); click({ act: 'privacy' });
    assert.ok(sheet().includes('data-act="notices"') && sheet().includes('Capacitor, AndroidX, Kotlin'), 'v ochrane súkromia chýbajú licencie tretích strán');
    els['#notices-text'] = el('notices-text');
    const realFetch = global.fetch;
    try {
      global.fetch = async u => ({ ok: true, text: async () => u === 'THIRD-PARTY-NOTICES.txt' ? '<b>MIT</b>' : '' });
      click({ act: 'notices' }); await flush(); await flush();
      assert.ok(sheet().includes('Licencie tretích strán') && sheet().includes('data-act="privacy"') && els['#notices-text'].textContent === '<b>MIT</b>', 'licencie sa nezobrazili ako text');
      global.fetch = async () => { throw new Error('offline'); };
      click({ act: 'notices' }); await flush(); await flush();
      assert.ok(els['#notices-text'].textContent.includes('THIRD-PARTY-NOTICES.txt'), 'chýba náhradná veta');
    } finally {
      global.fetch = realFetch;
      delete els['#notices-text'];
      click({ act: 'closeSheet' });
    }
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); ok++; console.log('✓', name); } catch (e) { console.error('✗', name, '\n ', e.message); process.exitCode = 1; }
  }
  console.log(`Appka: ${ok} z ${tests.length} scenárov prešlo`);
})();
