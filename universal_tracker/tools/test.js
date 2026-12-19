// Testy Spitalik Universal Tracker: node tools/test.js
// Logika (logic.js), záloha s podvrhnutým obsahom, GPX, EXIF, preklady a pravidlá index.html (CSP, žiadny inline skript).
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..');
global.UTI18N = require(path.join(APP, 'i18n', 'core.js'));
const LANGS = ['sk', 'en', 'es', 'pt', 'de', 'fr', 'it', 'ru', 'tr', 'ja', 'ko', 'zh'];
LANGS.forEach(c => { const f = path.join(APP, 'i18n', c + '.js'); if (fs.existsSync(f)) require(f); });
const UT = require(path.join(APP, 'logic.js'));

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { console.error('FAIL ' + name + '\n  ' + (e && e.stack || e)); process.exitCode = 1; }
}
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, (msg || '') + ' ' + a + ' ≠ ' + b);

test('parseCoords: desatinné, čiarky, DM, DMS, odkazy', () => {
  assert.deepStrictEqual(UT.parseCoords('48.1486, 17.1077'), { lat: 48.1486, lon: 17.1077 });
  assert.deepStrictEqual(UT.parseCoords('48,1486 17,1077'), { lat: 48.1486, lon: 17.1077 });
  assert.deepStrictEqual(UT.parseCoords('-33.86;151.2'), { lat: -33.86, lon: 151.2 });
  const dm = UT.parseCoords("N 48° 08.916' E 17° 06.462'");
  near(dm.lat, 48.1486, 1e-6); near(dm.lon, 17.1077, 1e-6);
  const dms = UT.parseCoords('48°08\'55.0"N 17°06\'27.7"E');
  near(dms.lat, 48.148611, 1e-5); near(dms.lon, 17.107694, 1e-5);
  const sw = UT.parseCoords('33° 52′ 4″ S 151° 12′ 26″ W');
  assert.ok(sw.lat < 0 && sw.lon < 0);
  assert.deepStrictEqual(UT.parseCoords('https://www.google.com/maps/@48.1486,17.1077,15z'), { lat: 48.1486, lon: 17.1077 });
  assert.deepStrictEqual(UT.parseCoords('geo:48.1,17.2?q=x'), { lat: 48.1, lon: 17.2 });
  assert.strictEqual(UT.parseCoords('91, 10'), null);
  assert.strictEqual(UT.parseCoords('48, 181'), null);
  assert.strictEqual(UT.parseCoords('hello'), null);
  assert.strictEqual(UT.parseCoords(''), null);
  assert.strictEqual(UT.parseCoords("48° 61' N 17° 0' E"), null);
});

test('fmtCoords: späť čitateľné vo všetkých zápisoch', () => {
  const p = { lat: 48.148611, lon: -17.107694 };
  assert.strictEqual(UT.fmtCoords(p.lat, p.lon, 'dec'), '48.148611, -17.107694');
  assert.strictEqual(UT.fmtCoords(p.lat, p.lon, 'dm'), 'N 48° 08.917′ W 17° 06.462′');
  assert.strictEqual(UT.fmtCoords(p.lat, p.lon, 'dms'), '48° 08′ 55.0″ N 17° 06′ 27.7″ W');
  ['dec', 'dm', 'dms'].forEach(f => {
    const back = UT.parseCoords(UT.fmtCoords(p.lat, p.lon, f));
    near(back.lat, p.lat, 2e-5, f); near(back.lon, p.lon, 2e-5, f);
  });
  assert.strictEqual(UT.fmtCoords(null, 1), '');
  assert.strictEqual(UT.fmtCoords(10.9999999, 0, 'dm'), 'N 11° 00.000′ E 0° 00.000′');
});

test('vzdialenosť, azimut, svetová strana, projekcia', () => {
  const ba = { lat: 48.1486, lon: 17.1077 }, ke = { lat: 48.7164, lon: 21.2611 };
  near(UT.distance(ba, ke), 312000, 3000);
  near(UT.distance(ba, ba), 0, 1e-6);
  near(UT.bearing({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }), 0, 1e-9);
  near(UT.bearing({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }), 90, 1e-9);
  near(UT.bearing({ lat: 0, lon: 0 }, { lat: -1, lon: 0 }), 180, 1e-9);
  assert.deepStrictEqual([0, 44, 46, 90, 180, 270, 337, 359].map(UT.compassIndex), [0, 1, 1, 2, 4, 6, 7, 0]);
  const pr = UT.project(48.1486, 17.1077), back = UT.unproject(pr.x, pr.y);
  near(back.lat, 48.1486, 1e-9); near(back.lon, 17.1077, 1e-9);
  assert.deepStrictEqual(UT.project(0, 0), { x: 0.5, y: 0.5 });
  assert.deepStrictEqual([0.13, 0.3, 0.6, 0.9, 1400].map(UT.niceStep), [0.1, 0.2, 0.5, 1, 1000]);
  assert.deepStrictEqual(UT.bounds([{ lat: 1, lon: 2 }, { lat: null, lon: 5 }, { lat: -1, lon: 4 }]), { minLat: -1, maxLat: 1, minLon: 2, maxLon: 4 });
  assert.strictEqual(UT.bounds([]), null);
});

test('normalizeState: čistenie nálezov a kategórií', () => {
  const st = UT.normalizeState({
    cats: [{ id: 'mushrooms', key: 'mushrooms', color: '#C98A4B', icon: 'mushroom' }, { id: 'x1', name: '  Ryby  ', color: 'red', icon: 'nope' }, { id: 'bad id!', name: 'Z' }, { id: 'x2', key: 'evil' }],
    finds: [
      { id: 'a', cat: 'mushrooms', title: 'Hríby\u0000', lat: '48.1', lon: 17.2, acc: 12.4, rating: 9, photos: ['p1', 'p1', '../x', 'p2'], date: '2026-02-30' },
      { id: 'a', cat: 'mushrooms' },
      { id: 'b', cat: 'gone', lat: 100, lon: 10, acc: 5, alt: 300 },
      { id: '__proto__x', cat: 'x1' },
      null, 'str'
    ],
    settings: { coordFmt: 'dms', lastExport: 'yesterday' }
  });
  assert.deepStrictEqual(st.cats.map(c => c.id), ['mushrooms', 'x1', 'other']);
  assert.strictEqual(st.cats[0].color, '#c98a4b');
  assert.deepStrictEqual([st.cats[1].name, st.cats[1].color, st.cats[1].icon], ['Ryby', '#c98a4b', 'pin']);
  assert.deepStrictEqual(st.finds.map(f => f.id), ['a', 'b', '__proto__x']);
  const a = st.finds[0];
  assert.deepStrictEqual([a.title, a.lat, a.lon, a.acc, a.rating, a.date], ['Hríby', 48.1, 17.2, 12, 0, '']);
  assert.deepStrictEqual(a.photos, ['p1', 'p2']);
});

test('normalizeState: neplatná poloha sa zahodí celá, chýbajúca kategória → other', () => {
  const st = UT.normalizeState({ finds: [{ id: 'b', cat: 'gone', lat: 100, lon: 10, acc: 5, alt: 300 }, { id: '__proto__', cat: 'herbs', lat: 1, lon: 2 }] });
  const b = st.finds[0];
  assert.deepStrictEqual([b.cat, b.lat, b.lon, b.acc, b.alt], ['other', null, null, null, null]);
  assert.strictEqual(st.finds[1].id, '__proto__');
  assert.strictEqual(Object.getPrototypeOf(st.finds[1]), Object.prototype);
  assert.deepStrictEqual(UT.normalizeState(null).cats.length, UT.DEFAULT_CATS.length);
  assert.strictEqual(UT.normalizeState({ settings: { coordFmt: '<b>' } }).settings.coordFmt, 'dec');
});

test('filterFinds: hľadanie bez diakritiky, filtre a triedenie', () => {
  const finds = UT.normalizeState({ finds: [
    { id: 'a', cat: 'mushrooms', title: 'Dubáky pri prameni', date: '2026-08-01', lat: 48.2, lon: 17.1, rating: 3 },
    { id: 'b', cat: 'bonsai', title: 'Borovica', date: '2026-09-01', lat: 48.15, lon: 17.11, fav: true, rating: 5 },
    { id: 'c', cat: 'mushrooms', title: 'Kuriatka', date: '2026-07-01', note: 'pri dubaku' }
  ] }).finds;
  assert.deepStrictEqual(UT.filterFinds(finds, {}).map(f => f.id), ['b', 'a', 'c']);
  assert.deepStrictEqual(UT.filterFinds(finds, { q: 'dubak' }).map(f => f.id), ['a', 'c']);
  assert.deepStrictEqual(UT.filterFinds(finds, { q: 'DUBÁK prameni' }).map(f => f.id), ['a']);
  assert.deepStrictEqual(UT.filterFinds(finds, { cats: ['bonsai'] }).map(f => f.id), ['b']);
  assert.deepStrictEqual(UT.filterFinds(finds, { fav: true }).map(f => f.id), ['b']);
  assert.deepStrictEqual(UT.filterFinds(finds, { sort: 'name' }).map(f => f.id), ['b', 'a', 'c']);
  assert.deepStrictEqual(UT.filterFinds(finds, { sort: 'rating' }).map(f => f.id), ['b', 'a', 'c']);
  assert.deepStrictEqual(UT.filterFinds(finds, { sort: 'dist', here: { lat: 48.2, lon: 17.1 } }).map(f => f.id), ['a', 'b', 'c']);
  assert.deepStrictEqual(UT.filterFinds(finds, { q: 'huby' }, id => id === 'mushrooms' ? 'Huby' : '').map(f => f.id), ['a', 'c']);
});

