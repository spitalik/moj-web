/* Spitalik Universal Tracker – čistá logika (bez DOM): dátový model, kontrola údajov, súradnice,
   vzdialenosti, GPX, GPS z EXIF fotky, záloha a jej obnova. Testy: node tools/test.js
   Uložené údaje neobsahujú texty rozhrania: predvolené kategórie majú kľúč (key) a názov sa skladá pri zobrazení. */
(function (root) {
  'use strict';

  var FORMAT = 'spitalik-universal-tracker';
  var VERSION = 1;
  var MAX_FINDS = 20000;
  var MAX_PHOTOS = 8;               // fotiek na jeden nález
  var MAX_PHOTO_B64 = 6 * 1024 * 1024; // jedna fotka v zálohe (base64)
  var ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  var COLOR_RE = /^#[0-9a-f]{6}$/i;
  var ICONS = ['mushroom', 'tree', 'leaf', 'berry', 'flower', 'herb', 'stone', 'fish', 'bird', 'paw', 'star', 'pin'];
  var CAT_COLORS = ['#c98a4b', '#5aa469', '#8fbf4d', '#c0436b', '#b07fd6', '#4fa3c7', '#8a8f98', '#e0a23a', '#d65f4f', '#3fb5a0'];

  // Predvolené kategórie (názov podľa jazyka: cat.<key>)
  var DEFAULT_CATS = [
    { id: 'mushrooms', key: 'mushrooms', color: '#c98a4b', icon: 'mushroom' },
    { id: 'bonsai', key: 'bonsai', color: '#5aa469', icon: 'tree' },
    { id: 'herbs', key: 'herbs', color: '#8fbf4d', icon: 'herb' },
    { id: 'berries', key: 'berries', color: '#c0436b', icon: 'berry' },
    { id: 'flowers', key: 'flowers', color: '#b07fd6', icon: 'flower' },
    { id: 'minerals', key: 'minerals', color: '#8a8f98', icon: 'stone' },
    { id: 'other', key: 'other', color: '#4fa3c7', icon: 'pin' }
  ];
  var CAT_KEYS = DEFAULT_CATS.map(function (c) { return c.key; });

  function newId() {
    var a = Date.now().toString(36), b = '';
    for (var i = 0; i < 8; i++) b += Math.floor(Math.random() * 36).toString(36);
    return a + '-' + b;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hhmm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function parseISO(s) {
    if (!DATE_RE.test(String(s || ''))) return null;
    var p = s.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2]);
    return d.getMonth() === p[1] - 1 ? d : null;
  }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // ---------- Kontrola údajov (zo zálohy, GPX aj z úložiska) ----------
  // Text: len reťazec, bez riadiacich znakov, orezaný na max. dĺžku.
  function str(v, max) {
    if (typeof v !== 'string') return '';
    return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
  }
  function num(v, min, max) {
    var n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    return isFinite(n) && n >= min && n <= max ? n : null;
  }
  function validLat(v) { return num(v, -90, 90); }
  function validLon(v) { return num(v, -180, 180); }
  function round(n, d) { var k = Math.pow(10, d); return Math.round(n * k) / k; }

  function cleanCat(c) {
    if (!c || typeof c !== 'object' || !ID_RE.test(c.id)) return null;
    var key = CAT_KEYS.indexOf(c.key) >= 0 ? c.key : '';
    var name = str(c.name, 40);
    if (!key && !name) return null;
    return {
      id: c.id, key: key, name: name,
      color: COLOR_RE.test(c.color) ? c.color.toLowerCase() : CAT_COLORS[0],
      icon: ICONS.indexOf(c.icon) >= 0 ? c.icon : 'pin',
      hidden: c.hidden === true
    };
  }

  function cleanFind(f, catIds) {
    if (!f || typeof f !== 'object' || !ID_RE.test(f.id)) return null;
    var lat = validLat(f.lat), lon = validLon(f.lon);
    var hasPos = lat !== null && lon !== null;
    var out = {
      id: f.id,
      cat: typeof f.cat === 'string' && catIds.indexOf(f.cat) >= 0 ? f.cat : 'other',
      title: str(f.title, 80),
      date: parseISO(f.date) ? f.date : '',
      time: TIME_RE.test(f.time) ? f.time : '',
      lat: hasPos ? round(lat, 7) : null,
      lon: hasPos ? round(lon, 7) : null,
      acc: hasPos ? num(f.acc, 0, 100000) : null,
      alt: hasPos ? num(f.alt, -500, 9000) : null,
      qty: str(f.qty, 40),
      rating: num(f.rating, 0, 5) !== null ? Math.round(f.rating) : 0,
      note: str(f.note, 4000),
      photos: Array.isArray(f.photos) ? f.photos.filter(function (p, i, a) { return typeof p === 'string' && ID_RE.test(p) && a.indexOf(p) === i; }).slice(0, MAX_PHOTOS) : [],
      fav: f.fav === true,
      created: num(f.created, 0, 4102444800000) || 0,
      updated: num(f.updated, 0, 4102444800000) || 0
    };
    if (out.acc !== null) out.acc = Math.round(out.acc);
    if (out.alt !== null) out.alt = Math.round(out.alt);
    return out;
  }

  function emptyState() {
    return { v: VERSION, cats: DEFAULT_CATS.map(function (c) { return Object.assign({ name: '', hidden: false }, c); }), finds: [], settings: { coordFmt: 'dec' } };
  }

  // Úplná kontrola stavu: neznáme kľúče sa zahodia, chybné položky vynechajú.
  function normalizeState(raw) {
    var st = emptyState();
    if (!raw || typeof raw !== 'object') return st;
    if (Array.isArray(raw.cats)) {
      var seen = {}, cats = [];
      raw.cats.forEach(function (c) {
        var cc = cleanCat(c);
        if (cc && !own(seen, cc.id) && cats.length < 100) { seen[cc.id] = 1; cats.push(cc); }
      });
      // Kategória „other“ musí existovať (nálezy bez platnej kategórie padnú do nej).
      if (!own(seen, 'other')) cats.push(Object.assign({ name: '', hidden: false }, DEFAULT_CATS[DEFAULT_CATS.length - 1]));
      st.cats = cats;
    }
    var ids = st.cats.map(function (c) { return c.id; });
    if (Array.isArray(raw.finds)) {
      var fseen = {};
      st.finds = [];
      for (var i = 0; i < raw.finds.length && st.finds.length < MAX_FINDS; i++) {
        var f = cleanFind(raw.finds[i], ids);
        if (f && !own(fseen, f.id)) { fseen[f.id] = 1; st.finds.push(f); }
      }
    }
    var s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    st.settings = {
      coordFmt: ['dec', 'dm', 'dms'].indexOf(s.coordFmt) >= 0 ? s.coordFmt : 'dec',
      lastExport: parseISO(s.lastExport) ? s.lastExport : ''
    };
    return st;
  }

  function photoIds(state) {
    var out = [];
    state.finds.forEach(function (f) { f.photos.forEach(function (p) { if (out.indexOf(p) < 0) out.push(p); }); });
    return out;
  }

  // ---------- Súradnice ----------
  // Rozpozná: „48.1486, 17.1077“, „48,1486 17,1077“, „N 48° 08.916' E 17° 06.462'“,
  // „48°08'55.0"N 17°06'27.7"E“, geo:48.1,17.1, odkazy z Máp (…@48.1,17.1… alebo ?q=48.1,17.1).
  function parseCoords(text) {
    var s = String(text || '').trim();
    if (!s || s.length > 300) return null;
    var m = /[@=](-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/.exec(s) || /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i.exec(s);
    if (m) return pair(Number(m[1]), Number(m[2]));
    // Desatinné čísla bez symbolov stupňov
    m = /^(-?\d{1,2}(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:[.,]\d+)?)$/.exec(s);
    if (m) {
      var a = m[1].replace(',', '.'), b = m[2].replace(',', '.');
      // „48,1 17,2“ = desatinné čiarky; „48, 17“ (celé čísla) tiež prejde
      return pair(Number(a), Number(b));
    }
    // Stupne/minúty/sekundy so svetovými stranami
    var up = s.toUpperCase().replace(/[′’]/g, "'").replace(/[″”]/g, '"').replace(/,(\d)/g, '.$1');
    var re = /([NSEW])?\s*(\d{1,3}(?:\.\d+)?)\s*°\s*(?:(\d{1,2}(?:\.\d+)?)\s*'\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*"\s*)?([NSEW])?/g;
    var parts = [], mm;
    while ((mm = re.exec(up)) && parts.length < 3) {
      var deg = Number(mm[2]) + (mm[3] ? Number(mm[3]) / 60 : 0) + (mm[4] ? Number(mm[4]) / 3600 : 0);
      if ((mm[3] && Number(mm[3]) >= 60) || (mm[4] && Number(mm[4]) >= 60)) return null;
      parts.push({ v: deg, h: mm[1] || mm[5] || '' });
      // Písmeno za číslom patrí ďalšej súradnici, ak táto už mala svetovú stranu pred sebou.
      if (mm[1] && mm[5]) re.lastIndex--;
    }
    if (parts.length !== 2) return null;
    var lat = null, lon = null;
    parts.forEach(function (p, i) {
      var v = p.v * (p.h === 'S' || p.h === 'W' ? -1 : 1);
      if (p.h === 'N' || p.h === 'S') lat = v;
      else if (p.h === 'E' || p.h === 'W') lon = v;
      else if (i === 0) lat = v; else lon = v;
    });
    if (lat === null || lon === null) return null;
    return pair(lat, lon);
  }
  function pair(lat, lon) {
    if (validLat(lat) === null || validLon(lon) === null) return null;
    return { lat: round(lat, 7), lon: round(lon, 7) };
  }

  // Zápis súradníc: dec = 48.148600, 17.107700; dm = N 48° 08.916′ E 17° 06.462′; dms = 48° 08′ 55.0″ N …
  function fmtCoords(lat, lon, fmt) {
    if (lat == null || lon == null) return '';
    if (fmt === 'dm' || fmt === 'dms') {
      return part(lat, 'NS', fmt) + ' ' + part(lon, 'EW', fmt);
    }
    return lat.toFixed(6) + ', ' + lon.toFixed(6);
  }
  function part(v, hs, fmt) {
    var h = v < 0 ? hs[1] : hs[0], a = Math.abs(v), d = Math.floor(a), mn = (a - d) * 60;
    if (fmt === 'dm') {
      var m3 = Math.round(mn * 1000) / 1000;
      if (m3 >= 60) { d++; m3 = 0; }
      return h + ' ' + d + '° ' + (m3 < 10 ? '0' : '') + m3.toFixed(3) + '′';
    }
    var m = Math.floor(mn), sc = Math.round((mn - m) * 600) / 10;
    if (sc >= 60) { sc = 0; m++; }
    if (m >= 60) { m = 0; d++; }
    return d + '° ' + pad(m) + '′ ' + (sc < 10 ? '0' : '') + sc.toFixed(1) + '″ ' + h;
  }

  var R = 6371008.8;
  function rad(d) { return d * Math.PI / 180; }
  // Vzdialenosť po povrchu Zeme v metroch (haversine).
  function distance(a, b) {
    var dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // Azimut z a do b v stupňoch (0 = sever, 90 = východ).
  function bearing(a, b) {
    var y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
    var x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  // Index svetovej strany 0–7 (S, SV, V, JV, J, JZ, Z, SZ); text je v prekladoch dir0…dir7.
  function compassIndex(deg) { return Math.round(((deg % 360) + 360) % 360 / 45) % 8; }

  // Web Mercator: súradnice → x, y v rozsahu 0–1 (pre vlastnú mapu bez podkladu).
  function project(lat, lon) {
    var s = Math.sin(rad(Math.max(-85, Math.min(85, lat))));
    return { x: (lon + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
  }
  function unproject(x, y) {
    var n = Math.PI - 2 * Math.PI * y;
    return { lat: 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lon: x * 360 - 180 };
  }
  // Pekný krok mriežky (1, 2, 5 × 10^n) najbližší k zadanej hodnote.
  function niceStep(v) {
    if (!(v > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), f = v / p;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
  }
  function bounds(points) {
    var b = null;
    points.forEach(function (p) {
      if (p.lat == null || p.lon == null) return;
      if (!b) b = { minLat: p.lat, maxLat: p.lat, minLon: p.lon, maxLon: p.lon };
      else {
        b.minLat = Math.min(b.minLat, p.lat); b.maxLat = Math.max(b.maxLat, p.lat);
        b.minLon = Math.min(b.minLon, p.lon); b.maxLon = Math.max(b.maxLon, p.lon);
      }
    });
    return b;
  }

  // ---------- Odkazy do aplikácie Mapy (len na klik používateľa) ----------
  function geoUri(lat, lon) { return 'geo:' + lat + ',' + lon + '?q=' + lat + ',' + lon; }
  function osmUrl(lat, lon) { return 'https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=17/' + lat + '/' + lon; }

  // ---------- Vyhľadávanie a triedenie ----------
  function fold(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  // opts: { q, cats (pole id alebo null = všetky), fav, sort: 'date'|'name'|'dist'|'rating', here: {lat, lon} }
  function filterFinds(finds, opts, catName) {
    opts = opts || {};
    var q = fold(opts.q).trim();
    var list = finds.filter(function (f) {
      if (opts.cats && opts.cats.indexOf(f.cat) < 0) return false;
      if (opts.fav && !f.fav) return false;
      if (q) {
        var hay = fold([f.title, f.note, f.qty, catName ? catName(f.cat) : ''].join(' '));
        if (q.split(/\s+/).some(function (w) { return hay.indexOf(w) < 0; })) return false;
      }
      return true;
    });
    var here = opts.here;
    var key = opts.sort || 'date';
    list.sort(function (a, b) {
      if (key === 'name') return fold(a.title).localeCompare(fold(b.title));
      if (key === 'rating') return (b.rating - a.rating) || cmpDate(a, b);
      if (key === 'dist' && here) {
        var da = a.lat == null ? Infinity : distance(here, a), db = b.lat == null ? Infinity : distance(here, b);
        return da - db;
      }
      return cmpDate(a, b);
    });
    return list;
  }
  function cmpDate(a, b) {
    var x = (a.date || '') + (a.time || ''), y = (b.date || '') + (b.time || '');
    return x < y ? 1 : x > y ? -1 : (b.created - a.created);
  }

  // ---------- GPS z EXIF fotky (JPEG) ----------
  // Vráti { lat, lon, alt, date, time } alebo null. Číta len hlavičku APP1, nič nespúšťa.
  function exifGps(buf) {
    try {
      var v = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer);
      if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null;
      var off = 2;
      while (off + 4 <= v.byteLength) {
        var marker = v.getUint16(off), len = v.getUint16(off + 2);
        if ((marker & 0xFF00) !== 0xFF00 || len < 2) return null;
        if (marker === 0xFFE1 && off + 10 <= v.byteLength && v.getUint32(off + 4) === 0x45786966) return readTiff(v, off + 10, Math.min(v.byteLength, off + 2 + len));
        if (marker === 0xFFDA) return null;
        off += 2 + len;
      }
    } catch (e) { /* poškodená hlavička */ }
    return null;
  }
  function readTiff(v, t0, end) {
    var bo = v.getUint16(t0);
    if (bo !== 0x4949 && bo !== 0x4D4D) return null;
    var le = bo === 0x4949;
    function u16(o) { if (o + 2 > end) throw new Error('eof'); return v.getUint16(o, le); }
    function u32(o) { if (o + 4 > end) throw new Error('eof'); return v.getUint32(o, le); }
    function ifd(o) {
      var out = {}, n = u16(o);
      if (n > 500) throw new Error('bad');
      for (var i = 0; i < n; i++) {
        var e = o + 2 + i * 12;
        out[u16(e)] = { type: u16(e + 2), count: u32(e + 4), at: e + 8 };
      }
      return out;
    }
    function rationals(ent) {
      if (!ent || (ent.type !== 5 && ent.type !== 10) || ent.count > 4) return null;
      var o = t0 + u32(ent.at), r = [];
      for (var i = 0; i < ent.count; i++) { var d = u32(o + i * 8 + 4); r.push(d ? u32(o + i * 8) / d : 0); }
      return r;
    }
    function ascii(ent) {
      if (!ent || ent.type !== 2) return '';
      var o = ent.count <= 4 ? ent.at : t0 + u32(ent.at), s = '';
      for (var i = 0; i < Math.min(ent.count, 32); i++) { if (o + i >= end) break; var c = v.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); }
      return s;
    }
    var main = ifd(t0 + u32(t0 + 4));
    if (!main[0x8825]) return null;
    var g = ifd(t0 + u32(main[0x8825].at));
    var la = rationals(g[2]), lo = rationals(g[4]);
    if (!la || !lo || la.length < 3 || lo.length < 3) return null;
    var lat = (la[0] + la[1] / 60 + la[2] / 3600) * (ascii(g[1]).toUpperCase() === 'S' ? -1 : 1);
    var lon = (lo[0] + lo[1] / 60 + lo[2] / 3600) * (ascii(g[3]).toUpperCase() === 'W' ? -1 : 1);
    if (!lat && !lon) return null;
    var p = pair(lat, lon);
    if (!p) return null;
    var alt = rationals(g[6]);
    if (alt && alt.length) p.alt = Math.round(alt[0] * (g[5] && v.getUint8(g[5].at) === 1 ? -1 : 1));
    // Dátum snímky (DateTimeOriginal v Exif IFD, inak GPSDateStamp)
    var dt = '';
    if (main[0x8769]) {
      var ex = ifd(t0 + u32(main[0x8769].at));
      dt = ascii(ex[0x9003]);
    }
    var dm = /^(\d{4}):(\d{2}):(\d{2})(?: (\d{2}):(\d{2}))?/.exec(dt) || /^(\d{4}):(\d{2}):(\d{2})/.exec(ascii(g[29]));
    if (dm && parseISO(dm[1] + '-' + dm[2] + '-' + dm[3])) {
      p.date = dm[1] + '-' + dm[2] + '-' + dm[3];
      if (dm[4] && TIME_RE.test(dm[4] + ':' + dm[5])) p.time = dm[4] + ':' + dm[5];
    }
    return p;
  }

  // ---------- Trasy ----------
  // Trasa: { id, name, start (ms), end (ms), pts: [[lat, lon, t (s od začiatku), acc (m), alt (m alebo null)]] }.
  var MAX_TRACK_PTS = 50000;
  var MAX_TRACKS = 2000;
  var TRACK_MAX_ACC = 40;      // horšie merania sa do trasy nepridajú
  var TRACK_MAX_SPEED = 60;    // m/s: rýchlejší skok je chyba GPS
  // Prijať nový bod p { lat, lon, t (ms), acc, alt } za posledným uloženým bodom last (rovnaký tvar)?
  function trackAccept(last, p) {
    if (!p || validLat(p.lat) === null || validLon(p.lon) === null) return false;
    if (!(p.acc >= 0) || p.acc > TRACK_MAX_ACC) return false;
    if (!last) return true;
    var d = distance(last, p), dt = (p.t - last.t) / 1000;
    if (dt <= 0) return false;
    if (d / dt > TRACK_MAX_SPEED) return false;
    // posun aspoň 5 m a aspoň o polovicu horšej z presností (chvenie na mieste sa nezapíše)
    return d >= Math.max(5, Math.max(p.acc, last.acc || 0) * 0.5);
  }
  function cleanTrack(tr) {
    if (!tr || typeof tr !== 'object' || !ID_RE.test(tr.id)) return null;
    var start = num(tr.start, 0, 4102444800000);
    if (start === null || !Array.isArray(tr.pts)) return null;
    var pts = [], lastT = -1;
    for (var i = 0; i < tr.pts.length && pts.length < MAX_TRACK_PTS; i++) {
      var q = tr.pts[i];
      if (!Array.isArray(q)) continue;
      var la = validLat(q[0]), lo = validLon(q[1]), tt = num(q[2], 0, 31 * 86400);
      if (la === null || lo === null || tt === null || tt < lastT) continue;
      var acc = num(q[3], 0, 100000), alt = num(q[4], -500, 9000);
      pts.push([round(la, 6), round(lo, 6), Math.round(tt), acc === null ? 0 : Math.round(acc), alt === null ? null : Math.round(alt)]);
      lastT = tt;
    }
    var end = num(tr.end, start, 4102444800000);
    return {
      id: tr.id, name: str(tr.name, 80), start: Math.round(start),
      end: end !== null ? Math.round(end) : Math.round(start + (pts.length ? pts[pts.length - 1][2] * 1000 : 0)),
      pts: pts, updated: num(tr.updated, 0, 4102444800000) || 0
    };
  }
  function cleanTracks(list) {
    var out = [], seen = Object.create(null);
    (Array.isArray(list) ? list : []).forEach(function (t) {
      var c = out.length < MAX_TRACKS ? cleanTrack(t) : null;
      if (c && !(c.id in seen)) { seen[c.id] = 1; out.push(c); }
    });
    return out;
  }
  // Štatistiky: dĺžka (m), trvanie (s), čas v pohybe (s), stúpanie a klesanie (m), najvyšší a najnižší bod.
  function trackStats(tr) {
    var pts = tr.pts, dist = 0, moving = 0, up = 0, down = 0, hi = null, lo = null, ref = null;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (i) {
        var q = pts[i - 1], d = distance({ lat: q[0], lon: q[1] }, { lat: p[0], lon: p[1] }), dt = p[2] - q[2];
        dist += d;
        // úsek s rýchlosťou aspoň 0,3 m/s a bez dlhej prestávky sa počíta ako pohyb
        if (dt > 0 && dt <= 300 && d / dt >= 0.3) moving += dt;
      }
      if (p[4] != null) {
        hi = hi === null ? p[4] : Math.max(hi, p[4]);
        lo = lo === null ? p[4] : Math.min(lo, p[4]);
        // stúpanie s hysterézou 5 m (výška z GPS kolíše)
        if (ref === null) ref = p[4];
        else if (p[4] - ref >= 5) { up += p[4] - ref; ref = p[4]; }
        else if (ref - p[4] >= 5) { down += ref - p[4]; ref = p[4]; }
      }
    }
    var dur = pts.length ? pts[pts.length - 1][2] : 0;
    return { dist: dist, dur: Math.max(dur, Math.round((tr.end - tr.start) / 1000) || 0), moving: moving, up: Math.round(up), down: Math.round(down), hi: hi, lo: lo, n: pts.length };
  }
  function trackBounds(tr) {
    return bounds(tr.pts.map(function (p) { return { lat: p[0], lon: p[1] }; }));
  }
  function mergeTracks(a, b) {
    var out = cleanTracks(a), idx = Object.create(null);
    out.forEach(function (t, i) { idx[t.id] = i; });
    cleanTracks(b).forEach(function (t) {
      if (t.id in idx) { if ((t.updated || 0) > (out[idx[t.id]].updated || 0)) out[idx[t.id]] = t; }
      else { idx[t.id] = out.length; out.push(t); }
    });
    return out;
  }

  // ---------- GPX (výmena s mapovými aplikáciami) ----------
  function xmlEsc(s) {
    return String(s == null ? '' : s).replace(/[<>&"']/g, function (c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]; });
  }
  function toGPX(finds, catName, appName, tracks) {
    var out = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx version="1.1" creator="' + xmlEsc(appName || 'Spitalik Universal Tracker') + '" xmlns="http://www.topografix.com/GPX/1/1">'];
    finds.forEach(function (f) {
      if (f.lat == null || f.lon == null) return;
      out.push('  <wpt lat="' + f.lat + '" lon="' + f.lon + '">');
      if (f.alt != null) out.push('    <ele>' + f.alt + '</ele>');
      if (f.date) {
        var tm = f.date + 'T' + (f.time || '12:00') + ':00';
        var d = new Date(tm);
        if (!isNaN(d)) out.push('    <time>' + d.toISOString().replace(/\.\d{3}Z$/, 'Z') + '</time>');
      }
      out.push('    <name>' + xmlEsc(f.title || (catName ? catName(f.cat) : '')) + '</name>');
      var desc = [catName ? catName(f.cat) : '', f.qty, f.note].filter(Boolean).join(' · ');
      if (desc) out.push('    <desc>' + xmlEsc(desc) + '</desc>');
      out.push('    <type>' + xmlEsc(catName ? catName(f.cat) : f.cat) + '</type>');
      out.push('  </wpt>');
    });
    (tracks || []).forEach(function (tr) {
      if (!tr.pts.length) return;
      out.push('  <trk>', '    <name>' + xmlEsc(tr.name || new Date(tr.start).toISOString().slice(0, 16).replace('T', ' ')) + '</name>', '    <trkseg>');
      tr.pts.forEach(function (p) {
        out.push('      <trkpt lat="' + p[0] + '" lon="' + p[1] + '">' + (p[4] != null ? '<ele>' + p[4] + '</ele>' : '') +
          '<time>' + new Date(tr.start + p[2] * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z') + '</time></trkpt>');
      });
      out.push('    </trkseg>', '  </trk>');
    });
    out.push('</gpx>');
    return out.join('\n') + '\n';
  }
  function xmlText(s) {
    // CDATA ostáva doslova, inde sa odstránia značky a preložia entity.
    return String(s).split(/(<!\[CDATA\[[\s\S]*?\]\]>)/).map(function (part) {
      if (part.indexOf('<![CDATA[') === 0) return part.slice(9, -3);
      return xmlPlain(part);
    }).join('');
  }
  function xmlPlain(s) {
    return s.replace(/<[^>]*>/g, '')
      .replace(/&(lt|gt|amp|quot|apos|#\d{1,7}|#x[0-9a-f]{1,6});/gi, function (m, e) {
        var map = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
        if (map[e.toLowerCase()]) return map[e.toLowerCase()];
        var n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
      });
  }
  // Body z GPX: wpt (a ako náhrada rtept). Vráti pole { lat, lon, alt, title, note, date, time }.
  function parseGPX(text, max) {
    var s = String(text || '');
    if (s.length > 20 * 1024 * 1024 || !/<gpx[\s>]/i.test(s)) return null;
    var out = [], re = /<(wpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1\s*>)/gi, m;
    max = max || 5000;
    while ((m = re.exec(s)) && out.length < max) {
      var attrs = m[2], body = m[4] || '';
      var la = /\blat\s*=\s*["']([^"']*)["']/i.exec(attrs), lo = /\blon\s*=\s*["']([^"']*)["']/i.exec(attrs);
      var p = la && lo ? pair(Number(la[1]), Number(lo[1])) : null;
      if (!p) continue;
      var tag = function (n) { var x = new RegExp('<' + n + '\\b[^>]*>([\\s\\S]*?)</' + n + '\\s*>', 'i').exec(body); return x ? xmlText(x[1]) : ''; };
      var pt = { lat: p.lat, lon: p.lon, alt: num(tag('ele'), -500, 9000), title: str(tag('name'), 80), note: str(tag('desc') || tag('cmt'), 4000), date: '', time: '' };
      if (pt.alt !== null) pt.alt = Math.round(pt.alt);
      var tm = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(tag('time').trim());
      if (tm) {
        var d = new Date(tag('time').trim());
        if (!isNaN(d)) { pt.date = isoDate(d); pt.time = hhmm(d); }
      }
      out.push(pt);
    }
    return out;
  }

  // Trasy z GPX (trk/trkseg/trkpt). Vráti pole { name, start, pts } (pts ako v trase) – úseky sa spoja.
  function parseGPXTracks(text, max) {
    var s = String(text || '');
    if (s.length > 20 * 1024 * 1024 || !/<gpx[\s>]/i.test(s)) return null;
    var out = [], re = /<trk\b[^>]*>([\s\S]*?)<\/trk\s*>/gi, m;
    max = max || 200;
    while ((m = re.exec(s)) && out.length < max) {
      var body = m[1], nm = /<name\b[^>]*>([\s\S]*?)<\/name\s*>/i.exec(body.replace(/<trkseg[\s\S]*$/i, ''));
      var raw = [], pre = /<trkpt\b([^>]*?)(\/>|>([\s\S]*?)<\/trkpt\s*>)/gi, q;
      while ((q = pre.exec(body)) && raw.length < MAX_TRACK_PTS) {
        var la = /\blat\s*=\s*["']([^"']*)["']/i.exec(q[1]), lo = /\blon\s*=\s*["']([^"']*)["']/i.exec(q[1]);
        var p = la && lo ? pair(Number(la[1]), Number(lo[1])) : null;
        if (!p) continue;
        var inner = q[3] || '';
        var ele = /<ele\b[^>]*>([^<]*)<\/ele/i.exec(inner), tm = /<time\b[^>]*>([^<]*)<\/time/i.exec(inner);
        var ms = tm ? Date.parse(tm[1].trim()) : NaN;
        raw.push({ lat: p.lat, lon: p.lon, alt: ele ? num(ele[1], -500, 9000) : null, ms: isNaN(ms) ? null : ms });
      }
      if (raw.length < 2) continue;
      // Bez časov: body idú po sekunde (poradie ostane, trvanie sa nezobrazí zmysluplne)
      var t0 = raw[0].ms, timed = raw.every(function (r) { return r.ms !== null; });
      var start = timed ? t0 : Date.now();
      var pts = [], lastT = 0;
      raw.forEach(function (r, i) {
        var tt = timed ? Math.max(lastT, Math.round((r.ms - t0) / 1000)) : i;
        lastT = tt;
        pts.push([r.lat, r.lon, tt, 0, r.alt === null ? null : Math.round(r.alt)]);
      });
      out.push({ name: nm ? str(xmlText(nm[1]), 80) : '', start: start, pts: pts });
    }
    return out;
  }

  // ---------- CSV ----------
  function toCSV(header, rows) {
    function cell(v) {
      var s = v == null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // bez vzorcov v tabuľkovom procesore
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return [header].concat(rows).map(function (r) { return r.map(cell).join(','); }).join('\n');
  }

  // ---------- Záloha ----------
  function exportJSON(state, photos, tracks) {
    return JSON.stringify({ format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), state: normalizeState(state), tracks: cleanTracks(tracks), photos: photos || {} });
  }
  var B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
  // Druh obrázka podľa prvých bajtov base64 (JPEG, PNG, WebP); iné súbory sa neprijmú.
  function b64Mime(b) {
    if (b.indexOf('/9j/') === 0) return 'image/jpeg';
    if (b.indexOf('iVBORw0KGgo') === 0) return 'image/png';
    if (b.indexOf('UklGR') === 0 && b.slice(10, 16) === 'V0VCUF') return 'image/webp';
    return '';
  }
  // Prečíta a skontroluje zálohu. Vráti { state, photos: { id: { b64, mime } } } alebo vyhodí chybu 'bad-backup'.
  function importJSON(text) {
    var raw;
    try { raw = JSON.parse(text); } catch (e) { throw new Error('bad-backup'); }
    if (!raw || typeof raw !== 'object' || raw.format !== FORMAT || typeof raw.state !== 'object') throw new Error('bad-backup');
    if (Number(raw.version) > VERSION) throw new Error('new-backup');
    var state = normalizeState(raw.state);
    var photos = {}, want = photoIds(state), src = raw.photos && typeof raw.photos === 'object' ? raw.photos : {};
    want.forEach(function (id) {
      var b = own(src, id) ? src[id] : null;
      if (typeof b !== 'string' || b.length > MAX_PHOTO_B64 || b.length % 4 !== 0 || !B64_RE.test(b)) return;
      var mime = b64Mime(b);
      if (mime) photos[id] = { b64: b, mime: mime };
    });
    // Odkazy na fotky, ktoré v zálohe chýbajú, sa odstránia.
    state.finds.forEach(function (f) { f.photos = f.photos.filter(function (p) { return own(photos, p); }); });
    return { state: state, photos: photos, tracks: cleanTracks(raw.tracks) };
  }
  function isBackup(text) {
    return /^\s*\{/.test(text) && text.indexOf('"' + FORMAT + '"') >= 0;
  }

  // Zlúčenie: kategórie a nálezy podľa id, novšia úprava vyhráva.
  function mergeState(a, b) {
    var out = normalizeState(a), add = normalizeState(b);
    add.cats.forEach(function (c) {
      if (!out.cats.some(function (x) { return x.id === c.id; })) out.cats.push(c);
    });
    var idx = {};
    out.finds.forEach(function (f, i) { idx[f.id] = i; });
    add.finds.forEach(function (f) {
      if (own(idx, f.id)) { if ((f.updated || 0) > (out.finds[idx[f.id]].updated || 0)) out.finds[idx[f.id]] = f; }
      else { idx[f.id] = out.finds.length; out.finds.push(f); }
    });
    return normalizeState(out);
  }

  // Názov súboru bez diakritiky (zálohy, GPX)
  function slug(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  }

  var api = {
    FORMAT: FORMAT, VERSION: VERSION, MAX_PHOTOS: MAX_PHOTOS, ICONS: ICONS, CAT_COLORS: CAT_COLORS, DEFAULT_CATS: DEFAULT_CATS, ID_RE: ID_RE,
    newId: newId, isoDate: isoDate, hhmm: hhmm, parseISO: parseISO, str: str,
    emptyState: emptyState, normalizeState: normalizeState, cleanFind: cleanFind, cleanCat: cleanCat, photoIds: photoIds,
    parseCoords: parseCoords, fmtCoords: fmtCoords, distance: distance, bearing: bearing, compassIndex: compassIndex,
    project: project, unproject: unproject, niceStep: niceStep, bounds: bounds, geoUri: geoUri, osmUrl: osmUrl,
    filterFinds: filterFinds, fold: fold, exifGps: exifGps, toGPX: toGPX, parseGPX: parseGPX, toCSV: toCSV,
    trackAccept: trackAccept, cleanTrack: cleanTrack, cleanTracks: cleanTracks, trackStats: trackStats, trackBounds: trackBounds, mergeTracks: mergeTracks, parseGPXTracks: parseGPXTracks,
    exportJSON: exportJSON, importJSON: importJSON, isBackup: isBackup, mergeState: mergeState, b64Mime: b64Mime, slug: slug
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UT = api;
})(typeof self !== 'undefined' ? self : this);
