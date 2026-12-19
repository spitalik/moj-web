/* Spitalik Universal Tracker – testy okien a správania appky (app.js v jsdom s falošným úložiskom).
   Spúšťa ho tools/test.js; samostatne: node tools/test-ui.js. Potrebuje jsdom (npm install). */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..');
let JSDOM;
try { ({ JSDOM } = require('jsdom')); } catch (e) { console.log('preskočené: testy okien potrebujú jsdom (npm install)'); process.exit(0); }
const UT = require(path.join(APP, 'logic.js'));
const LANGS = ['sk', 'en', 'es', 'pt', 'de', 'fr', 'it', 'ru', 'tr', 'ja', 'ko', 'zh'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Nová appka v čistom okne. opts: { state, tracks, prefs, search }
async function startApp(opts) {
  opts = opts || {};
  const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8').replace(/<script[^>]*><\/script>/g, '');
  const dom = new JSDOM(html, { url: 'http://localhost/universal_tracker/index.html' + (opts.search || ''), runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const errors = [];
  w.console.error = function () { errors.push(Array.prototype.join.call(arguments, ' ')); };
  // <dialog>: jsdom nemá showModal/close
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  w.HTMLDialogElement.prototype.show = w.HTMLDialogElement.prototype.showModal;
  w.HTMLDialogElement.prototype.close = function () { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
  // plátno: kreslenie sa netestuje
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k] : k === 'measureText' ? () => ({ width: 10 }) : /Gradient$/.test(String(k)) ? () => grad : k === 'canvas' ? { width: 300, height: 300 } : () => {}, set: (o, k, v) => { o[k] = v; return true; } });
  w.HTMLCanvasElement.prototype.getContext = () => ctx;
  w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, addListener() {} }));
  w.scrollTo = () => {};
  // Web Crypto a kódovanie textu z Node (jsdom ich nemá)
  Object.defineProperty(w, 'crypto', { value: require('crypto').webcrypto, configurable: true });
  w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
  // úložisko v pamäti
  const db = { state: opts.state || null, photos: {}, tracks: (opts.tracks || []).slice(), areas: [] };
  const P = v => Promise.resolve(v);
  w.UTStore = {
    open: () => P(), loadState: () => P(db.state), saveState: s => { db.state = JSON.parse(JSON.stringify(s)); return P(); },
    getPhoto: id => P(db.photos[id]), putPhoto: r => { db.photos[r.id] = r; return P(); }, deletePhoto: id => { delete db.photos[id]; return P(); },
    photoKeys: () => P(Object.keys(db.photos)), photoStats: () => P({ n: 0, bytes: 0 }), clearAll: () => { db.state = null; db.photos = {}; db.tracks = []; db.areas = []; return P(); },
    listTracks: () => P(db.tracks.slice()), putTrack: r => { db.tracks = db.tracks.filter(x => x.id !== r.id).concat([r]); return P(); },
    deleteTrack: id => { db.tracks = db.tracks.filter(x => x.id !== id); return P(); }, clearTracks: () => { db.tracks = []; return P(); },
    listAreas: () => P([]), putArea: () => P(), deleteArea: () => P(), clearAreas: () => P()
  };
  // natívna appka: falošný Capacitor so súbormi v pamäti (opts.files)
  const files = opts.files || null;
  if (files) {
    w.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: {
      checkPermissions: () => P({ publicStorage: 'granted' }), requestPermissions: () => P({ publicStorage: 'granted' }),
      writeFile: o => { files[o.path.split('/').pop()] = o.data; return P({}); },
      readFile: o => { const n = o.path.split('/').pop(); return n in files ? P({ data: files[n] }) : Promise.reject(new Error('nie je')); },
      readdir: () => P({ files: Object.keys(files).map(n => ({ name: n, type: 'file', mtime: 1 })) }),
      deleteFile: o => { delete files[o.path.split('/').pop()]; return P({}); }
    } } };
  }
  w.localStorage.setItem('universalTracker.pref', JSON.stringify(Object.assign({ lang: 'sk', autoGps: false }, opts.prefs || {})));
  ['i18n/core.js'].concat(LANGS.map(c => 'i18n/' + c + '.js'), ['logic.js', 'app.js']).forEach(f => w.eval(fs.readFileSync(path.join(APP, f), 'utf8')));
  await sleep(30);
  const $ = id => w.document.getElementById(id);
  const q = (sel, root) => (root || w.document).querySelector(sel);
  const click = el => { assert.ok(el, 'prvok na kliknutie neexistuje'); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); };
  const type = (el, v) => { assert.ok(el, 'pole neexistuje'); el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); };
  return { w, db, errors, $, q, click, type, tab: name => click(q('#tabs button[data-tab="' + name + '"]')),
    open: id => $(id).hasAttribute('open'), prefs: () => JSON.parse(w.localStorage.getItem('universalTracker.pref')),
    close: () => dom.window.close() };
}
function find(id, extra) {
  return Object.assign({ id: id, cat: 'mushrooms', title: 'Dubáky', date: '2025-09-10', time: '08:30', lat: 48.7365, lon: 19.146, acc: 6, alt: null, qty: '', rating: 4, note: '', fav: false, gone: false, tags: [], photos: [], visits: [], created: 1, updated: 1 }, extra || {});
}
function stateWith(finds) { const s = UT.emptyState(); s.finds = finds; return s; }

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('úvod: len pri prvom spustení prázdnej appky', async () => {
  let a = await startApp();
  assert.ok(a.open('dlg') && a.$('dlg').dataset.kind === 'intro', 'úvod sa má ukázať');
  a.click(a.q('[data-act="intro-next"]')); await sleep(5);
  assert.ok(a.open('dlg'), 'druhý krok úvodu');
  a.click(a.$('dlg-cancel')); await sleep(5);
  assert.ok(!a.open('dlg') && a.prefs().intro === 1);
  a.close();
  a = await startApp({ state: stateWith([find('f1')]) });
  assert.ok(!a.open('dlg'), 's nálezmi sa úvod neukáže');
  assert.strictEqual(a.prefs().intro, 1);
  a.close();
  a = await startApp({ prefs: { intro: 1 } });
  assert.ok(!a.open('dlg'), 'druhýkrát sa úvod neukáže');
  a.close();
});