// Minimálny JPEG s EXIF: GPS (N/E alebo S/W), výška a DateTimeOriginal.
function jpegWithGps(lat, lon, opts) {
  opts = opts || {};
  const le = !!opts.le;
  const parts = [];
  const tiff = Buffer.alloc(400);
  const w16 = (o, v) => le ? tiff.writeUInt16LE(v, o) : tiff.writeUInt16BE(v, o);
  const w32 = (o, v) => le ? tiff.writeUInt32LE(v, o) : tiff.writeUInt32BE(v, o);
  tiff.write(le ? 'II' : 'MM', 0, 'ascii'); w16(2, 42); w32(4, 8);
  // IFD0 na 8: 2 položky (GPS IFD, Exif IFD)
  w16(8, 2);
  w16(10, 0x8825); w16(12, 4); w32(14, 1); w32(18, 50);
  w16(22, 0x8769); w16(24, 4); w32(26, 1); w32(30, 200);
  w32(34, 0);
  // GPS IFD na 50: 6 položiek
  const dms = v => { v = Math.abs(v); const d = Math.floor(v), m = Math.floor((v - d) * 60), s = Math.round(((v - d) * 60 - m) * 60 * 1000); return [[d, 1], [m, 1], [s, 1000]]; };
  w16(50, 6);
  let e = 52, data = 130;
  const ent = (tag, type, count, val) => { w16(e, tag); w16(e + 2, type); w32(e + 4, count); val(e + 8); e += 12; };
  const rat = (arr) => o => { w32(o, data); arr.forEach(([n, dd], i) => { w32(data + i * 8, n); w32(data + i * 8 + 4, dd); }); data += arr.length * 8; };
  ent(1, 2, 2, o => tiff.write(lat < 0 ? 'S' : 'N', o, 'ascii'));
  ent(2, 5, 3, rat(dms(lat)));
  ent(3, 2, 2, o => tiff.write(lon < 0 ? 'W' : 'E', o, 'ascii'));
  ent(4, 5, 3, rat(dms(lon)));
  ent(5, 1, 1, o => tiff.writeUInt8(0, o));
  ent(6, 5, 1, rat([[3125, 10]]));
  w32(e, 0);
  // Exif IFD na 200: DateTimeOriginal
  w16(200, 1); w16(202, 0x9003); w16(204, 2); w32(206, 20); w32(210, 220); w32(214, 0);
  tiff.write('2026:09:14 07:45:12\0', 220, 'ascii');
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const len = Buffer.alloc(2); len.writeUInt16BE(app1.length + 2);
  parts.push(Buffer.from([0xFF, 0xD8, 0xFF, 0xE1]), len, app1, Buffer.from([0xFF, 0xDA, 0, 2, 0xFF, 0xD9]));
  const b = Buffer.concat(parts);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}

test('exifGps: poloha, výška a dátum z fotky; poškodené dáta → null', () => {
  const g = UT.exifGps(jpegWithGps(48.148611, 17.107694));
  near(g.lat, 48.148611, 1e-5); near(g.lon, 17.107694, 1e-5);
  assert.strictEqual(g.alt, 313);
  assert.strictEqual(g.date, '2026-09-14');
  assert.strictEqual(g.time, '07:45');
  const s = UT.exifGps(jpegWithGps(-33.8568, -151.2153, { le: true }));
  near(s.lat, -33.8568, 1e-4); near(s.lon, -151.2153, 1e-4);
  assert.strictEqual(UT.exifGps(new ArrayBuffer(10)), null);
  assert.strictEqual(UT.exifGps(Buffer.from('not a jpeg at all').buffer), null);
  // useknutý súbor nesmie zhodiť appku
  const full = jpegWithGps(1, 2);
  for (const n of [4, 20, 60, 120, 300]) UT.exifGps(full.slice(0, n));
  // nekonečné/obrovské počty položiek
  const bad = Buffer.from(jpegWithGps(1, 2)); bad.writeUInt16BE(0xFFFF, 4 + 2 + 6 + 8);
  assert.strictEqual(UT.exifGps(bad.buffer.slice(bad.byteOffset, bad.byteOffset + bad.length)), null);
});

test('GPX: export a import späť, entity, nebezpečný obsah', () => {
  const finds = UT.normalizeState({ finds: [
    { id: 'a', cat: 'mushrooms', title: 'Hríb <b>&"x"', note: 'pri ceste', qty: '5 ks', lat: 48.1, lon: 17.2, alt: 350, date: '2026-08-01', time: '09:30' },
    { id: 'b', cat: 'other', title: 'bez polohy' }
  ] }).finds;
  const gpx = UT.toGPX(finds, id => id === 'mushrooms' ? 'Huby' : 'Ostatné', 'Test');
  assert.ok(gpx.indexOf('<b>') < 0 && gpx.indexOf('&lt;b&gt;&amp;&quot;x&quot;') > 0);
  assert.strictEqual((gpx.match(/<wpt /g) || []).length, 1);
  const back = UT.parseGPX(gpx);
  assert.strictEqual(back.length, 1);
  assert.deepStrictEqual([back[0].lat, back[0].lon, back[0].alt, back[0].title, back[0].date, back[0].time], [48.1, 17.2, 350, 'Hríb <b>&"x"', '2026-08-01', '09:30']);
  assert.ok(back[0].note.indexOf('pri ceste') >= 0);
  const evil = '<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY e SYSTEM "file:///etc/passwd">]><gpx><wpt lat="95" lon="1"/><wpt lat="1" lon="2"><name><![CDATA[<img src=x onerror=alert(1)>]]>&e;&#x1F344;</name></wpt><rtept lat=\'3\' lon=\'4\'/></gpx>';
  const ev = UT.parseGPX(evil);
  assert.strictEqual(ev.length, 2);
  assert.strictEqual(ev[0].title, '<img src=x onerror=alert(1)>&e;🍄'); // text sa v appke vždy escapuje
  assert.strictEqual(UT.parseGPX('{"no":"gpx"}'), null);
  assert.strictEqual(UT.parseGPX('<gpx></gpx>').length, 0);
});

test('CSV: úvodzovky a ochrana pred vzorcami', () => {
  assert.strictEqual(UT.toCSV(['a', 'b'], [['x "y"', null], ['=1+1', '-5']]), '"a","b"\n"x ""y""",""\n"\'=1+1","\'-5"');
});

const JPEG_B64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
test('záloha: export → import, fotky, podvrhnutý obsah', () => {
  const st = UT.normalizeState({ finds: [{ id: 'a', cat: 'mushrooms', title: 'A', lat: 1, lon: 2, photos: ['p1', 'p2', 'p3'] }] });
  const json = UT.exportJSON(st, { p1: JPEG_B64, p2: 'PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==', p3: 'not base64!', extra: JPEG_B64 });
  assert.ok(UT.isBackup(json));
  const imp = UT.importJSON(json);
  assert.deepStrictEqual(Object.keys(imp.photos), ['p1']);            // HTML ani neplatný base64 sa neprijme
  assert.strictEqual(imp.photos.p1.mime, 'image/jpeg');
  assert.deepStrictEqual(imp.state.finds[0].photos, ['p1']);          // odkazy na chýbajúce fotky sa odstránia
  assert.throws(() => UT.importJSON('{'), /bad-backup/);
  assert.throws(() => UT.importJSON('{"format":"other","state":{}}'), /bad-backup/);
  assert.throws(() => UT.importJSON(JSON.stringify({ format: UT.FORMAT, version: 99, state: {} })), /new-backup/);
  const hostile = JSON.stringify({ format: UT.FORMAT, version: 1, state: {
    __proto__: { polluted: 1 },
    cats: [{ id: 'z', name: '<img src=x onerror=alert(1)>', color: 'url(javascript:alert(1))', icon: '"><script>' }],
    finds: [{ id: 'q', cat: 'z', title: 'x'.repeat(5000), lat: 'NaN', lon: Infinity, photos: 'p1', created: 'now', rating: -3 },
      { id: '<x>', cat: 'z' }]
  }, photos: { __proto__: JPEG_B64 } });
  const h = UT.importJSON(hostile);
  assert.strictEqual(({}).polluted, undefined);
  const cz = h.state.cats.filter(c => c.id === 'z')[0];
  assert.deepStrictEqual([cz.color, cz.icon], ['#c98a4b', 'pin']);   // farba a ikona len zo zoznamu
  assert.strictEqual(h.state.finds.length, 1);
  const q = h.state.finds[0];
  assert.deepStrictEqual([q.title.length, q.lat, q.lon, q.photos, q.created, q.rating], [80, null, null, [], 0, 0]);
});

test('mergeState: novšia úprava vyhrá, nové sa pridajú', () => {
  const a = UT.normalizeState({ finds: [{ id: 'x', title: 'old', updated: 5 }, { id: 'y', title: 'keep', updated: 9 }] });
  const b = UT.normalizeState({ cats: [{ id: 'n', name: 'Nová' }], finds: [{ id: 'x', title: 'new', updated: 7 }, { id: 'y', title: 'older', updated: 1 }, { id: 'z', title: 'add' }] });
  const m = UT.mergeState(a, b);
  assert.deepStrictEqual(m.finds.map(f => f.id + ':' + f.title), ['x:new', 'y:keep', 'z:add']);
  assert.ok(m.cats.some(c => c.id === 'n'));
  assert.strictEqual(m.cats[m.cats.length - 1].id === 'other' || m.cats.some(c => c.id === 'other'), true);
});

test('trasy: filter bodov (presnosť, chvenie, skoky)', () => {
  const t0 = 1700000000000;
  const a = { lat: 48.1, lon: 17.1, t: t0, acc: 5 };
  assert.ok(UT.trackAccept(null, a), 'prvý presný bod');
  assert.ok(!UT.trackAccept(null, { lat: 48.1, lon: 17.1, t: t0, acc: 80 }), 'nepresný bod');
  assert.ok(!UT.trackAccept(null, { lat: 95, lon: 17.1, t: t0, acc: 5 }), 'zlá šírka');
  assert.ok(!UT.trackAccept(a, { lat: 48.10002, lon: 17.1, t: t0 + 2000, acc: 5 }), '2 m – chvenie');
  assert.ok(UT.trackAccept(a, { lat: 48.10009, lon: 17.1, t: t0 + 5000, acc: 5 }), '10 m – pohyb');
  assert.ok(!UT.trackAccept(a, { lat: 48.10009, lon: 17.1, t: t0 + 5000, acc: 30 }), '10 m pri presnosti 30 m');
  assert.ok(!UT.trackAccept(a, { lat: 48.2, lon: 17.1, t: t0 + 10000, acc: 5 }), '11 km za 10 s – chyba GPS');
  assert.ok(!UT.trackAccept(a, { lat: 48.10009, lon: 17.1, t: t0, acc: 5 }), 'rovnaký čas');
});

