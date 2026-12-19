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
  var B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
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
      gone: f.gone === true,
      tags: cleanTags(f.tags),
      visits: cleanVisits(f.visits),
      created: num(f.created, 0, 4102444800000) || 0,
      updated: num(f.updated, 0, 4102444800000) || 0
    };
    if (out.acc !== null) out.acc = Math.round(out.acc);
    if (out.alt !== null) out.alt = Math.round(out.alt);
    return out;
  }

  // Vlastné štítky nálezu: krátke texty bez čiarok, bez duplicít (porovnanie bez diakritiky a veľkosti písmen).
  var MAX_TAGS = 8, TAG_LEN = 24;
  function cleanTags(list) {
    if (typeof list === 'string') list = list.split(/[,;\n]/);
    if (!Array.isArray(list)) return [];
    var out = [], seen = Object.create(null);
    for (var i = 0; i < list.length && out.length < MAX_TAGS; i++) {
      if (typeof list[i] !== 'string') continue;
      var s = str(list[i].replace(/[,;#]/g, ' ').replace(/\s+/g, ' '), TAG_LEN), k = fold(s);
      if (!s || k in seen) continue;
      seen[k] = 1; out.push(s);
    }
    return out;
  }
  // Všetky štítky v nálezoch s počtom, najčastejšie prvé: [{ tag, n }].
  function allTags(finds) {
    var m = Object.create(null), out = [];
    (finds || []).forEach(function (f) {
      (f.tags || []).forEach(function (g) {
        var k = fold(g);
        if (!(k in m)) { m[k] = { tag: g, n: 0 }; out.push(m[k]); }
        m[k].n++;
      });
    });
    out.sort(function (a, b) { return b.n - a.n || fold(a.tag).localeCompare(fold(b.tag)); });
    return out;
  }
  function hasTag(f, tag) { var k = fold(tag); return (f.tags || []).some(function (g) { return fold(g) === k; }); }

  // Návštevy náleziska: [{ id, date, qty, note }] zoradené od najnovšej (najviac MAX_VISITS).
  var MAX_VISITS = 300;
  function cleanVisits(list) {
    if (!Array.isArray(list)) return [];
    var out = [], seen = Object.create(null);
    for (var i = 0; i < list.length && out.length < MAX_VISITS; i++) {
      var v = list[i];
      if (!v || typeof v !== 'object' || !ID_RE.test(v.id) || v.id in seen || !parseISO(v.date)) continue;
      seen[v.id] = 1;
      out.push({ id: v.id, date: v.date, qty: str(v.qty, 40), note: str(v.note, 500) });
    }
    out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    return out;
  }
  // Všetky dátumy nálezu (pôvodný a návštevy) – pre sezónny prehľad.
  function findDates(f) {
    var d = f.date ? [f.date] : [];
    (f.visits || []).forEach(function (v) { d.push(v.date); });
    return d;
  }
  // Nálezy, ktoré mali v danom mesiaci (1–12) nález alebo návštevu v inom roku ako rok `year`.
  function seasonFinds(finds, month, year) {
    var mm = (month < 10 ? '0' : '') + month;
    return finds.filter(function (f) {
      return findDates(f).some(function (d) { return d.slice(5, 7) === mm && Number(d.slice(0, 4)) !== year; });
    });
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

  // Miesto zo zdieľaného textu (z inej appky alebo vložené): { lat, lon, name } alebo { short: true } pri skrátenom
  // odkaze bez súradníc (Google maps.app.goo.gl, Mapy.cz /s/…), inak null. Rozpozná okrem parseCoords aj odkazy
  // OpenStreetMap (mlat/mlon, #map=z/lat/lon), Google (/search/lat,+lon, ?q=, ?ll=, ?query=, ?destination=, @lat,lon),
  // OsmAnd (?pin=), Mapy.cz (?x=lon&y=lat), geo: (aj geo:0,0?q=lat,lon(Názov)) a súradnice na niektorom riadku textu.
  var SHORT_LINK_RE = /(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs|maps\.google\.[a-z.]+\/\?cid=|google\.[a-z.]+\/maps\?cid=|mapy\.(cz|com)\/s\/)/i;
  function sharedPlace(text) {
    var s = String(text == null ? '' : text).slice(0, 4000);
    if (!s.trim()) return null;
    var dec = s;
    try { dec = decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { /* ponechá pôvodný text */ }
    var N = '(-?\\d{1,2}(?:\\.\\d+)?)', E = '(-?\\d{1,3}(?:\\.\\d+)?)', SEP = '\\s*,\\s*\\+?';
    var res = [
      [new RegExp('[?&]mlat=' + N + '&mlon=' + E), 1, 2],
      [new RegExp('#map=\\d{1,2}(?:\\.\\d+)?/' + N + '/' + E), 1, 2],
      [new RegExp('[?&](?:q|ll|sll|query|pin|daddr|destination|center|point)=' + N + SEP + E, 'i'), 1, 2],
      [new RegExp('/(?:search|place|dir)/' + N + SEP + E, 'i'), 1, 2],
      [new RegExp('@' + N + ',' + E), 1, 2],
      [new RegExp('[?&]y=' + N + '&x=' + E), 1, 2],
      [new RegExp('[?&]x=' + E + '&y=' + N), 2, 1],
      [new RegExp('geo:' + N + ',' + E, 'i'), 1, 2]
    ];
    var p = null, i, m;
    for (i = 0; i < res.length && !p; i++) {
      m = res[i][0].exec(dec);
      if (m) p = pair(Number(m[res[i][1]]), Number(m[res[i][2]]));
      if (p && p.lat === 0 && p.lon === 0) p = null;    // geo:0,0 bez q= nie je miesto
    }
    var lines = dec.split(/[\r\n]+/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (!p) p = parseCoords(dec.trim());
    for (i = 0; i < lines.length && !p; i++) if (!/https?:\/\//i.test(lines[i])) p = parseCoords(lines[i]);
    if (p && p.lat === 0 && p.lon === 0) p = null;
    if (!p) return SHORT_LINK_RE.test(s) ? { short: true } : null;
    // názov: z geo:…(Názov), inak prvý riadok, ktorý nie je odkaz ani súradnice
    var name = '';
    m = /geo:[^\s]*\(([^)]{1,80})\)/i.exec(dec);
    if (m) name = m[1];
    else {
      for (i = 0; i < lines.length && !name; i++) {
        if (!/https?:\/\/|geo:/i.test(lines[i]) && !parseCoords(lines[i]) && /[^\d\s.,°'"NSEWnsew+-]/.test(lines[i])) name = lines[i];
      }
    }
    return { lat: p.lat, lon: p.lon, name: str(name, 60) };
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
  // ---------- Navigácia po trase ----------
  // Body trasy [lat, lon, …] ako lomená čiara; cum = vzdialenosť každého bodu od začiatku v metroch.
  function routeCum(pts) {
    var cum = [0];
    for (var i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distance({ lat: pts[i - 1][0], lon: pts[i - 1][1] }, { lat: pts[i][0], lon: pts[i][1] }));
    return cum;
  }
  // Najbližšie miesto na trase k polohe: { along (m od začiatku), d (m od trasy), lat, lon, i (úsek) }.
  // lo/hi (m) obmedzia hľadanie na časť trasy, aby pri trase, ktorá sa kríži, poloha neskákala.
  function routeNearest(pts, cum, pos, lo, hi) {
    if (!pts || !pts.length || !pos) return null;
    if (pts.length === 1) return { i: 0, d: distance(pos, { lat: pts[0][0], lon: pts[0][1] }), along: 0, lat: pts[0][0], lon: pts[0][1] };
    var kx = Math.cos(rad(pos.lat)) * 111320, ky = 110574, best = null;
    for (var i = 0; i < pts.length - 1; i++) {
      if (lo != null && cum[i + 1] < lo) continue;
      if (hi != null && cum[i] > hi) break;
      var ax = (pts[i][1] - pos.lon) * kx, ay = (pts[i][0] - pos.lat) * ky;
      var dx = (pts[i + 1][1] - pos.lon) * kx - ax, dy = (pts[i + 1][0] - pos.lat) * ky - ay;
      var L = dx * dx + dy * dy, f = L > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
      var px = ax + f * dx, py = ay + f * dy, d = Math.sqrt(px * px + py * py);
      if (!best || d < best.d) best = { i: i, f: f, d: d };
    }
    if (!best) return null;
    var a = pts[best.i], b = pts[best.i + 1];
    return { i: best.i, d: best.d, along: cum[best.i] + best.f * (cum[best.i + 1] - cum[best.i]), lat: a[0] + best.f * (b[0] - a[0]), lon: a[1] + best.f * (b[1] - a[1]) };
  }
  // Miesto na trase vo vzdialenosti along (m od začiatku), orezané na trasu.
  function routeAt(pts, cum, along) {
    var n = pts.length, last = cum[n - 1];
    if (n === 1 || along <= 0) return { lat: pts[0][0], lon: pts[0][1] };
    if (along >= last) return { lat: pts[n - 1][0], lon: pts[n - 1][1] };
    var lo = 0, hi = n - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (cum[mid] <= along) lo = mid; else hi = mid; }
    var seg = cum[hi] - cum[lo], f = seg > 0 ? (along - cum[lo]) / seg : 0;
    return { lat: pts[lo][0] + f * (pts[hi][0] - pts[lo][0]), lon: pts[lo][1] + f * (pts[hi][1] - pts[lo][1]) };
  }
  // Časť trasy od from do to (m) v poradí chôdze (aj späť): zoznam { lat, lon }.
  function routePart(pts, cum, from, to) {
    var out = [routeAt(pts, cum, from)], i;
    if (to >= from) { for (i = 0; i < pts.length; i++) if (cum[i] > from && cum[i] < to) out.push({ lat: pts[i][0], lon: pts[i][1] }); }
    else { for (i = pts.length - 1; i >= 0; i--) if (cum[i] < from && cum[i] > to) out.push({ lat: pts[i][0], lon: pts[i][1] }); }
    out.push(routeAt(pts, cum, to));
    return out;
  }
  // Uložená trasa, po ktorej sa dá dôjsť od polohy k cieľu: vedie blízko oboch (≤ near m)
  // a cesta po nej nie je oveľa dlhšia ako vzdušnou čiarou. Vráti najkratšiu { id, from, to, len } alebo null.
  function routeFor(tracks, pos, target, near) {
    near = near || 60;
    var straight = distance(pos, target), best = null;
    if (!(straight >= 40)) return null;
    (tracks || []).forEach(function (tr) {
      if (!tr || !Array.isArray(tr.pts) || tr.pts.length < 2) return;
      var cum = routeCum(tr.pts), a = routeNearest(tr.pts, cum, pos), b = routeNearest(tr.pts, cum, target);
      if (!a || !b || a.d > near || b.d > near) return;
      var len = Math.abs(b.along - a.along);
      if (len < 30) return;
      var total = a.d + len + b.d;
      if (total > Math.max(3 * straight, straight + 1000)) return;
      if (!best || total < best.total) best = { id: tr.id, from: a.along, to: b.along, len: len, total: total };
    });
    return best;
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
      // hodnotenie: aspoň minRate hviezdičiek; vyčerpané miesto („už nič“) sa vtedy neukáže
      if (opts.minRate && (f.rating < opts.minRate || f.gone)) return false;
      if (opts.noGone && f.gone) return false;
      if (opts.tag && !hasTag(f, opts.tag)) return false;
      // rok / mesiac: stačí nález alebo ktorákoľvek návšteva v tom období
      if (opts.year || opts.month) {
        var yy = opts.year ? String(opts.year) : '', mm = opts.month ? (opts.month < 10 ? '0' : '') + opts.month : '';
        if (!findDates(f).some(function (d) { return (!yy || d.slice(0, 4) === yy) && (!mm || d.slice(5, 7) === mm); })) return false;
      }
      if (q) {
        var hay = fold([f.title, f.note, f.qty, (f.tags || []).join(' '), catName ? catName(f.cat) : ''].concat((f.visits || []).map(function (v) { return v.qty + ' ' + v.note; })).join(' '));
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
  // Posledná aktivita: novšia z dátumu nálezu a poslednej návštevy.
  function lastDate(f) {
    var d = (f.date || '') + (f.time || '');
    if (f.visits && f.visits.length && f.visits[0].date > (f.date || '')) d = f.visits[0].date + '99:99';
    return d;
  }
  function cmpDate(a, b) {
    var x = lastDate(a), y = lastDate(b);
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
  // Farby trás na mape (prvá je predvolená červená); iná hodnota sa neprijme.
  var TRACK_COLORS = ['#e5262b', '#f08a24', '#d4a800', '#2f9e44', '#1c7ed6', '#7048e8', '#d6336c', '#495057'];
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
      pts: pts, updated: num(tr.updated, 0, 4102444800000) || 0, hidden: tr.hidden === true, plan: tr.plan === true,
      color: typeof tr.color === 'string' && TRACK_COLORS.indexOf(tr.color.toLowerCase()) >= 0 ? tr.color.toLowerCase() : ''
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
  // Časť trasy od bodu i po bod j (vrátane): čas sa prepočíta od nového začiatku. Vráti novú trasu (rovnaké id).
  function trackSlice(tr, i, j) {
    var n = tr.pts.length;
    i = Math.max(0, Math.min(n - 1, Math.round(i))); j = Math.max(i, Math.min(n - 1, Math.round(j)));
    var t0 = n ? tr.pts[i][2] : 0;
    var pts = tr.pts.slice(i, j + 1).map(function (p) { return [p[0], p[1], p[2] - t0, p[3], p[4]]; });
    var start = tr.start + t0 * 1000;
    return { id: tr.id, name: tr.name, start: start, end: start + (pts.length ? pts[pts.length - 1][2] * 1000 : 0), pts: pts, updated: tr.updated, hidden: tr.hidden === true };
  }
  // Rozdelí trasu v bode k na dve (bod k je koncom prvej aj začiatkom druhej). null, ak by časť mala menej ako 2 body.
  function trackSplit(tr, k, id2) {
    var n = tr.pts.length;
    k = Math.round(k);
    if (k < 1 || k > n - 2 || !ID_RE.test(id2)) return null;
    var a = trackSlice(tr, 0, k), b = trackSlice(tr, k, n - 1);
    b.id = id2;
    return [a, b];
  }
  // Profil trasy na graf: [{ d: vzdialenosť od začiatku (m), alt: výška alebo null, v: rýchlosť km/h (vyhladená) }],
  // najviac maxN bodov (rovnomerne podľa vzdialenosti).
  function trackProfile(tr, maxN) {
    var pts = tr.pts, out = [], d = 0;
    maxN = maxN || 300;
    if (!pts.length) return out;
    var cum = [0];
    for (var i = 1; i < pts.length; i++) {
      d += distance({ lat: pts[i - 1][0], lon: pts[i - 1][1] }, { lat: pts[i][0], lon: pts[i][1] });
      cum.push(d);
    }
    // rýchlosť z okna ±60 s (GPS rýchlosť medzi susednými bodmi príliš skáče)
    var lo = 0, hi = 0, total = d;
    var step = total / Math.max(1, maxN - 1), next = 0;
    for (var k = 0; k < pts.length; k++) {
      if (cum[k] < next && k < pts.length - 1) continue;
      next = cum[k] + step;
      while (lo < k && pts[k][2] - pts[lo][2] > 60) lo++;
      while (hi < pts.length - 1 && pts[hi + 1][2] - pts[k][2] <= 60) hi++;
      if (hi < k) hi = k;
      var dt = pts[hi][2] - pts[lo][2], v = dt > 0 ? (cum[hi] - cum[lo]) / dt * 3.6 : 0;
      // dlhá prestávka v okne: rýchlosť 0
      out.push({ d: cum[k], alt: pts[k][4], v: dt > 0 && dt <= 600 ? round(v, 1) : 0 });
    }
    return out;
  }
  // Upozornenie pri známom nálezisku: vráti nálezy do vzdialenosti r od polohy, ktoré ešte neboli ohlásené
  // (announced: objekt id → true). Nález sa znova ohlási až po vzdialení na 3 × r (stav sa upraví v announced).
  function nearFinds(pos, finds, r, announced) {
    var out = [];
    finds.forEach(function (f) {
      if (f.lat == null || f.lon == null) return;
      var d = distance(pos, f);
      if (d <= r) { if (!announced[f.id]) { announced[f.id] = true; out.push({ f: f, d: d }); } }
      else if (d > 3 * r && announced[f.id]) delete announced[f.id];
    });
    return out.sort(function (a, b) { return a.d - b.d; });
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

  // ---------- Mapový podklad (výrez dát OpenStreetMap z Overpass API) ----------
  // Výrez sa sťahuje len na klik používateľa; uloží sa ako zoznam prvkov s premietnutými súradnicami
  // (Web Mercator 0–1), aby sa dal rýchlo kresliť. Dáta © prispievatelia OpenStreetMap (ODbL).
  var OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  var AREA_SIZES = [2, 5, 10, 20];
  var MAX_AREA_POINTS = 3000000;
  // Poradie kreslenia (spodné vrstvy prvé). Plochy: fa pole, ur zástavba, gr tráva/park, sc kroviny/sad, we mokraď,
  // ro skaly/piesok, fo les, wa voda, bu budova. Čiary: ws potok, wr rieka, tk poľná cesta, pa chodník, r4 účelová,
  // r3 miestna, r2 hlavná, r1 diaľnica, rl železnica. Body: pk vrchol, pl sídlo.
  // Značené turistické trasy (relácie route=hiking/foot): hr červená, hb modrá, hg zelená, hy žltá, ho iná.
  var BASE_ORDER = ['fa', 'ur', 'gr', 'sc', 'we', 'ro', 'fo', 'wa', 'bu', 'ws', 'wr', 'tk', 'pa', 'r4', 'r3', 'r2', 'r1', 'rl', 'ho', 'hy', 'hg', 'hb', 'hr', 'po', 'pk', 'pl'];
  // Body záujmu (po): r = 1 chata, 2 prístrešok, 3 prameň, 4 vyhliadka.
  var POI_KIND = { alpine_hut: 1, wilderness_hut: 1, viewpoint: 4 };
  function poiType(tg) { return own(POI_KIND, tg.tourism) ? POI_KIND[tg.tourism] : tg.amenity === 'shelter' ? 2 : tg.natural === 'spring' ? 3 : 0; }
  var HIKE_KINDS = { hr: 1, hb: 1, hg: 1, hy: 1, ho: 1 };
  // Farba značky z osmc:symbol (prvé slovo, napr. „red:white:red_bar“) alebo z colour.
  function hikeKind(tg) {
    var s = String(tg['osmc:symbol'] || '').split(':')[0].trim().toLowerCase() || String(tg.colour || '').trim().toLowerCase();
    if (s === 'red' || s === '#ff0000') return 'hr';
    if (s === 'blue' || s === '#0000ff') return 'hb';
    if (s === 'green' || s === '#008000' || s === '#00ff00') return 'hg';
    if (s === 'yellow' || s === '#ffff00') return 'hy';
    return 'ho';
  }
  var BASE_AREA = { fa: 1, ur: 1, gr: 1, sc: 1, we: 1, ro: 1, fo: 1, wa: 1, bu: 1 };
  var PLACE_RANK = { city: 1, town: 2, village: 3, suburb: 3, hamlet: 4, neighbourhood: 5, quarter: 4, locality: 5, isolated_dwelling: 5 };

  // Štvorec so stranou km so stredom v bode.
  function bboxAround(lat, lon, km) {
    var dLat = km / 2 / 111.32, dLon = dLat / Math.max(0.05, Math.cos(lat * Math.PI / 180));
    return { s: round(Math.max(-85, lat - dLat), 6), w: round(Math.max(-180, lon - dLon), 6), n: round(Math.min(85, lat + dLat), 6), e: round(Math.min(180, lon + dLon), 6) };
  }
  // Dopyt Overpass QL. Pri veľkom výreze (nad 10 km) bez budov a drobných ciest.
  function overpassQuery(b, km) {
    var big = km > 10;
    var hw = big ? 'way[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|track|path|bridleway|cycleway)(_link)?$"];'
      : 'way[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|service|pedestrian|track|path|footway|bridleway|cycleway|steps)(_link)?$"];';
    var area = function (sel) { return 'way' + sel + ';relation' + sel + '[type=multipolygon];'; };
    return '[out:json][timeout:180][maxsize:536870912][bbox:' + [b.s, b.w, b.n, b.e].join(',') + '];(' + hw +
      'way[railway~"^(rail|light_rail|narrow_gauge|tram|subway)$"];' +
      'way[waterway~"^(river|stream|canal|ditch|drain)$"];' +
      area('[natural~"^(water|wood|scrub|heath|grassland|wetland|bare_rock|scree|shingle|sand|beach|glacier)$"]') +
      area('[landuse~"^(forest|meadow|grass|farmland|farmyard|orchard|vineyard|residential|industrial|commercial|retail|cemetery|allotments|quarry|village_green|recreation_ground|reservoir|basin)$"]') +
      area('[leisure~"^(park|pitch|garden)$"]') +
      'way[waterway=riverbank];' +
      (big ? '' : 'way[building][building!=no];') +
      'node[place~"^(city|town|village|suburb|hamlet|neighbourhood|quarter|locality|isolated_dwelling)$"];' +
      'node[natural=peak];' +
      'node[tourism~"^(alpine_hut|wilderness_hut|viewpoint)$"];node[amenity=shelter];node[natural=spring];' +
      ');out tags geom qt;' +
      // turistické trasy: geometria len vnútri výrezu (diaľkové trasy by inak mali stovky km)
      'relation[route~"^(hiking|foot)$"];out tags geom(' + [b.s, b.w, b.n, b.e].join(',') + ') qt;';
  }
  // Druh prvku podľa značiek OSM (null = nekreslí sa).
  function baseKind(tg, type) {
    var v;
    if (type === 'node') {
      if (tg.place && own(PLACE_RANK, tg.place)) return 'pl';
      if (tg.natural === 'peak') return 'pk';
      if (own(POI_KIND, tg.tourism)) return 'po';
      if (tg.amenity === 'shelter' || tg.natural === 'spring') return 'po';
      return null;
    }
    if (type === 'relation' && (tg.route === 'hiking' || tg.route === 'foot')) return hikeKind(tg);
    if ((v = tg.highway)) {
      v = String(v).replace(/_link$/, '');
      if (v === 'motorway' || v === 'trunk') return 'r1';
      if (v === 'primary' || v === 'secondary') return 'r2';
      if (v === 'tertiary' || v === 'unclassified' || v === 'residential' || v === 'living_street' || v === 'road') return 'r3';
      if (v === 'service' || v === 'pedestrian') return 'r4';
      if (v === 'track') return 'tk';
      if (v === 'path' || v === 'footway' || v === 'bridleway' || v === 'cycleway' || v === 'steps') return 'pa';
      return null;
    }
    if (tg.railway) return /^(rail|light_rail|narrow_gauge|tram|subway)$/.test(tg.railway) ? 'rl' : null;
    if (tg.building && tg.building !== 'no') return 'bu';
    if ((v = tg.waterway)) return v === 'river' || v === 'canal' ? 'wr' : v === 'riverbank' ? 'wa' : /^(stream|ditch|drain)$/.test(v) ? 'ws' : null;
    v = tg.natural || '';
    if (v === 'water' || tg.landuse === 'reservoir' || tg.landuse === 'basin') return 'wa';
    if (v === 'wood' || tg.landuse === 'forest') return 'fo';
    if (v === 'wetland') return 'we';
    if (/^(bare_rock|scree|shingle|sand|beach|glacier)$/.test(v) || tg.landuse === 'quarry') return 'ro';
    if (v === 'scrub' || v === 'heath' || /^(orchard|vineyard|allotments)$/.test(tg.landuse)) return 'sc';
    if (v === 'grassland' || /^(meadow|grass|village_green|recreation_ground)$/.test(tg.landuse) || /^(park|garden|pitch)$/.test(tg.leisure)) return 'gr';
    if (tg.landuse === 'farmland' || tg.landuse === 'farmyard') return 'fa';
    if (/^(residential|industrial|commercial|retail|cemetery)$/.test(tg.landuse)) return 'ur';
    return null;
  }
  // Súradnice [{lat, lon}] → premietnuté [x0, y0, x1, y1, …]; null pri neplatných.
  function projGeom(g, out) {
    if (!Array.isArray(g) || g.length < 1) return null;
    var a = out || [];
    for (var i = 0; i < g.length; i++) {
      var q = g[i];
      if (!q || typeof q !== 'object' || typeof q.lat !== 'number' || typeof q.lon !== 'number' || !(Math.abs(q.lat) <= 85.06) || !(Math.abs(q.lon) <= 180)) return null;
      var p = project(q.lat, q.lon);
      a.push(p.x, p.y);
    }
    return a;
  }
  function closed(a) { return a.length >= 8 && a[0] === a[a.length - 2] && a[1] === a[a.length - 1]; }
  // Spojí úseky multipolygónu do uzavretých prstencov (podľa zhodných koncových bodov).
  function stitch(parts) {
    var rings = [], open = [];
    parts.forEach(function (p) { if (closed(p)) rings.push(p); else if (p.length >= 4) open.push(p.slice()); });
    var guard = 0;
    while (open.length && guard++ < 10000) {
      var cur = open.shift(), grown = true;
      while (!closed(cur) && grown) {
        grown = false;
        var ex = cur[cur.length - 2], ey = cur[cur.length - 1];
        for (var i = 0; i < open.length; i++) {
          var o = open[i], n = o.length;
          if (o[0] === ex && o[1] === ey) { cur = cur.concat(o.slice(2)); }
          else if (o[n - 2] === ex && o[n - 1] === ey) {
            var r = [];
            for (var j = n - 4; j >= 0; j -= 2) r.push(o[j], o[j + 1]);
            cur = cur.concat(r);
          } else continue;
          open.splice(i, 1); grown = true; break;
        }
      }
      if (closed(cur)) rings.push(cur);
    }
    return rings;
  }
  function featBounds(parts) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    parts.forEach(function (a) { for (var i = 0; i < a.length; i += 2) { if (a[i] < b[0]) b[0] = a[i]; if (a[i] > b[2]) b[2] = a[i]; if (a[i + 1] < b[1]) b[1] = a[i + 1]; if (a[i + 1] > b[3]) b[3] = a[i + 1]; } });
    return b;
  }
  // Spracuje odpoveď Overpass (JSON objekt) na prvky podkladu zoradené podľa poradia kreslenia.
  // Prvok: { k: druh, n: názov, r: poradie sídla / výška vrcholu, p: [Float64Array…] časti, b: [minX, minY, maxX, maxY] }.
  // Vyhodí 'bad-map', ak odpoveď nemá očakávaný tvar.
  function parseOverpass(json) {
    if (!json || typeof json !== 'object' || !Array.isArray(json.elements)) throw new Error('bad-map');
    var feats = [], pts = 0;
    for (var i = 0; i < json.elements.length && pts < MAX_AREA_POINTS; i++) {
      var e = json.elements[i];
      if (!e || typeof e !== 'object' || !e.tags || typeof e.tags !== 'object') continue;
      var k = baseKind(e.tags, e.type);
      if (!k) continue;
      var parts = [];
      if (e.type === 'node') {
        var pn = projGeom([{ lat: e.lat, lon: e.lon }]);
        if (pn) parts.push(pn);
      } else if (e.type === 'way') {
        var pw = projGeom(e.geometry);
        if (pw && pw.length >= 4 && (!BASE_AREA[k] || closed(pw))) parts.push(pw);
      } else if (e.type === 'relation' && BASE_AREA[k] && Array.isArray(e.members)) {
        var segs = [];
        e.members.slice(0, 5000).forEach(function (m) {
          if (!m || m.type !== 'way' || (m.role !== 'outer' && m.role !== 'inner' && m.role !== '')) return;
          var pm = projGeom(m.geometry);
          if (pm && pm.length >= 4) segs.push(pm);
        });
        parts = stitch(segs);
      } else if (e.type === 'relation' && HIKE_KINDS[k] && Array.isArray(e.members)) {
        // úseky trasy sa kreslia samostatne (nemusia na seba nadväzovať)
        e.members.slice(0, 5000).forEach(function (m) {
          if (!m || m.type !== 'way' || !Array.isArray(m.geometry)) return;
          // body mimo výrezu prídu ako null: úsek sa v nich rozdelí
          var run = [];
          m.geometry.concat([null]).forEach(function (q) {
            var pq = q ? projGeom([q]) : null;
            if (pq) { run.push(pq[0], pq[1]); return; }
            if (run.length >= 4) parts.push(run);
            run = [];
          });
        });
      }
      if (!parts.length) continue;
      var f = { k: k, n: '', r: 0, p: parts.map(function (a) { pts += a.length / 2; return new Float64Array(a); }), b: null };
      f.b = featBounds(f.p);
      if (k === 'pl' || k === 'pk' || k === 'po') {
        f.n = str(e.tags.name, 60);
        if (!f.n && k === 'pl') continue;
        f.r = k === 'pl' ? PLACE_RANK[e.tags.place] : k === 'po' ? poiType(e.tags) : (num(parseFloat(String(e.tags.ele || '').replace(',', '.')), -500, 9000) || 0);
      }
      feats.push(f);
    }
    var ord = {};
    BASE_ORDER.forEach(function (x, i) { ord[x] = i; });
    feats.sort(function (a, c) { return ord[a.k] - ord[c.k] || (a.k === 'pl' ? c.r - a.r : 0); });
    return { feats: feats, pts: pts };
  }
  // Kontrola uloženého výrezu (z IndexedDB): očakávaný tvar, inak null.
  function cleanArea(a) {
    if (!a || typeof a !== 'object' || !ID_RE.test(a.id) || !Array.isArray(a.feats)) return null;
    var s = num(a.s, -90, 90), w = num(a.w, -180, 180), n = num(a.n, -90, 90), e = num(a.e, -180, 180);
    if (s === null || w === null || n === null || e === null || s >= n || w >= e) return null;
    var feats = a.feats.filter(function (f) {
      return f && typeof f === 'object' && BASE_ORDER.indexOf(f.k) >= 0 && Array.isArray(f.p) && f.p.length &&
        f.p.every(function (q) { return q instanceof Float64Array && q.length >= 2 && q.length % 2 === 0; }) && Array.isArray(f.b) && f.b.length === 4;
    }).map(function (f) { return { k: f.k, n: str(f.n, 60), r: Number(f.r) || 0, p: f.p, b: f.b }; });
    var out = { id: a.id, s: s, w: w, n: n, e: e, km: num(a.km, 0, 100) || 0, created: num(a.created, 0, 4102444800000) || 0, pts: num(a.pts, 0, 1e8) || 0, bytes: num(a.bytes, 0, 1e10) || 0, feats: feats };
    var dem = a.dem && cleanDem(a.dem);
    if (dem) out.dem = dem;
    var orto = a.orto && cleanOrto(a.orto);
    if (orto) out.orto = orto;
    // štvorec siete a skupina (jedno sťahovanie); hranice štvorca sa berú zo siete, nie z uložených čísel
    var c = a.cell, n13 = Math.pow(2, CELL_Z);
    if (c && typeof c === 'object' && Number.isInteger(c.x) && Number.isInteger(c.y) && c.x >= 0 && c.y >= 0 && c.x < n13 && c.y < n13) {
      out.cell = { x: c.x, y: c.y };
      var cb = cellBox(c.x, c.y);
      out.s = cb.s; out.w = cb.w; out.n = cb.n; out.e = cb.e;
    }
    if (typeof a.grp === 'string' && ID_RE.test(a.grp)) out.grp = a.grp;
    return out;
  }
  // ---------- Sieť štvorcov mapy okolia ----------
  // Mapa sa sťahuje po štvorcoch pevnej siete (dlaždice Web Mercator so zoomom 13, na Slovensku asi 3,3 × 3,3 km),
  // takže sa výrezy nikdy neprekrývajú a už stiahnuté štvorce sa nesťahujú znova.
  var CELL_Z = 13, CELL_N = { 2: 1, 5: 2, 10: 3, 20: 6 };
  function cellBox(x, y) {
    var n = Math.pow(2, CELL_Z), a = unproject(x / n, y / n), b = unproject((x + 1) / n, (y + 1) / n);
    return { s: b.lat, w: a.lon, n: a.lat, e: b.lon };
  }
  // Blok n × n štvorcov, ktorého stred je najbližšie k miestu (n podľa veľkosti výrezu).
  function cellBlock(lat, lon, km) {
    var k = CELL_N[km] || 2, n = Math.pow(2, CELL_Z), p = project(lat, lon);
    var x0 = Math.max(0, Math.min(n - k, Math.round(p.x * n - k / 2))), y0 = Math.max(0, Math.min(n - k, Math.round(p.y * n - k / 2)));
    var cells = [];
    for (var y = y0; y < y0 + k; y++) for (var x = x0; x < x0 + k; x++) cells.push({ x: x, y: y });
    return cells;
  }
  // Ohraničenie skupiny štvorcov.
  function cellsBox(cells) {
    var b = null;
    cells.forEach(function (c) {
      var q = cellBox(c.x, c.y);
      b = !b ? q : { s: Math.min(b.s, q.s), w: Math.min(b.w, q.w), n: Math.max(b.n, q.n), e: Math.max(b.e, q.e) };
    });
    return b;
  }
  // Chýbajúce štvorce zlúčené do obdĺžnikov (riadky po sebe idúcich štvorcov, rovnaké riadky pod sebou spojené).
  function cellRects(cells) {
    var rows = {}, runs = [], rects = [];
    cells.forEach(function (c) { (rows[c.y] = rows[c.y] || []).push(c.x); });
    Object.keys(rows).map(Number).sort(function (a, b) { return a - b; }).forEach(function (y) {
      var xs = rows[y].sort(function (a, b) { return a - b; }), st = xs[0];
      for (var i = 1; i <= xs.length; i++) {
        if (i === xs.length || xs[i] !== xs[i - 1] + 1) { runs.push({ x0: st, x1: xs[i - 1], y: y }); st = xs[i]; }
      }
    });
    runs.forEach(function (r) {
      var hit = rects.filter(function (q) { return q.x0 === r.x0 && q.x1 === r.x1 && q.y1 === r.y - 1; })[0];
      if (hit) hit.y1 = r.y; else rects.push({ x0: r.x0, x1: r.x1, y0: r.y, y1: r.y });
    });
    return rects;
  }
  // Má uložený výrez a štvorec (x, y) v potrebnej podrobnosti? (menší výrez = podrobnejší; terén a letecká mapa, ak treba)
  function cellDone(a, c, need) {
    var box = cellBox(c.x, c.y);
    if (a.cell ? a.cell.x !== c.x || a.cell.y !== c.y : !bboxInside(box, a)) return false;
    return a.km <= need.km && (!need.dem || !!a.dem) && (!need.orto || !!a.orto || !ortoCovers(box));
  }
  // Výškový model orezaný na výrez b (z väčšieho modelu toho istého sťahovania).
  function demCrop(d, b) {
    var size = 256 * Math.pow(2, d.z), p1 = project(b.n, b.w), p2 = project(b.s, b.e);
    var x0 = Math.max(d.x0, Math.floor(p1.x * size)), y0 = Math.max(d.y0, Math.floor(p1.y * size));
    var x1 = Math.min(d.x0 + d.w, Math.ceil(p2.x * size)), y1 = Math.min(d.y0 + d.h, Math.ceil(p2.y * size));
    var w = x1 - x0, h = y1 - y0;
    if (w < 2 || h < 2) return null;
    var data = new Float32Array(w * h), lo = Infinity, hi = -Infinity;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var v = d.data[(y + y0 - d.y0) * d.w + (x + x0 - d.x0)];
        data[y * w + x] = v; if (v < lo) lo = v; if (v > hi) hi = v;
      }
    }
    return { z: d.z, x0: x0, y0: y0, w: w, h: h, min: Math.round(lo), max: Math.round(hi), data: data };
  }
  // Dlaždice leteckej mapy jedného štvorca (zoom z ≥ 13 ich má presne 2^(z−13) × 2^(z−13)).
  function ortoCellTiles(x, y, z) {
    var f = Math.pow(2, z - CELL_Z), tiles = [];
    for (var ty = y * f; ty < (y + 1) * f; ty++) for (var tx = x * f; tx < (x + 1) * f; tx++) tiles.push({ x: tx, y: ty, url: ORTO_URL + z + '/' + ty + '/' + tx });
    return { z: z, x0: x * f, y0: y * f, w: f, h: f, tiles: tiles };
  }

  // Leží výrez b celý vnútri výrezu a?
  function bboxInside(b, a) { return b.s >= a.s && b.n <= a.n && b.w >= a.w && b.e <= a.e; }

  // ---------- Terén (výškový model k výrezu mapy) ----------
  // Dlaždice Terrarium (Mapzen/Tilezen Terrain Tiles na AWS Open Data; v Európe EU-DEM © Copernicus, inde SRTM a ďalšie).
  // Sťahujú sa len spolu s mapou okolia na klik. Zoom 12 ≈ 25 m na pixel, čo zodpovedá presnosti EU-DEM.
  var DEM_URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/';
  var DEM_Z = 12, DEM_MAX_TILES = 49;
  // Dlaždice, ktoré pokrývajú výrez b, a rozsah pixelov výrezu (globálne pixely pri zoome z).
  function demTiles(b, z) {
    z = z || DEM_Z;
    var size = 256 * Math.pow(2, z), p1 = project(b.n, b.w), p2 = project(b.s, b.e);
    var x0 = Math.floor(p1.x * size), y0 = Math.floor(p1.y * size), x1 = Math.ceil(p2.x * size), y1 = Math.ceil(p2.y * size);
    var tiles = [];
    for (var ty = Math.floor(y0 / 256); ty <= Math.floor((y1 - 1) / 256); ty++)
      for (var tx = Math.floor(x0 / 256); tx <= Math.floor((x1 - 1) / 256); tx++) tiles.push({ x: tx, y: ty, url: DEM_URL + z + '/' + tx + '/' + ty + '.png' });
    return { z: z, x0: x0, y0: y0, w: x1 - x0, h: y1 - y0, tiles: tiles };
  }
  // ---------- Plánovanie trasy: smerovanie po cestách zo stiahnutej mapy ----------
  // Graf z čiar podkladu (cesty, lesné cesty, chodníky); spoločné body ciest sa spoja podľa rovnakých súradníc.
  var ROUTE_KINDS = { r1: 1, r2: 1, r3: 1, r4: 1, tk: 1, pa: 1 };
  var EARTH_C = 40075016.686;
  function mPerUnit(y) { return EARTH_C * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * y)))); }
  function routeGraph(areas) {
    var ids = new Map(), xs = [], ys = [], adj = [], seg = [], K = 268435456;   // 2^28: kľúč s presnosťou ~0,15 m
    function node(x, y) {
      var key = Math.round(x * K) + ',' + Math.round(y * K), id = ids.get(key);
      if (id === undefined) { id = xs.length; ids.set(key, id); xs.push(x); ys.push(y); adj.push([]); }
      return id;
    }
    (areas || []).forEach(function (a) {
      (a.feats || []).forEach(function (f) {
        if (!ROUTE_KINDS[f.k]) return;
        f.p.forEach(function (q) {
          var prev = -1;
          for (var m = 0; m + 1 < q.length; m += 2) {
            var id = node(q[m], q[m + 1]);
            if (prev >= 0 && prev !== id) {
              var dx = xs[id] - xs[prev], dy = ys[id] - ys[prev];
              var w = Math.sqrt(dx * dx + dy * dy) * mPerUnit((ys[id] + ys[prev]) / 2);
              adj[prev].push(id, w); adj[id].push(prev, w); seg.push(prev, id);
            }
            prev = id;
          }
        });
      });
    });
    return { x: xs, y: ys, adj: adj, seg: seg, n: xs.length };
  }
  // Najbližšie miesto na ceste k (lat, lon): úsek i–j, poloha t (0–1) na ňom, bod {x, y} a vzdialenosť d (m); alebo null.
  function routeSnap(g, lat, lon) {
    if (!g || !g.seg || !g.seg.length) return null;
    var p = project(lat, lon), best = null, bd = Infinity, sg = g.seg;
    for (var k = 0; k < sg.length; k += 2) {
      var i = sg[k], j = sg[k + 1], ax = g.x[i], ay = g.y[i], dx = g.x[j] - ax, dy = g.y[j] - ay, l2 = dx * dx + dy * dy;
      var t = l2 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / l2)) : 0;
      var qx = ax + t * dx - p.x, qy = ay + t * dy - p.y, d = qx * qx + qy * qy;
      if (d < bd) { bd = d; best = { i: i, j: j, t: t, x: ax + t * dx, y: ay + t * dy }; }
    }
    best.d = Math.sqrt(bd) * mPerUnit(p.y);
    return best;
  }
  function segLen(g, i, j) { var dx = g.x[j] - g.x[i], dy = g.y[j] - g.y[i]; return Math.sqrt(dx * dx + dy * dy) * mPerUnit((g.y[i] + g.y[j]) / 2); }
  // Najkratšia cesta (A*) medzi dvoma miestami na cestách (výsledky routeSnap): pole bodov [lat, lon] alebo null.
  function routeFind(g, sa, sb, maxVisit) {
    if (!g || !sa || !sb) return null;
    function pt(x, y) { var u = unproject(x, y); return [u.lat, u.lon]; }
    // obe miesta na tom istom úseku: priamo po ňom
    if ((sa.i === sb.i && sa.j === sb.j) || (sa.i === sb.j && sa.j === sb.i)) return [pt(sa.x, sa.y), pt(sb.x, sb.y)];
    var la = segLen(g, sa.i, sa.j), lb = segLen(g, sb.i, sb.j);
    var goal = new Map([[sb.i, sb.t * lb], [sb.j, (1 - sb.t) * lb]]);   // zvyšok od bodu grafu k cieľu
    var k = mPerUnit(sb.y);
    function h(i) { var dx = g.x[i] - sb.x, dy = g.y[i] - sb.y; return Math.sqrt(dx * dx + dy * dy) * k * 0.98; }
    var dist = new Map(), from = new Map(), heap = [], done = new Set(), visits = 0, bestEnd = -1, bestCost = Infinity;
    maxVisit = maxVisit || 400000;
    function push(i, f) {
      heap.push([f, i]);
      var c = heap.length - 1;
      while (c > 0) { var pr = (c - 1) >> 1; if (heap[pr][0] <= heap[c][0]) break; var tmp = heap[pr]; heap[pr] = heap[c]; heap[c] = tmp; c = pr; }
    }
    function pop() {
      var top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        var c = 0;
        for (;;) {
          var l = 2 * c + 1, r = l + 1, m = c;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === c) break;
          var tmp = heap[m]; heap[m] = heap[c]; heap[c] = tmp; c = m;
        }
      }
      return top;
    }
    [[sa.i, sa.t * la], [sa.j, (1 - sa.t) * la]].forEach(function (s0) {
      if (!dist.has(s0[0]) || s0[1] < dist.get(s0[0])) { dist.set(s0[0], s0[1]); push(s0[0], s0[1] + h(s0[0])); }
    });
    while (heap.length) {
      var top = pop(), cur = top[1];
      if (top[0] >= bestCost) break;
      if (done.has(cur)) continue;
      done.add(cur);
      if (++visits > maxVisit) return null;
      var dc = dist.get(cur);
      if (goal.has(cur) && dc + goal.get(cur) < bestCost) { bestCost = dc + goal.get(cur); bestEnd = cur; }
      var e = g.adj[cur];
      for (var j = 0; j < e.length; j += 2) {
        var nb = e[j], nd = dc + e[j + 1];
        if (nd < (dist.has(nb) ? dist.get(nb) : Infinity)) { dist.set(nb, nd); from.set(nb, cur); push(nb, nd + h(nb)); }
      }
    }
    if (bestEnd < 0) return null;
    var path = [], i2 = bestEnd;
    while (i2 !== undefined) { path.push(pt(g.x[i2], g.y[i2])); i2 = from.get(i2); }
    path.reverse();
    return [pt(sa.x, sa.y)].concat(path, [pt(sb.x, sb.y)]);
  }
  // Úsek plánovanej trasy z A do B: po cestách, keď sú obe miesta do snapMax m od cesty a cesta existuje, inak priamo.
  function planLeg(g, A, B, snapMax) {
    var direct = { pts: [[A.lat, A.lon], [B.lat, B.lon]], snapped: false };
    var sa = routeSnap(g, A.lat, A.lon), sb = routeSnap(g, B.lat, B.lon);
    if (!sa || !sb || sa.d > (snapMax || 150) || sb.d > (snapMax || 150)) return direct;
    var path = routeFind(g, sa, sb);
    if (!path) return direct;
    var pts = [[A.lat, A.lon]].concat(path, [[B.lat, B.lon]]);
    // odstrániť opakované body (začiatok či koniec priamo na ceste)
    pts = pts.filter(function (q, i) { return !i || Math.abs(q[0] - pts[i - 1][0]) > 1e-9 || Math.abs(q[1] - pts[i - 1][1]) > 1e-9; });
    return { pts: pts, snapped: true };
  }
  // Odhad času chôdze (s): 4,5 km/h po rovine + 1 h na 600 m stúpania (Naismith).
  function walkTime(dist, up) { return dist / 4500 * 3600 + (up || 0) / 600 * 3600; }

  // ---------- Letecká mapa (ortofotomozaika Slovenska, ÚGKK / GKÚ Bratislava, NLC; CC BY 4.0) ----------
  // Dlaždice 256×256 v Web Mercator (ArcGIS cache …/tile/z/y/x), JPEG/PNG; mimo územia SR server vráti chybu.
  var ORTO_URL = 'https://zbgis.skgeodesy.sk/zbgis/rest/services/Ortofoto/MapServer/tile/';
  // Rozsah služby (fullExtent prepočítaný na stupne); výrez mimo neho sa ani neskúša.
  var ORTO_EXTENT = { s: 47.1, w: 16.7, n: 50.25, e: 22.68 };
  // Zoom podľa veľkosti výrezu: približne 650 dlaždíc pri každej veľkosti (0,6 / 1,2 / 2,4 / 4,8 m na bod).
  var ORTO_Z = { 2: 18, 5: 17, 10: 16, 20: 15 }, ORTO_MAX_TILES = 1100, ORTO_TILE_MAX = 1048576;
  function ortoCovers(b) { return b.n > ORTO_EXTENT.s && b.s < ORTO_EXTENT.n && b.e > ORTO_EXTENT.w && b.w < ORTO_EXTENT.e; }
  function ortoTiles(b, km) {
    var z = ORTO_Z[km] || 17, n = Math.pow(2, z), p1 = project(b.n, b.w), p2 = project(b.s, b.e);
    var x0 = Math.floor(p1.x * n), y0 = Math.floor(p1.y * n), x1 = Math.floor(p2.x * n), y1 = Math.floor(p2.y * n);
    var tiles = [];
    for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) tiles.push({ x: x, y: y, url: ORTO_URL + z + '/' + y + '/' + x });
    return { z: z, x0: x0, y0: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, tiles: tiles };
  }
  // Je to obrázok JPEG alebo PNG (podľa prvých bajtov)?
  function imageKind(h) {
    if (h.length >= 3 && h[0] === 0xFF && h[1] === 0xD8 && h[2] === 0xFF) return 'image/jpeg';
    if (h.length >= 4 && h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4E && h[3] === 0x47) return 'image/png';
    return null;
  }
  // Kontrola uloženej leteckej mapy: { z, x0, y0, w, h, t: [Blob|null], ov: Blob (náhľad celého výrezu) }, inak null.
  function isImg(v) { return typeof Blob !== 'undefined' && v instanceof Blob && v.size > 0 && v.size <= ORTO_TILE_MAX && (v.type === 'image/jpeg' || v.type === 'image/png'); }
  function cleanOrto(o) {
    if (!o || typeof o !== 'object') return null;
    var z = o.z, w = o.w, h = o.h, n;
    if (!Number.isInteger(z) || z < 12 || z > 19 || !Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w * h > ORTO_MAX_TILES) return null;
    n = Math.pow(2, z);
    if (!Number.isInteger(o.x0) || !Number.isInteger(o.y0) || o.x0 < 0 || o.y0 < 0 || o.x0 + w > n || o.y0 + h > n) return null;
    if (!Array.isArray(o.t) || o.t.length !== w * h) return null;
    var t = o.t.map(function (v) { return isImg(v) ? v : null; });
    if (!t.some(Boolean)) return null;
    var out = { z: z, x0: o.x0, y0: o.y0, w: w, h: h, t: t };
    if (isImg(o.ov) || (typeof Blob !== 'undefined' && o.ov instanceof Blob && o.ov.type === 'image/jpeg' && o.ov.size <= 8 * ORTO_TILE_MAX)) out.ov = o.ov;
    return out;
  }

  // Výška z farby Terrarium (m).
  function terrarium(r, g, b) { return r * 256 + g + b / 256 - 32768; }
  // Zloží výškový model výrezu z RGBA pixelov dlaždíc (rgba[i] patrí k plan.tiles[i], 256×256).
  function demFromTiles(plan, rgba) {
    var w = plan.w, h = plan.h, data = new Float32Array(w * h);
    plan.tiles.forEach(function (tl, i) {
      var px = rgba[i];
      if (!px || px.length !== 256 * 256 * 4) throw new Error('dem-tile');
      var gx = tl.x * 256, gy = tl.y * 256;
      var ax = Math.max(plan.x0, gx), bx = Math.min(plan.x0 + w, gx + 256), ay = Math.max(plan.y0, gy), by = Math.min(plan.y0 + h, gy + 256);
      for (var y = ay; y < by; y++) {
        for (var x = ax; x < bx; x++) {
          var o = ((y - gy) * 256 + (x - gx)) * 4, v = terrarium(px[o], px[o + 1], px[o + 2]);
          // nezmyselné hodnoty (chyba dát) ako hladina mora
          data[(y - plan.y0) * w + (x - plan.x0)] = v > -500 && v < 9000 ? v : 0;
        }
      }
    });
    var lo = Infinity, hi = -Infinity;
    for (var k = 0; k < data.length; k++) { if (data[k] < lo) lo = data[k]; if (data[k] > hi) hi = data[k]; }
    return { z: plan.z, x0: plan.x0, y0: plan.y0, w: w, h: h, min: Math.round(lo), max: Math.round(hi), data: data };
  }
  // Kontrola uloženého výškového modelu, inak null.
  function cleanDem(d) {
    if (!d || typeof d !== 'object') return null;
    var z = d.z, w = d.w, h = d.h, size;
    if (!Number.isInteger(z) || z < 8 || z > 15 || !Number.isInteger(w) || !Number.isInteger(h) || w < 2 || h < 2 || w > 4096 || h > 4096) return null;
    size = 256 * Math.pow(2, z);
    if (!Number.isInteger(d.x0) || !Number.isInteger(d.y0) || d.x0 < 0 || d.y0 < 0 || d.x0 + w > size || d.y0 + h > size) return null;
    if (!(d.data instanceof Float32Array) || d.data.length !== w * h) return null;
    return { z: z, x0: d.x0, y0: d.y0, w: w, h: h, min: num(d.min, -500, 9000) || 0, max: num(d.max, -500, 9000) || 0, data: d.data };
  }
  // Výška v bode (bilineárne), alebo null mimo modelu.
  function demAt(d, lat, lon) {
    var size = 256 * Math.pow(2, d.z), p = project(lat, lon);
    var x = p.x * size - d.x0 - 0.5, y = p.y * size - d.y0 - 0.5;
    if (x < 0 || y < 0 || x > d.w - 1 || y > d.h - 1) return null;
    var i = Math.min(d.w - 2, Math.floor(x)), j = Math.min(d.h - 2, Math.floor(y)), fx = x - i, fy = y - j, D = d.data, o = j * d.w + i;
    return (D[o] * (1 - fx) + D[o + 1] * fx) * (1 - fy) + (D[o + d.w] * (1 - fx) + D[o + d.w + 1] * fx) * fy;
  }
  // Tieňovanie reliéfu: 0 (tieň) – 255 (svah k svetlu), 180 ≈ rovina. Svetlo zo severozápadu, 45° nad obzorom.
  function hillshade(d) {
    var w = d.w, h = d.h, D = d.data, out = new Uint8Array(w * h);
    // veľkosť pixela v metroch (v strede modelu)
    var size = 256 * Math.pow(2, d.z), c = unproject((d.x0 + w / 2) / size, (d.y0 + h / 2) / size);
    var mpp = Math.cos(c.lat * Math.PI / 180) * 2 * Math.PI * 6371008.8 / size;
    var az = 315 * Math.PI / 180, alt = 45 * Math.PI / 180, ex = 1.6;   // ex: zvýraznenie (EU-DEM je hladký)
    // smer k svetlu (východ, sever, hore)
    var lx = Math.sin(az) * Math.cos(alt), ly = Math.cos(az) * Math.cos(alt), lz = Math.sin(alt);
    for (var y = 0; y < h; y++) {
      var ym = y > 0 ? y - 1 : 0, yp = y < h - 1 ? y + 1 : h - 1;
      for (var x = 0; x < w; x++) {
        var xm = x > 0 ? x - 1 : 0, xp = x < w - 1 ? x + 1 : w - 1;
        var dzdx = (D[y * w + xp] - D[y * w + xm]) / ((xp - xm) * mpp) * ex;
        // y obrázka ide na juh: sklon na sever je opačný
        var dzdn = -(D[yp * w + x] - D[ym * w + x]) / ((yp - ym) * mpp) * ex;
        // normála plochy (-dz/dx, -dz/dn, 1) skalárne so smerom k svetlu
        var v = (-dzdx * lx - dzdn * ly + lz) / Math.sqrt(dzdx * dzdx + dzdn * dzdn + 1);
        out[y * w + x] = Math.max(0, Math.min(255, Math.round(v * 255)));
      }
    }
    return out;
  }
  // Vrstevnice (marching squares) v bloku buniek [cx, cy, cx+n, cy+n) s rozostupom step (m).
  // Vráti { seg: Float32Array úsečiek x1,y1,x2,y2 v pixeloch modelu (stred pixela = +0.5), idx: rovnako pre hlavné vrstevnice (každá 5.) }.
  // Hodnoty sa pred výpočtom jemne vyhladia (3×3), aby čiary neboli zubaté.
  function demSmooth(d) {
    if (d._sm) return d._sm;
    var w = d.w, h = d.h, D = d.data, o = new Float32Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var s = 0, n = 0;
      for (var j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (var i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) { var k = (i === x && j === y) ? 4 : (i === x || j === y) ? 2 : 1; s += D[j * w + i] * k; n += k; }
      o[y * w + x] = s / n;
    }
    Object.defineProperty(d, '_sm', { value: o, enumerable: false, configurable: true });
    return o;
  }
  function contourBlock(d, cx, cy, n, step) {
    var w = d.w, h = d.h, D = demSmooth(d), seg = [], idx = [];
    var ex = Math.min(w - 1, cx + n), ey = Math.min(h - 1, cy + n);
    var x, y, a, b, c, e, L, P;
    function edge(k) {
      var t;
      if (k === 0) { t = (L - a) / (b - a); P.push(x + t, y); }
      else if (k === 1) { t = (L - b) / (c - b); P.push(x + 1, y + t); }
      else if (k === 2) { t = (L - e) / (c - e); P.push(x + t, y + 1); }
      else { t = (L - a) / (e - a); P.push(x, y + t); }
    }
    for (y = cy; y < ey; y++) {
      for (x = cx; x < ex; x++) {
        a = D[y * w + x]; b = D[y * w + x + 1]; c = D[(y + 1) * w + x + 1]; e = D[(y + 1) * w + x];
        var lo = Math.min(a, b, c, e), hi = Math.max(a, b, c, e);
        for (L = Math.ceil(lo / step) * step; L <= hi; L += step) {
          if (L === lo && L === hi) continue;
          // body na hranách: 0 hore (a–b), 1 vpravo (b–c), 2 dole (e–c), 3 vľavo (a–e); vrchol presne na úrovni sa berie ako „nad“
          var pa = a >= L, pb = b >= L, pc = c >= L, pe = e >= L;
          var cs = (pa ? 8 : 0) | (pb ? 4 : 0) | (pc ? 2 : 0) | (pe ? 1 : 0);
          if (cs === 0 || cs === 15) continue;
          var pairs;
          if (cs === 5 || cs === 10) {
            // sedlo: rozhodne priemer stredu
            var mid = (a + b + c + e) / 4 >= L;
            pairs = (cs === 5) === mid ? [[0, 1], [2, 3]] : [[0, 3], [1, 2]];
          } else {
            var ed = [];
            if (pa !== pb) ed.push(0);
            if (pb !== pc) ed.push(1);
            if (pe !== pc) ed.push(2);
            if (pa !== pe) ed.push(3);
            pairs = [[ed[0], ed[1]]];
          }
          var dst = Math.round(L / step) % 5 === 0 ? idx : seg;
          for (var q = 0; q < pairs.length; q++) {
            P = []; edge(pairs[q][0]); edge(pairs[q][1]);
            dst.push(P[0] + 0.5, P[1] + 0.5, P[2] + 0.5, P[3] + 0.5);
          }
        }
      }
    }
    return { seg: new Float32Array(seg), idx: new Float32Array(idx) };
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

  // ---------- Zoskupenie bodov na mape ----------
  // pts: [{ x, y, … }] v pixeloch obrazovky. Body bližšie ako r sa spoja do skupiny (mriežka r × r a jej susedia).
  // Vráti [{ x, y, items: [pôvodné body] }]; poradie skupín podľa prvého bodu, výsledok nezávisí od posunu mapy o celé bunky.
  function clusterPoints(pts, r) {
    var out = [], grid = Object.create(null);
    if (!Array.isArray(pts) || !(r > 0)) return out;
    pts.forEach(function (p) {
      if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
      var gx = Math.floor(p.x / r), gy = Math.floor(p.y / r), best = null, bd = r * r;
      for (var i = -1; i <= 1; i++) for (var j = -1; j <= 1; j++) {
        var cell = grid[(gx + i) + ':' + (gy + j)];
        if (!cell) continue;
        for (var k = 0; k < cell.length; k++) {
          var c = cell[k], d = (c.x - p.x) * (c.x - p.x) + (c.y - p.y) * (c.y - p.y);
          if (d < bd) { bd = d; best = c; }
        }
      }
      if (best) { best.items.push(p); return; }      // stred skupiny ostáva na prvom bode (skupiny neputujú)
      var c2 = { x: p.x, y: p.y, items: [p] }, key = gx + ':' + gy;
      (grid[key] || (grid[key] = [])).push(c2);
      out.push(c2);
    });
    return out;
  }

  // ---------- Záloha chránená heslom ----------
  // AES-256-GCM, kľúč z hesla cez PBKDF2-SHA256 (Web Crypto). Súbor: { format: FORMAT + '-enc', v, it, salt, iv, data } (base64).
  // Heslo sa nikde neukladá; appka si môže pamätať len odvodený kľúč a soľ (pre automatické zálohy).
  var ENC_FORMAT = FORMAT + '-enc', ENC_ITER = 310000, ENC_MAX_ITER = 2000000;
  function subtle() { var c = root.crypto || (typeof crypto !== 'undefined' ? crypto : null); return c && c.subtle ? c : null; }
  function bytesToB64(u8) {
    var out = '', CH = 24576;         // násobok 3, aby sa kúsky base64 dali spojiť
    for (var i = 0; i < u8.length; i += CH) out += btoa(String.fromCharCode.apply(null, u8.subarray(i, i + CH)));
    return out;
  }
  function b64ToBytes(b) {
    var bin = atob(b), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }
  // Odvodí kľúč z hesla. Vráti Promise<{ salt, key }> (oboje base64); soľ sa vytvorí, ak nie je zadaná.
  function backupKey(pass, saltB64, iter) {
    var c = subtle();
    if (!c) return Promise.reject(new Error('no-crypto'));
    var salt = saltB64 ? b64ToBytes(saltB64) : c.getRandomValues(new Uint8Array(16));
    return c.subtle.importKey('raw', new TextEncoder().encode(String(pass)), 'PBKDF2', false, ['deriveBits']).then(function (k) {
      return c.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iter || ENC_ITER }, k, 256);
    }).then(function (bits) { return { salt: bytesToB64(salt), key: bytesToB64(new Uint8Array(bits)) }; });
  }
  function aesKey(c, keyB64, use) { return c.subtle.importKey('raw', b64ToBytes(keyB64), 'AES-GCM', false, [use]); }
  // kd = { salt, key } z backupKey(). Vráti Promise<string> so zašifrovaným súborom.
  function encryptBackup(text, kd) {
    var c = subtle();
    if (!c) return Promise.reject(new Error('no-crypto'));
    var iv = c.getRandomValues(new Uint8Array(12));
    return aesKey(c, kd.key, 'encrypt').then(function (k) {
      return c.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, new TextEncoder().encode(text));
    }).then(function (buf) {
      return JSON.stringify({ format: ENC_FORMAT, v: 1, it: ENC_ITER, salt: kd.salt, iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(buf)) });
    });
  }
  function isEncBackup(text) { return /^\s*\{/.test(text) && text.slice(0, 200).indexOf('"' + ENC_FORMAT + '"') >= 0; }
  // Skontroluje obal zašifrovanej zálohy; vráti { it, salt, iv, data } alebo vyhodí 'bad-backup'.
  function encHeader(text) {
    var raw;
    try { raw = JSON.parse(text); } catch (e) { throw new Error('bad-backup'); }
    var ok = raw && typeof raw === 'object' && raw.format === ENC_FORMAT && raw.v === 1 &&
      typeof raw.it === 'number' && raw.it >= 100000 && raw.it <= ENC_MAX_ITER && Math.floor(raw.it) === raw.it &&
      typeof raw.salt === 'string' && raw.salt.length === 24 && B64_RE.test(raw.salt) &&
      typeof raw.iv === 'string' && raw.iv.length === 16 && B64_RE.test(raw.iv) &&
      typeof raw.data === 'string' && raw.data.length >= 24 && raw.data.length % 4 === 0 && B64_RE.test(raw.data);
    if (!ok) throw new Error('bad-backup');
    return { it: raw.it, salt: raw.salt, iv: raw.iv, data: raw.data };
  }
  // Rozšifruje zálohu heslom, alebo zapamätaným kľúčom kd = { salt, key }, ak má súbor rovnakú soľ.
  // Zlé heslo alebo poškodený súbor → chyba 'bad-pass'.
  function decryptBackup(text, pass, kd) {
    var c = subtle(), h;
    if (!c) return Promise.reject(new Error('no-crypto'));
    try { h = encHeader(text); } catch (e) { return Promise.reject(e); }
    var key = kd && kd.salt === h.salt && h.it === ENC_ITER ? Promise.resolve(kd) : pass == null ? Promise.reject(new Error('bad-pass')) : backupKey(pass, h.salt, h.it);
    return key.then(function (kd2) { return aesKey(c, kd2.key, 'decrypt'); }).then(function (k) {
      return c.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(h.iv) }, k, b64ToBytes(h.data));
    }).then(function (buf) { return new TextDecoder().decode(buf); }, function (e) {
      throw new Error(e && e.message === 'no-crypto' ? 'no-crypto' : 'bad-pass');
    });
  }

  // ---------- Záloha ----------
  function exportJSON(state, photos, tracks) {
    return JSON.stringify({ format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), state: normalizeState(state), tracks: cleanTracks(tracks), photos: photos || {} });
  }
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


  // ---------- Štvorce pozdĺž trasy ----------
  // Štvorce siete, ktorých sa trasa dotkne, aj tie, ku ktorým má bližšie ako buf metrov (zoradené po riadkoch).
  function routeCells(pts, buf) {
    var n = Math.pow(2, CELL_Z), seen = Object.create(null), out = [];
    buf = buf || 0;
    function add(x, y) {
      if (x < 0 || y < 0 || x >= n || y >= n) return;
      var k = x + ':' + y;
      if (!(k in seen)) { seen[k] = 1; out.push({ x: x, y: y }); }
    }
    function at(lat, lon) {
      var p = project(lat, lon), d = buf / mPerUnit(p.y);       // buf v premietnutých jednotkách
      var x0 = Math.floor((p.x - d) * n), x1 = Math.floor((p.x + d) * n), y0 = Math.floor((p.y - d) * n), y1 = Math.floor((p.y + d) * n);
      for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) add(x, y);
    }
    for (var i = 0; i < (pts || []).length; i++) {
      var q = pts[i];
      if (!q || !isFinite(q[0]) || !isFinite(q[1])) continue;
      var prev = i ? pts[i - 1] : null;
      if (prev) {
        // dlhý úsek: body každých ~200 m, aby sa nevynechal štvorec, cez ktorý len prechádza
        var steps = Math.min(500, Math.floor(distance({ lat: prev[0], lon: prev[1] }, { lat: q[0], lon: q[1] }) / 200));
        for (var k = 1; k < steps; k++) at(prev[0] + (q[0] - prev[0]) * k / steps, prev[1] + (q[1] - prev[1]) * k / steps);
      }
      at(q[0], q[1]);
    }
    return out.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
  }

  // ---------- Hľadanie v offline mape ----------
  // Pomenované body stiahnutých výrezov (sídla, vrcholy, chaty, prístrešky, pramene, vyhliadky), ktorých názov obsahuje
  // všetky slová dopytu (bez diakritiky). Najprv názvy, ktoré dopytom začínajú, potom bližšie k pos. Rovnaký názov
  // a druh do 300 m (ten istý bod v dvoch štvorcoch) len raz.
  var SEARCH_KINDS = { pl: 1, pk: 1, po: 1 };
  function searchPlaces(areas, q, pos, max) {
    var words = fold(q).trim().split(/\s+/).filter(Boolean), out = [];
    if (!words.length) return out;
    (areas || []).forEach(function (a) {
      (a.feats || []).forEach(function (f) {
        if (!SEARCH_KINDS[f.k] || !f.n) return;
        var name = fold(f.n);
        if (words.some(function (w) { return name.indexOf(w) < 0; })) return;
        var ll = unproject(f.p[0][0], f.p[0][1]);
        var dup = out.some(function (o) { return o.k === f.k && o.name === f.n && distance(o, ll) < 300; });
        if (dup) return;
        out.push({ name: f.n, k: f.k, r: f.r, lat: round(ll.lat, 7), lon: round(ll.lon, 7), pre: name.indexOf(words[0]) === 0 || name.indexOf(' ' + words[0]) >= 0, d: pos ? distance(pos, ll) : null });
      });
    });
    out.sort(function (a, b) { return (b.pre - a.pre) || (a.d != null && b.d != null ? a.d - b.d : 0) || (a.k === 'pl' && b.k === 'pl' ? a.r - b.r : 0) || a.name.localeCompare(b.name); });
    return out.slice(0, max || 50);
  }

  // ---------- Štatistiky nálezov ----------
  // Záznamy = nález a jeho návštevy (každý dátum raz). Vráti počty podľa kategórie, roka a mesiaca.
  function findStats(finds) {
    var cats = {}, years = {};
    (finds || []).forEach(function (f) {
      var c = cats[f.cat] || (cats[f.cat] = { finds: 0, n: 0, years: {}, months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
      c.finds++;
      findDates(f).forEach(function (d) {
        var y = d.slice(0, 4), m = Number(d.slice(5, 7));
        if (!(m >= 1 && m <= 12)) return;
        c.n++; c.months[m - 1]++;
        c.years[y] = (c.years[y] || 0) + 1;
        years[y] = 1;
      });
    });
    Object.keys(cats).forEach(function (k) {
      var c = cats[k], best = 0;
      for (var i = 1; i < 12; i++) if (c.months[i] > c.months[best]) best = i;
      c.best = c.months[best] ? best + 1 : 0;
    });
    return { cats: cats, years: Object.keys(years).sort() };
  }
  // Sezónna pripomienka na deň `date` (Date): nálezy s dátumom v minulých rokoch najviac `days` dní od toho istého dňa v roku.
  function seasonDigest(finds, date, days) {
    var y = date.getFullYear(), out = [];
    days = days == null ? 3 : days;
    (finds || []).forEach(function (f) {
      if (f.gone) return;
      var hit = findDates(f).some(function (d) {
        var p = parseISO(d);
        if (!p || p.getFullYear() >= y) return false;
        var same = new Date(y, p.getMonth(), p.getDate());
        return Math.abs(Math.round((same - new Date(y, date.getMonth(), date.getDate())) / 86400000)) <= days;
      });
      if (hit) out.push(f);
    });
    return out;
  }

  // ---------- Meranie na mape ----------
  // Plocha mnohouholníka [{lat, lon}] v m² (malé plochy: rovinná aproximácia okolo stredu).
  function polyArea(pts) {
    if (!pts || pts.length < 3) return 0;
    var lat0 = 0;
    pts.forEach(function (p) { lat0 += p.lat; });
    lat0 /= pts.length;
    var kx = rad(1) * R * Math.cos(rad(lat0)), ky = rad(1) * R, a = 0;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i], q = pts[(i + 1) % pts.length];
      a += (p.lon * kx) * (q.lat * ky) - (q.lon * kx) * (p.lat * ky);
    }
    return Math.abs(a) / 2;
  }
  function pathLen(pts) {
    var d = 0;
    for (var i = 1; i < (pts || []).length; i++) d += distance(pts[i - 1], pts[i]);
    return d;
  }

  // ---------- Núdzové volanie (SOS) ----------
  // Tiesňové čísla podľa krajiny (ISO kód) – rovnaký zoznam ako v health-companion-app. Predvolené je 112 (EÚ).
  // Čísla sú orientačné; appka používateľa vyzve, aby si ich overil.
  var EMERGENCY_DEFAULT = '112';
  var EMERGENCY_NUMBERS = {
    AT: '112', BE: '112', BG: '112', CH: '112', CY: '112', CZ: '112', DE: '112', DK: '112', EE: '112',
    ES: '112', FI: '112', FR: '112', GR: '112', HR: '112', HU: '112', IE: '112', IT: '112', LT: '112',
    LU: '112', LV: '112', MT: '112', NL: '112', NO: '112', PL: '112', PT: '112', RO: '112', SE: '112',
    SI: '112', SK: '112', IN: '112', RU: '112', UA: '112', TR: '112',
    GB: '999', AU: '000', NZ: '111', US: '911', CA: '911', MX: '911', JP: '119', KR: '119', CN: '120', BR: '192'
  };
  // Horská záchranná služba tam, kde má vlastné krátke číslo (inak len tiesňová linka).
  var MOUNTAIN_RESCUE = { SK: '18300', AT: '140' };
  // Krajina podľa jazyka appky (jazyky bez jednej krajiny, napr. angličtina, nemajú záznam).
  var LANG_COUNTRY = { sk: 'SK', de: 'DE', es: 'ES', pt: 'PT', fr: 'FR', it: 'IT', ru: 'RU', tr: 'TR', ja: 'JP', ko: 'KR', zh: 'CN' };

  function own(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }
  // Vlastné číslo: číslice, +, *, # a medzery, 2–20 znakov; inak ''.
  function cleanEmergency(v) {
    v = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return /^[0-9+*#][0-9*# ]{1,19}$/.test(v) && /[0-9]/.test(v) ? v : '';
  }
  // Krajina pre tiesňovú linku: zvolená v nastaveniach, inak podľa jazyka appky – región telefónu sa použije,
  // len ak je v ňom ten istý jazyk (en-GB → GB, pt-BR → BR); bez zhody '' (112).
  function emergencyCountry(code, appLang, phoneLangs) {
    if (code === 'custom') return 'custom';
    if (own(EMERGENCY_NUMBERS, code)) return code;
    appLang = String(appLang || '').toLowerCase();
    var list = Array.isArray(phoneLangs) ? phoneLangs : [];
    for (var i = 0; i < list.length; i++) {
      var m = /^([a-z]{2,3})(?:[-_][A-Za-z]{4})?[-_]([A-Za-z]{2})\b/.exec(String(list[i] || ''));
      if (m && m[1].toLowerCase() === appLang && own(EMERGENCY_NUMBERS, m[2].toUpperCase())) return m[2].toUpperCase();
    }
    return own(LANG_COUNTRY, appLang) ? LANG_COUNTRY[appLang] : '';
  }
  // Číslo pre krajinu alebo vlastné číslo ('custom'); bez voľby alebo neznámy kód → 112.
  function emergencyNumber(code, custom) {
    if (code === 'custom') return cleanEmergency(custom) || EMERGENCY_DEFAULT;
    return own(EMERGENCY_NUMBERS, code) ? EMERGENCY_NUMBERS[code] : EMERGENCY_DEFAULT;
  }
  function mountainRescue(code) { return own(MOUNTAIN_RESCUE, code) ? MOUNTAIN_RESCUE[code] : ''; }
  // Odkaz na vytočenie čísla (len povolené znaky, # ako %23).
  function telHref(num) {
    num = cleanEmergency(num).replace(/ /g, '');
    return num ? 'tel:' + num.replace(/#/g, '%23') : '';
  }
  // SMS s textom; bez čísla si príjemcu vyberie používateľ v appke Správy.
  function smsHref(num, body) {
    num = cleanEmergency(num).replace(/[ *#]/g, '');
    return 'sms:' + num + '?body=' + encodeURIComponent(String(body || '').slice(0, 600));
  }
  // Najbližšie pomenované miesto (obec, vrch, chata…) v stiahnutých mapách do `maxM` m: { name, k, r, d, brg }.
  function nearestPlace(areas, pos, maxM) {
    if (!pos || !isFinite(pos.lat) || !isFinite(pos.lon)) return null;
    var best = null, lim = maxM || 15000;
    (Array.isArray(areas) ? areas : []).forEach(function (a) {
      (a && Array.isArray(a.feats) ? a.feats : []).forEach(function (f) {
        if (!f || !own(SEARCH_KINDS, f.k) || !f.n || !f.p || !f.p[0]) return;
        var ll = unproject(f.p[0][0], f.p[0][1]), d = distance(pos, ll);
        if (!(d <= lim)) return;
        // obec má prednosť pred osamelou chatou v podobnej vzdialenosti
        var score = d * (f.k === 'pl' ? 0.8 : 1);
        if (!best || score < best.score) best = { name: String(f.n).slice(0, 80), k: f.k, r: f.r, d: Math.round(d), brg: Math.round(bearing(ll, pos)), score: score };
      });
    });
    if (best) delete best.score;
    return best;
  }

  var api = {
    FORMAT: FORMAT, VERSION: VERSION, MAX_PHOTOS: MAX_PHOTOS, ICONS: ICONS, CAT_COLORS: CAT_COLORS, DEFAULT_CATS: DEFAULT_CATS, ID_RE: ID_RE,
    newId: newId, isoDate: isoDate, hhmm: hhmm, parseISO: parseISO, str: str,
    emptyState: emptyState, normalizeState: normalizeState, cleanFind: cleanFind, cleanCat: cleanCat, photoIds: photoIds,
    parseCoords: parseCoords, sharedPlace: sharedPlace, fmtCoords: fmtCoords, distance: distance, bearing: bearing, compassIndex: compassIndex,
    project: project, unproject: unproject, niceStep: niceStep, bounds: bounds, geoUri: geoUri, osmUrl: osmUrl,
    filterFinds: filterFinds, fold: fold, exifGps: exifGps, toGPX: toGPX, parseGPX: parseGPX, toCSV: toCSV,
    cleanVisits: cleanVisits, findDates: findDates, seasonFinds: seasonFinds, trackSlice: trackSlice, trackSplit: trackSplit, trackProfile: trackProfile, nearFinds: nearFinds, routeCum: routeCum, routeNearest: routeNearest, routeAt: routeAt, routePart: routePart, routeFor: routeFor, hikeKind: hikeKind, HIKE_KINDS: HIKE_KINDS,
    trackAccept: trackAccept, cleanTrack: cleanTrack, cleanTracks: cleanTracks, trackStats: trackStats, trackBounds: trackBounds, mergeTracks: mergeTracks, parseGPXTracks: parseGPXTracks,
    bboxAround: bboxAround, overpassQuery: overpassQuery, baseKind: baseKind, parseOverpass: parseOverpass, cleanArea: cleanArea, bboxInside: bboxInside,
    OVERPASS: OVERPASS, AREA_SIZES: AREA_SIZES, BASE_AREA: BASE_AREA,
    ROUTE_KINDS: ROUTE_KINDS, routeGraph: routeGraph, routeSnap: routeSnap, routeFind: routeFind, planLeg: planLeg, walkTime: walkTime,
    CELL_Z: CELL_Z, CELL_N: CELL_N, cellBox: cellBox, cellBlock: cellBlock, cellsBox: cellsBox, cellRects: cellRects, cellDone: cellDone, demCrop: demCrop, ortoCellTiles: ortoCellTiles,
    ORTO_URL: ORTO_URL, ORTO_EXTENT: ORTO_EXTENT, ORTO_Z: ORTO_Z, ORTO_MAX_TILES: ORTO_MAX_TILES, ortoCovers: ortoCovers, ortoTiles: ortoTiles, imageKind: imageKind, cleanOrto: cleanOrto,
    DEM_URL: DEM_URL, DEM_Z: DEM_Z, DEM_MAX_TILES: DEM_MAX_TILES, demTiles: demTiles, terrarium: terrarium, demFromTiles: demFromTiles, cleanDem: cleanDem, demAt: demAt, hillshade: hillshade, contourBlock: contourBlock,
    routeCells: routeCells, searchPlaces: searchPlaces, findStats: findStats, seasonDigest: seasonDigest, polyArea: polyArea, pathLen: pathLen,
    EMERGENCY_NUMBERS: EMERGENCY_NUMBERS, EMERGENCY_DEFAULT: EMERGENCY_DEFAULT, MOUNTAIN_RESCUE: MOUNTAIN_RESCUE, cleanEmergency: cleanEmergency,
    emergencyCountry: emergencyCountry, emergencyNumber: emergencyNumber, mountainRescue: mountainRescue, telHref: telHref, smsHref: smsHref, nearestPlace: nearestPlace,
    cleanTags: cleanTags, allTags: allTags, hasTag: hasTag, MAX_TAGS: MAX_TAGS, TRACK_COLORS: TRACK_COLORS, clusterPoints: clusterPoints,
    backupKey: backupKey, encryptBackup: encryptBackup, decryptBackup: decryptBackup, isEncBackup: isEncBackup, encHeader: encHeader,
    exportJSON: exportJSON, importJSON: importJSON, isBackup: isBackup, mergeState: mergeState, b64Mime: b64Mime, slug: slug
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UT = api;
})(typeof self !== 'undefined' ? self : this);