test('tlačidlo + je len na Nálezoch a Trasách', async () => {
  const a = await startApp({ state: stateWith([find('f1')]) });
  const fab = a.$('btn-add');
  assert.ok(!fab.hidden);
  a.tab('map'); await sleep(5); assert.ok(fab.hidden, 'Mapa');
  a.tab('tracks'); await sleep(5); assert.ok(!fab.hidden, 'Trasy');
  a.tab('cats'); await sleep(5); assert.ok(fab.hidden, 'Kategórie');
  a.tab('list'); await sleep(5); assert.ok(!fab.hidden, 'Nálezy');
  assert.deepStrictEqual(a.errors, []);
  a.close();
});

test('každé okno má dole Zrušiť; Uložiť len formuláre', async () => {
  const a = await startApp({ state: stateWith([find('f1')]) });
  a.click(a.q('[data-open="f1"]')); await sleep(5);
  assert.strictEqual(a.$('dlg').dataset.kind, 'detail');
  assert.ok(!a.$('dlg-actions').hidden && !a.$('dlg-cancel').hidden && a.$('dlg-save').hidden);
  a.click(a.$('dlg-cancel')); await sleep(5);
  assert.ok(!a.open('dlg'), 'Zrušiť zavrie detail');
  a.click(a.$('btn-settings')); await sleep(5);
  assert.ok(a.open('dlg') && !a.$('dlg-cancel').hidden && a.$('dlg-save').hidden, 'nastavenia');
  a.click(a.$('dlg-x')); await sleep(5);
  a.click(a.q('[data-open="f1"]')); await sleep(5);
  a.click(a.q('#dlg-body [data-act="edit"]')); await sleep(20);
  assert.strictEqual(a.$('dlg').dataset.kind, 'editor');
  assert.ok(!a.$('dlg-cancel').hidden && !a.$('dlg-save').hidden, 'editor má Zrušiť aj Uložiť');
  a.close();
});