test('trasy: štatistiky, čistenie, podvrhnuté body', () => {
  const pts = [];
  for (let i = 0; i <= 10; i++) pts.push([48 + i * 0.0009, 17, i * 60, 5, 300 + (i % 2 ? 2 : 0) + i * 3]);
  const tr = UT.cleanTrack({ id: 'tr1', name: '<b>Ranná</b>', start: 1700000000000, pts: pts });
  const st = UT.trackStats(tr);
  near(st.dist, 1000.8, 2, 'dĺžka');
  assert.strictEqual(st.dur, 600);
  assert.strictEqual(st.moving, 600);
  assert.ok(st.up >= 25 && st.up <= 35, 'stúpanie ' + st.up);
  assert.strictEqual(st.down, 0, 'drobné kolísanie výšky sa nepočíta');
  assert.strictEqual(st.lo, 300); assert.strictEqual(st.hi, 330);
  // podvrhnutá trasa: zlé id, zlé body, čas dozadu, objekty namiesto polí
  assert.strictEqual(UT.cleanTrack({ id: '../x', start: 1, pts: [] }), null);
  assert.strictEqual(UT.cleanTrack({ id: 'ok', start: 'x', pts: [] }), null);
  const bad = UT.cleanTrack({ id: 'b', start: 1700000000000, end: 'zle', pts: [[48, 17, 0, 5, 1], [200, 17, 5], { 0: 48 }, '48,17', [48.1, 17, -1], [48.1, 17, 10, 'x', 99999], [48.2, 17, 5]] });
  assert.deepStrictEqual(bad.pts, [[48, 17, 0, 5, 1], [48.1, 17, 10, 0, null]]);
  assert.strictEqual(typeof bad.name, 'string');
  const many = UT.cleanTracks([{ id: '__proto__', start: 1, pts: [] }, { id: 'a', start: 1, pts: [] }, { id: 'a', start: 2, pts: [] }, null, 5]);
  assert.deepStrictEqual(many.map(x => x.id), ['__proto__', 'a']);
  assert.strictEqual(Object.prototype.polluted, undefined);
});

test('trasy: GPX export a import, záloha a zlúčenie', () => {
  const tr = UT.cleanTrack({ id: 'g1', name: 'Les & "lúka"', start: Date.UTC(2026, 4, 1, 8, 0, 0), pts: [[48.1, 17.1, 0, 4, 200], [48.101, 17.101, 30, 4, null], [48.102, 17.103, 90, 6, 210]] });
  const gpx = UT.toGPX([], () => '', 'Test', [tr]);
  assert.ok(/<trk>[\s\S]*<trkpt lat="48.1" lon="17.1"><ele>200<\/ele><time>2026-05-01T08:00:00Z<\/time>/.test(gpx));
  assert.ok(gpx.indexOf('Les &amp; &quot;lúka&quot;') > 0 || gpx.indexOf('Les &amp; "lúka"') > 0);
  const back = UT.parseGPXTracks(gpx);
  assert.strictEqual(back.length, 1);
  assert.strictEqual(back[0].name, 'Les & "lúka"');
  assert.strictEqual(back[0].start, tr.start);
  assert.deepStrictEqual(back[0].pts.map(p => p[2]), [0, 30, 90]);
  assert.deepStrictEqual(back[0].pts.map(p => p[4]), [200, null, 210]);
  // GPX bez časov, s viacerými úsekmi a s nebezpečným názvom
  const g2 = '<gpx><trk><name><![CDATA[<img src=x onerror=alert(1)>]]></name><trkseg><trkpt lat="1" lon="2"/><trkpt lat="1.001" lon="2"/></trkseg><trkseg><trkpt lat="1.002" lon="2"></trkpt><trkpt lat="999" lon="2"/></trkseg></trk><trk><trkseg><trkpt lat="5" lon="5"/></trkseg></trk></gpx>';
  const r2 = UT.parseGPXTracks(g2);
  assert.strictEqual(r2.length, 1, 'trasa s jedným bodom sa vynechá');
  assert.strictEqual(r2[0].pts.length, 3);
  assert.strictEqual(r2[0].name, '<img src=x onerror=alert(1)>', 'text ostáva text (escapuje sa pri zobrazení)');
  assert.strictEqual(UT.parseGPXTracks('nie je gpx'), null);
  // záloha s trasami a podvrhnutými trasami
  const st = UT.emptyState();
  const json = UT.exportJSON(st, {}, [tr]);
  const imp = UT.importJSON(json);
  assert.strictEqual(imp.tracks.length, 1);
  assert.deepStrictEqual(imp.tracks[0].pts, tr.pts);
  const raw = JSON.parse(json); raw.tracks = [{ id: 'x', start: 1, pts: 'zle' }, 'abc', { id: '<x>', start: 1, pts: [] }];
  assert.deepStrictEqual(UT.importJSON(JSON.stringify(raw)).tracks, []);
  delete raw.tracks;
  assert.deepStrictEqual(UT.importJSON(JSON.stringify(raw)).tracks, [], 'stará záloha bez trás');
  // zlúčenie: novšia úprava vyhrá
  const older = Object.assign({}, tr, { name: 'stará', updated: 1 }), newer = Object.assign({}, tr, { name: 'nová', updated: 2 });
  assert.strictEqual(UT.mergeTracks([older], [newer])[0].name, 'nová');
  assert.strictEqual(UT.mergeTracks([newer], [older])[0].name, 'nová');
  assert.strictEqual(UT.mergeTracks([tr], [Object.assign({}, tr, { id: 'g2' })]).length, 2);
  // zobrazenie na mape: predvolene áno, uloží sa v zálohe, len skutočné true skryje
  assert.strictEqual(tr.hidden, false);
  const hid = UT.importJSON(UT.exportJSON(UT.emptyState(), {}, [Object.assign({}, tr, { hidden: true }), Object.assign({}, tr, { id: 'g3', hidden: 'true' })])).tracks;
  assert.deepStrictEqual(hid.map(x => x.hidden), [true, false]);
});

test('mapový podklad: výrez, dopyt, spracovanie dát OSM a podvrhnutá odpoveď', () => {
  const b = UT.bboxAround(48.7, 19.1, 10);
  near(UT.distance({ lat: b.s, lon: 19.1 }, { lat: b.n, lon: 19.1 }), 10000, 30, 'výška výrezu');
  near(UT.distance({ lat: 48.7, lon: b.w }, { lat: 48.7, lon: b.e }), 10000, 60, 'šírka výrezu');
  const q = UT.overpassQuery(b, 5);
  assert.ok(q.indexOf('[bbox:' + [b.s, b.w, b.n, b.e].join(',') + ']') > 0 && /way\[building\]/.test(q) && /out tags geom qt;relation\[route~"\^\(hiking\|foot\)\$"\];out tags geom\([-\d.,]+\) qt;$/.test(q));
  assert.ok(!/building/.test(UT.overpassQuery(b, 20)), 'pri 20 km bez budov');
  assert.strictEqual(UT.baseKind({ highway: 'primary_link' }, 'way'), 'r2');
  assert.strictEqual(UT.baseKind({ highway: 'footway' }, 'way'), 'pa');
  assert.strictEqual(UT.baseKind({ landuse: 'forest' }, 'way'), 'fo');
  assert.strictEqual(UT.baseKind({ building: 'no' }, 'way'), null);
  assert.strictEqual(UT.baseKind({ place: 'village' }, 'node'), 'pl');
  assert.strictEqual(UT.baseKind({ place: '__proto__' }, 'node'), null);
  const g = (pts) => pts.map(p => ({ lat: p[0], lon: p[1] }));
  const json = { elements: [
    { type: 'way', tags: { highway: 'track' }, geometry: g([[48.7, 19.1], [48.71, 19.11]]) },
    { type: 'way', tags: { building: 'yes' }, geometry: g([[48.7, 19.1], [48.7, 19.101], [48.701, 19.101], [48.7, 19.1]]) },
    { type: 'way', tags: { landuse: 'forest' }, geometry: g([[48.7, 19.1], [48.7, 19.2], [48.8, 19.2]]) },   // neuzavretá plocha
    { type: 'relation', tags: { natural: 'water', type: 'multipolygon' }, members: [
      { type: 'way', role: 'outer', geometry: g([[48.7, 19.1], [48.7, 19.2]]) },
      { type: 'way', role: 'outer', geometry: g([[48.8, 19.1], [48.8, 19.2]]) },
      { type: 'way', role: 'outer', geometry: g([[48.7, 19.2], [48.8, 19.2]]) },
      { type: 'way', role: 'outer', geometry: g([[48.7, 19.1], [48.8, 19.1]]) }] },
    { type: 'node', lat: 48.705, lon: 19.105, tags: { place: 'village', name: 'Dolná <b>Ves</b>' } },
    { type: 'node', lat: 48.706, lon: 19.106, tags: { place: 'hamlet' } },                                   // bez názvu
    { type: 'node', lat: 48.707, lon: 19.107, tags: { natural: 'peak', name: 'Vrch', ele: '1046,5' } },
    { type: 'way', tags: { highway: 'path' }, geometry: [{ lat: 'x', lon: 19 }, { lat: 48, lon: 19 }] },     // zlé súradnice
    { type: 'way', tags: { highway: 'path' }, geometry: g([[95, 19], [48, 19]]) },
    { type: 'way', tags: { highway: 'path' }, geometry: 'zle' },
    { type: 'way', tags: { amenity: 'bench' }, geometry: g([[48, 19], [48.1, 19]]) },
    null, 5, { type: 'node', tags: null }
  ] };
  const r = UT.parseOverpass(json);
  assert.deepStrictEqual(r.feats.map(f => f.k), ['wa', 'bu', 'tk', 'pk', 'pl']);
  const water = r.feats[0];
  assert.strictEqual(water.p.length, 1, 'štyri úseky spojené do jedného prstenca');
  assert.ok(water.p[0] instanceof Float64Array && water.p[0].length === 10);
  assert.strictEqual(r.feats[4].n, 'Dolná <b>Ves</b>', 'názov ostáva text (kreslí sa na canvas)');
  assert.strictEqual(r.feats[3].r, 1046.5);
  assert.throws(() => UT.parseOverpass({ elements: 'x' }), /bad-map/);
  assert.throws(() => UT.parseOverpass(null), /bad-map/);
  // uložený výrez: kontrola tvaru
  const area = UT.cleanArea({ id: 'a1', s: b.s, w: b.w, n: b.n, e: b.e, km: 10, created: 1, pts: r.pts, bytes: 5, feats: r.feats.concat([{ k: 'xx', p: [] }, { k: 'r1', p: [[1, 2]] , b: [0, 0, 1, 1] }]) });
  assert.strictEqual(area.feats.length, 5);
  assert.strictEqual(UT.cleanArea({ id: '<x>', s: 1, w: 1, n: 2, e: 2, feats: [] }), null);
  assert.strictEqual(UT.cleanArea({ id: 'a', s: 2, w: 1, n: 1, e: 2, feats: [] }), null);
  assert.ok(UT.bboxInside(UT.bboxAround(48.7, 19.1, 2), b) && !UT.bboxInside(b, UT.bboxAround(48.7, 19.1, 2)));
});