test('neuložené zmeny: bez zmeny sa okno zavrie, so zmenou sa appka opýta (Zrušiť / Neukladať / Uložiť)', async () => {
  const a = await startApp({ state: stateWith([find('f1')]) });
  const openEditor = async () => { a.click(a.q('[data-open="f1"]')); await sleep(5); a.click(a.q('#dlg-body [data-act="edit"]')); await sleep(20); };
  await openEditor();
  a.click(a.$('dlg-x')); await sleep(5);
  assert.ok(!a.open('dlg') && !a.open('cdlg'), 'bez zmeny žiadna otázka');
  // zmena → otázka; Zrušiť = ostať
  await openEditor();
  a.type(a.q('#dlg-body input[name="title"]'), 'Iný názov');
  a.click(a.$('dlg-x')); await sleep(5);
  assert.ok(a.open('cdlg') && a.open('dlg'), 'otázka sa má ukázať');
  assert.ok(!a.$('cdlg-alt').hidden, 'tlačidlo Neukladať');
  a.click(a.$('cdlg-no')); await sleep(5);
  assert.ok(!a.open('cdlg') && a.open('dlg'), 'Zrušiť nechá formulár otvorený');
  assert.strictEqual(a.q('#dlg-body input[name="title"]').value, 'Iný názov');
  // Neukladať
  a.click(a.$('dlg-cancel')); await sleep(5);
  assert.ok(a.open('cdlg'), 'Zrušiť dole sa pýta rovnako ako ✕');
  a.click(a.$('cdlg-alt')); await sleep(10);
  assert.ok(!a.open('dlg') && a.$('cdlg-alt').hidden);
  assert.strictEqual(a.db.state.finds[0].title, 'Dubáky', 'Neukladať nič neuloží');
  // Uložiť
  await openEditor();
  a.type(a.q('#dlg-body input[name="title"]'), 'Dubáky pri chate');
  a.click(a.$('dlg-x')); await sleep(5);
  a.click(a.$('cdlg-yes')); await sleep(30);
  assert.strictEqual(a.db.state.finds[0].title, 'Dubáky pri chate', 'Uložiť uloží');
  // zmena vrátená ručne späť sa neráta
  if (a.open('dlg')) { a.click(a.$('dlg-x')); await sleep(5); }
  await openEditor();
  const ti = a.q('#dlg-body input[name="title"]');
  a.type(ti, 'x'); a.type(ti, 'Dubáky pri chate');
  a.click(a.$('dlg-x')); await sleep(5);
  assert.ok(!a.open('cdlg') && !a.open('dlg'), 'vrátená zmena nie je zmena');
  // kategória: zmena farby (tlačidlo) je zmena
  a.tab('cats'); await sleep(5);
  a.click(a.q('main [data-cat-edit], main [data-act="cat-edit"], main .cat-row .btn:last-child')); await sleep(10);
  if (a.open('dlg') && a.$('dlg').dataset.kind === 'cat') {
    a.click(Array.from(a.w.document.querySelectorAll('#dlg-body [data-ccolor]')).find(b => b.getAttribute('aria-pressed') !== 'true')); await sleep(5);
    a.click(a.$('dlg-x')); await sleep(5);
    assert.ok(a.open('cdlg'), 'zmena farby kategórie vyvolá otázku');
  } else assert.fail('okno kategórie sa neotvorilo');
  a.close();
});

test('zmazanie nálezu sa dá vrátiť', async () => {
  const a = await startApp({ state: stateWith([find('f1'), find('f2', { title: 'Kuriatka' })]) });
  a.click(a.q('[data-open="f1"]')); await sleep(5);
  a.click(a.q('#dlg-body [data-act="delete"]')); await sleep(5);
  a.click(a.$('cdlg-yes')); await sleep(20);
  assert.deepStrictEqual(a.db.state.finds.map(f => f.id), ['f2']);
  const undo = a.q('#toast .toast-act');
  assert.ok(undo && !a.$('toast').hidden, 'hláška s Vrátiť');
  a.click(undo); await sleep(20);
  assert.deepStrictEqual(a.db.state.finds.map(f => f.id).sort(), ['f1', 'f2']);
  assert.ok(a.q('[data-open="f1"]'), 'nález je späť v zozname');
  a.close();
});