test('návštevy, sezóna a filter roka / mesiaca', () => {
  const f = UT.cleanFind({ id: 'a', cat: 'x', date: '2024-09-10', lat: 48, lon: 19, visits: [
    { id: 'v1', date: '2025-09-01', qty: '3', note: 'pekné' }, { id: 'v1', date: '2025-09-02' }, { id: 'v2', date: '2025-13-01' },
    { id: '<img>', date: '2025-01-01' }, { id: 'v3', date: '2026-06-05', qty: 'x'.repeat(100), note: 'n'.repeat(900) }, null, 'zlé', { id: 'v4' }] }, ['x']);
  assert.deepStrictEqual(f.visits.map(v => v.id), ['v3', 'v1']);               // duplicitné, zlý dátum, zlé id preč; od najnovšej
  assert.strictEqual(f.visits[0].qty.length, 40); assert.strictEqual(f.visits[0].note.length, 500);
  assert.deepStrictEqual(UT.cleanFind({ id: 'b', cat: 'x', visits: { length: 5 } }, ['x']).visits, []);
  const g = UT.cleanFind({ id: 'b', cat: 'x', date: '2026-03-01' }, ['x']);
  assert.deepStrictEqual(UT.filterFinds([f, g], { month: 9 }).map(x => x.id), ['a']);
  assert.deepStrictEqual(UT.filterFinds([f, g], { year: 2025 }).map(x => x.id), ['a']);   // podľa návštevy
  assert.deepStrictEqual(UT.filterFinds([f, g], { year: 2026, month: 3 }).map(x => x.id), ['b']);
  assert.deepStrictEqual(UT.filterFinds([f, g], { q: 'pekne' }).map(x => x.id), ['a']);   // hľadá aj v poznámke návštevy
  assert.deepStrictEqual(UT.filterFinds([g, f], {}).map(x => x.id), ['a', 'b']);         // posledná aktivita (návšteva 2026-06)
  assert.strictEqual(UT.seasonFinds([f, g], 9, 2026).length, 1);
  assert.strictEqual(UT.seasonFinds([f, g], 3, 2026).length, 0);                         // len minulé roky
  const st = UT.normalizeState({ cats: [], finds: [f] });
  const back = UT.importJSON(UT.exportJSON(st, {}, []));
  assert.deepStrictEqual(back.state.finds[0].visits, f.visits);
});

test('trasy: orezanie, rozdelenie, profil, upozornenie pri nálezisku', () => {
  const tr = { id: 't', name: 'x', start: 1e12, end: 0, pts: [] };
  for (let i = 0; i < 50; i++) tr.pts.push([48 + i * 0.0001, 19, i * 10, 5, 300 + i]);
  const s = UT.trackSlice(tr, 10, 20);
  assert.strictEqual(s.pts.length, 11); assert.strictEqual(s.pts[0][2], 0); assert.strictEqual(s.start, tr.start + 100000);
  assert.strictEqual(s.end - s.start, 100000);
  assert.ok(UT.cleanTrack(s));
  assert.strictEqual(UT.trackSlice(tr, -5, 999).pts.length, 50);                         // hranice sa orežú
  const sp = UT.trackSplit(tr, 25, 't2');
  assert.strictEqual(sp[0].pts.length + sp[1].pts.length, 51); assert.strictEqual(sp[1].id, 't2');
  assert.deepStrictEqual(sp[0].pts[25].slice(0, 2), sp[1].pts[0].slice(0, 2));
  assert.strictEqual(UT.trackSplit(tr, 0, 'z'), null); assert.strictEqual(UT.trackSplit(tr, 49, 'z'), null);
  assert.strictEqual(UT.trackSplit(tr, 5, 'zlé id!'), null);
  const pr = UT.trackProfile(tr, 20);
  assert.ok(pr.length <= 20 && pr.length > 10);
  near(pr[pr.length - 1].d, UT.trackStats(tr).dist, 0.01);
  near(pr[5].v, 4, 0.2);                                                                // 11,1 m za 10 s = 4 km/h
  assert.deepStrictEqual(UT.trackProfile({ pts: [] }), []);
  const f = { id: 'n', lat: 48, lon: 19 }, seen = {};
  assert.strictEqual(UT.nearFinds({ lat: 48, lon: 19.0003 }, [f, { id: 'np', lat: null, lon: null }], 50, seen).length, 1);
  assert.strictEqual(UT.nearFinds({ lat: 48, lon: 19.0003 }, [f], 50, seen).length, 0);    // druhýkrát nie
  UT.nearFinds({ lat: 48, lon: 19.001 }, [f], 50, seen);                                  // 74 m: ešte ostáva ohlásené
  assert.strictEqual(UT.nearFinds({ lat: 48, lon: 19.0003 }, [f], 50, seen).length, 0);
  UT.nearFinds({ lat: 48, lon: 19.01 }, [f], 50, seen);                                   // ďaleko: znova sa môže ohlásiť
  assert.strictEqual(UT.nearFinds({ lat: 48, lon: 19.0003 }, [f], 50, seen).length, 1);
});

test('navigácia po trase: najbližší bod, časť trasy, výber trasy k cieľu', () => {
  // trasa v tvare L: 1 km na východ, potom 1 km na sever
  const pts = [];
  for (let i = 0; i <= 10; i++) pts.push([48, 19 + i * 0.0013434, i * 60]);
  for (let i = 1; i <= 10; i++) pts.push([48 + i * 0.0008993, 19.013434, 600 + i * 60]);
  const cum = UT.routeCum(pts);
  near(cum[10], 1000, 5); near(cum[20], 2000, 10);
  const nr = UT.routeNearest(pts, cum, { lat: 48.0002, lon: 19.0067 });              // 22 m severne od polovice prvej časti
  near(nr.d, 22, 2); near(nr.along, 500, 5);
  assert.strictEqual(UT.routeNearest(pts, cum, { lat: 48.0002, lon: 19.0067 }, 1200, 2000).i >= 10, true); // obmedzené hľadanie
  near(UT.distance(UT.routeAt(pts, cum, 1500), { lat: 48.0045, lon: 19.013434 }), 0, 3);
  assert.deepStrictEqual(UT.routeAt(pts, cum, -5), { lat: 48, lon: 19 });
  const back = UT.routePart(pts, cum, 1500, 200);                                     // spätný smer
  assert.ok(back.length > 3 && back[1].lat > back[back.length - 1].lat - 1);
  near(UT.distance(back[back.length - 1], UT.routeAt(pts, cum, 200)), 0, 0.1);
  const tr = { id: 'r1', pts };
  const rf = UT.routeFor([{ id: 'x', pts: [[1, 1]] }, tr], { lat: 48.0001, lon: 19 }, { lat: 48.008, lon: 19.0135 });
  assert.strictEqual(rf.id, 'r1'); near(rf.from, 0, 5); near(rf.to, 1890, 15);
  assert.strictEqual(UT.routeFor([tr], { lat: 48.0001, lon: 19 }, { lat: 48.02, lon: 19.05 }), null);   // cieľ ďaleko od trasy
  assert.strictEqual(UT.routeFor([tr], { lat: 48, lon: 19 }, { lat: 48, lon: 19.0002 }), null);       // cieľ hneď vedľa
  assert.strictEqual(UT.routeFor([{ id: 'zz', pts: 'x' }, null], { lat: 48, lon: 19 }, { lat: 48.01, lon: 19 }), null);
});

test('mapový podklad: značené turistické trasy (aj podvrhnuté)', () => {
  assert.strictEqual(UT.hikeKind({ 'osmc:symbol': 'red:white:red_bar' }), 'hr');
  assert.strictEqual(UT.hikeKind({ colour: 'blue' }), 'hb');
  assert.strictEqual(UT.hikeKind({ 'osmc:symbol': 'yellow:white:yellow_bar', colour: 'red' }), 'hy');
  assert.strictEqual(UT.hikeKind({}), 'ho');
  const j = { elements: [
    { type: 'relation', tags: { route: 'hiking', 'osmc:symbol': 'green:white:green_bar' }, members: [
      { type: 'way', geometry: [{ lat: 48, lon: 19 }, { lat: 48.001, lon: 19.001 }, null, { lat: 48.002, lon: 19 }, { lat: 48.003, lon: 19.002 }, { lat: 99, lon: 19 }] },
      { type: 'way', geometry: 'zlé' }, { type: 'node', lat: 48, lon: 19 }, null, { type: 'way' }] },
    { type: 'relation', tags: { route: 'bus' }, members: [{ type: 'way', geometry: [{ lat: 48, lon: 19 }, { lat: 48.1, lon: 19.1 }] }] },
    { type: 'relation', tags: { route: 'foot' }, members: 'zlé' }] };
  const p = UT.parseOverpass(j);
  assert.deepStrictEqual(p.feats.map(f => f.k + ':' + f.p.length), ['hg:2']);            // úsek rozdelený v null a v neplatnom bode
  const area = UT.cleanArea({ id: 'a1', s: 47, w: 18, n: 49, e: 20, feats: p.feats });
  assert.strictEqual(area.feats.length, 1);
});