test('štítky: uloženie v editore a filter v zozname', async () => {
  const a = await startApp({ state: stateWith([find('f1', { tags: ['po daždi'] }), find('f2', { title: 'Kuriatka' })]) });
  const chip = a.q('main [data-ftag]');
  assert.ok(chip && /po daždi/.test(chip.textContent));
  a.click(chip); await sleep(5);
  assert.ok(a.q('[data-open="f1"]') && !a.q('[data-open="f2"]'), 'filter podľa štítka');
  a.click(a.q('main [data-ftag]')); await sleep(5);
  assert.ok(a.q('[data-open="f2"]'), 'druhé ťuknutie filter vypne');
  a.click(a.q('[data-open="f2"]')); await sleep(5);
  a.click(a.q('#dlg-body [data-act="edit"]')); await sleep(20);
  a.click(a.q('#dlg-body [data-add-tag]')); await sleep(5);
  assert.strictEqual(a.q('#dlg-body input[name="tags"]').value, 'po daždi');
  a.type(a.q('#dlg-body input[name="tags"]'), 'po daždi, <b>pri potoku</b>, PO DAZDI');
  a.click(a.$('dlg-save')); await sleep(30);
  const f2 = a.db.state.finds.find(f => f.id === 'f2');
  assert.deepStrictEqual(f2.tags, ['po daždi', '<b>pri potoku</b>'.replace(/[<>]/g, m => m)].map(s => UT.cleanTags([s])[0]));
  assert.ok(!/<b>pri potoku/.test(a.$('view').innerHTML), 'štítok ide do HTML len escapovaný');
  a.close();
});

test('filter: okno s rokom, hodnotením a zoradením platí hneď; Zrušiť filtre všetko vráti', async () => {
  const a = await startApp({ state: stateWith([find('f1', { date: '2024-05-01', rating: 5 }), find('f2', { date: '2025-06-01', rating: 2 })]) });
  assert.strictEqual(a.$('top-title').textContent, 'Nálezy', 'nadpis karty v hlavičke');
  assert.ok(a.q('#tabs #btn-add') && !a.q('main .filt-btn.on'), 'tlačidlo + je v spodnej lište, filter vypnutý');
  a.click(a.q('main [data-act="filter"]')); await sleep(5);
  assert.ok(a.open('dlg') && !a.$('dlg-cancel').hidden && a.$('dlg-save').hidden, 'okno filtra má len Zrušiť');
  a.type(a.q('#dlg-body #f-year'), '2024'); await sleep(5);
  assert.ok(a.q('[data-open="f1"]') && !a.q('[data-open="f2"]'), 'rok platí hneď');
  assert.ok(a.open('dlg') && a.q('main .filt-btn.on'), 'okno ostáva otvorené, tlačidlo ukazuje zapnutý filter');
  a.type(a.q('#dlg-body #f-year'), '0'); a.type(a.q('#dlg-body #f-rate'), '5'); await sleep(5);
  assert.ok(a.q('[data-open="f1"]') && !a.q('[data-open="f2"]'), 'hodnotenie 5');
  a.click(a.q('#dlg-body [data-act="filter-reset"]')); await sleep(5);
  assert.ok(!a.open('dlg') && a.q('[data-open="f1"]') && a.q('[data-open="f2"]') && !a.q('main .filt-btn.on'), 'filtre zrušené');
  a.tab('tracks'); await sleep(5);
  assert.strictEqual(a.$('top-title').textContent, 'Trasy');
  assert.ok(a.q('main .empty svg.art'), 'prázdny stav trás má kresbu');
  assert.deepStrictEqual(a.errors, []);
  a.close();
});