test('odkazy do Máp a slug', () => {
  assert.strictEqual(UT.geoUri(48.1, 17.2), 'geo:48.1,17.2?q=48.1,17.2');
  assert.strictEqual(UT.osmUrl(48.1, 17.2), 'https://www.openstreetmap.org/?mlat=48.1&mlon=17.2#map=17/48.1/17.2');
  assert.strictEqual(UT.slug('Hríby – Malé Karpaty!'), 'hriby-male-karpaty');
});

test('plánovanie trasy: smerovanie po cestách, priamy úsek, plánovaná trasa', () => {
  // mriežka ciest 3×3 (rozostup ~0,005°) + chodník šikmo; jedna rieka (nie je cesta)
  const P = (lat, lon) => { const p = UT.project(lat, lon); return [p.x, p.y]; };
  const line = (k, pts) => ({ k, n: '', r: 0, p: [Float64Array.from(pts.flatMap(q => P(q[0], q[1])))], b: [0, 0, 1, 1] });
  const L0 = 48.70, O0 = 19.10, d = 0.005, feats = [];
  for (let i = 0; i < 3; i++) {
    feats.push(line('r3', [0, 1, 2].map(j => [L0 + i * d, O0 + j * d])));
    feats.push(line('tk', [0, 1, 2].map(j => [L0 + j * d, O0 + i * d])));
  }
  feats.push(line('wr', [[L0, O0], [L0 + 2 * d, O0 + 2 * d]]));
  const g = UT.routeGraph([{ feats }]);
  assert.strictEqual(g.n, 9, 'spoločné križovatky sa spoja');
  const sn = UT.routeSnap(g, L0 + 0.0002, O0);
  assert.ok(sn && sn.d < 30);
  // z rohu do protiľahlého rohu: po mriežke (nie po rieke šikmo)
  const leg = UT.planLeg(g, { lat: L0, lon: O0 }, { lat: L0 + 2 * d, lon: O0 + 2 * d });
  assert.ok(leg.snapped);
  const len = q => q.reduce((s, p, i) => i ? s + UT.distance({ lat: q[i - 1][0], lon: q[i - 1][1] }, { lat: p[0], lon: p[1] }) : 0, 0);
  const straight = UT.distance({ lat: L0, lon: O0 }, { lat: L0 + 2 * d, lon: O0 + 2 * d });
  assert.ok(len(leg.pts) > straight * 1.3, 'ide po cestách ' + len(leg.pts) + ' vs ' + straight);
  assert.ok(leg.pts.every(p => Math.abs((p[0] - L0) / d - Math.round((p[0] - L0) / d)) < 1e-6 || Math.abs((p[1] - O0) / d - Math.round((p[1] - O0) / d)) < 1e-6), 'body ležia na mriežke');
  // bod v strede úseku (ďaleko od križovatky) sa prichytí na najbližšie miesto cesty
  const mid = UT.routeSnap(g, L0 + 0.0003, O0 + d / 2);
  assert.ok(mid && mid.d < 40 && mid.t > 0.3 && mid.t < 0.7, 'prichytenie na úsek ' + JSON.stringify(mid));
  const leg2 = UT.planLeg(g, { lat: L0 + 0.0003, lon: O0 + d / 2 }, { lat: L0 + 0.0003, lon: O0 + 1.5 * d });
  assert.ok(leg2.snapped && len(leg2.pts) < d * 111000 * 1.2, 'po tej istej ceste ' + len(leg2.pts));
  // ďaleko od ciest alebo bez grafu: priamo
  assert.ok(!UT.planLeg(g, { lat: L0, lon: O0 }, { lat: 48.9, lon: 19.5 }).snapped);
  assert.strictEqual(UT.planLeg(null, { lat: 1, lon: 1 }, { lat: 2, lon: 2 }).pts.length, 2);
  assert.strictEqual(UT.planLeg(UT.routeGraph([]), { lat: 1, lon: 1 }, { lat: 2, lon: 2 }).pts.length, 2);
  // nesúvislá sieť: cesta nenájdená → priamo
  const g2 = UT.routeGraph([{ feats: [line('pa', [[L0, O0], [L0, O0 + d]]), line('pa', [[L0 + d, O0], [L0 + d, O0 + d]])] }]);
  assert.ok(!UT.planLeg(g2, { lat: L0, lon: O0 }, { lat: L0 + d, lon: O0 + d }).snapped);
  // odhad chôdze: 4,5 km = 1 h, + 600 m stúpania = 2 h
  assert.strictEqual(Math.round(UT.walkTime(4500, 0)), 3600);
  assert.strictEqual(Math.round(UT.walkTime(4500, 600)), 7200);
  // plánovaná trasa prejde kontrolou aj so značkou plan, podvrhnutá hodnota sa ignoruje
  const tr = UT.cleanTrack({ id: 'abcd1234', start: 1700000000000, pts: [[L0, O0, 0], [L0 + d, O0, 0]], plan: true });
  assert.ok(tr && tr.plan === true && tr.pts.length === 2);
  assert.strictEqual(UT.cleanTrack({ id: 'abcd1234', start: 1700000000000, pts: [], plan: 'áno' }).plan, false);
});

test('mapa pozdĺž trasy: štvorce, ktorými trasa prechádza, aj susedné do vzdialenosti', () => {
  const n = Math.pow(2, UT.CELL_Z);
  const cellOf = (lat, lon) => { const p = UT.project(lat, lon); return { x: Math.floor(p.x * n), y: Math.floor(p.y * n) }; };
  // trasa v strede jedného štvorca: len on
  const c0 = UT.cellBox(4533, 2820), mid = [(c0.s + c0.n) / 2, (c0.w + c0.e) / 2];
  assert.deepStrictEqual(UT.routeCells([mid, [mid[0] + 0.001, mid[1] + 0.001]], 300), [{ x: 4533, y: 2820 }]);
  // tesne pri západnej hrane: pribudne aj západný sused
  const edge = [mid[0], c0.w + 0.001];
  assert.deepStrictEqual(UT.routeCells([edge], 300).map(c => c.x).sort(), [4532, 4533]);
  assert.deepStrictEqual(UT.routeCells([edge], 0), [{ x: 4533, y: 2820 }]);
  // dlhý priamy úsek: žiadny štvorec na ceste nevynechá (prechádza aj stredom bez bodov)
  const a = [48.70, 19.10], b = [48.70, 19.40], cells = UT.routeCells([a, b], 0);
  const x0 = cellOf(a[0], a[1]).x, x1 = cellOf(b[0], b[1]).x;
  assert.strictEqual(cells.length, x1 - x0 + 1);
  cells.forEach((c, i) => assert.strictEqual(c.x, x0 + i));
  // podvrhnuté body sa preskočia
  assert.deepStrictEqual(UT.routeCells([[NaN, 1], null, mid], 0), [{ x: 4533, y: 2820 }]);
  assert.deepStrictEqual(UT.routeCells([], 300), []);
});

test('hľadanie v offline mape, chaty a pramene, štatistiky, sezónna pripomienka, meranie plochy', () => {
  const r = UT.parseOverpass({ elements: [
    { type: 'node', lat: 48.70, lon: 19.10, tags: { tourism: 'alpine_hut', name: 'Chata pod Chlebom' } },
    { type: 'node', lat: 48.71, lon: 19.10, tags: { natural: 'spring', name: 'Studnička pod Hájom' } },
    { type: 'node', lat: 48.72, lon: 19.10, tags: { amenity: 'shelter' } },
    { type: 'node', lat: 48.73, lon: 19.10, tags: { tourism: 'viewpoint', name: 'Vyhliadka' } },
    { type: 'node', lat: 48.74, lon: 19.10, tags: { place: 'village', name: 'Štiavnička' } },
    { type: 'node', lat: 48.75, lon: 19.10, tags: { natural: 'peak', name: 'Chleb', ele: '1646' } }
  ] });
  assert.deepStrictEqual(r.feats.map(f => f.k + f.r), ['po1', 'po3', 'po2', 'po4', 'pk1646', 'pl3']);
  assert.ok(/alpine_hut/.test(UT.overpassQuery({ s: 48, w: 19, n: 48.1, e: 19.1 }, 5)) && /natural=spring/.test(UT.overpassQuery({ s: 48, w: 19, n: 48.1, e: 19.1 }, 20)));
  const areas = [{ feats: r.feats }, { feats: r.feats }];          // ten istý bod v dvoch štvorcoch sa ukáže raz
  assert.deepStrictEqual(UT.searchPlaces(areas, 'chleb', { lat: 48.75, lon: 19.1 }).map(x => x.name), ['Chleb', 'Chata pod Chlebom']);
  assert.deepStrictEqual(UT.searchPlaces(areas, 'STUDNICKA haj').map(x => x.k), ['po']);
  assert.deepStrictEqual(UT.searchPlaces(areas, 'stiavnicka').map(x => x.r), [3]);
  assert.deepStrictEqual(UT.searchPlaces(areas, '   '), []);
  assert.deepStrictEqual(UT.searchPlaces([{ feats: [{ k: 'pl', n: '<b>', p: [new Float64Array([0.5, 0.5])], r: 1 }] }, {}], 'b').map(x => x.name), ['<b>']);  // názov sa escapuje až pri zobrazení
  // štatistiky: nález a návštevy, najlepší mesiac, roky
  const finds = [
    UT.cleanFind({ id: 'a', cat: 'x', date: '2024-09-10', visits: [{ id: 'v1', date: '2025-09-20' }, { id: 'v2', date: '2025-07-01' }] }, ['x', 'y']),
    UT.cleanFind({ id: 'b', cat: 'y', date: '2023-05-01' }, ['x', 'y']),
    UT.cleanFind({ id: 'c', cat: 'x', date: '2022-09-14', gone: true }, ['x', 'y'])
  ];
  const st = UT.findStats(finds);
  assert.deepStrictEqual(st.years, ['2022', '2023', '2024', '2025']);
  assert.strictEqual(st.cats.x.finds, 2); assert.strictEqual(st.cats.x.n, 4); assert.strictEqual(st.cats.x.best, 9);
  assert.strictEqual(st.cats.x.months[6], 1); assert.deepStrictEqual(st.cats.x.years, { 2022: 1, 2024: 1, 2025: 2 });
  assert.strictEqual(st.cats.y.best, 5);
  // sezónna pripomienka: ±3 dni od toho istého dňa v minulých rokoch, vyčerpané miesto nie
  assert.deepStrictEqual(UT.seasonDigest(finds, new Date(2026, 8, 12), 3).map(f => f.id), ['a']);
  assert.deepStrictEqual(UT.seasonDigest(finds, new Date(2026, 8, 23), 3).map(f => f.id), ['a']);
  assert.deepStrictEqual(UT.seasonDigest(finds, new Date(2026, 8, 30), 3), []);
  assert.deepStrictEqual(UT.seasonDigest(finds, new Date(2025, 8, 12), 3).map(f => f.id), ['a']);   // podľa nálezu 2024, nie návštevy v tom istom roku
  // vyčerpané miesto a filter hodnotenia
  assert.strictEqual(UT.cleanFind({ id: 'd', cat: 'x', gone: 'true' }, ['x']).gone, false);
  const rated = [UT.cleanFind({ id: 'e', cat: 'x', rating: 4 }, ['x']), UT.cleanFind({ id: 'f', cat: 'x', rating: 5, gone: true }, ['x']), UT.cleanFind({ id: 'g', cat: 'x', rating: 2 }, ['x'])];
  assert.deepStrictEqual(UT.filterFinds(rated, { minRate: 3 }).map(f => f.id), ['e']);
  assert.deepStrictEqual(UT.filterFinds(rated, { noGone: true }).map(f => f.id).sort(), ['e', 'g']);
  assert.strictEqual(UT.filterFinds(rated, {}).length, 3);
  // meranie: štvorec 100 × 100 m má 1 ha, obvod 400 m
  const dLat = 100 / 111195, dLon = 100 / (111195 * Math.cos(48 * Math.PI / 180));
  const sq = [{ lat: 48, lon: 19 }, { lat: 48, lon: 19 + dLon }, { lat: 48 + dLat, lon: 19 + dLon }, { lat: 48 + dLat, lon: 19 }];
  near(UT.polyArea(sq), 10000, 30, 'plocha');
  near(UT.pathLen(sq.concat([sq[0]])), 400, 1, 'obvod');
  assert.strictEqual(UT.polyArea(sq.slice(0, 2)), 0);
});

test('sieť štvorcov: blok okolo miesta, obdĺžniky, hotové štvorce, orez terénu, podvrhnutý štvorec', () => {
  const lat = 48.7366, lon = 19.146;
  // počty štvorcov podľa veľkosti
  assert.deepStrictEqual([2, 5, 10, 20].map(km => UT.cellBlock(lat, lon, km).length), [1, 4, 9, 36]);
  // 2 km: štvorec, v ktorom miesto leží
  const one = UT.cellBlock(lat, lon, 2)[0], b1 = UT.cellBox(one.x, one.y);
  assert.ok(lat > b1.s && lat < b1.n && lon > b1.w && lon < b1.e);
  // štvorec má na Slovensku asi 3,3 km
  const wkm = UT.distance({ lat: b1.s, lon: b1.w }, { lat: b1.s, lon: b1.e }) / 1000;
  assert.ok(wkm > 3 && wkm < 3.5, 'šírka ' + wkm);
  // susedné štvorce sa dotýkajú, neprekrývajú
  const b2 = UT.cellBox(one.x + 1, one.y);
  assert.ok(Math.abs(b2.w - b1.e) < 1e-9);
  // blok 5 km má miesto pri strede (najviac pol štvorca od stredu)
  const blk = UT.cellBlock(lat, lon, 5), bb = UT.cellsBox(blk);
  assert.ok(Math.abs((bb.s + bb.n) / 2 - lat) < (b1.n - b1.s) / 2 + 1e-9 && Math.abs((bb.w + bb.e) / 2 - lon) < (b1.e - b1.w) / 2 + 1e-9);
  // chýbajúce štvorce v tvare L → 2 obdĺžniky
  const L = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }];
  const rects = UT.cellRects(L.map(c => ({ x: c.x + 100, y: c.y + 50 })));
  assert.strictEqual(rects.length, 2);
  assert.strictEqual(rects.reduce((n, r) => n + (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1), 0), 5);
  assert.strictEqual(UT.cellRects(UT.cellBlock(lat, lon, 20)).length, 1, 'celý blok je jeden obdĺžnik');
  // hotový štvorec: rovnaký alebo podrobnejší, s terénom ak treba
  const cell = { id: 'c1', cell: { x: one.x, y: one.y }, km: 5, dem: {} };
  assert.ok(UT.cellDone(cell, one, { km: 5, dem: true, orto: false }));
  assert.ok(UT.cellDone(cell, one, { km: 10, dem: false, orto: false }));
  assert.ok(!UT.cellDone(cell, one, { km: 2, dem: false, orto: false }), 'hrubší štvorec sa stiahne znova');
  assert.ok(!UT.cellDone(Object.assign({}, cell, { dem: undefined }), one, { km: 5, dem: true, orto: false }));
  assert.ok(!UT.cellDone(cell, one, { km: 5, dem: false, orto: true }), 'chýba letecká mapa na Slovensku');
  assert.ok(!UT.cellDone(cell, { x: one.x + 1, y: one.y }, { km: 5, dem: false, orto: false }));
  // starý výrez (bez siete), ktorý štvorec celý pokrýva
  const old = Object.assign({ id: 'o1', km: 5 }, UT.bboxAround(lat, lon, 10));
  assert.ok(UT.cellDone(old, one, { km: 5, dem: false, orto: false }));
  // orez terénu
  const d = { z: 12, x0: 0, y0: 0, w: 0, h: 0, data: null };
  const big = UT.demTiles(UT.cellsBox(blk));
  d.x0 = big.x0; d.y0 = big.y0; d.w = big.w; d.h = big.h; d.data = new Float32Array(d.w * d.h).map((v, i) => i % d.w);
  const cut = UT.demCrop(d, UT.cellBox(blk[0].x, blk[0].y));
  assert.ok(cut && cut.w < d.w && cut.h < d.h && UT.cleanDem(cut));
  assert.strictEqual(cut.data[0], cut.x0 - d.x0);
  // letecká mapa jedného štvorca
  const op = UT.ortoCellTiles(one.x, one.y, 15);
  assert.strictEqual(op.tiles.length, 16);
  assert.strictEqual(op.x0, one.x * 4);
  assert.strictEqual(UT.ortoCellTiles(one.x, one.y, 18).tiles.length, 1024);
  // uložený štvorec: hranice zo siete, podvrhnutý štvorec sa zahodí
  const ok = UT.cleanArea({ id: 'abcd1234', s: 1, w: 1, n: 2, e: 2, feats: [], cell: { x: one.x, y: one.y }, grp: 'g1' });
  assert.ok(ok.cell && Math.abs(ok.n - b1.n) < 1e-9 && ok.grp === 'g1');
  const bad = UT.cleanArea({ id: 'abcd1234', s: 1, w: 1, n: 2, e: 2, feats: [], cell: { x: -1, y: 'x' }, grp: '<b>' });
  assert.ok(bad && !bad.cell && !bad.grp && bad.n === 2);
});

test('letecká mapa: dlaždice výrezu, rozsah Slovenska, podvrhnuté dáta', () => {
  const b = UT.bboxAround(48.7366, 19.146, 5), plan = UT.ortoTiles(b, 5);
  assert.strictEqual(plan.z, 17);
  assert.strictEqual(plan.tiles.length, plan.w * plan.h);
  assert.ok(plan.tiles.length > 400 && plan.tiles.length <= UT.ORTO_MAX_TILES, 'počet ' + plan.tiles.length);
  // známa dlaždica stredu Banskej Bystrice pri z17 (x 72506, y 45158)
  assert.ok(plan.tiles.some(t => t.url === UT.ORTO_URL + '17/45158/72506'));
  [2, 10, 20].forEach(km => assert.ok(UT.ortoTiles(UT.bboxAround(48.7, 19.1, km), km).tiles.length <= UT.ORTO_MAX_TILES, 'km ' + km));
  assert.ok(UT.ortoCovers(b));
  assert.ok(!UT.ortoCovers(UT.bboxAround(48.2, 14.3, 5)), 'Linz');
  assert.ok(!UT.ortoCovers(UT.bboxAround(45.8, 15.97, 5)), 'Záhreb');
  assert.strictEqual(UT.imageKind(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0])), 'image/jpeg');
  assert.strictEqual(UT.imageKind(new Uint8Array([0x89, 0x50, 0x4E, 0x47])), 'image/png');
  assert.strictEqual(UT.imageKind(new Uint8Array([0x3C, 0x68, 0x74, 0x6D])), null, 'HTML chyba servera');
  const jpg = new Blob([new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3])], { type: 'image/jpeg' });
  const good = { z: 17, x0: 72500, y0: 45150, w: 2, h: 2, t: [jpg, null, jpg, jpg], ov: jpg };
  const o = UT.cleanOrto(good);
  assert.ok(o && o.t.length === 4 && o.t[1] === null && o.ov === jpg);
  // podvrhnuté: zlý typ dlaždice, text namiesto obrázka, zlé rozmery, mimo sveta, priveľa dlaždíc, nič použiteľné
  assert.strictEqual(UT.cleanOrto(Object.assign({}, good, { t: [jpg, '<script>', new Blob(['x'], { type: 'text/html' }), jpg] })).t.filter(Boolean).length, 2);
  assert.strictEqual(UT.cleanOrto(Object.assign({}, good, { w: 3 })), null);
  assert.strictEqual(UT.cleanOrto(Object.assign({}, good, { x0: Math.pow(2, 17) - 1 })), null);
  assert.strictEqual(UT.cleanOrto(Object.assign({}, good, { z: 25 })), null);
  assert.strictEqual(UT.cleanOrto(Object.assign({}, good, { w: 40, h: 40, t: new Array(1600).fill(jpg) })), null);
  assert.strictEqual(UT.cleanOrto(Object.assign({}, good, { t: [null, null, null, null] })), null);
  assert.strictEqual(UT.cleanOrto(JSON.parse(JSON.stringify(good))), null, 'po JSON nie sú Bloby');
  // výrez s podvrhnutou leteckou mapou sa uloží bez nej
  const area = { id: 'a1b2c3d4', s: 48.7, w: 19.1, n: 48.75, e: 19.2, feats: [], orto: { z: 17, x0: 'x' } };
  assert.ok(!('orto' in UT.cleanArea(area)));
  assert.ok(UT.cleanArea(Object.assign({}, area, { orto: good })).orto);
});