test('SOS: dole je Zrušiť a zavrie obrazovku', async () => {
  const a = await startApp({ state: stateWith([find('f1')]) });
  a.click(a.$('btn-sos')); await sleep(10);
  assert.ok(a.open('sos'), 'SOS je otvorené');
  assert.strictEqual(a.$('sos-cancel').textContent, 'Zrušiť');
  a.click(a.$('sos-cancel')); await sleep(10);
  assert.ok(!a.open('sos'), 'Zrušiť zavrie SOS');
  a.close();
});

test('hromadný výber: označenie, zmena kategórie, zmazanie s vrátením', async () => {
  const a = await startApp({ state: stateWith([find('f1'), find('f2', { title: 'Kuriatka' }), find('f3', { title: 'Bedle' })]) });
  a.click(a.q('[data-act="sel-finds"]')); await sleep(5);
  assert.ok(a.$('sel-bar'), 'lišta výberu');
  a.click(a.q('[data-open="f1"]')); await sleep(5);
  assert.ok(!a.open('dlg'), 'ťuknutie pri výbere neotvorí detail');
  a.click(a.q('[data-open="f3"]')); await sleep(5);
  assert.ok(a.q('[data-open="f1"]').classList.contains('picked') && !a.q('[data-open="f2"]').classList.contains('picked'));
  a.click(a.q('[data-act="sel-cat"]')); await sleep(5);
  a.q('#dlg-body select[name="scat"]').value = 'herbs';
  a.click(a.$('dlg-save')); await sleep(30);
  assert.deepStrictEqual(a.db.state.finds.map(f => f.cat), ['herbs', 'mushrooms', 'herbs']);
  assert.ok(!a.$('sel-bar'), 'po akcii sa výber skončí');
  a.click(a.q('[data-act="sel-finds"]')); await sleep(5);
  a.click(a.q('[data-act="sel-all"]')); await sleep(5);
  a.click(a.q('[data-act="sel-del"]')); await sleep(5);
  a.click(a.$('cdlg-yes')); await sleep(20);
  assert.strictEqual(a.db.state.finds.length, 0);
  a.click(a.q('#toast .toast-act')); await sleep(20);
  assert.strictEqual(a.db.state.finds.length, 3, 'Vrátiť obnoví všetky');
  a.close();
});

test('trasa: farba sa uloží, zmazanie sa dá vrátiť', async () => {
  const tr = UT.cleanTrack({ id: 't1', name: 'Okruh', start: 1700000000000, pts: [[48.7, 19.1, 0, 5, 400], [48.701, 19.101, 60, 5, 410]] });
  const a = await startApp({ state: stateWith([find('f1')]), tracks: [tr] });
  a.tab('tracks'); await sleep(10);
  a.click(a.q('main [data-track="t1"]')); await sleep(10);
  assert.strictEqual(a.$('dlg').dataset.kind, 'track');
  a.click(a.q('#dlg-body [data-tcolor="' + UT.TRACK_COLORS[4] + '"]')); await sleep(5);
  a.click(a.$('dlg-save')); await sleep(30);
  assert.strictEqual(a.db.tracks[0].color, UT.TRACK_COLORS[4]);
  a.click(a.q('main [data-track="t1"]')); await sleep(10);
  a.click(a.q('#dlg-body [data-act="track-del"]')); await sleep(5);
  a.click(a.$('cdlg-yes')); await sleep(20);
  assert.strictEqual(a.db.tracks.length, 0);
  a.click(a.q('#toast .toast-act')); await sleep(20);
  assert.strictEqual(a.db.tracks.length, 1, 'trasa je späť');
  a.close();
});