test('terén: dlaždice výrezu, výška, tieňovanie, vrstevnice, podvrhnutý model', () => {
  const b = UT.bboxAround(48.7, 19.1, 20);
  const plan = UT.demTiles(b);
  assert.strictEqual(plan.z, 12);
  assert.ok(plan.tiles.length >= 4 && plan.tiles.length <= UT.DEM_MAX_TILES, 'počet dlaždíc ' + plan.tiles.length);
  assert.ok(plan.tiles.every(t => t.url.indexOf(UT.DEM_URL + '12/') === 0 && /\/\d+\/\d+\.png$/.test(t.url)));
  near(plan.w * 25.6, 20000, 3000);
  near(UT.terrarium(128, 0, 0), 0, 0.001);
  near(UT.terrarium(130, 88, 128), 600.5, 0.001);
  // umelý kopec: kužeľ výšky 500 m v strede výrezu
  const size = 256 * 4096, rgba = plan.tiles.map(t => {
    const px = new Uint8Array(256 * 256 * 4);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const gx = t.x * 256 + x - plan.x0 - plan.w / 2, gy = t.y * 256 + y - plan.y0 - plan.h / 2;
      const v = Math.max(0, 500 - Math.hypot(gx, gy) * 2) + 32768, o = (y * 256 + x) * 4;
      px[o] = Math.floor(v / 256); px[o + 1] = Math.floor(v) % 256; px[o + 2] = Math.round((v % 1) * 256); px[o + 3] = 255;
    }
    return px;
  });
  const dem = UT.demFromTiles(plan, rgba);
  assert.strictEqual(dem.data.length, plan.w * plan.h);
  near(dem.max, 500, 3); near(dem.min, 0, 0.5);
  near(UT.demAt(dem, 48.7, 19.1), 500, 10);
  assert.strictEqual(UT.demAt(dem, 50, 19.1), null);
  // tieňovanie: severozápadný svah svetlejší ako juhovýchodný
  const hs = UT.hillshade(dem), cx = Math.round(plan.w / 2), cy = Math.round(plan.h / 2);
  assert.ok(hs[(cy - 60) * plan.w + cx - 60] > hs[(cy + 60) * plan.w + cx + 60] + 30, 'svetlo zo SZ');
  // vrstevnice po 50 m: kruhy s polomerom (500 - L) / 2 px, hlavná (250 m) zvlášť
  let segs = 0, idx = 0;
  for (let y = 0; y < plan.h; y += 32) for (let x = 0; x < plan.w; x += 32) {
    const r = UT.contourBlock(dem, x, y, 32, 50);
    assert.strictEqual(r.seg.length % 4, 0);
    for (let i = 0; i < r.seg.length; i += 2) {
      const d = Math.hypot(r.seg[i] - plan.w / 2, r.seg[i + 1] - plan.h / 2);
      assert.ok(Math.abs(d / 25 - Math.round(d / 25)) * 25 < 1.5 && Math.round(d / 25) !== 5, 'bod na vrstevnici ' + d);
    }
    for (let i = 0; i < r.idx.length; i += 2) {
      near(Math.hypot(r.idx[i] - plan.w / 2, r.idx[i + 1] - plan.h / 2), 125, 1.5);
    }
    segs += r.seg.length; idx += r.idx.length;
  }
  assert.ok(segs > 1000, 'vrstevnice ' + segs);
  assert.ok(idx > 100, 'hlavná vrstevnica 250 m');
  // uložený model a podvrhnuté hodnoty
  const area = { id: 'a1', s: b.s, w: b.w, n: b.n, e: b.e, km: 20, created: 1, pts: 1, bytes: 1, feats: [], dem };
  assert.ok(UT.cleanArea(area).dem, 'platný model ostane');
  [null, 'x', { ...dem, z: 30 }, { ...dem, w: -1 }, { ...dem, data: [1, 2] }, { ...dem, data: new Float32Array(3) }, { ...dem, x0: 1.5 }, JSON.parse(JSON.stringify({ ...dem, data: Array.from(dem.data) }))]
    .forEach((d, i) => assert.ok(!UT.cleanArea({ ...area, dem: d }).dem, 'podvrh ' + i));
  assert.throws(() => UT.demFromTiles(plan, rgba.slice(1)));
});

test('zdieľané miesto: odkazy máp, geo:, text so súradnicami, skrátené odkazy', () => {
  const P = (x) => UT.sharedPlace(x);
  const at = (r, name) => { assert.ok(r && !r.short, 'nenašlo'); near(r.lat, 48.7366, 0.0002); near(r.lon, 19.146, 0.0002); if (name != null) assert.strictEqual(r.name, name); };
  at(P('48.7366, 19.1460'), '');
  at(P('https://www.google.com/maps/place/Bansk%C3%A1+Bystrica/@48.7366,19.146,14z/data=!3m1'));
  at(P('https://www.google.com/maps/search/48.736600,+19.146000?entry=tts'));
  at(P('https://maps.google.com/?q=48.7366,19.146'));
  at(P('https://www.google.com/maps/dir/?api=1&destination=48.7366%2C19.146'));
  at(P('https://www.openstreetmap.org/?mlat=48.7366&mlon=19.146#map=17/48.7366/19.146'));
  at(P('https://www.openstreetmap.org/#map=15/48.7366/19.1460'));
  at(P('geo:0,0?q=48.7366,19.146(Dubáky pod Urpínom)'), 'Dubáky pod Urpínom');
  at(P('geo:48.7366,19.146?z=15'));
  at(P('Hríbové miesto\n48°44\'11.8"N 19°08\'45.6"E\nhttps://maps.app.goo.gl/x'), 'Hríbové miesto');
  at(P('https://mapy.cz/turisticka?x=19.1460&y=48.7366&z=15'));
  at(P('https://osmand.net/map?pin=48.7366,19.146#15/48.7366/19.146'));
  // skrátené odkazy bez súradníc: appka ich nerozbaľuje (išlo by to len cez server Google/Mapy.cz)
  assert.deepStrictEqual(P('Pripnutý bod\nhttps://maps.app.goo.gl/AbCdEf123'), { short: true });
  assert.deepStrictEqual(P('https://mapy.com/s/gomaxuhefe'), { short: true });
  [null, '', 'Dobrý deň', 'geo:0,0', 'geo:95,19', '48.7,200', 'x'.repeat(10000)].forEach(x => assert.strictEqual(P(x), null, String(x).slice(0, 20)));
  // názov je len text (escapuje sa až pri zobrazení), dĺžka obmedzená, bez riadiacich znakov
  const h = P('<img src=x onerror=alert(1)>\u0007' + 'a'.repeat(100) + '\n48.7,19.1');
  assert.ok(h.name.length <= 60 && !/\u0007/.test(h.name));
});

// ---------- Preklady ----------
test('preklady: 12 jazykov, rovnaké kľúče a zástupné znaky', () => {
  const sk = UTI18N.dicts.sk;
  const ph = s => (String(s).match(/\{\w+\}/g) || []).sort().join(',');
  LANGS.forEach(c => {
    const d = UTI18N.dicts[c];
    assert.ok(d, 'chýba jazyk ' + c);
    const miss = Object.keys(sk).filter(k => !(k in d)), extra = Object.keys(d).filter(k => !(k in sk));
    assert.deepStrictEqual([miss, extra], [[], []], c);
    Object.keys(sk).forEach(k => { if (k[0] !== '_') assert.strictEqual(ph(d[k]), ph(sk[k]), c + '.' + k); });
  });
});

test('SOS: tiesňová linka podľa jazyka a regiónu, vlastné číslo, odkazy tel:/sms:, najbližšie miesto', () => {
  // krajina: voľba vyhrá, inak jazyk appky; región telefónu len pri tom istom jazyku
  assert.strictEqual(UT.emergencyCountry('', 'sk', ['sk-SK']), 'SK');
  assert.strictEqual(UT.emergencyCountry(null, 'sk', ['en-US']), 'SK');
  assert.strictEqual(UT.emergencyCountry('', 'en', ['en-US']), 'US');
  assert.strictEqual(UT.emergencyCountry('', 'en', ['en-GB', 'en-US']), 'GB');
  assert.strictEqual(UT.emergencyCountry('', 'en', ['sk-SK']), '');
  assert.strictEqual(UT.emergencyCountry('', 'pt', ['pt-BR']), 'BR');
  assert.strictEqual(UT.emergencyCountry('', 'zh', ['zh-Hant-TW']), 'CN');
  assert.strictEqual(UT.emergencyCountry('US', 'sk', ['sk-SK']), 'US');
  assert.strictEqual(UT.emergencyCountry('custom', 'sk', []), 'custom');
  // podvrhnutá hodnota z úložiska: neznámy kód alebo __proto__ → podľa jazyka
  assert.strictEqual(UT.emergencyCountry('__proto__', 'de', []), 'DE');
  assert.strictEqual(UT.emergencyCountry('XX', 'en', [null, 42, '<b>']), '');
  assert.strictEqual(UT.emergencyNumber('', null), '112');
  assert.strictEqual(UT.emergencyNumber('US'), '911');
  assert.strictEqual(UT.emergencyNumber('GB'), '999');
  assert.strictEqual(UT.emergencyNumber('toString'), '112');
  assert.strictEqual(UT.emergencyNumber('custom', ' 150 '), '150');
  assert.strictEqual(UT.emergencyNumber('custom', 'javascript:alert(1)'), '112');
  assert.strictEqual(UT.mountainRescue('SK'), '18300');
  assert.strictEqual(UT.mountainRescue('CZ'), '');
  assert.strictEqual(UT.mountainRescue('constructor'), '');
  // odkazy: len číslice a povolené znaky, text SMS zakódovaný
  assert.strictEqual(UT.telHref('112'), 'tel:112');
  assert.strictEqual(UT.telHref('*112#'), 'tel:*112%23');
  assert.strictEqual(UT.telHref('1"><script>'), '');
  assert.strictEqual(UT.smsHref('', 'SOS 48.1, 17.1 & <b>'), 'sms:?body=SOS%2048.1%2C%2017.1%20%26%20%3Cb%3E');
  assert.strictEqual(UT.smsHref('+421 900 123 456', 'x'), 'sms:+421900123456?body=x');
  assert.ok(UT.smsHref('', 'a'.repeat(5000)).length < 700);
  // najbližšie pomenované miesto z offline mapy; obec má mierne prednosť pred chatou
  const pt = (lat, lon) => { const q = UT.project(lat, lon); return [[q.x, q.y]]; };
  const areas = [{ feats: [
    { k: 'po', n: 'Chata', r: 1, p: pt(48.7400, 19.1500) },
    { k: 'pl', n: 'Obec', r: 3, p: pt(48.7300, 19.1520) },
    { k: 'hw', n: 'Cesta', r: 0, p: pt(48.7351, 19.1501) },
    { k: 'pk', n: '', r: 0, p: pt(48.7350, 19.1500) }
  ] }];
  const np = UT.nearestPlace(areas, { lat: 48.7350, lon: 19.1500 });
  assert.strictEqual(np.name, 'Obec');
  assert.ok(np.d > 500 && np.d < 700, 'vzdialenosť ' + np.d);
  assert.ok(np.brg >= 0 && np.brg < 360);
  assert.strictEqual(UT.nearestPlace(areas, { lat: 10, lon: 10 }), null, 'mimo dosahu');
  assert.strictEqual(UT.nearestPlace(areas, null), null);
  assert.strictEqual(UT.nearestPlace([{ feats: 'zlé' }, null].filter(Boolean), { lat: 48.7, lon: 19.1 }), null);
});

test('jazyk telefónu pri prvom spustení: prvý podporovaný, inak angličtina; uložená voľba vyhrá', () => {
  const I = UTI18N;
  assert.strictEqual(I.detect(['de-AT', 'en-US']), 'de', 'de-AT → de');
  assert.strictEqual(I.detect(['cs-CZ', 'zh-Hant-TW', 'sk']), 'zh', 'zh-Hant-TW → zh');
  assert.strictEqual(I.detect(['SK-sk']), 'sk', 'veľké písmená');
  assert.strictEqual(I.detect(['cs-CZ', 'hu', '']), 'en', 'nepodporovaný jazyk → angličtina');
  assert.strictEqual(I.detect(['english', 'enx']), 'en', 'len kód jazyka, nie začiatok slova → angličtina');
  const had = Object.getOwnPropertyDescriptor(global, 'navigator');
  Object.defineProperty(global, 'navigator', { value: { languages: [], language: 'it-IT' }, writable: true, configurable: true });
  try {
    assert.strictEqual(I.detect(), 'it', 'bez navigator.languages rozhoduje navigator.language');
    navigator.languages = ['pt-BR', 'it'];
    assert.strictEqual(I.detect(), 'pt', 'navigator.languages má prednosť');
  } finally {
    if (had) Object.defineProperty(global, 'navigator', had); else delete global.navigator;
  }
  // app.js: detekcia len keď nie je uložený jazyk
  const app = fs.readFileSync(path.join(APP, 'app.js'), 'utf8');
  assert.ok(/applyLang\(getPref\('lang'\) \|\| detectLang\(\)\)/.test(app), 'uložený jazyk musí mať prednosť pred detekciou');
  assert.ok(/function detectLang\(\) \{ return I18N\.detect\(\); \}/.test(app), 'detectLang má použiť I18N.detect()');
});

test('preklady: každý kľúč z app.js a index.html existuje', () => {
  const sk = UTI18N.dicts.sk;
  const app = fs.readFileSync(path.join(APP, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  const keys = new Set();
  for (const m of app.matchAll(/\bt\('([A-Za-z0-9_-]+)'\s*[,)]/g)) keys.add(m[1]);
  (html.match(/data-i18n(?:-aria|-title)?="([^"]+)"/g) || []).forEach(m => keys.add(m.replace(/^[^"]*"|"$/g, '')));
  ['sortDate', 'sortDist', 'sortName', 'sortRating', 'fontNormal', 'fontLarge', 'fontXLarge', 'csvCat', 'csvLat', 'csvLon', 'csvLastVisit'].forEach(k => keys.add(k));
  for (let i = 0; i < 8; i++) keys.add('dir' + i);
  UT.DEFAULT_CATS.forEach(c => keys.add('cat_' + c.key));
  const missing = [...keys].filter(k => !(k in sk));
  assert.deepStrictEqual(missing, []);
});

// ---------- index.html, service worker ----------
test('index.html: CSP bez cudzích serverov, žiadny inline skript ani on…=', () => {
  const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html);
  assert.ok(csp, 'chýba CSP');
  ["default-src 'self'", "script-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"].forEach(p => assert.ok(csp[1].indexOf(p) >= 0, p));
  // Jediné cudzie servery: Overpass API a výškové dlaždice (mapa okolia a terén sa sťahujú len na klik) a len v connect-src.
  const foreign = csp[1].split(';').map(s => s.trim()).filter(d => /https?:\/\//.test(d));
  assert.strictEqual(foreign.length, 1, 'cudzí server mimo connect-src');
  assert.ok(/^connect-src /.test(foreign[0]));
  const hosts = foreign[0].split(/\s+/).filter(x => /^https?:/.test(x));
  const UTL = require(path.join(APP, 'logic.js'));
  assert.deepStrictEqual(hosts.sort(), UTL.OVERPASS.concat([UTL.DEM_URL, UTL.ORTO_URL]).map(u => new URL(u).origin).sort(), 'connect-src = servery Overpass + terén + letecká mapa');
  (html.match(/<script\b[^>]*>/g) || []).forEach(tag => assert.ok(/\bsrc="[^":]+"/.test(tag), 'inline skript: ' + tag));
  assert.ok(!/\son[a-z]+\s*=/i.test(html.replace(/<style[\s\S]*?<\/style>/, '')), 'atribút on…=');
  // nič mimo priečinka appky
  assert.ok(!/(src|href)="(\.\.\/|\/)/.test(html), 'odkaz mimo appky');
});

test('app.js: žiadne eval / new Function / innerHTML s neescapovaným názvom', () => {
  const app = fs.readFileSync(path.join(APP, 'app.js'), 'utf8');
  assert.ok(!/\beval\(|new Function|setTimeout\('/.test(app));
  // názvy a poznámky idú do HTML len cez esc()
  assert.ok(!/\+ f\.(title|note|qty) \+/.test(app), 'neescapovaný text nálezu');
  assert.ok(!/\+ c\.name \+/.test(app), 'neescapovaný názov kategórie');
});

test('sw.js: všetky ASSETS existujú a CACHE je aktuálna', () => {
  const sw = fs.readFileSync(path.join(APP, 'sw.js'), 'utf8');
  const assets = (/const ASSETS = \[([\s\S]*?)\];/.exec(sw)[1].match(/'\.\/[^']*'/g) || []).map(s => s.slice(3, -1)).filter(Boolean);
  assets.forEach(a => assert.ok(fs.existsSync(path.join(APP, a)), 'chýba ' + a));
  ['app.js', 'logic.js', 'store.js', 'boot.js'].concat(LANGS.map(c => 'i18n/' + c + '.js')).forEach(f => assert.ok(assets.indexOf(f) >= 0, 'nie je v ASSETS: ' + f));
  const bc = require('./bump_cache.js');
  assert.strictEqual(bc.currentCache(), bc.expectedCache(), 'spusti node tools/bump_cache.js');
});

test('štítky, farba trasy a zoskupenie bodov: čistenie a nepriateľské vstupy', () => {
  assert.deepStrictEqual(UT.cleanTags('po daždi, Pri potoku;PO DAZDI,,#x'), ['po daždi', 'Pri potoku', 'x']);
  assert.deepStrictEqual(UT.cleanTags([1, null, {}, 'a'.repeat(100)]), ['a'.repeat(24)]);
  assert.strictEqual(UT.cleanTags(Array.from({ length: 50 }, (x, i) => 't' + i)).length, UT.MAX_TAGS);
  assert.deepStrictEqual(UT.cleanTags({ length: 3 }), []);
  const f = UT.cleanFind({ id: 'f1', tags: ['<img src=x onerror=alert(1)>', 'ok'] }, ['other']);
  // text štítka sa neupravuje (do HTML ide len cez esc(), kontroluje test okien), len skráti na 24 znakov
  assert.deepStrictEqual(f.tags, ['<img src=x onerror=alert', 'ok']);
  assert.deepStrictEqual(UT.allTags([{ tags: ['a', 'B'] }, { tags: ['b'] }, {}]).map(x => [x.tag, x.n]), [['B', 2], ['a', 1]]);
  assert.strictEqual(UT.filterFinds([f, UT.cleanFind({ id: 'f2' }, ['other'])], { tag: 'OK' }).length, 1);
  assert.strictEqual(UT.filterFinds([f], { q: 'ok' }).length, 1, 'hľadanie nájde aj štítok');
  const tr = { id: 't1', start: 1, pts: [[48, 17, 0], [48.001, 17, 10]] };
  assert.strictEqual(UT.cleanTrack(Object.assign({ color: '#1C7ED6' }, tr)).color, '#1c7ed6');
  ['red', '#123456', 'url(x)', 7, null, '"><script>'].forEach(c => assert.strictEqual(UT.cleanTrack(Object.assign({ color: c }, tr)).color, ''));
  const cl = UT.clusterPoints([{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 100, y: 0 }, { x: NaN, y: 1 }, null], 20);
  assert.deepStrictEqual(cl.map(c => c.items.length), [2, 1]);
  assert.deepStrictEqual(UT.clusterPoints('zlé', 20), []);
  assert.deepStrictEqual(UT.clusterPoints([{ x: 1, y: 1 }], 0), []);
  // susedné bunky mriežky: body tesne cez hranicu bunky sa spoja
  assert.strictEqual(UT.clusterPoints([{ x: 19, y: 19 }, { x: 21, y: 21 }], 20).length, 1);
});

// Testy okien (jsdom) a šifrovanej zálohy bežia v samostatnom súbore, lebo sú asynchrónne.
const ui = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'test-ui.js')], { stdio: 'inherit' });
if (ui.status) process.exitCode = 1;

console.log('\n' + passed + ' testov prešlo' + (process.exitCode ? ', niektoré ZLYHALI' : ''));