test('presun nálezu na mape: lišta, uloženie až po výbere miesta', async () => {
  const a = await startApp({ state: stateWith([find('f1')]) });
  a.click(a.q('[data-open="f1"]')); await sleep(5);
  a.click(a.q('#dlg-body [data-act="move-find"]')); await sleep(10);
  assert.ok(!a.open('dlg') && a.$('map-move'), 'mapa s lištou presunu');
  assert.ok(a.q('[data-map="move-save"]').disabled, 'bez miesta sa nedá uložiť');
  a.click(a.q('[data-map="move-cancel"]')); await sleep(5);
  assert.ok(!a.$('map-move'));
  assert.strictEqual(a.db.state.finds[0].lat, 48.7365);
  a.close();
});

test('neočakávaná chyba ukáže hlášku', async () => {
  const a = await startApp({ state: stateWith([find('f1')]) });
  a.w.dispatchEvent(new a.w.ErrorEvent('error', { message: 'bum', error: new Error('bum') }));
  assert.ok(!a.$('toast').hidden && a.$('toast').textContent.length > 5);
  a.close();
});

test('záloha s heslom: zašifrovanie, rozšifrovanie, zlé heslo, podvrhnutý obal', async () => {
  const text = UT.exportJSON(stateWith([find('f1', { tags: ['a'] })]), {}, []);
  const kd = await UT.backupKey('tajne-heslo');
  const enc = await UT.encryptBackup(text, kd);
  assert.ok(UT.isEncBackup(enc) && !UT.isBackup(enc) && enc.indexOf('Dubáky') < 0, 'obsah nie je čitateľný');
  assert.strictEqual(await UT.decryptBackup(enc, 'tajne-heslo'), text);
  assert.strictEqual(await UT.decryptBackup(enc, null, kd), text, 'zapamätaný kľúč s rovnakou soľou');
  await assert.rejects(UT.decryptBackup(enc, 'ine-heslo'), /bad-pass/);
  await assert.rejects(UT.decryptBackup(enc, null, null), /bad-pass/);
  const raw = JSON.parse(enc);
  const bad = [Object.assign({}, raw, { it: 5e9 }), Object.assign({}, raw, { it: 1 }), Object.assign({}, raw, { salt: 'x' }), Object.assign({}, raw, { iv: '<script>' }),
    Object.assign({}, raw, { data: 'nie base64 !' }), Object.assign({}, raw, { v: 2 }), { format: raw.format, __proto__: { v: 1 } }];
  bad.forEach(b => assert.throws(() => UT.encHeader(JSON.stringify(b)), /bad-backup/));
  const flipped = Object.assign({}, raw, { data: (raw.data[0] === 'A' ? 'B' : 'A') + raw.data.slice(1) });
  await assert.rejects(UT.decryptBackup(JSON.stringify(flipped), 'tajne-heslo'), /bad-pass/, 'zmenený obsah sa nerozšifruje');
});

test('heslo zálohy v appke: zašifrovaný export, obnova kľúčom aj heslom, zlé heslo', async () => {
  const files = {};
  let a = await startApp({ state: stateWith([find('f1')]), files, prefs: { autoBackup: 0 } });
  a.click(a.$('btn-settings')); await sleep(10);
  assert.ok(a.q('#s-autobackup'), 'voľba automatickej zálohy v natívnej appke');
  a.click(a.q('#dlg-body [data-act="bpass"]')); await sleep(10);
  a.type(a.q('input[name="bp1"]'), 'abc'); a.type(a.q('input[name="bp2"]'), 'abc');
  a.click(a.$('dlg-save')); await sleep(20);
  assert.ok(!a.$('dlg-error').hidden && !a.prefs().bkey, 'krátke heslo sa neprijme');
  a.type(a.q('input[name="bp1"]'), 'lesne-heslo'); a.type(a.q('input[name="bp2"]'), 'lesne-heslo2');
  a.click(a.$('dlg-save')); await sleep(20);
  assert.ok(!a.prefs().bkey, 'rozdielne heslá sa neprijmú');
  a.type(a.q('input[name="bp2"]'), 'lesne-heslo');
  a.click(a.$('dlg-save')); await sleep(900);
  const bkey = a.prefs().bkey;
  assert.ok(bkey && bkey.salt.length === 24 && bkey.key.length === 44, 'uložený je len kľúč a soľ');
  assert.ok(JSON.stringify(a.prefs()).indexOf('lesne-heslo') < 0, 'heslo sa neukladá');
  a.click(a.q('#dlg-body [data-act="export"]')); await sleep(300);
  const name = Object.keys(files)[0];
  assert.ok(name && UT.isEncBackup(files[name]) && files[name].indexOf('Dubáky') < 0, 'súbor je zašifrovaný');
  a.close();
  // to isté zariadenie (kľúč v predvoľbách): obnova bez pýtania hesla
  a = await startApp({ state: stateWith([]), files, prefs: { autoBackup: 0, bkey, intro: 1 } });
  a.click(a.$('btn-settings')); await sleep(10);
  a.click(a.q('#dlg-body [data-act="restore"]')); await sleep(30);
  a.click(a.q('[data-backup="' + name + '"]')); await sleep(300);
  assert.strictEqual(a.$('dlg').dataset.kind, 'import', 'rovno ponuka obnovy');
  a.click(a.q('[data-act="imp-merge"]')); await sleep(60);
  assert.deepStrictEqual(a.db.state.finds.map(f => f.id), ['f1']);
  a.close();
  // iné zariadenie (bez kľúča): pýta sa heslo
  a = await startApp({ state: stateWith([]), files, prefs: { autoBackup: 0, intro: 1 } });
  a.click(a.$('btn-settings')); await sleep(10);
  a.click(a.q('#dlg-body [data-act="restore"]')); await sleep(30);
  a.click(a.q('[data-backup="' + name + '"]')); await sleep(100);
  assert.ok(a.q('input[name="bp"]'), 'otázka na heslo');
  a.type(a.q('input[name="bp"]'), 'zle-heslo');
  a.click(a.$('dlg-save')); await sleep(900);
  assert.ok(!a.$('dlg-error').hidden && a.q('input[name="bp"]'), 'zlé heslo: chyba, okno ostane');
  a.type(a.q('input[name="bp"]'), 'lesne-heslo');
  a.click(a.$('dlg-save')); await sleep(900);
  assert.strictEqual(a.$('dlg').dataset.kind, 'import');
  a.click(a.q('[data-act="imp-merge"]')); await sleep(60);
  assert.strictEqual(a.db.state.finds.length, 1);
  a.close();
});

test('automatická záloha: uloží súbor, nechá posledné 3, po nedokončenom pokuse sa vypne', async () => {
  const files = { 'spitalik-tracker-auto-2025-01-01.json': 'x', 'spitalik-tracker-auto-2025-01-08.json': 'x', 'spitalik-tracker-auto-2025-01-15.json': 'x', 'spitalik-tracker-2025-01-01.json': 'ručná' };
  let a = await startApp({ state: stateWith([find('f1')]), files });
  await sleep(6400);
  const autos = Object.keys(files).filter(n => /-auto-/.test(n)).sort();
  assert.strictEqual(autos.length, 3, 'ostávajú 3 automatické: ' + autos);
  assert.ok(autos.indexOf('spitalik-tracker-auto-2025-01-01.json') < 0, 'najstaršia je zmazaná');
  assert.ok('spitalik-tracker-2025-01-01.json' in files, 'ručná záloha ostáva');
  assert.ok(UT.isBackup(files[autos[2]]), 'nový súbor je záloha');
  assert.ok(a.prefs().autoLast && !a.prefs().autoTry);
  a.close();
  const n = Object.keys(files).length;
  a = await startApp({ state: stateWith([find('f1')]), files, prefs: { autoTry: '2025-01-01' } });
  await sleep(6400);
  assert.strictEqual(a.prefs().autoBackup, 0, 'po nedokončenom pokuse sa vypne');
  assert.strictEqual(Object.keys(files).length, n);
  a.close();
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('ok   ' + name); }
    catch (e) { console.error('FAIL ' + name + '\n  ' + (e && e.stack || e)); process.exitCode = 1; }
  }
  console.log('\n' + passed + ' testov okien prešlo' + (process.exitCode ? ', niektoré ZLYHALI' : ''));
})();
