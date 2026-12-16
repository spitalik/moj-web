/* Spitalik Universal Tracker – rozhranie appky: zoznam nálezov, detail, formulár (GPS, fotky s orezaním a otočením),
   vlastná offline mapa bez podkladu, navigácia k nálezu, kategórie, nastavenia, záloha a obnova.
   Čistá logika je v logic.js (UT), úložisko v store.js (UTStore), texty v i18n/ (UTI18N).
   Bezpečnosť: každý text od používateľa alebo zo zálohy ide do HTML len cez esc(). */
(function () {
  'use strict';
  var UT = window.UT;
  var I18N = window.UTI18N;
  var t = I18N.t;
  var PREF_KEY = 'universalTracker.pref';
  var NATIVE = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());

  var state = UT.emptyState();
  var view = 'list';
  var filt = { q: '', cats: null, fav: false, sort: 'date' };
  var here = null;          // posledná známa poloha { lat, lon, acc, at }
  var toastTimer = null;
  var saveChain = Promise.resolve();
  var deferredInstall = null;

  var $ = function (id) { return document.getElementById(id); };
  var main = $('view');
  var dlg = $('dlg'), dlgForm = $('dlg-form'), dlgBody = $('dlg-body'), dlgErr = $('dlg-error');
  var dlgSubmit = null, dlgClose = null;

  // ---------- Predvoľby zariadenia ----------
  function getPref(k) {
    try { var p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; return Object.prototype.hasOwnProperty.call(p, k) ? p[k] : null; } catch (e) { return null; }
  }
  function setPref(k, v) {
    try { var p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; p[k] = v; localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) { /* bez predvolieb */ }
  }

  // ---------- Jazyk ----------
  function detectLang() {
    var codes = I18N.languages().map(function (l) { return l.code; });
    var nav = String(navigator.language || '').toLowerCase();
    return codes.filter(function (c) { return nav === c || nav.indexOf(c + '-') === 0; })[0] || I18N.DEFAULT;
  }
  function htmlLang() { return I18N.info(I18N.lang()).htmlLang; }
  function applyLang(code) {
    I18N.setLang(code);
    document.documentElement.lang = htmlLang();
    document.querySelectorAll('[data-i18n]').forEach(function (el) { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-aria]').forEach(function (el) { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
    document.querySelectorAll('[data-i18n-title]').forEach(function (el) { el.setAttribute('title', t(el.dataset.i18nTitle)); });
    document.querySelector('meta[name="description"]').setAttribute('content', t('appDesc'));
    document.title = t('appName');
  }

  // ---------- Farebné profily ----------
  var PALETTE_VARS = { bg: '--bg', card: '--card', card2: '--card-2', line: '--line', fg: '--fg', muted: '--muted', accent: '--accent', accentInk: '--accent-ink', warn: '--warn', danger: '--danger', ok: '--ok', me: '--me', shadow: '--shadow' };
  var PALETTES = {
    forest: { label: 'Forest', swatch: '#9ccc65' },
    ocean: { label: 'Ocean', swatch: '#5ab8ff',
      dark: { bg: '#0b1a2a', card: '#132a40', card2: '#1b3a55', line: '#2a4c68', fg: '#e6f2fb', muted: '#95b6cc', accent: '#5ab8ff', accentInk: '#04203a', warn: '#f5c26b', danger: '#ff8a80', ok: '#7fe0b0', me: '#ffd166', shadow: '0 6px 18px rgba(0,0,0,.3)' },
      light: { bg: '#e9f2f9', card: '#ffffff', card2: '#dceaf5', line: '#c5d9e8', fg: '#10283d', muted: '#4e6b82', accent: '#1666a8', accentInk: '#ffffff', warn: '#9a6400', danger: '#b3261e', ok: '#1d7a4b', me: '#c8561e', shadow: '0 6px 16px rgba(16,40,61,.08)' } },
    mint: { label: 'Mint', swatch: '#5fd3b0',
      dark: { bg: '#0f1f1c', card: '#163029', card2: '#1d3d35', line: '#2b5147', fg: '#e7f3ef', muted: '#9bbcb3', accent: '#5fd3b0', accentInk: '#062018', warn: '#f5c26b', danger: '#f08a80', ok: '#7fe0a8', me: '#8ab4ff', shadow: '0 6px 18px rgba(0,0,0,.25)' },
      light: { bg: '#eef5f2', card: '#ffffff', card2: '#e2efea', line: '#c7dbd3', fg: '#12302a', muted: '#4f6e66', accent: '#14806a', accentInk: '#ffffff', warn: '#9a6400', danger: '#b3261e', ok: '#1d7a4b', me: '#2f5fb3', shadow: '0 6px 16px rgba(18,48,42,.08)' } },
    sunset: { label: 'Sunset', swatch: '#ffa96b',
      dark: { bg: '#1f1412', card: '#2d1d1a', card2: '#3d2722', line: '#5a3a33', fg: '#fbeee9', muted: '#c9a79c', accent: '#ffa96b', accentInk: '#2a1000', warn: '#ffd166', danger: '#ff7a6b', ok: '#9fe3a0', me: '#8ab4ff', shadow: '0 6px 18px rgba(0,0,0,.3)' },
      light: { bg: '#fbf1ec', card: '#ffffff', card2: '#f6e3da', line: '#ebd0c4', fg: '#3a1d14', muted: '#7a5346', accent: '#c8561e', accentInk: '#ffffff', warn: '#9a6400', danger: '#b3261e', ok: '#1d7a4b', me: '#2f5fb3', shadow: '0 6px 16px rgba(58,29,20,.08)' } },
    rose: { label: 'Rose', swatch: '#ff8fb8',
      dark: { bg: '#1d1218', card: '#2a1a23', card2: '#382330', line: '#5a3347', fg: '#f7e9f0', muted: '#c7a2b4', accent: '#ff8fb8', accentInk: '#3b0a1f', warn: '#f5c26b', danger: '#ff7a8a', ok: '#8fe3b5', me: '#8ab4ff', shadow: '0 6px 18px rgba(0,0,0,.3)' },
      light: { bg: '#fbf0f5', card: '#ffffff', card2: '#f5e1ea', line: '#ecc9d8', fg: '#3b1427', muted: '#7d4b62', accent: '#b8336a', accentInk: '#ffffff', warn: '#9a6400', danger: '#b3261e', ok: '#1d7a4b', me: '#2f5fb3', shadow: '0 6px 16px rgba(59,20,39,.08)' } },
    lamp: { label: 'Lamp', swatch: '#b9a4ff',
      dark: { bg: '#0d1120', card: '#1c2340', card2: '#252e52', line: '#2d375e', fg: '#e9ebf5', muted: '#99a2c4', accent: '#b9a4ff', accentInk: '#1a1033', warn: '#f0d36b', danger: '#f2877d', ok: '#72d6ab', me: '#7fd6e8', shadow: '0 6px 18px rgba(0,0,0,.35)' },
      light: { bg: '#dfe3ee', card: '#ffffff', card2: '#e6eaf3', line: '#d6dcea', fg: '#161d36', muted: '#5a6382', accent: '#5b3cc4', accentInk: '#ffffff', warn: '#a07a00', danger: '#c8463a', ok: '#1d8f62', me: '#1a7f96', shadow: '0 6px 16px rgba(20,26,45,.10)' } },
    graphite: { label: 'Graphite', swatch: 'linear-gradient(135deg, #3a3d41 50%, #f0b45a 50%)',
      dark: { bg: '#121314', card: '#1d1f21', card2: '#27292c', line: '#383b3f', fg: '#eeeff0', muted: '#a4a8ad', accent: '#f0b45a', accentInk: '#2a1a00', warn: '#f5d36b', danger: '#ff8a80', ok: '#86dba8', me: '#8ab4ff', shadow: '0 6px 18px rgba(0,0,0,.4)' },
      light: { bg: '#eceef0', card: '#ffffff', card2: '#e2e5e8', line: '#cfd3d8', fg: '#1a1c1e', muted: '#5a6068', accent: '#a35f00', accentInk: '#ffffff', warn: '#8a5a00', danger: '#b3261e', ok: '#1d7a4b', me: '#2f5fb3', shadow: '0 6px 16px rgba(26,28,30,.08)' } }
  };
  var PALETTE_KEYS = ['forest', 'ocean', 'mint', 'sunset', 'rose', 'lamp', 'graphite'];
  function curPalette() { var p = getPref('palette'); return PALETTES[p] ? p : 'forest'; }
  function applyPalette() {
    var name = curPalette(), light = getPref('mode') === 'light', root = document.documentElement;
    root.dataset.theme = light ? 'light' : 'dark';
    root.dataset.palette = name;
    var p = PALETTES[name], tok = p.dark && (light ? p.light : p.dark);
    Object.keys(PALETTE_VARS).forEach(function (k) {
      if (tok) root.style.setProperty(PALETTE_VARS[k], tok[k]); else root.style.removeProperty(PALETTE_VARS[k]);
    });
    var bg = getComputedStyle(root).getPropertyValue('--bg').trim();
    if (bg) $('theme-color').setAttribute('content', bg);
    var SBar = capPlugin('StatusBar');
    if (SBar && bg) {
      SBar.setBackgroundColor({ color: bg }).catch(function () {});
      SBar.setStyle({ style: light ? 'LIGHT' : 'DARK' }).catch(function () {});
    }
    if (view === 'map') drawMap();
  }
  var FONT_SCALES = [100, 115, 130];
  function fontScale() { var z = Number(getPref('fontScale')); return FONT_SCALES.indexOf(z) >= 0 ? z : 100; }
  function applyFont() { var z = fontScale(); document.documentElement.style.zoom = z === 100 ? '' : String(z / 100); }
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

  // ---------- Pomocné ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function capPlugin(name) {
    var C = window.Capacitor;
    return NATIVE && C.Plugins ? C.Plugins[name] || null : null;
  }
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2800);
  }
  function showError(e) {
    console.error(e);
    var k = 'err_' + (e && e.message);
    toast(I18N.dicts.sk && Object.prototype.hasOwnProperty.call(I18N.dicts.sk, k) ? t(k) : t('errGeneric'));
  }
  function today() { return UT.isoDate(new Date()); }
  function fmtDate(iso) {
    var d = UT.parseISO(iso);
    return d ? d.toLocaleDateString(htmlLang(), { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  }
  var nf = {};
  function fmtNum(n, dec) {
    var k = htmlLang() + dec;
    if (!nf[k]) { try { nf[k] = new Intl.NumberFormat(htmlLang(), { maximumFractionDigits: dec, minimumFractionDigits: dec }); } catch (e) { nf[k] = null; } }
    return nf[k] ? nf[k].format(n) : n.toFixed(dec);
  }
  function fmtDist(m) {
    if (m < 1000) return t('unitM', { n: fmtNum(Math.round(m), 0) });
    return t('unitKm', { n: fmtNum(m / 1000, m < 10000 ? 2 : m < 100000 ? 1 : 0) });
  }
  function findById(id) { for (var i = 0; i < state.finds.length; i++) if (state.finds[i].id === id) return state.finds[i]; return null; }
  function catById(id) { for (var i = 0; i < state.cats.length; i++) if (state.cats[i].id === id) return state.cats[i]; return state.cats[state.cats.length - 1]; }
  function catName(id) { var c = typeof id === 'string' ? catById(id) : id; return c.name || (c.key ? t('cat_' + c.key) : c.id); }
  function hasPos(f) { return f && f.lat != null && f.lon != null; }
  function coordsText(f) { return UT.fmtCoords(f.lat, f.lon, state.settings.coordFmt); }

  // Ikony (SVG, farba podľa textu). Ikony kategórií sú v ICONS (logic.js).
  var ICON_PATHS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/>',
    rotate: '<path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5"/><path d="M20 3.5v5h-5"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
    nav: '<path d="M12 2l7 19-7-4-7 4z"/>',
    locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>',
    route: '<circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/><path d="M7 19h8.5a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7H17"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    upload: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    cover: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 15l5-4 4 3 3-2 6 4"/>',
    arrow: '<path d="M12 3l6 16-6-4-6 4z"/>',
    mushroom: '<path d="M3 11a9 7 0 0 1 18 0z"/><path d="M9.5 11v7a2.5 2.5 0 0 0 5 0v-7"/>',
    tree: '<path d="M12 18v-5M12 13c-3.3 0-6-1.4-6-3.6 0-1.8 1.6-2.8 3-2.8 0-1.8 1.4-3.6 3-3.6s3 1.8 3 3.6c1.4 0 3 1 3 2.8 0 2.2-2.7 3.6-6 3.6z"/><path d="M5 18h14l-2 3H7z"/>',
    leaf: '<path d="M5 20c0-9 5-15 15-15 0 10-5 15-14 15"/><path d="M5 20l9-9"/>',
    berry: '<circle cx="8" cy="15" r="4"/><circle cx="16" cy="15" r="4"/><circle cx="12" cy="9" r="4"/><path d="M12 5V2l2-1"/>',
    flower: '<circle cx="12" cy="9" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="16" cy="9" r="2"/><circle cx="12" cy="13" r="2"/><circle cx="8" cy="9" r="2"/><path d="M12 15v7M12 19c-1.5-1.8-3.5-2.2-5-1.5"/>',
    herb: '<path d="M12 22V8"/><path d="M12 15c-4 0-6-3-6-6 3 0 6 2 6 6zM12 12c4 0 6-3 6-6-3 0-6 2-6 6z"/>',
    stone: '<path d="M4 15 7 8l6-3 6 4 2 7-5 4H8z"/><path d="M7 8l4 5 8-4M11 13l-3 7M11 13l5 7"/>',
    fish: '<path d="M4 12c3.5-4 7-5.5 10-5.5S19.5 9 21 12c-1.5 3-4 5.5-7 5.5S7.5 16 4 12z"/><path d="M4 12 2 8.5M4 12l-2 3.5"/><circle cx="16" cy="11" r=".8"/>',
    bird: '<path d="M3 13c4 0 6-2 8-6 2 3 4 4 7 4l3-2-1 4c-1 4-5 6-9 6-4 0-7-2-8-6z"/>',
    paw: '<circle cx="6.5" cy="10" r="1.8"/><circle cx="10" cy="6" r="1.8"/><circle cx="14.5" cy="6" r="1.8"/><circle cx="18" cy="10" r="1.8"/><path d="M8 17c0-3 2-5 4.3-5s4.5 2 4.5 5c0 2-2 3-4.5 3S8 19 8 17z"/>',
    star: '<path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'
  };
  function icon(name, cls) { return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICON_PATHS[name] || ICON_PATHS.pin) + '</svg>'; }
  function stars(n) { var s = ''; for (var i = 0; i < 5; i++) s += i < n ? '★' : '☆'; return s; }

  // ---------- Úložisko ----------
  function save() {
    var snap = JSON.parse(JSON.stringify(state));
    saveChain = saveChain.then(function () { return UTStore.saveState(snap); }).catch(function (e) { console.error(e); toast(t('errSave')); });
    return saveChain;
  }
  // Fotky: objectURL z Blobu v IndexedDB (cache na čas behu appky).
  var urlCache = {};
  function photoUrl(id) {
    if (urlCache[id]) return Promise.resolve(urlCache[id]);
    return UTStore.getPhoto(id).then(function (r) {
      if (!r || !(r.blob instanceof Blob)) return '';
      return (urlCache[id] = URL.createObjectURL(r.blob));
    });
  }
  function dropUrl(id) { if (urlCache[id]) { URL.revokeObjectURL(urlCache[id]); delete urlCache[id]; } }
  // Doplní obrázky do <img data-pid> v danom kontajneri.
  function hydrate(root) {
    root.querySelectorAll('img[data-pid]').forEach(function (img) {
      photoUrl(img.dataset.pid).then(function (u) { if (u) img.src = u; else img.remove(); }).catch(function () {});
    });
  }
  function dataUrlToBlob(d) {
    var m = /^data:([^;,]+);base64,(.*)$/.exec(d);
    if (!m) throw new Error('photo');
    var bin = atob(m[2]), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: m[1] });
  }
  function blobToB64(blob) {
    return blob.arrayBuffer().then(function (buf) {
      var b = new Uint8Array(buf), s = '', CH = 0x8000;
      for (var i = 0; i < b.length; i += CH) s += String.fromCharCode.apply(null, b.subarray(i, i + CH));
      return btoa(s);
    });
  }
  function b64ToBlob(b64, mime) {
    var bin = atob(b64), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  // ---------- Poloha ----------
  var geoOk = 'geolocation' in navigator;
  function geoErrText(e) { return e && e.code === 1 ? t('gpsDenied') : e && e.code === 3 ? t('gpsTimeout') : t('gpsUnavailable'); }
  // Jednorazové zistenie polohy (pre vzdialenosti v zozname).
  function locateOnce(quiet) {
    if (!geoOk) { if (!quiet) toast(t('gpsUnavailable')); return Promise.resolve(null); }
    return new Promise(function (resolve) {
      navigator.geolocation.getCurrentPosition(function (p) {
        here = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() };
        resolve(here);
      }, function (e) { if (!quiet) toast(geoErrText(e)); resolve(null); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
    });
  }

  // ---------- Dialóg ----------
  function openDialog(title, html, opts) {
    opts = opts || {};
    if (!opts.keepWork) stopDialogWork();
    $('dlg-title').textContent = title;
    dlgBody.innerHTML = html;
    dlgErr.hidden = true;
    dlgSubmit = opts.onSubmit || null;
    dlgClose = opts.onClose || null;
    $('dlg-actions').hidden = !opts.onSubmit;
    $('dlg-save').textContent = opts.saveText || t('save');
    dlg.dataset.kind = opts.kind || '';
    if (!dlg.open) dlg.showModal();
    dlgForm.scrollTop = 0;
  }
  function closeDialog() { stopDialogWork(); if (dlg.open) dlg.close(); }
  function stopDialogWork() {
    var f = dlgClose; dlgClose = null;
    if (f) try { f(); } catch (e) { console.error(e); }
  }
  // Udalosť close prichádza oneskorene: ak sa medzitým otvoril ďalší obsah (napr. detail po uložení), nič sa nemaže.
  dlg.addEventListener('close', function () { if (dlg.open) return; stopDialogWork(); dlgBody.innerHTML = ''; dlg.dataset.kind = ''; });
  $('dlg-x').addEventListener('click', closeDialog);
  $('dlg-cancel').addEventListener('click', closeDialog);
  dlgForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!dlgSubmit) return;
    var r = dlgSubmit();
    Promise.resolve(r).then(function (err) {
      if (err) { dlgErr.textContent = err; dlgErr.hidden = false; }
    }).catch(showError);
  });
  // Potvrdenie vo vlastnom okne. Vráti Promise<boolean>.
  var cdlg = $('cdlg');
  function confirmBox(msg, yesText) {
    return new Promise(function (resolve) {
      $('cdlg-msg').textContent = msg;
      $('cdlg-yes').textContent = yesText || t('delete');
      var done = function (v) { if (cdlg.open) cdlg.close(); $('cdlg-yes').onclick = null; $('cdlg-no').onclick = null; cdlg.oncancel = null; resolve(v); };
      $('cdlg-yes').onclick = function () { done(true); };
      $('cdlg-no').onclick = function () { done(false); };
      cdlg.oncancel = function () { done(false); };
      cdlg.showModal();
    });
  }

  // ---------- Vykreslenie ----------
  function setView(v) {
    if (view === 'map' && v !== 'map') stopMapGps();
    $('btn-add').hidden = false;
    view = v;
    main.dataset.tab = v;
    main.className = v === 'map' ? 'map-view' : '';
    document.querySelectorAll('#tabs button').forEach(function (b) {
      if (b.dataset.tab === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    render();
  }
  function render() {
    if (view === 'map') renderMap();
    else if (view === 'cats') renderCats();
    else if (view === 'tracks') renderTracks();
    else renderList();
  }

  function catChips(withCounts) {
    var counts = {};
    state.finds.forEach(function (f) { counts[f.cat] = (counts[f.cat] || 0) + 1; });
    var h = '<button type="button" class="chip' + (!filt.cats && !filt.fav ? ' on' : '') + '" data-fcat="">' + esc(t('filterAll')) + '</button>';
    h += '<button type="button" class="chip' + (filt.fav ? ' on' : '') + '" data-ffav style="--cc:var(--warn)">' + icon('heart') + esc(t('filterFav')) + '</button>';
    state.cats.forEach(function (c) {
      if (c.hidden || !counts[c.id]) return;
      var on = filt.cats && filt.cats.indexOf(c.id) >= 0;
      h += '<button type="button" class="chip' + (on ? ' on' : '') + '" data-fcat="' + esc(c.id) + '" style="--cc:' + esc(c.color) + '"><span class="dot"></span>' + esc(catName(c)) +
        (withCounts ? ' <span class="cnt">' + counts[c.id] + '</span>' : '') + '</button>';
    });
    return '<div class="chips">' + h + '</div>';
  }
  function onChipClick(e) {
    var fc = e.target.closest('[data-fcat]'), ff = e.target.closest('[data-ffav]');
    if (ff) { filt.fav = !filt.fav; render(); return true; }
    if (!fc) return false;
    var id = fc.dataset.fcat;
    if (!id) { filt.cats = null; filt.fav = false; }
    else {
      var list = filt.cats ? filt.cats.slice() : [];
      var i = list.indexOf(id);
      if (i >= 0) list.splice(i, 1); else list.push(id);
      filt.cats = list.length ? list : null;
    }
    render();
    return true;
  }
  function visibleFinds() {
    return UT.filterFinds(state.finds, { q: filt.q, cats: filt.cats, fav: filt.fav, sort: filt.sort, here: here }, catName);
  }

  function findRow(f) {
    var c = catById(f.cat);
    var dist = '';
    if (here && hasPos(f)) {
      var dd = UT.distance(here, f), br = UT.bearing(here, f);
      dist = '<div class="d">' + esc(fmtDist(dd)) + '<br><svg class="arrow ico" viewBox="0 0 24 24" style="transform:rotate(' + Math.round(br) + 'deg)" aria-hidden="true">' + ICON_PATHS.arrow + '</svg> ' + esc(t('dir' + UT.compassIndex(br))) + '</div>';
    } else if (!hasPos(f)) dist = '<div class="d">' + esc(t('noPosShort')) + '</div>';
    var sub = [catName(c), fmtDate(f.date), f.qty].filter(Boolean).join(' · ');
    return '<button type="button" class="find" data-open="' + esc(f.id) + '" style="--cc:' + esc(c.color) + '">' +
      '<span class="thumb">' + (f.photos.length ? '<img alt="" data-pid="' + esc(f.photos[0]) + '">' : icon(c.icon)) + '</span>' +
      '<span class="info"><span class="t">' + (f.fav ? '<span class="fav-mark">♥</span> ' : '') + esc(f.title || catName(c)) + '</span>' +
      '<span class="s">' + esc(sub) + '</span>' + (f.rating ? '<span class="stars">' + stars(f.rating) + '</span>' : '') + '</span>' + dist + '</button>';
  }

  function renderList() {
    if (!state.finds.length) {
      main.innerHTML = '<div class="card empty"><div class="big">' + icon('pin') + '</div><h2>' + esc(t('emptyTitle')) + '</h2><p class="muted" style="margin:8px 0 14px">' + esc(t('emptyText')) + '</p>' +
        '<button type="button" class="btn primary" data-act="add">' + icon('plus') + ' ' + esc(t('addFind')) + '</button></div>';
      return;
    }
    var list = visibleFinds();
    var sorts = [['date', 'sortDate'], ['dist', 'sortDist'], ['name', 'sortName'], ['rating', 'sortRating']];
    main.innerHTML =
      '<div class="toolbar"><input type="search" id="q" placeholder="' + esc(t('searchPh')) + '" aria-label="' + esc(t('searchPh')) + '" value="' + esc(filt.q) + '" autocomplete="off">' +
      '<select id="sort" aria-label="' + esc(t('sortLabel')) + '" style="width:auto">' + sorts.map(function (s) {
        return '<option value="' + s[0] + '"' + (filt.sort === s[0] ? ' selected' : '') + '>' + esc(t(s[1])) + '</option>';
      }).join('') + '</select></div>' + catChips(true) +
      '<div class="count-line muted"><span>' + esc(t('countFinds', { n: list.length, total: state.finds.length })) + '</span>' +
      (geoOk ? '<button type="button" class="btn small" data-act="locate-list">' + icon('locate') + ' ' + esc(here ? t('refreshPos') : t('showDistances')) + '</button>' : '') + '</div>' +
      '<div class="stack" id="finds">' + (list.length ? list.map(findRow).join('') : '<p class="muted empty">' + esc(t('noMatch')) + '</p>') + '</div>';
    hydrate(main);
  }

  // ---------- Detail nálezu ----------
  function openFind(id) {
    var f = findById(id);
    if (!f) return;
    var c = catById(f.cat);
    var rows = [];
    if (f.date) rows.push([t('fDate'), fmtDate(f.date) + (f.time ? ' ' + f.time : '')]);
    if (f.qty) rows.push([t('fQty'), f.qty]);
    if (f.rating) rows.push([t('fRating'), '<span class="stars">' + stars(f.rating) + '</span>', true]);
    if (hasPos(f)) {
      rows.push([t('fCoords'), '<span class="coords">' + esc(coordsText(f)) + '</span>', true]);
      if (f.acc != null) rows.push([t('fAccuracy'), '± ' + fmtDist(f.acc)]);
      if (f.alt != null) rows.push([t('fAltitude'), t('unitM', { n: fmtNum(f.alt, 0) })]);
      if (here) rows.push([t('fFromYou'), fmtDist(UT.distance(here, f)) + ' · ' + t('dir' + UT.compassIndex(UT.bearing(here, f)))]);
    }
    var gal = f.photos.length ? '<div class="gallery' + (f.photos.length > 1 ? ' multi' : '') + '">' + f.photos.map(function (p, i) {
      return '<button type="button" data-view-photo="' + i + '" aria-label="' + esc(t('photoOpen')) + '"><img alt="" data-pid="' + esc(p) + '"></button>';
    }).join('') + '</div>' : '';
    var html = '<div class="detail-head" style="--cc:' + esc(c.color) + '"><div style="flex:1;min-width:0"><span class="cat-badge">' + icon(c.icon) + esc(catName(c)) + '</span>' +
      '<h2>' + esc(f.title || catName(c)) + '</h2></div>' +
      '<button type="button" class="btn icon" data-act="fav" data-id="' + esc(f.id) + '" aria-pressed="' + f.fav + '" aria-label="' + esc(t('favToggle')) + '" title="' + esc(t('favToggle')) + '" style="color:' + (f.fav ? 'var(--warn)' : 'var(--muted)') + '">' + (f.fav ? '♥' : '♡') + '</button></div>' +
      gal +
      '<dl class="kv">' + rows.map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + (r[2] ? r[1] : esc(r[1])) + '</dd>'; }).join('') + '</dl>' +
      (f.note ? '<p class="note-text">' + esc(f.note) + '</p>' : '') +
      (hasPos(f) ? '<div class="btn-row"><button type="button" class="btn primary" data-act="navigate" data-id="' + esc(f.id) + '">' + icon('nav') + ' ' + esc(t('navigate')) + '</button>' +
        '<button type="button" class="btn" data-act="show-on-map" data-id="' + esc(f.id) + '">' + icon('map') + ' ' + esc(t('showOnMap')) + '</button></div>' +
        '<div class="btn-row">' + extMapLink(f) +
        '<button type="button" class="btn" data-act="copy-coords" data-id="' + esc(f.id) + '">' + icon('copy') + ' ' + esc(t('copyCoords')) + '</button></div>'
        : '<p class="muted">' + esc(t('noPosLong')) + '</p>') +
      '<div class="btn-row"><button type="button" class="btn" data-act="edit" data-id="' + esc(f.id) + '">' + icon('edit') + ' ' + esc(t('edit')) + '</button>' +
      '<button type="button" class="btn danger" data-act="delete" data-id="' + esc(f.id) + '">' + icon('trash') + ' ' + esc(t('delete')) + '</button></div>';
    openDialog(t('findDetail'), html, { kind: 'detail' });
    dlg.dataset.find = f.id;
    hydrate(dlgBody);
  }
  // Odkaz do aplikácie Mapy v telefóne (geo:) alebo na OpenStreetMap v prehliadači – otvorí sa len na klik.
  function extMapLink(f) {
    var android = NATIVE || /android/i.test(navigator.userAgent);
    var href = android ? UT.geoUri(f.lat, f.lon) : UT.osmUrl(f.lat, f.lon);
    return '<a class="btn" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + icon('external') + ' ' + esc(t('openInMaps')) + '</a>';
  }
  function copyText(s) {
    var done = function () { toast(t('copied')); };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(s).then(done, function () { fallbackCopy(s); done(); });
    fallbackCopy(s); done();
  }
  function fallbackCopy(s) {
    var ta = document.createElement('textarea');
    ta.value = s; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    (dlg.open ? dlgBody : document.body).appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { /* nič */ }
    ta.remove();
  }
  function deleteFind(id) {
    var f = findById(id);
    if (!f) return;
    confirmBox(t('confirmDeleteFind', { name: f.title || catName(f.cat) })).then(function (ok) {
      if (!ok) return;
      state.finds = state.finds.filter(function (x) { return x.id !== id; });
      f.photos.forEach(function (p) { dropUrl(p); UTStore.deletePhoto(p).catch(function () {}); });
      save();
      closeDialog();
      render();
      toast(t('deleted'));
    });
  }

  // Prehliadač fotky s priblížením (dva prsty, dvojité ťuknutie, koliesko).
  function openViewer(fid, idx) {
    var f = findById(fid);
    if (!f || !f.photos[idx]) return;
    openDialog(f.title || catName(f.cat), '<div class="viewer"><div class="prev"><img alt="" data-pid="' + esc(f.photos[idx]) + '"></div>' +
      '<p class="muted small-note" style="text-align:center;margin-top:6px">' + esc(t('zoomHint')) + (f.photos.length > 1 ? ' · ' + (idx + 1) + ' / ' + f.photos.length : '') + '</p>' +
      '<div class="photo-btns">' + (f.photos.length > 1 ? '<button type="button" class="btn small" data-viewer="' + ((idx + f.photos.length - 1) % f.photos.length) + '">‹</button><button type="button" class="btn small" data-viewer="' + ((idx + 1) % f.photos.length) + '">›</button>' : '') +
      '<button type="button" class="btn small" data-act="open" data-id="' + esc(f.id) + '">' + icon('back') + ' ' + esc(t('back')) + '</button></div></div>', { kind: 'viewer' });
    dlg.dataset.find = f.id;
    hydrate(dlgBody);
    initZoom(dlgBody.querySelector('.prev'));
  }
  var ZOOM_MAX = 6;
  function initZoom(prev) {
    if (!prev) return;
    var s = 1, x = 0, y = 0, pts = {}, g = null;
    function img() { return prev.querySelector('img'); }
    function local(p) { var r = prev.getBoundingClientRect(), q = r.width / (prev.offsetWidth || 1) || 1; return { x: (p.x - r.left) / q - prev.offsetWidth / 2, y: (p.y - r.top) / q - prev.offsetHeight / 2 }; }
    function apply(anim) {
      var im = img(); if (!im) return;
      if (s <= 1.001) { s = 1; x = 0; y = 0; }
      var mx = Math.max(0, (im.offsetWidth * s - prev.offsetWidth) / 2), my = Math.max(0, (im.offsetHeight * s - prev.offsetHeight) / 2);
      x = Math.min(mx, Math.max(-mx, x)); y = Math.min(my, Math.max(-my, y));
      im.style.transition = anim ? 'transform .2s ease-out' : 'none';
      im.style.transform = s === 1 ? '' : 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')';
    }
    function zoomAt(ns, c, anim) { ns = Math.min(ZOOM_MAX, Math.max(1, ns)); x = c.x - (c.x - x) * ns / s; y = c.y - (c.y - y) * ns / s; s = ns; apply(anim); }
    function mid() { var a = Object.keys(pts).map(function (i) { return pts[i]; }); return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1 }; }
    function begin() {
      var n = Object.keys(pts).length;
      if (n >= 2) { var m = mid(), c = local(m); g = { pinch: true, d: m.d, s: s, u: { x: (c.x - x) / s, y: (c.y - y) / s } }; }
      else if (n === 1) { var p = pts[Object.keys(pts)[0]]; g = { pinch: false, px: p.x, py: p.y, x: x, y: y }; }
      else g = null;
    }
    prev.addEventListener('pointerdown', function (e) { pts[e.pointerId] = { x: e.clientX, y: e.clientY }; try { prev.setPointerCapture(e.pointerId); } catch (er) { /* nič */ } begin(); });
    prev.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId] || !g) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (g.pinch && Object.keys(pts).length >= 2) {
        var m = mid(), c = local(m);
        s = Math.min(ZOOM_MAX, Math.max(1, g.s * m.d / g.d)); x = c.x - g.u.x * s; y = c.y - g.u.y * s; apply(false);
      } else if (!g.pinch && s > 1) { x = g.x + (e.clientX - g.px); y = g.y + (e.clientY - g.py); apply(false); }
    });
    function up(e) { if (!pts[e.pointerId]) return; delete pts[e.pointerId]; begin(); }
    prev.addEventListener('pointerup', up);
    prev.addEventListener('pointercancel', up);
    prev.addEventListener('dblclick', function (e) { if (s > 1) { s = 1; apply(true); } else zoomAt(2.5, local({ x: e.clientX, y: e.clientY }), true); });
    prev.addEventListener('wheel', function (e) { e.preventDefault(); zoomAt(s * (e.deltaY < 0 ? 1.2 : 1 / 1.2), local({ x: e.clientX, y: e.clientY }), false); }, { passive: false });
  }

  // ---------- Formulár nálezu ----------
  // draft: rozpracovaný nález; photos = [{ id, src, dirty }] (src je data URL alebo objectURL).
  var draft = null;
  var gps = null; // { watch, best, started, timer }

  function openEditor(id, preset) {
    var f = id ? findById(id) : null;
    var now = new Date();
    draft = f ? JSON.parse(JSON.stringify(f)) : {
      id: null, cat: (preset && preset.cat) || getPref('lastCat') || state.cats[0].id, title: '', date: UT.isoDate(now), time: UT.hhmm(now),
      lat: null, lon: null, acc: null, alt: null, qty: '', rating: 0, note: '', fav: false, photos: []
    };
    if (!findCatOk(draft.cat)) draft.cat = state.cats[0].id;
    draft.photos = (f ? f.photos : []).map(function (p) { return { id: p, src: '', dirty: false }; });
    draft.origPhotos = f ? f.photos.slice() : [];
    draft.exif = null;
    Promise.all(draft.photos.map(function (p) { return photoUrl(p.id).then(function (u) { p.src = u; }); })).then(function () {
      draft.photos = draft.photos.filter(function (p) { return p.src; });
      showEditor();
      // Nový nález: poloha sa začne zisťovať hneď (najčastejšie sa zapisuje priamo na mieste).
      if (!f && geoOk && getPref('autoGps') !== false && !preset) startGps();
    }).catch(showError);
  }
  function findCatOk(id) { return state.cats.some(function (c) { return c.id === id; }); }

  function showEditor() {
    var d = draft;
    var html =
      '<fieldset><legend>' + esc(t('fCategory')) + '</legend><div class="cat-pick">' + state.cats.map(function (c) {
        return '<button type="button" class="chip' + (c.id === d.cat ? ' on' : '') + '" data-pick-cat="' + esc(c.id) + '" style="--cc:' + esc(c.color) + '">' + icon(c.icon) + esc(catName(c)) + '</button>';
      }).join('') + '</div></fieldset>' +
      '<label>' + esc(t('fTitle')) + '<input name="title" maxlength="80" value="' + esc(d.title) + '" placeholder="' + esc(t('fTitlePh')) + '" autocomplete="off"></label>' +
      '<fieldset><legend>' + esc(t('fPhotos')) + '</legend><div class="photo-strip" id="ph-strip">' + photoStripHtml() + '</div>' +
      '<p class="muted small-note" style="margin-top:4px">' + esc(t('photosHint')) + '</p></fieldset>' +
      '<fieldset class="gps-box"><legend style="margin:0">' + esc(t('fPosition')) + '</legend>' +
      '<input name="coords" id="f-coords" inputmode="text" autocomplete="off" placeholder="' + esc(t('coordsPh')) + '" value="' + esc(hasPos(d) ? coordsText(d) : '') + '">' +
      '<div class="acc" id="gps-acc">' + gpsLine() + '</div>' +
      '<div class="stack inline">' +
      (geoOk ? '<button type="button" class="btn small" id="gps-btn">' + icon('locate') + ' ' + esc(t('gpsMeasure')) + '</button>' : '') +
      '<button type="button" class="btn small" id="gps-stop" hidden>' + icon('check') + ' ' + esc(t('gpsUse')) + '</button>' +
      '<button type="button" class="btn small" id="exif-btn"' + (d.exif ? '' : ' hidden') + '>' + icon('image') + ' ' + esc(t('gpsFromPhoto')) + '</button>' +
      '<button type="button" class="btn small" id="gps-clear"' + (hasPos(d) ? '' : ' hidden') + '>' + icon('close') + ' ' + esc(t('gpsClear')) + '</button></div>' +
      '<p class="muted small-note">' + esc(t('coordsHint')) + '</p></fieldset>' +
      '<div class="two"><label>' + esc(t('fDate')) + '<input type="date" name="date" value="' + esc(d.date) + '"></label>' +
      '<label>' + esc(t('fTime')) + '<input type="time" name="time" value="' + esc(d.time) + '"></label></div>' +
      '<label>' + esc(t('fQty')) + '<input name="qty" maxlength="40" value="' + esc(d.qty) + '" placeholder="' + esc(t('fQtyPh')) + '" autocomplete="off"></label>' +
      '<fieldset><legend>' + esc(t('fRating')) + '</legend><div class="rating" id="rating">' + [1, 2, 3, 4, 5].map(function (n) {
        return '<button type="button" data-rate="' + n + '" class="' + (n <= d.rating ? 'on' : '') + '" aria-label="' + esc(t('ratingN', { n: n })) + '">★</button>';
      }).join('') + '</div></fieldset>' +
      '<label class="check-row"><input type="checkbox" name="fav"' + (d.fav ? ' checked' : '') + '> ' + esc(t('fFav')) + '</label>' +
      '<label>' + esc(t('fNote')) + '<textarea name="note" maxlength="4000" placeholder="' + esc(t('fNotePh')) + '">' + esc(d.note) + '</textarea></label>';
    var isNew = !d.id;
    photoIdx = -1;
    // Návrat z úpravy fotky nezastaví prebiehajúce meranie polohy.
    openDialog(isNew ? t('newFind') : t('editFind'), html, { kind: 'editor', onSubmit: submitEditor, onClose: function () { stopGps(); }, keepWork: dlg.open && dlg.dataset.kind === 'editor' });
    dlgBody.querySelector('#f-coords').addEventListener('change', onCoordsInput);
  }
  function photoStripHtml() {
    var d = draft;
    return d.photos.map(function (p, i) {
      return '<button type="button" class="ph" data-edit-photo="' + i + '" aria-label="' + esc(t('photoEdit')) + '"><img alt="" src="' + esc(p.src) + '">' + (i === 0 && d.photos.length > 1 ? '<span class="cover">' + esc(t('cover')) + '</span>' : '') + '</button>';
    }).join('') + (d.photos.length < UT.MAX_PHOTOS ?
      '<label class="add">' + icon('camera') + esc(t('photoCamera')) + '<input type="file" accept="image/*" capture="environment" data-photo-in hidden></label>' +
      '<label class="add">' + icon('image') + esc(t('photoGallery')) + '<input type="file" accept="image/*" multiple data-photo-in hidden></label>' : '');
  }
  // Prenesie hodnoty z polí formulára do draftu (pred prepnutím na úpravu fotky).
  function readEditor() {
    var el = dlgForm.elements;
    if (!el.title) return;
    draft.title = el.title.value;
    draft.date = el.date.value;
    draft.time = el.time.value;
    draft.qty = el.qty.value;
    draft.note = el.note.value;
    draft.fav = el.fav.checked;
  }
  function gpsLine() {
    var d = draft;
    if (gps && gps.watch != null) {
      var b = gps.best;
      if (!b) return '<span class="muted">' + esc(t('gpsSearching')) + '</span>';
      return '<span class="' + accClass(b.acc) + '">' + esc(t('gpsLive', { acc: fmtDist(b.acc), n: gps.count })) + '</span>';
    }
    if (!hasPos(d)) return '<span class="muted">' + esc(t('gpsNone')) + '</span>';
    return d.acc != null ? '<span class="' + accClass(d.acc) + '">' + esc(t('gpsAccuracy', { acc: fmtDist(d.acc) })) + '</span>' : '<span class="muted">' + esc(t('gpsManual')) + '</span>';
  }
  function accClass(a) { return a <= 10 ? 'good' : a <= 30 ? 'mid' : 'bad'; }
  function refreshGpsUi() {
    var a = dlgBody.querySelector('#gps-acc');
    if (!a) return;
    a.innerHTML = gpsLine();
    var running = gps && gps.watch != null;
    var bt = dlgBody.querySelector('#gps-btn'), st = dlgBody.querySelector('#gps-stop'), cl = dlgBody.querySelector('#gps-clear'), ex = dlgBody.querySelector('#exif-btn');
    if (bt) bt.hidden = running;
    if (st) st.hidden = !running || !gps.best;
    if (cl) cl.hidden = running || !hasPos(draft);
    if (ex) ex.hidden = !draft.exif;
    var inp = dlgBody.querySelector('#f-coords');
    if (inp && document.activeElement !== inp) inp.value = hasPos(draft) ? coordsText(draft) : '';
  }
  // Meranie polohy: sleduje GPS, ponecháva najpresnejšie meranie; skončí pri presnosti do 5 m, po 60 s alebo tlačidlom.
  function startGps() {
    if (!geoOk) return;
    stopGps();
    gps = { watch: null, best: null, count: 0, started: Date.now(), timer: null };
    gps.watch = navigator.geolocation.watchPosition(function (p) {
      if (!gps) return;
      gps.count++;
      var c = p.coords;
      if (!gps.best || c.accuracy <= gps.best.acc) gps.best = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude };
      here = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, at: Date.now() };
      useGpsBest(false);
      if (gps.best.acc <= 5) stopGps();
      refreshGpsUi();
    }, function (e) {
      toast(geoErrText(e));
      stopGps();
      refreshGpsUi();
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    gps.timer = setTimeout(function () { stopGps(); refreshGpsUi(); }, 60000);
    refreshGpsUi();
  }
  function useGpsBest() {
    if (!gps || !gps.best || !draft) return;
    var b = gps.best;
    draft.lat = Math.round(b.lat * 1e7) / 1e7; draft.lon = Math.round(b.lon * 1e7) / 1e7;
    draft.acc = Math.round(b.acc);
    draft.alt = b.alt != null && isFinite(b.alt) ? Math.round(b.alt) : null;
  }
  function stopGps() {
    if (!gps) return;
    if (gps.watch != null && geoOk) navigator.geolocation.clearWatch(gps.watch);
    clearTimeout(gps.timer);
    gps.watch = null;
    gps = null;
  }
  function onCoordsInput(e) {
    var v = e.target.value.trim();
    if (!v) { draft.lat = draft.lon = draft.acc = draft.alt = null; refreshGpsUi(); return; }
    var p = UT.parseCoords(v);
    if (!p) { dlgErr.textContent = t('coordsBad'); dlgErr.hidden = false; return; }
    dlgErr.hidden = true;
    stopGps();
    draft.lat = p.lat; draft.lon = p.lon; draft.acc = null; draft.alt = null;
    refreshGpsUi();
  }
  function submitEditor() {
    readEditor();
    var inp = dlgBody.querySelector('#f-coords');
    if (inp && inp.value.trim() && !UT.parseCoords(inp.value) && !(hasPos(draft) && inp.value === coordsText(draft))) return t('coordsBad');
    if (inp && !inp.value.trim() && !(gps && gps.best)) { draft.lat = draft.lon = draft.acc = draft.alt = null; }
    if (gps && gps.best) { useGpsBest(); stopGps(); }
    if (draft.date && !UT.parseISO(draft.date)) return t('dateBad');
    var d = draft, now = Date.now(), isNew = !d.id;
    var id = d.id || UT.newId();
    // Fotky: nové a upravené sa uložia, odstránené zmažú.
    var keep = d.photos.map(function (p) { return p.id; });
    var jobs = d.photos.filter(function (p) { return p.dirty; }).map(function (p) {
      var blob = dataUrlToBlob(p.src);
      dropUrl(p.id);
      return UTStore.putPhoto({ id: p.id, blob: blob, mime: blob.type });
    });
    return Promise.all(jobs).then(function () {
      d.origPhotos.forEach(function (pid) { if (keep.indexOf(pid) < 0) { dropUrl(pid); UTStore.deletePhoto(pid).catch(function () {}); } });
      var old = findById(id);
      var rec = UT.cleanFind({
        id: id, cat: d.cat, title: d.title, date: d.date, time: d.time, lat: d.lat, lon: d.lon, acc: d.acc, alt: d.alt,
        qty: d.qty, rating: d.rating, note: d.note, fav: d.fav, photos: keep, created: old ? old.created : now, updated: now
      }, state.cats.map(function (c) { return c.id; }));
      if (old) state.finds[state.finds.indexOf(old)] = rec; else state.finds.push(rec);
      setPref('lastCat', d.cat);
      save();
      draft = null;
      closeDialog();
      render();
      toast(isNew ? t('savedNew') : t('saved'));
      if (isNew) openFind(id);
      return null;
    });
  }

  // Pridanie fotiek: GPS a dátum z EXIF (ak sú), zmenšenie, potom rovno orezanie.
  function addPhotos(files) {
    readEditor();
    var list = Array.prototype.slice.call(files || [], 0, UT.MAX_PHOTOS - draft.photos.length);
    if (!list.length) return;
    var chain = Promise.resolve(), added = [];
    list.forEach(function (file) {
      chain = chain.then(function () {
        if (!/^image\//.test(file.type)) throw new Error('photo');
        return file.slice(0, 256 * 1024).arrayBuffer().then(function (buf) {
          var ex = UT.exifGps(buf);
          if (ex) draft.exif = ex;
          return shrinkImage(file, 1600);
        }).then(function (data) {
          var p = { id: UT.newId(), src: data, dirty: true };
          draft.photos.push(p); added.push(p);
        });
      });
    });
    chain.then(function () {
      // Nález ešte bez polohy: použije sa poloha z fotky.
      if (draft.exif && !hasPos(draft) && !(gps && gps.best)) { applyExif(); toast(t('gpsTakenFromPhoto')); }
      if (added.length === 1) editPhoto(draft.photos.indexOf(added[0]), true);
      else showEditor();
    }).catch(function (e) { showEditor(); showError(e); });
  }
  function applyExif() {
    var x = draft.exif;
    if (!x) return;
    stopGps();
    draft.lat = x.lat; draft.lon = x.lon; draft.acc = null; draft.alt = x.alt != null ? x.alt : null;
    if (x.date) { draft.date = x.date; if (x.time) draft.time = x.time; }
  }
  function shrinkImage(file, max) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('photo')); };
      img.src = url;
    });
  }
  function rotateImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas');
        c.width = img.naturalHeight; c.height = img.naturalWidth;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.translate(c.width, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(img, 0, 0);
        resolve(c.toDataURL('image/jpeg', 0.9));
      };
      img.onerror = function () { reject(new Error('photo')); };
      img.src = src;
    });
  }

  // Úprava jednej fotky v rámci formulára: otočiť, orezať, titulná, odstrániť.
  var photoIdx = -1;
  function editPhoto(i, cropNow) {
    photoIdx = i;
    var p = draft.photos[i];
    if (!p) { showEditor(); return; }
    $('dlg-title').textContent = t('photoEdit');
    $('dlg-actions').hidden = true;
    dlgErr.hidden = true;
    dlgBody.innerHTML = '<div class="photo-edit stack"><div class="prev"><img alt="" src="' + esc(p.src) + '"></div>' +
      '<div class="photo-btns">' +
      '<button type="button" class="btn small" data-ph="rotate">' + icon('rotate') + ' ' + esc(t('photoRotate')) + '</button>' +
      '<button type="button" class="btn small" data-ph="crop">' + icon('crop') + ' ' + esc(t('photoCrop')) + '</button>' +
      (i > 0 ? '<button type="button" class="btn small" data-ph="cover">' + icon('cover') + ' ' + esc(t('photoCover')) + '</button>' : '') +
      '<button type="button" class="btn small danger" data-ph="remove">' + icon('trash') + ' ' + esc(t('photoRemove')) + '</button></div>' +
      '<button type="button" class="btn primary block" data-ph="done">' + icon('check') + ' ' + esc(t('done')) + '</button></div>' +
      '<div class="photo-crop stack" hidden></div>';
    initZoom(dlgBody.querySelector('.prev'));
    if (cropNow) startCrop(p.src);
  }
  function setPhotoSrc(src) {
    var p = draft.photos[photoIdx];
    p.src = src; p.dirty = true;
    editPhoto(photoIdx);
  }
  function startCrop(src) {
    var ed = dlgBody.querySelector('.photo-crop');
    dlgBody.querySelector('.photo-edit').hidden = true;
    ed.hidden = false;
    ed.innerHTML = '<p class="muted small-note">' + esc(t('cropHint')) + '</p>' +
      '<div class="crop-stage"><img src="' + esc(src) + '" alt="" draggable="false"><div class="crop-box">' +
      ['nw', 'ne', 'sw', 'se'].map(function (h) { return '<i data-h="' + h + '"></i>'; }).join('') + '</div></div>' +
      '<div class="photo-btns"><button type="button" class="btn small primary" data-ph="crop-ok">' + icon('check') + ' ' + esc(t('cropApply')) + '</button>' +
      '<button type="button" class="btn small" data-ph="crop-rotate">' + icon('rotate') + ' ' + esc(t('photoRotate')) + '</button>' +
      '<button type="button" class="btn small" data-ph="crop-cancel">' + esc(t('cropSkip')) + '</button></div>';
    var r = { x: 0, y: 0, w: 1, h: 1 }, stage = ed.querySelector('.crop-stage'), cb = ed.querySelector('.crop-box');
    ed._crop = r;
    function place() { cb.style.left = r.x * 100 + '%'; cb.style.top = r.y * 100 + '%'; cb.style.width = r.w * 100 + '%'; cb.style.height = r.h * 100 + '%'; }
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    var mode = null, sx, sy, W, H, o;
    stage.addEventListener('pointerdown', function (e) {
      var h = e.target.closest('[data-h]');
      mode = h ? h.dataset.h : (e.target.closest('.crop-box') ? 'move' : null);
      if (!mode) return;
      e.preventDefault();
      var rc = stage.getBoundingClientRect();
      W = rc.width; H = rc.height; sx = e.clientX; sy = e.clientY; o = { x: r.x, y: r.y, w: r.w, h: r.h };
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', function (e) {
      if (!mode) return;
      var dx = (e.clientX - sx) / W, dy = (e.clientY - sy) / H, m = 0.08;
      if (mode === 'move') { r.x = clamp(o.x + dx, 0, 1 - o.w); r.y = clamp(o.y + dy, 0, 1 - o.h); }
      else {
        var x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
        if (mode.indexOf('w') >= 0) x1 = clamp(o.x + dx, 0, x2 - m);
        if (mode.indexOf('e') >= 0) x2 = clamp(o.x + o.w + dx, x1 + m, 1);
        if (mode.indexOf('n') >= 0) y1 = clamp(o.y + dy, 0, y2 - m);
        if (mode.indexOf('s') >= 0) y2 = clamp(o.y + o.h + dy, y1 + m, 1);
        r.x = x1; r.y = y1; r.w = x2 - x1; r.h = y2 - y1;
      }
      place();
    });
    stage.addEventListener('pointerup', function () { mode = null; });
    stage.addEventListener('pointercancel', function () { mode = null; });
    place();
  }
  function applyCrop() {
    var ed = dlgBody.querySelector('.photo-crop'), r = ed._crop, img = ed.querySelector('img');
    if (!img.complete || !img.naturalWidth) return;
    if (r.x < 0.001 && r.y < 0.001 && r.w > 0.999 && r.h > 0.999) { setPhotoSrc(img.src); return; }
    var sw = img.naturalWidth * r.w, sh = img.naturalHeight * r.h, k = Math.min(1, 1600 / Math.max(sw, sh));
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, img.naturalWidth * r.x, img.naturalHeight * r.y, sw, sh, 0, 0, c.width, c.height);
    setPhotoSrc(c.toDataURL('image/jpeg', 0.88));
  }
  function onPhotoAction(a) {
    var p = draft.photos[photoIdx];
    if (a === 'done') { showEditor(); return; }
    if (!p) return;
    if (a === 'rotate') rotateImage(p.src).then(setPhotoSrc).catch(showError);
    else if (a === 'crop') startCrop(p.src);
    else if (a === 'crop-ok') applyCrop();
    else if (a === 'crop-rotate') {
      var cimg = dlgBody.querySelector('.crop-stage img');
      rotateImage(cimg.src).then(function (d) { p.src = d; p.dirty = true; startCrop(d); }).catch(showError);
    }
    else if (a === 'crop-cancel') {
      // Ak sa pri orezaní fotka otočila, zmena ostane.
      editPhoto(photoIdx);
    }
    else if (a === 'cover') { draft.photos.splice(photoIdx, 1); draft.photos.unshift(p); showEditor(); }
    else if (a === 'remove') { draft.photos.splice(photoIdx, 1); showEditor(); }
  }

  // ---------- Navigácia k nálezu (vzdialenosť a smer, kompas) ----------
  var navState = null;
  function openNavigate(id) {
    var f = findById(id);
    if (!f || !hasPos(f)) return;
    var c = catById(f.cat);
    openDialog(t('navTitle'), '<div class="compass">' +
      '<div class="muted">' + esc(f.title || catName(c)) + '</div>' +
      '<div class="dial"><div class="rose" id="nv-rose"><svg viewBox="0 0 220 220" aria-hidden="true"><text x="110" y="22" text-anchor="middle" font-weight="800" font-size="16" fill="var(--danger)">N</text>' +
      '<text x="204" y="116" text-anchor="middle" font-size="13" fill="var(--muted)">E</text><text x="110" y="210" text-anchor="middle" font-size="13" fill="var(--muted)">S</text><text x="16" y="116" text-anchor="middle" font-size="13" fill="var(--muted)">W</text></svg></div>' +
      '<div class="needle" id="nv-needle"><svg viewBox="0 0 220 220" aria-hidden="true"><path d="M110 30 L132 140 L110 124 L88 140 Z" fill="' + esc(c.color) + '" stroke="var(--fg)" stroke-width="2" stroke-linejoin="round"/><circle cx="110" cy="110" r="6" fill="var(--fg)"/></svg></div></div>' +
      '<div class="dist" id="nv-dist">…</div><div class="sub" id="nv-sub">' + esc(t('gpsSearching')) + '</div>' +
      '<div class="sub" id="nv-hint"></div>' +
      '<div class="btn-row" style="width:100%">' + extMapLink(f) + '<button type="button" class="btn" data-act="open" data-id="' + esc(f.id) + '">' + icon('back') + ' ' + esc(t('back')) + '</button></div></div>',
    { kind: 'nav', onClose: stopNavigate });
    navState = { f: f, heading: null, watch: null, pos: null };
    if (geoOk) {
      navState.watch = navigator.geolocation.watchPosition(function (p) {
        if (!navState) return;
        navState.pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
        here = { lat: navState.pos.lat, lon: navState.pos.lon, acc: navState.pos.acc, at: Date.now() };
        updateNavigate();
      }, function (e) { var s = $('nv-sub'); if (s) s.textContent = geoErrText(e); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    } else $('nv-sub').textContent = t('gpsUnavailable');
    startCompass();
  }
  function onOrient(e) {
    if (!navState) return;
    var h = null;
    if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
    else if (e.absolute && e.alpha != null) h = (360 - e.alpha) % 360;
    if (h == null) return;
    var so = screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : 0;
    navState.heading = (h + so + 360) % 360;
    updateNavigate();
  }
  function startCompass() {
    var add = function () {
      window.addEventListener('deviceorientationabsolute', onOrient);
      window.addEventListener('deviceorientation', onOrient);
    };
    // iPhone: povolenie kompasu sa pýta na klik (ťuknutím na ciferník)
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
      var hint = $('nv-hint');
      if (hint) hint.textContent = t('compassTap');
      var dial = dlgBody.querySelector('.dial');
      dial.addEventListener('click', function () {
        DeviceOrientationEvent.requestPermission().then(function (r) { if (r === 'granted') { add(); if (hint) hint.textContent = ''; } }).catch(function () {});
      }, { once: true });
    } else add();
  }
  function updateNavigate() {
    var n = navState;
    if (!n || !n.pos) return;
    var d = UT.distance(n.pos, n.f), b = UT.bearing(n.pos, n.f);
    $('nv-dist').textContent = fmtDist(d);
    $('nv-sub').textContent = t('navSub', { dir: t('dir' + UT.compassIndex(b)), deg: Math.round(b), acc: fmtDist(n.pos.acc) });
    var rose = $('nv-rose'), needle = $('nv-needle'), hint = $('nv-hint');
    if (n.heading != null) {
      rose.style.transform = 'rotate(' + (-n.heading) + 'deg)';
      needle.style.transform = 'rotate(' + (b - n.heading) + 'deg)';
      if (hint && hint.textContent === t('compassNone')) hint.textContent = '';
    } else {
      rose.style.transform = '';
      needle.style.transform = 'rotate(' + b + 'deg)';
      if (hint && !hint.textContent) hint.textContent = t('compassNone');
    }
    if (d <= Math.max(8, n.pos.acc)) $('nv-sub').textContent = t('navArrived', { acc: fmtDist(n.pos.acc) });
  }
  function stopNavigate() {
    if (!navState) return;
    if (navState.watch != null && geoOk) navigator.geolocation.clearWatch(navState.watch);
    window.removeEventListener('deviceorientationabsolute', onOrient);
    window.removeEventListener('deviceorientation', onOrient);
    navState = null;
  }

  // ---------- Mapa (vlastná, bez mapového podkladu – nič sa nesťahuje z cudzích serverov) ----------
  // Pohľad: stred v súradniciach Web Mercator (0–1) a veľkosť sveta v pixeloch.
  var mapV = null;           // { cx, cy, world }
  var mapSel = null;         // id vybraného nálezu
  var mapGps = null;         // id sledovania polohy na mape
  var mapCanvas = null, mapPts = [];
  var MIN_WORLD = 256, MAX_WORLD = 256 * Math.pow(2, 22);

  function renderMap() {
    var withPos = state.finds.filter(hasPos).length;
    main.innerHTML = '<div class="map-wrap" id="map-wrap"><canvas id="map-c"></canvas>' +
      '<div class="map-top">' + catChips(false) + '</div>' +
      '<div class="map-ctrl">' +
      '<button type="button" class="btn" data-map="in" aria-label="' + esc(t('zoomIn')) + '">+</button>' +
      '<button type="button" class="btn" data-map="out" aria-label="' + esc(t('zoomOut')) + '">−</button>' +
      '<button type="button" class="btn" data-map="base" aria-label="' + esc(t('baseDownload')) + '" title="' + esc(t('baseDownload')) + '">' + icon('download') + '</button>' +
      '<button type="button" class="btn" data-map="fit" aria-label="' + esc(t('mapFit')) + '" title="' + esc(t('mapFit')) + '">' + icon('fit') + '</button>' +
      ((NATIVE || geoOk) ? '<button type="button" class="btn' + (rec ? ' rec' : '') + '" data-map="rec" aria-label="' + esc(rec ? t('trkStop') : t('trkRecord')) + '" title="' + esc(rec ? t('trkStop') : t('trkRecord')) + '">' + icon(rec ? 'stop' : 'route') + '</button>' : '') +
      (geoOk ? '<button type="button" class="btn' + (mapGps != null ? ' on' : '') + '" data-map="me" aria-label="' + esc(t('mapMe')) + '" title="' + esc(t('mapMe')) + '">' + icon('locate') + '</button>' : '') +
      '</div><div class="map-note" id="map-note"></div><div class="map-pop" id="map-pop" hidden></div></div>';
    mapCanvas = $('map-c');
    var wrap = $('map-wrap');
    bindMap(wrap);
    if (!mapV) fitMap(true);
    var meBtn = wrap.querySelector('[data-map="me"]');
    if (meBtn) meBtn.classList.toggle('on', mapGps != null);
    sizeMap();
    renderPop();
    $('map-note').textContent = (withPos < state.finds.length ? t('mapNoteMissing', { n: state.finds.length - withPos }) + ' ' : '') +
      (areas.length ? t('mapNoteBase') + ' ' + OSM_ATTR : t('mapNote'));
  }
  function sizeMap() {
    if (!mapCanvas) return;
    var r = mapCanvas.getBoundingClientRect(), k = window.devicePixelRatio || 1;
    mapCanvas.width = Math.max(1, Math.round(r.width * k)); mapCanvas.height = Math.max(1, Math.round(r.height * k));
    drawMap();
  }
  function mapFinds() {
    return UT.filterFinds(state.finds, { cats: filt.cats, fav: filt.fav }).filter(hasPos);
  }
  function fitMap(init) {
    var list = mapFinds();
    var pts = list.slice();
    if (here) pts.push(here);
    var trs = mapTrack ? tracks.filter(function (x) { return x.id === mapTrack; }) : tracks.filter(function (x) { return !x.hidden; });
    if (rec) trs = trs.concat([recTrack()]);
    trs.forEach(function (tr) { var tb = UT.trackBounds(tr); if (tb) pts.push({ lat: tb.minLat, lon: tb.minLon }, { lat: tb.maxLat, lon: tb.maxLon }); });
    var b = UT.bounds(pts);
    var W = mapCanvas ? mapCanvas.clientWidth : 360, H = mapCanvas ? mapCanvas.clientHeight : 500;
    if (!b) { mapV = { cx: 0.5, cy: 0.5, world: Math.max(MIN_WORLD, Math.min(W, H) * 1.2) }; if (init && geoOk) startMapGps(true); return; }
    var p1 = UT.project(b.maxLat, b.minLon), p2 = UT.project(b.minLat, b.maxLon);
    var dx = Math.max(p2.x - p1.x, 1e-9), dy = Math.max(p2.y - p1.y, 1e-9);
    // okraje: vpravo ovládače, hore filtre, dole mierka a poznámka
    var world = Math.min((W - 150) / dx, (H - 210) / dy);
    world = Math.max(MIN_WORLD, Math.min(256 * Math.pow(2, 18), world));
    mapV = { cx: (p1.x + p2.x) / 2 + 30 / world, cy: (p1.y + p2.y) / 2 - 5 / world, world: world };
  }
  function toScreen(lat, lon) {
    var p = UT.project(lat, lon), W = mapCanvas.clientWidth, H = mapCanvas.clientHeight;
    return { x: W / 2 + (p.x - mapV.cx) * mapV.world, y: H / 2 + (p.y - mapV.cy) * mapV.world };
  }
  function fromScreen(x, y) {
    var W = mapCanvas.clientWidth, H = mapCanvas.clientHeight;
    return UT.unproject(mapV.cx + (x - W / 2) / mapV.world, mapV.cy + (y - H / 2) / mapV.world);
  }
  function drawMap() {
    if (!mapCanvas || !mapV || view !== 'map') return;
    var ctx = mapCanvas.getContext('2d'), k = window.devicePixelRatio || 1, W = mapCanvas.clientWidth, H = mapCanvas.clientHeight;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    var bg = cssVar('--bg'), line = cssVar('--line'), muted = cssVar('--muted'), fg = cssVar('--fg'), card = cssVar('--card'), me = cssVar('--me');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    var cLat = fromScreen(W / 2, H / 2).lat;
    drawBase(ctx, W, H, Math.cos(cLat * Math.PI / 180) * 2 * Math.PI * 6371008.8 / mapV.world);
    // Mriežka zemepisnej šírky a dĺžky
    var tl = fromScreen(0, 0), br = fromScreen(W, H);
    var lonSpan = Math.abs(br.lon - tl.lon), step = UT.niceStep(lonSpan / 4);
    var latStep = step;
    ctx.strokeStyle = line; ctx.lineWidth = 1; ctx.fillStyle = muted; ctx.font = '11px system-ui, sans-serif';
    var dec = Math.max(0, Math.min(6, -Math.floor(Math.log(step) / Math.LN10)));
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    for (var lo = Math.ceil(tl.lon / step) * step; lo <= br.lon; lo += step) {
      var sx = toScreen(0, lo).x;
      ctx.beginPath(); ctx.moveTo(sx + 0.5, 0); ctx.lineTo(sx + 0.5, H); ctx.stroke();
      ctx.fillText(lo.toFixed(dec) + '°', sx + 3, 52);
    }
    for (var la = Math.ceil(br.lat / latStep) * latStep; la <= tl.lat; la += latStep) {
      var sy = toScreen(la, tl.lon).y;
      ctx.beginPath(); ctx.moveTo(0, sy + 0.5); ctx.lineTo(W, sy + 0.5); ctx.stroke();
      ctx.fillText(la.toFixed(dec) + '°', 4, sy + 2);
    }
    // Mierka
    var center = fromScreen(W / 2, H / 2);
    var mpp = Math.cos(center.lat * Math.PI / 180) * 2 * Math.PI * 6371008.8 / mapV.world;
    var sc = UT.niceStep(mpp * 110), px = sc / mpp;
    if (px > 150) { sc /= 2; px /= 2; }
    var bx = 14, by = H - 64;
    ctx.strokeStyle = fg; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(bx, by - 5); ctx.lineTo(bx, by); ctx.lineTo(bx + px, by); ctx.lineTo(bx + px, by - 5); ctx.stroke();
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(fmtDist(sc), bx + px / 2, by - 3);
    drawTracks(ctx, W, H);
    // Moja poloha a presnosť
    if (here) {
      var m = toScreen(here.lat, here.lon), rr = Math.max(0, here.acc / mpp);
      ctx.fillStyle = me; ctx.globalAlpha = 0.16;
      ctx.beginPath(); ctx.arc(m.x, m.y, rr, 0, 2 * Math.PI); ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(m.x, m.y, 7, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    }
    // Nálezy
    var list = mapFinds();
    mapPts = [];
    var showLabels = list.length <= 150 && mapV.world > 256 * Math.pow(2, 12);
    list.forEach(function (f) {
      var p = toScreen(f.lat, f.lon);
      if (p.x < -40 || p.y < -40 || p.x > W + 40 || p.y > H + 40) return;
      mapPts.push({ id: f.id, x: p.x, y: p.y });
    });
    mapPts.forEach(function (p) {
      var f = findById(p.id), c = catById(f.cat), sel = p.id === mapSel;
      if (f.acc && sel) {
        ctx.fillStyle = c.color; ctx.globalAlpha = 0.15;
        ctx.beginPath(); ctx.arc(p.x, p.y, f.acc / mpp, 0, 2 * Math.PI); ctx.fill(); ctx.globalAlpha = 1;
      }
      var r = sel ? 11 : 8;
      ctx.fillStyle = c.color; ctx.strokeStyle = sel ? fg : card; ctx.lineWidth = sel ? 3 : 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      if (f.fav) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, 2 * Math.PI); ctx.fill(); }
      if (showLabels || sel) {
        var label = f.title || catName(c);
        if (label.length > 28) label = label.slice(0, 27) + '…';
        ctx.font = (sel ? '600 ' : '') + '12px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = bg; ctx.strokeText(label, p.x + r + 4, p.y);
        ctx.fillStyle = fg; ctx.fillText(label, p.x + r + 4, p.y);
      }
    });
    // Sever je hore (vedľa mierky)
    ctx.fillStyle = muted; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText('N ↑', bx + px + 12, by + 2);
  }
  function renderPop() {
    var pop = $('map-pop');
    if (!pop) return;
    var f = mapSel && findById(mapSel);
    // Tlačidlo Pridať by zakrylo kartu vybraného nálezu.
    $('btn-add').hidden = !!(f && hasPos(f));
    if (!f || !hasPos(f)) { pop.hidden = true; pop.innerHTML = ''; return; }
    pop.hidden = false;
    pop.innerHTML = findRow(f) + '<div class="acts"><button type="button" class="btn small primary" data-act="navigate" data-id="' + esc(f.id) + '">' + icon('nav') + ' ' + esc(t('navigate')) + '</button>' +
      extMapLink(f).replace('class="btn"', 'class="btn small"') +
      '<button type="button" class="btn small" data-map="close">' + icon('close') + '</button></div>';
    hydrate(pop);
  }
  function zoomMap(f, x, y) {
    var W = mapCanvas.clientWidth, H = mapCanvas.clientHeight;
    if (x == null) { x = W / 2; y = H / 2; }
    var nw = Math.max(MIN_WORLD, Math.min(MAX_WORLD, mapV.world * f));
    // bod pod prstom ostane na mieste
    var wx = mapV.cx + (x - W / 2) / mapV.world, wy = mapV.cy + (y - H / 2) / mapV.world;
    mapV.world = nw;
    mapV.cx = wx - (x - W / 2) / nw; mapV.cy = wy - (y - H / 2) / nw;
    clampMap();
    drawMap();
  }
  function clampMap() {
    mapV.cx = Math.min(1, Math.max(0, mapV.cx));
    mapV.cy = Math.min(0.98, Math.max(0.02, mapV.cy));
  }
  function bindMap(wrap) {
    var pts = {}, g = null, moved = false;
    var c = mapCanvas;
    function rel(e) { var r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function begin() {
      var ids = Object.keys(pts);
      if (ids.length >= 2) {
        var a = pts[ids[0]], b = pts[ids[1]];
        g = { pinch: true, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, world: mapV.world, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, cx: mapV.cx, cy: mapV.cy };
      } else if (ids.length === 1) {
        var p = pts[ids[0]];
        g = { pinch: false, x: p.x, y: p.y, cx: mapV.cx, cy: mapV.cy };
      } else g = null;
    }
    c.addEventListener('pointerdown', function (e) {
      pts[e.pointerId] = rel(e); moved = false;
      try { c.setPointerCapture(e.pointerId); } catch (er) { /* nič */ }
      begin();
    });
    c.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId] || !g) return;
      pts[e.pointerId] = rel(e);
      var ids = Object.keys(pts);
      if (g.pinch && ids.length >= 2) {
        var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        var nw = Math.max(MIN_WORLD, Math.min(MAX_WORLD, g.world * d / g.d));
        var W = c.clientWidth, H = c.clientHeight, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        var wx = g.cx + (g.mx - W / 2) / g.world, wy = g.cy + (g.my - H / 2) / g.world;
        mapV.world = nw; mapV.cx = wx - (mx - W / 2) / nw; mapV.cy = wy - (my - H / 2) / nw;
        moved = true;
      } else if (!g.pinch) {
        var p = pts[e.pointerId];
        if (Math.abs(p.x - g.x) + Math.abs(p.y - g.y) > 6) moved = true;
        if (moved) { mapV.cx = g.cx - (p.x - g.x) / mapV.world; mapV.cy = g.cy - (p.y - g.y) / mapV.world; }
      }
      clampMap();
      drawMap();
    });
    function up(e) {
      if (!pts[e.pointerId]) return;
      var p = pts[e.pointerId];
      delete pts[e.pointerId];
      if (!moved && !Object.keys(pts).length) tapMap(p.x, p.y);
      begin();
    }
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', function (e) { delete pts[e.pointerId]; begin(); });
    c.addEventListener('wheel', function (e) { e.preventDefault(); var p = rel(e); zoomMap(e.deltaY < 0 ? 1.25 : 0.8, p.x, p.y); }, { passive: false });
    c.addEventListener('dblclick', function (e) { var p = rel(e); zoomMap(2, p.x, p.y); });
    wrap.addEventListener('click', function (e) {
      var b = e.target.closest('[data-map]');
      if (!b) return;
      var a = b.dataset.map;
      if (a === 'in') zoomMap(2);
      else if (a === 'out') zoomMap(0.5);
      else if (a === 'fit') { fitMap(); drawMap(); }
      else if (a === 'me') { if (mapGps != null) { stopMapGps(); b.classList.remove('on'); drawMap(); } else { startMapGps(false); b.classList.add('on'); } }
      else if (a === 'close') { mapSel = null; renderPop(); drawMap(); }
      else if (a === 'base') openBaseDialog();
      else if (a === 'rec') { if (rec) stopRecording(); else startRecording(); }
    });
  }
  function tapMap(x, y) {
    var best = null, bd = 24 * 24;
    mapPts.forEach(function (p) { var d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y); if (d < bd) { bd = d; best = p; } });
    mapSel = best ? best.id : null;
    renderPop();
    drawMap();
  }
  function startMapGps(fitAfter) {
    if (!geoOk || mapGps != null) return;
    var first = true;
    mapGps = navigator.geolocation.watchPosition(function (p) {
      here = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() };
      if (first && mapV) {
        first = false;
        var pp = UT.project(here.lat, here.lon);
        if (fitAfter && !state.finds.some(hasPos)) { mapV.world = 256 * Math.pow(2, 16); }
        mapV.cx = pp.x; mapV.cy = pp.y;
      }
      drawMap();
    }, function (e) {
      toast(geoErrText(e));
      stopMapGps();
      var b = main.querySelector('[data-map="me"]'); if (b) b.classList.remove('on');
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  }
  function stopMapGps() {
    if (mapGps != null && geoOk) navigator.geolocation.clearWatch(mapGps);
    mapGps = null;
  }
  function showOnMap(id) {
    var f = findById(id);
    if (!f || !hasPos(f)) return;
    closeDialog();
    if (filt.cats && filt.cats.indexOf(f.cat) < 0) filt.cats = null;
    if (filt.fav && !f.fav) filt.fav = false;
    mapSel = id;
    var p = UT.project(f.lat, f.lon);
    mapV = { cx: p.x, cy: p.y, world: Math.max(mapV ? mapV.world : 0, 256 * Math.pow(2, 16)) };
    setView('map');
  }
  window.addEventListener('resize', function () { if (view === 'map') sizeMap(); });

  // ---------- Trasy: nahrávanie a prehľad ----------
  // Na Androide nahráva služba TrackRecorder aj so zhasnutou obrazovkou (body si appka vyzdvihne cez drain);
  // v prehliadači watchPosition len pri otvorenej appke (Wake Lock drží obrazovku zapnutú).
  // Rozpracovaná trasa sa každých 15 s uloží do IndexedDB; predvoľba 'rec' { id, start, native } znamená, že nahrávanie beží.
  var tracks = [];             // uložené trasy (bez rozpracovanej)
  var rec = null;              // { id, start, name, pts, last, native, from, watch, wake, dirty }
  var recTimer = null, recSaveTimer = null;
  var mapTrack = null;         // id trasy vybranej na mape
  var TRACK_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
  function trackPlugin() { return NATIVE ? capPlugin('TrackRecorder') : null; }
  function trackName(tr) {
    return tr.name || new Date(tr.start).toLocaleString(htmlLang(), { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60);
    return h ? t('durHM', { h: h, m: m < 10 ? '0' + m : m }) : t('durM', { m: m });
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.floor(sec));
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function recTrack() {
    return rec ? { id: rec.id, name: rec.name || '', start: rec.start, end: Date.now(), pts: rec.pts, updated: Date.now() } : null;
  }
  function loadTracks() {
    return UTStore.listTracks().then(function (list) {
      var p = getPref('rec');
      tracks = UT.cleanTracks(list).filter(function (x) { return !(p && x.id === p.id); });
      tracks.sort(function (a, b) { return b.start - a.start; });
    });
  }

  // Nový bod z GPS (zo služby aj z prehliadača): prejde filtrom a pridá sa do trasy.
  function recFix(p) {
    if (!rec) return;
    if (p.t < rec.start) p.t = rec.start;
    if (p.acc <= 100) here = { lat: p.lat, lon: p.lon, acc: p.acc, at: Date.now() };
    if (!UT.trackAccept(rec.last, p)) return;
    rec.pts.push([Math.round(p.lat * 1e6) / 1e6, Math.round(p.lon * 1e6) / 1e6, Math.round((p.t - rec.start) / 1000), Math.round(p.acc), p.alt == null || !isFinite(p.alt) ? null : Math.round(p.alt)]);
    rec.last = p;
    rec.dirty = true;
  }
  function startRecording() {
    if (rec) return;
    var TR = trackPlugin();
    if (TR) {
      TR.start({ title: t('trkNotifTitle'), text: t('trkNotifText'), fresh: true }).then(function (st) {
        beginRec({ id: UT.newId(), start: Number(st && st.startedAt) || Date.now(), native: true });
        maybeAskPower();
      }, function (e) { toast(e && /perm/.test(String(e.message || e.code)) ? t('gpsDenied') : t('trkStartFailed')); });
      return;
    }
    if (!geoOk) { toast(t('gpsUnavailable')); return; }
    beginRec({ id: UT.newId(), start: Date.now(), native: false });
    toast(t('trkWebNote'));
  }
  function beginRec(o) {
    rec = { id: o.id, start: o.start, name: '', pts: [], last: null, native: o.native, from: 0, watch: null, wake: null, dirty: true };
    setPref('rec', { id: rec.id, start: rec.start, native: rec.native });
    runRec();
    saveRec();
    render();
  }
  // Spustí čítanie bodov (aj po obnovení appky).
  function runRec() {
    document.body.classList.add('recording');
    $('rec-bar').hidden = false;
    clearInterval(recTimer); clearInterval(recSaveTimer);
    if (rec.native) {
      pollTick = 0;
      pollRec();
      recTimer = setInterval(function () { updateRecBar(); if (!document.hidden) pollRec(); }, 1000);
    } else {
      rec.watch = navigator.geolocation.watchPosition(function (p) {
        var c = p.coords;
        recFix({ lat: c.latitude, lon: c.longitude, t: p.timestamp || Date.now(), acc: c.accuracy, alt: c.altitude });
        if (view === 'map') drawMap();
      }, function (e) { toast(geoErrText(e)); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 60000 });
      keepAwake();
      recTimer = setInterval(updateRecBar, 1000);
    }
    recSaveTimer = setInterval(function () { if (rec && rec.dirty) saveRec(); }, 15000);
    updateRecBar();
  }
  var pollBusy = false, pollTick = 0;
  function pollRec() {
    var TR = trackPlugin();
    if (!rec || !TR || pollBusy) return Promise.resolve();
    // stačí raz za 3 s
    if (pollTick++ % 3) return Promise.resolve();
    pollBusy = true;
    return TR.drain({ from: rec.from }).then(function (r) {
      var list = Array.isArray(r.pts) ? r.pts : [];
      list.forEach(function (q) {
        if (Array.isArray(q)) recFix({ lat: Number(q[0]), lon: Number(q[1]), t: Number(q[2]), acc: Number(q[3]), alt: q[4] == null ? null : Number(q[4]) });
      });
      rec.from = (Number(r.from) || 0) + list.length;
      if (r.error === 'gps-off') toast(t('trkGpsOff'));
      if (view === 'map') drawMap();
      else if (view === 'tracks') renderTracks();
    }).catch(function () {}).then(function () { pollBusy = false; });
  }
  function keepAwake() {
    if (!rec || rec.native || !('wakeLock' in navigator) || document.hidden) return;
    navigator.wakeLock.request('screen').then(function (w) { if (rec) rec.wake = w; else w.release(); }).catch(function () {});
  }
  function updateRecBar() {
    if (!rec) return;
    var st = UT.trackStats(recTrack());
    $('rec-stats').textContent = fmtDist(st.dist) + ' · ' + fmtClock((Date.now() - rec.start) / 1000);
    if (view === 'tracks' && !dlg.open) renderTracks();
  }
  function saveRec() {
    var tr = recTrack();
    if (!tr) return Promise.resolve();
    rec.dirty = false;
    return UTStore.putTrack(tr).catch(function (e) { console.error(e); });
  }
  function endRec() {
    var TR = rec.native ? trackPlugin() : null;
    if (TR) TR.stop({ clear: true }).catch(function () {});
    if (rec.watch != null) navigator.geolocation.clearWatch(rec.watch);
    if (rec.wake) rec.wake.release().catch(function () {});
    clearInterval(recTimer); clearInterval(recSaveTimer);
    rec = null;
    setPref('rec', null);
    document.body.classList.remove('recording');
    $('rec-bar').hidden = true;
  }
  function stopRecording() {
    if (!rec) return;
    confirmBox(t('trkConfirmStop'), t('trkStop')).then(function (ok) {
      if (!ok || !rec) return;
      pollTick = 0; pollBusy = false;
      return (rec.native ? pollRec() : Promise.resolve()).then(function () {
        var tr = recTrack(), id = rec.id;
        endRec();
        if (tr.pts.length < 2) {
          UTStore.deleteTrack(id).catch(function () {});
          toast(t('trkTooShort'));
          render();
          return;
        }
        var clean = UT.cleanTrack(tr);
        return UTStore.putTrack(clean).then(function () {
          tracks.unshift(clean);
          toast(t('trkSaved', { dist: fmtDist(UT.trackStats(clean).dist) }));
          render();
          openTrack(id);
        });
      });
    }).catch(showError);
  }
  // Obnova po reštarte appky: nahrávanie pokračuje (služba na Androide bežala ďalej).
  function resumeRecording() {
    var p = getPref('rec');
    if (!p || typeof p.id !== 'string' || !TRACK_ID_RE.test(p.id)) return Promise.resolve();
    return UTStore.listTracks().then(function (list) {
      var saved = UT.cleanTracks(list).filter(function (x) { return x.id === p.id; })[0];
      var start = Number(p.start) || (saved ? saved.start : Date.now());
      rec = { id: p.id, start: start, name: saved ? saved.name : '', pts: [], last: null, native: !!p.native, from: 0, watch: null, wake: null, dirty: true };
      var TR = rec.native ? trackPlugin() : null;
      function fromSaved() {
        if (!saved) return;
        rec.pts = saved.pts.slice();
        var l = saved.pts[saved.pts.length - 1];
        if (l) rec.last = { lat: l[0], lon: l[1], t: rec.start + l[2] * 1000, acc: l[3] };
      }
      if (TR) {
        // Merania sú ešte v službe: trasa sa z nich poskladá znova. Ak ich služba stratila, ostane uložená časť.
        return TR.status().then(function (st) {
          if (!st.count) fromSaved();
          if (!st.running) return TR.start({ title: t('trkNotifTitle'), text: t('trkNotifText'), fresh: false }).catch(function () {});
        }).then(function () { runRec(); toast(t('trkResumed')); });
      }
      if (rec.native) { rec.native = false; setPref('rec', { id: rec.id, start: rec.start, native: false }); }
      fromSaved();
      runRec();
      toast(t('trkResumed'));
    });
  }
  // Xiaomi a iní uspávajú appky aj so službou: raz ponúkne povolenie behu na pozadí.
  function maybeAskPower() {
    var TR = trackPlugin();
    if (!TR || getPref('powerAsked')) return;
    TR.power().then(function (pw) {
      if (pw.ignoring) return;
      setPref('powerAsked', true);
      openPowerDialog();
    }).catch(function () {});
  }
  function openPowerDialog() {
    openDialog(t('trkPowerTitle'), '<p>' + esc(t('trkPowerText')) + '</p><div class="stack">' +
      '<button type="button" class="btn primary" data-act="power-ask">' + esc(t('trkPowerAsk')) + '</button>' +
      '<button type="button" class="btn" data-act="power-vendor">' + esc(t('trkPowerVendor')) + '</button>' +
      '<button type="button" class="btn" data-act="close">' + esc(t('trkPowerSkip')) + '</button></div>', { kind: 'power' });
  }

  function trackRow(tr, live) {
    var st = UT.trackStats(tr);
    return '<div class="track-row">' + (live ? '<span class="vis-box" aria-hidden="true"></span>' : '<label class="vis-box" title="' + esc(t('trkVisible')) + '"><input type="checkbox" data-track-vis="' + esc(tr.id) + '"' + (tr.hidden ? '' : ' checked') + ' aria-label="' + esc(t('trkVisible') + ': ' + trackName(tr)) + '"></label>') +
      '<button type="button" class="track' + (live ? ' live' : '') + '" data-track="' + esc(tr.id) + '">' +
      '<span class="ti">' + icon('route') + '</span><span class="info"><span class="t">' + esc(live ? t('trkRecording') : trackName(tr)) + '</span>' +
      '<span class="s">' + esc([fmtDist(st.dist), fmtDur(st.dur), st.up ? '↑ ' + t('unitM', { n: fmtNum(st.up, 0) }) : ''].filter(Boolean).join(' · ')) + '</span>' +
      (live ? '' : '<span class="s">' + esc(new Date(tr.start).toLocaleDateString(htmlLang(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })) + '</span>') + '</span></button></div>';
  }
  function renderTracks() {
    var head = '<div class="card"><div class="row"><h2>' + esc(t('tabTracks')) + '</h2>' +
      (rec ? '<button type="button" class="btn small danger" data-act="rec-stop">' + icon('stop') + ' ' + esc(t('trkStop')) + '</button>'
        : '<button type="button" class="btn small primary" data-act="rec-start">' + icon('route') + ' ' + esc(t('trkRecord')) + '</button>') + '</div>' +
      (!tracks.length && !rec ? '<p class="muted" style="margin-top:8px">' + esc(t('trkEmptyText')) + '</p>' : '') +
      (!trackPlugin() ? '<p class="muted small-note" style="margin-top:8px">' + esc(t('trkWebNote')) + '</p>' : '') + '</div>';
    var nVis = tracks.filter(function (x) { return !x.hidden; }).length;
    var all = tracks.length ? '<label class="check-row vis-all"><input type="checkbox" id="trk-all"' + (nVis === tracks.length ? ' checked' : '') + '> ' + esc(t('trkVisibleAll')) +
      ' <span class="muted">(' + esc(nVis + ' / ' + tracks.length) + ')</span></label>' : '';
    main.innerHTML = head + all + '<div class="stack">' + (rec ? trackRow(recTrack(), true) : '') + tracks.map(function (tr) { return trackRow(tr, false); }).join('') + '</div>';
    var ab = $('trk-all');
    if (ab) ab.indeterminate = nVis > 0 && nVis < tracks.length;
  }
  function openTrack(id) {
    if (rec && id === rec.id) { mapTrack = null; setView('map'); return; }
    var tr = tracks.filter(function (x) { return x.id === id; })[0];
    if (!tr) return;
    var st = UT.trackStats(tr);
    var speed = st.moving > 0 ? st.dist / st.moving * 3.6 : 0;
    var cells = [[t('trkDist'), fmtDist(st.dist)], [t('trkDur'), fmtDur(st.dur)], [t('trkMoving'), fmtDur(st.moving)], [t('trkSpeed'), t('unitKmh', { n: fmtNum(speed, 1) })]];
    if (st.hi !== null) cells.push([t('trkUp'), '↑ ' + t('unitM', { n: fmtNum(st.up, 0) }) + '  ↓ ' + t('unitM', { n: fmtNum(st.down, 0) })], [t('trkAlt'), fmtNum(st.lo, 0) + ' – ' + t('unitM', { n: fmtNum(st.hi, 0) })]);
    openDialog(t('trkDetail'), '<label>' + esc(t('trkName')) + '<input name="tname" maxlength="80" value="' + esc(tr.name) + '" placeholder="' + esc(trackName({ start: tr.start, name: '' })) + '" autocomplete="off"></label>' +
      '<p class="muted">' + esc(new Date(tr.start).toLocaleString(htmlLang(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })) + '</p>' +
      '<div class="stat-grid">' + cells.map(function (c) { return '<div><span>' + esc(c[0]) + '</span><b>' + esc(c[1]) + '</b></div>'; }).join('') + '</div>' +
      '<label class="check-row"><input type="checkbox" data-track-vis="' + esc(tr.id) + '"' + (tr.hidden ? '' : ' checked') + '> ' + esc(t('trkVisible')) + '</label>' +
      '<div class="btn-row"><button type="button" class="btn primary" data-act="track-map" data-id="' + esc(tr.id) + '">' + icon('map') + ' ' + esc(t('showOnMap')) + '</button>' +
      '<button type="button" class="btn" data-act="track-gpx" data-id="' + esc(tr.id) + '">' + icon('download') + ' GPX</button></div>' +
      (trackPlugin() ? '<button type="button" class="btn" data-act="track-maps" data-id="' + esc(tr.id) + '">' + icon('external') + ' ' + esc(t('openInMaps')) + '</button>'
        : extMapLink({ lat: tr.pts[0][0], lon: tr.pts[0][1] })) +
      '<button type="button" class="btn danger" data-act="track-del" data-id="' + esc(tr.id) + '">' + icon('trash') + ' ' + esc(t('delete')) + '</button>',
    { kind: 'track', onSubmit: function () {
      tr.name = UT.str(dlgForm.elements.tname.value, 80);
      tr.updated = Date.now();
      return UTStore.putTrack(tr).then(function () { closeDialog(); render(); toast(t('saved')); return null; });
    } });
  }
  // Otvoriť v Mapách: v Androide sa celá trasa odovzdá ako GPX mapovej aplikácii (Mapy.cz, OsmAnd, Locus…);
  // ak taká aplikácia nie je, otvorí sa aspoň začiatok trasy (geo:). Na webe vedie odkaz na začiatok trasy.
  function trackInMaps(id) {
    var tr = tracks.filter(function (x) { return x.id === id; })[0], TR = trackPlugin();
    if (!tr || !tr.pts.length || !TR) return;
    var start = function () {
      var a = document.createElement('a');
      a.href = UT.geoUri(tr.pts[0][0], tr.pts[0][1]); a.target = '_blank'; a.rel = 'noopener noreferrer';
      document.body.appendChild(a); a.click(); a.remove();
    };
    TR.openGpx({ name: 'track-' + UT.isoDate(new Date(tr.start)) + (UT.slug(tr.name) ? '-' + UT.slug(tr.name) : ''), data: UT.toGPX([], catName, t('appName'), [tr]) })
      .catch(function (e) {
        if (e && /no-app/.test(String(e.code || e.message))) { toast(t('trkNoMapsApp')); start(); }
        else showError(e);
      });
  }
  // Zobraziť / skryť trasy na mape (uloží sa pri trase).
  function setTrackVisible(ids, on) {
    var now = Date.now(), changed = tracks.filter(function (x) { return ids.indexOf(x.id) >= 0 && x.hidden === on; });
    changed.forEach(function (x) { x.hidden = !on; x.updated = now; if (!on && mapTrack === x.id) mapTrack = null; });
    Promise.all(changed.map(UTStore.putTrack)).catch(showError);
    if (view === 'tracks') renderTracks();
    else if (view === 'map') drawMap();
  }
  function deleteTrack(id) {
    var tr = tracks.filter(function (x) { return x.id === id; })[0];
    if (!tr) return;
    confirmBox(t('trkConfirmDelete', { name: trackName(tr) })).then(function (ok) {
      if (!ok) return;
      return UTStore.deleteTrack(id).then(function () {
        tracks = tracks.filter(function (x) { return x.id !== id; });
        if (mapTrack === id) mapTrack = null;
        closeDialog(); render(); toast(t('deleted'));
      });
    }).catch(showError);
  }
  function trackOnMap(id) {
    var tr = tracks.filter(function (x) { return x.id === id; })[0];
    if (!tr) return;
    closeDialog();
    if (tr.hidden) setTrackVisible([id], true);
    mapTrack = id; mapSel = null;
    setView('map');
    fitTo(UT.trackBounds(tr));
    drawMap();
  }
  // Pohľad mapy na zadané hranice.
  function fitTo(b) {
    if (!b || !mapCanvas) return;
    var W = mapCanvas.clientWidth || 360, H = mapCanvas.clientHeight || 500;
    var p1 = UT.project(b.maxLat, b.minLon), p2 = UT.project(b.minLat, b.maxLon);
    var dx = Math.max(p2.x - p1.x, 1e-9), dy = Math.max(p2.y - p1.y, 1e-9);
    var world = Math.max(MIN_WORLD, Math.min(256 * Math.pow(2, 18), Math.min((W - 150) / dx, (H - 210) / dy)));
    mapV = { cx: (p1.x + p2.x) / 2 + 30 / world, cy: (p1.y + p2.y) / 2 - 5 / world, world: world };
  }
  // Kreslenie trás na mapu: uložené slabšie, vybraná výrazne so začiatkom a koncom, nahrávaná farbou polohy.
  function drawTracks(ctx, W, H) {
    var me = cssVar('--me'), accent = cssVar('--accent');
    function line(tr, color, width, alpha) {
      if (!tr || tr.pts.length < 2) return;
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = alpha; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      var prev = null, n = tr.pts.length;
      for (var i = 0; i < n; i++) {
        var s = toScreen(tr.pts[i][0], tr.pts[i][1]);
        // body bližšie ako 1,5 px sa preskočia (rýchlejšie kreslenie dlhých trás)
        if (prev && i < n - 1 && Math.abs(s.x - prev.x) + Math.abs(s.y - prev.y) < 1.5) continue;
        if (!prev) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
        prev = s;
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    tracks.forEach(function (tr) { if (tr.id !== mapTrack && !tr.hidden) line(tr, accent, 3, 0.45); });
    var sel = mapTrack && tracks.filter(function (x) { return x.id === mapTrack; })[0];
    if (sel && sel.pts.length) {
      line(sel, accent, 5, 0.95);
      var a = toScreen(sel.pts[0][0], sel.pts[0][1]), z = toScreen(sel.pts[sel.pts.length - 1][0], sel.pts[sel.pts.length - 1][1]);
      ctx.strokeStyle = cssVar('--card'); ctx.lineWidth = 2;
      ctx.fillStyle = cssVar('--ok') || '#3c9'; ctx.beginPath(); ctx.arc(a.x, a.y, 7, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      ctx.fillStyle = cssVar('--danger'); ctx.fillRect(z.x - 6, z.y - 6, 12, 12); ctx.strokeRect(z.x - 6, z.y - 6, 12, 12);
    }
    if (rec) line(recTrack(), me, 5, 0.95);
  }

  // ---------- Mapový podklad: stiahnutý výrez okolo polohy ----------
  // Sťahuje sa len na klik (dialóg vopred povie, čo sa serveru pošle). Výrezy sú v IndexedDB (store areas),
  // nie sú v zálohe (dajú sa stiahnuť znova). Dáta © prispievatelia OpenStreetMap (ODbL).
  var areas = [];
  var baseCtl = null;          // AbortController prebiehajúceho sťahovania
  var OSM_ATTR = '© OpenStreetMap contributors';
  function areaKm() { var k = Number(getPref('areaKm')); return UT.AREA_SIZES.indexOf(k) >= 0 ? k : 5; }
  function loadAreas() {
    return UTStore.listAreas().then(function (list) {
      areas = (list || []).map(UT.cleanArea).filter(Boolean);
      areas.forEach(prepArea);
      areas.sort(function (a, b) { return a.created - b.created; });
    });
  }
  // Hranice výrezu v premietnutých súradniciach (na rýchle vynechanie výrezov mimo obrazovky).
  function prepArea(a) {
    var p1 = UT.project(a.n, a.w), p2 = UT.project(a.s, a.e);
    a.pb = [p1.x, p1.y, p2.x, p2.y];
  }
  function fmtMB(bytes) { return t('unitMB', { n: fmtNum(Math.max(0.1, bytes / 1048576), 1) }); }

  function openBaseDialog() {
    if (baseCtl) { toast(t('baseBusy')); return; }
    var km = areaKm();
    openDialog(t('baseTitle'), '<label>' + esc(t('baseSize')) + '<select name="km">' + UT.AREA_SIZES.map(function (k) {
      return '<option value="' + k + '"' + (k === km ? ' selected' : '') + '>' + esc(t('baseSizeOpt', { km: k })) + '</option>';
    }).join('') + '</select></label>' +
      '<p class="muted small-note">' + esc(t('baseInfo')) + '</p>' +
      '<p class="muted small-note">' + esc(t('basePrivacy')) + '</p>' +
      '<p class="base-status" id="base-status" aria-live="polite" hidden></p>',
    { kind: 'base', saveText: t('baseDownload'), onSubmit: startBaseDownload, onClose: function () { if (baseCtl) baseCtl.abort(); } });
  }
  function baseStatus(msg) {
    var el = $('base-status');
    if (el && dlg.dataset.kind === 'base') { el.hidden = false; el.textContent = msg; }
  }
  function startBaseDownload() {
    if (baseCtl) return null;
    var km = Number(dlgForm.elements.km.value);
    if (UT.AREA_SIZES.indexOf(km) < 0) km = 5;
    setPref('areaKm', km);
    if (typeof AbortController === 'undefined' || !window.fetch) return t('errGeneric');
    var ctl = baseCtl = new AbortController();
    $('dlg-save').disabled = true;
    baseStatus(t('baseLocating'));
    var fresh = here && Date.now() - here.at < 120000 && here.acc <= 100 ? Promise.resolve(here) : locateOnce(false);
    return fresh.then(function (pos) {
      if (ctl.signal.aborted) throw new Error('aborted');
      if (!pos) throw new Error('no-pos');
      var b = UT.bboxAround(pos.lat, pos.lon, km);
      baseStatus(t('baseWaiting'));
      return fetchOverpass(UT.overpassQuery(b, km), ctl.signal).then(function (r) {
        baseStatus(t('baseProcessing'));
        // spracovanie zablokuje stránku na chvíľu: najprv sa ukáže stav
        return new Promise(function (res) { setTimeout(res, 30); }).then(function () {
          var parsed = UT.parseOverpass(r.json);
          if (!parsed.feats.length) throw new Error('map-empty');
          var area = { id: UT.newId(), s: b.s, w: b.w, n: b.n, e: b.e, km: km, created: Date.now(), pts: parsed.pts, bytes: r.bytes, feats: parsed.feats };
          // staršie výrezy celé vnútri nového sa nahradia
          var old = areas.filter(function (a) { return UT.bboxInside(a, b); });
          return UTStore.putArea(area).then(function () {
            return Promise.all(old.map(function (a) { return UTStore.deleteArea(a.id); }));
          }).then(function () {
            prepArea(area);
            areas = areas.filter(function (a) { return old.indexOf(a) < 0; }).concat([area]);
            return area;
          });
        });
      });
    }).then(function (area) {
      baseCtl = null;
      closeDialog();
      toast(t('baseSaved', { km: area.km, size: fmtMB(area.bytes) }));
      if (view === 'map') { mapV = null; render(); fitTo({ minLat: area.s, maxLat: area.n, minLon: area.w, maxLon: area.e }); drawMap(); }
      else setView('map');
      return null;
    }, function (e) {
      baseCtl = null;
      var b = $('dlg-save'); if (b) b.disabled = false;
      if (ctl.signal.aborted || (e && e.message === 'aborted')) return null;
      console.error(e);
      var k = 'err_' + (e && e.message);
      baseStatus('');
      return I18N.dicts.sk && Object.prototype.hasOwnProperty.call(I18N.dicts.sk, k) ? t(k) : t('errGeneric');
    });
  }
  // Pošle dopyt na servery Overpass (pri preťažení skúsi ďalší, potom znova s čakaním).
  function fetchOverpass(q, signal) {
    var order = UT.OVERPASS.concat([UT.OVERPASS[0], UT.OVERPASS[0]]), i = 0;
    function wait(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
    function attempt() {
      var url = order[i];
      var body = 'data=' + encodeURIComponent(q);
      return fetch(url, { method: 'POST', body: body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: signal,
        credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', mode: 'cors' }).then(function (res) {
        if (!res.ok) { var er = new Error(res.status === 400 ? 'map-server' : 'retry'); er.retry = res.status !== 400; throw er; }
        return readBody(res, signal);
      }).then(function (r) {
        var j;
        try { j = JSON.parse(r.text); } catch (e) { var er = new Error('retry'); er.retry = true; throw er; }
        if (!j || !Array.isArray(j.elements)) { var er2 = new Error('retry'); er2.retry = true; throw er2; }
        if (typeof j.remark === 'string' && /runtime error/i.test(j.remark)) {
          var er3 = new Error(/memory|maxsize/i.test(j.remark) ? 'map-too-big' : 'retry'); er3.retry = er3.message === 'retry'; throw er3;
        }
        return { json: j, bytes: r.bytes };
      }).catch(function (e) {
        if (signal.aborted) throw new Error('aborted');
        var retry = e && (e.retry || e.name === 'TypeError');
        if (retry && ++i < order.length) {
          baseStatus(t('baseRetry'));
          return wait(i >= UT.OVERPASS.length ? 8000 * (i - UT.OVERPASS.length + 1) : 500).then(attempt);
        }
        throw new Error(e && e.message === 'map-too-big' ? 'map-too-big' : 'map-server');
      });
    }
    return attempt();
  }
  // Prečíta odpoveď po kúskoch (ukazuje stiahnuté MB, odmietne príliš veľkú).
  function readBody(res, signal) {
    var LIMIT = 400 * 1048576;
    if (!res.body || !res.body.getReader || typeof TextDecoder === 'undefined') return res.text().then(function (s) { return { text: s, bytes: s.length }; });
    var reader = res.body.getReader(), dec = new TextDecoder(), parts = [], bytes = 0, last = 0;
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) { parts.push(dec.decode()); return { text: parts.join(''), bytes: bytes }; }
        bytes += r.value.length;
        if (bytes > LIMIT) { reader.cancel(); throw new Error('map-too-big'); }
        parts.push(dec.decode(r.value, { stream: true }));
        if (bytes - last > 262144) { last = bytes; baseStatus(t('baseLoading', { size: fmtMB(bytes) })); }
        if (signal.aborted) { reader.cancel(); throw new Error('aborted'); }
        return pump();
      });
    }
    return pump();
  }
  function deleteArea(id) {
    var a = areas.filter(function (x) { return x.id === id; })[0];
    if (!a) return;
    confirmBox(t('baseConfirmDelete', { date: new Date(a.created).toLocaleDateString(htmlLang()) })).then(function (ok) {
      if (!ok) return;
      return UTStore.deleteArea(id).then(function () {
        areas = areas.filter(function (x) { return x.id !== id; });
        toast(t('deleted'));
        if (dlg.dataset.kind === 'settings') openSettings();
        if (view === 'map') renderMap();
      });
    }).catch(showError);
  }
  function areasSettingsHtml() {
    var total = areas.reduce(function (s, a) { return s + a.bytes; }, 0);
    return '<h3 class="sec">' + esc(t('baseSection')) + '</h3>' +
      '<label>' + esc(t('baseSize')) + '<select id="s-areakm">' + UT.AREA_SIZES.map(function (k) {
        return '<option value="' + k + '"' + (k === areaKm() ? ' selected' : '') + '>' + esc(t('baseSizeOpt', { km: k })) + '</option>';
      }).join('') + '</select></label>' +
      (areas.length ? '<div class="backup-list">' + areas.map(function (a) {
        var c = UT.fmtCoords((a.s + a.n) / 2, (a.w + a.e) / 2, 'dec');
        return '<div class="backup-row"><span class="backup-pick"><span class="b-name">' + esc(new Date(a.created).toLocaleDateString(htmlLang(), { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + t('baseSizeOpt', { km: a.km }) + ' · ' + fmtMB(a.bytes)) + '</span><span class="muted">' + esc(c) + '</span></span>' +
          '<button type="button" class="backup-del" data-area-del="' + esc(a.id) + '" aria-label="' + esc(t('delete')) + '">' + icon('trash') + '</button></div>';
      }).join('') + '</div><p class="muted small-note">' + esc(t('baseTotal', { n: areas.length, size: fmtMB(total) })) + '</p>'
        : '<p class="muted small-note">' + esc(t('baseNone')) + '</p>') +
      '<button type="button" class="btn" data-act="base-dl">' + icon('download') + ' ' + esc(t('baseDownload')) + '</button>';
  }

  // Kreslenie podkladu. Prvky jedného druhu sa kreslia jednou cestou (rýchlejšie).
  var baseColors = null, baseColorsKey = '';
  function hexRgb(h) {
    var m = /^#([0-9a-f]{6})$/i.exec(String(h).trim());
    if (!m) { m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(String(h).trim()); if (m) m = [0, m[1] + m[1] + m[2] + m[2] + m[3] + m[3]]; }
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  function mix(bg, c, a) {
    var x = hexRgb(bg), y = hexRgb(c);
    if (!x || !y) return c;
    return 'rgb(' + [0, 1, 2].map(function (i) { return Math.round(x[i] + (y[i] - x[i]) * a); }).join(',') + ')';
  }
  function getBaseColors() {
    var bg = cssVar('--bg'), fg = cssVar('--fg'), key = bg + fg;
    if (baseColors && baseColorsKey === key) return baseColors;
    var dark = document.documentElement.dataset.theme !== 'light';
    baseColorsKey = key;
    baseColors = {
      fa: mix(bg, '#d6c06a', dark ? 0.12 : 0.18), ur: mix(bg, '#9a9a9a', dark ? 0.13 : 0.16), gr: mix(bg, '#7bbf4a', dark ? 0.18 : 0.22),
      sc: mix(bg, '#9aa83a', 0.24), we: mix(bg, '#3fb0a0', 0.22), ro: mix(bg, '#a08a7a', 0.26), fo: mix(bg, '#2f8a3a', dark ? 0.34 : 0.3),
      wa: mix(bg, '#3b8fd9', dark ? 0.45 : 0.4), bu: mix(bg, fg, dark ? 0.2 : 0.2), buLine: mix(bg, fg, 0.34),
      ws: mix(bg, '#3b8fd9', 0.7), wr: mix(bg, '#3b8fd9', 0.8), tk: mix(bg, '#b5895a', 0.85), pa: mix(bg, fg, 0.6),
      r4: mix(bg, fg, 0.38), r3: mix(bg, fg, 0.58), r2: mix(bg, '#f2c14e', 0.85), r1: mix(bg, '#ec8f3b', 0.9), rl: mix(bg, fg, 0.55),
      text: fg, halo: bg, peak: mix(bg, fg, 0.75)
    };
    return baseColors;
  }
  // Najnižší zoom (z = log2(world / 256)), od ktorého sa druh kreslí.
  var BASE_MINZ = { bu: 14.5, pa: 13, tk: 12.5, r4: 13.5, ws: 12.5, gr: 11.5, sc: 11.5, we: 11.5, ro: 11.5, fa: 11, ur: 11 };
  // Šírka čiar v metroch a najmenšia šírka v px.
  var BASE_W = { r1: [14, 2.5], r2: [10, 2], r3: [7, 1.4], r4: [4, 1], tk: [3, 1.3], pa: [1.8, 1.1], wr: [12, 1.8], ws: [2.5, 1], rl: [3, 1.3] };
  function drawBase(ctx, W, H, mpp) {
    if (!areas.length) return false;
    var world = mapV.world, z = Math.log(world / 256) / Math.LN2;
    var vx0 = mapV.cx - W / 2 / world, vx1 = mapV.cx + W / 2 / world, vy0 = mapV.cy - H / 2 / world, vy1 = mapV.cy + H / 2 / world;
    var ox = W / 2 - mapV.cx * world, oy = H / 2 - mapV.cy * world;
    var C = getBaseColors(), drawn = false, labels = [];
    var minStep = 1.2 / world;           // body bližšie ako ~1 px sa vynechajú
    areas.forEach(function (a) {
      if (a.pb[2] < vx0 || a.pb[0] > vx1 || a.pb[3] < vy0 || a.pb[1] > vy1) return;
      drawn = true;
      var cur = null, isArea = false;
      function flush() {
        if (!cur) return;
        if (isArea) {
          ctx.fillStyle = C[cur]; ctx.fill();
          if (cur === 'bu' && z >= 16) { ctx.strokeStyle = C.buLine; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.stroke(); }
        } else {
          var w = BASE_W[cur] || [2, 1], px = Math.max(w[1], Math.min(w[0] / mpp, 18));
          ctx.strokeStyle = C[cur]; ctx.lineWidth = px; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.setLineDash(cur === 'pa' ? [Math.max(3, px * 2.5), Math.max(2.5, px * 1.8)] : cur === 'tk' ? [Math.max(6, px * 4), Math.max(3, px * 1.6)] : cur === 'rl' ? [Math.max(8, px * 5), Math.max(4, px * 2)] : []);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        cur = null;
      }
      var feats = a.feats;
      for (var i = 0; i < feats.length; i++) {
        var f = feats[i], k = f.k;
        if (k === 'pl' || k === 'pk') { labels.push(f); continue; }
        if (BASE_MINZ[k] && z < BASE_MINZ[k]) continue;
        var b = f.b;
        if (b[2] < vx0 || b[0] > vx1 || b[3] < vy0 || b[1] > vy1) continue;
        // drobné plochy pri malom priblížení vynechať
        if (UT.BASE_AREA[k] && (b[2] - b[0]) * world < 1.5 && (b[3] - b[1]) * world < 1.5) continue;
        if (k !== cur) { flush(); cur = k; isArea = !!UT.BASE_AREA[k]; ctx.beginPath(); }
        for (var j = 0; j < f.p.length; j++) {
          var q = f.p[j], n = q.length, lx = q[0], ly = q[1];
          ctx.moveTo(q[0] * world + ox, q[1] * world + oy);
          for (var m = 2; m < n; m += 2) {
            var x = q[m], y = q[m + 1];
            if (m < n - 2 && Math.abs(x - lx) < minStep && Math.abs(y - ly) < minStep) continue;
            ctx.lineTo(x * world + ox, y * world + oy);
            lx = x; ly = y;
          }
          if (isArea) ctx.closePath();
        }
      }
      flush();
    });
    if (labels.length) drawBaseLabels(ctx, labels, z, world, ox, oy, W, H, C);
    return drawn;
  }
  var PLACE_MINZ = { 1: 7, 2: 9.5, 3: 11.5, 4: 13, 5: 14.5 };
  function drawBaseLabels(ctx, labels, z, world, ox, oy, W, H, C) {
    // najdôležitejšie sídla prvé; prekrývajúce sa názvy sa vynechajú
    labels.sort(function (a, b) { return (a.k === 'pl' ? a.r : 6) - (b.k === 'pl' ? b.r : 6); });
    var boxes = [];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    labels.forEach(function (f) {
      var minz = f.k === 'pl' ? PLACE_MINZ[f.r] || 15 : 13;
      if (z < minz) return;
      var x = f.p[0][0] * world + ox, y = f.p[0][1] * world + oy;
      if (x < -50 || y < -20 || x > W + 50 || y > H + 20) return;
      var txt = f.n;
      if (f.k === 'pk') txt = (f.n || '') + (f.r ? (f.n ? ' ' : '') + fmtNum(f.r, 0) + ' m' : '');
      if (!txt) return;
      var size = f.k === 'pl' ? [0, 16, 15, 13, 12, 11][f.r] || 11 : 11;
      ctx.font = (f.k === 'pl' && f.r <= 3 ? '700 ' : f.k === 'pl' ? '600 ' : 'italic ') + size + 'px system-ui, sans-serif';
      var w = ctx.measureText(txt).width, ty = f.k === 'pk' ? y + 11 : y;
      var box = [x - w / 2 - 3, ty - size / 2 - 2, x + w / 2 + 3, ty + size / 2 + 2];
      for (var i = 0; i < boxes.length; i++) { var o = boxes[i]; if (box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1]) return; }
      boxes.push(box);
      if (f.k === 'pk') {
        ctx.fillStyle = C.peak; ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y + 3); ctx.lineTo(x - 5, y + 3); ctx.closePath(); ctx.fill();
      }
      ctx.lineWidth = 3; ctx.strokeStyle = C.halo; ctx.strokeText(txt, x, ty);
      ctx.fillStyle = C.text; ctx.fillText(txt, x, ty);
    });
  }

  // ---------- Kategórie ----------
  function renderCats() {
    var counts = {};
    state.finds.forEach(function (f) { counts[f.cat] = (counts[f.cat] || 0) + 1; });
    main.innerHTML = '<div class="card"><div class="row"><h2>' + esc(t('catsTitle')) + '</h2>' +
      '<button type="button" class="btn small primary" data-act="cat-new">' + icon('plus') + ' ' + esc(t('catNew')) + '</button></div>' +
      '<p class="muted" style="margin:4px 0 8px">' + esc(t('catsHint')) + '</p><div>' + state.cats.map(function (c) {
        return '<div class="cat-row' + (c.hidden ? ' off' : '') + '" style="--cc:' + esc(c.color) + '"><span class="ci">' + icon(c.icon) + '</span>' +
          '<span class="nm">' + esc(catName(c)) + '<br><span class="muted">' + esc(t('catCount', { n: counts[c.id] || 0 })) + '</span></span>' +
          (counts[c.id] ? '<button type="button" class="btn small" data-act="cat-show" data-id="' + esc(c.id) + '">' + esc(t('catShow')) + '</button>' : '') +
          '<button type="button" class="btn small icon" data-act="cat-edit" data-id="' + esc(c.id) + '" aria-label="' + esc(t('edit')) + '">' + icon('edit') + '</button></div>';
      }).join('') + '</div></div>';
  }
  function openCat(id) {
    var c = id ? state.cats.filter(function (x) { return x.id === id; })[0] : null;
    var cur = c ? { name: c.name, color: c.color, icon: c.icon, hidden: c.hidden } : { name: '', color: UT.CAT_COLORS[state.cats.length % UT.CAT_COLORS.length], icon: 'star', hidden: false };
    var html = '<label>' + esc(t('catName')) + '<input name="cname" maxlength="40" value="' + esc(cur.name) + '" placeholder="' + esc(c && c.key ? t('cat_' + c.key) : t('catNamePh')) + '" autocomplete="off"></label>' +
      (c && c.key ? '<p class="muted small-note">' + esc(t('catDefaultHint')) + '</p>' : '') +
      '<fieldset><legend>' + esc(t('catIcon')) + '</legend><div class="icon-pick">' + UT.ICONS.map(function (k) {
        return '<button type="button" data-cicon="' + k + '" aria-pressed="' + (k === cur.icon) + '" aria-label="' + esc(k) + '">' + icon(k) + '</button>';
      }).join('') + '</div></fieldset>' +
      '<fieldset><legend>' + esc(t('catColor')) + '</legend><div class="color-pick">' + UT.CAT_COLORS.map(function (k) {
        return '<button type="button" data-ccolor="' + k + '" aria-pressed="' + (k === cur.color) + '" aria-label="' + k + '" style="background:' + k + '"></button>';
      }).join('') + '</div></fieldset>' +
      '<label class="check-row"><input type="checkbox" name="chidden"' + (cur.hidden ? ' checked' : '') + '> ' + esc(t('catHidden')) + '</label>' +
      (c && c.id !== 'other' ? '<button type="button" class="btn danger" data-act="cat-del" data-id="' + esc(c.id) + '">' + icon('trash') + ' ' + esc(t('catDelete')) + '</button>' : '');
    openDialog(c ? t('catEdit') : t('catNew'), html, { kind: 'cat', onSubmit: function () {
      var name = UT.str(dlgForm.elements.cname.value, 40);
      if (!c && !name) return t('catNameReq');
      var ic = dlgBody.querySelector('[data-cicon][aria-pressed="true"]'), co = dlgBody.querySelector('[data-ccolor][aria-pressed="true"]');
      var rec = UT.cleanCat({ id: c ? c.id : UT.newId(), key: c ? c.key : '', name: name, icon: ic ? ic.dataset.cicon : 'pin', color: co ? co.dataset.ccolor : UT.CAT_COLORS[0], hidden: dlgForm.elements.chidden.checked });
      if (!rec) return t('catNameReq');
      if (c) state.cats[state.cats.indexOf(c)] = rec; else state.cats.splice(state.cats.length - 1, 0, rec);
      save(); closeDialog(); render();
      return null;
    } });
  }
  function deleteCat(id) {
    var c = state.cats.filter(function (x) { return x.id === id; })[0];
    if (!c || id === 'other') return;
    var n = state.finds.filter(function (f) { return f.cat === id; }).length;
    confirmBox(n ? t('catDeleteMove', { name: catName(c), n: n, other: catName('other') }) : t('catDeleteConfirm', { name: catName(c) })).then(function (ok) {
      if (!ok) return;
      state.finds.forEach(function (f) { if (f.cat === id) f.cat = 'other'; });
      state.cats = state.cats.filter(function (x) { return x.id !== id; });
      if (filt.cats) { filt.cats = filt.cats.filter(function (x) { return x !== id; }); if (!filt.cats.length) filt.cats = null; }
      save(); closeDialog(); render();
    });
  }

  // ---------- Súbory: v natívnej appke priečinok Dokumenty/SpitalikTracker, v prehliadači stiahnutie ----------
  var BACKUP_DIR = 'SpitalikTracker';
  var FILE_RE = /^[\w.\-]+\.(json|gpx)$/i;
  function fsPlugin() { return capPlugin('Filesystem'); }
  function fsReady(FS) { return Promise.resolve().then(function () { return FS.requestPermissions ? FS.requestPermissions() : null; }).catch(function () {}); }
  function saveFile(name, type, text) {
    var FS = fsPlugin();
    if (FS) {
      return fsReady(FS).then(function () {
        return FS.writeFile({ path: BACKUP_DIR + '/' + name, directory: 'DOCUMENTS', recursive: true, data: text, encoding: 'utf8' });
      }).then(function () { toast(t('fileSavedTo', { path: t('docsDir', { dir: BACKUP_DIR }) + '/' + name })); },
        function (e) { toast(t('fileSaveFailed')); throw e; });
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
    toast(t('fileDownloaded', { name: name }));
    return Promise.resolve();
  }
  function exportBackup() {
    var photos = {};
    var ids = UT.photoIds(state);
    toast(t('exportWorking'));
    return Promise.all(ids.map(function (id) {
      return UTStore.getPhoto(id).then(function (r) {
        if (r && r.blob) return blobToB64(r.blob).then(function (b) { photos[id] = b; });
      }).catch(function () { /* chýbajúca fotka sa vynechá */ });
    })).then(function () {
      return UTStore.listTracks().then(function (list) {
        return saveFile('spitalik-tracker-' + today() + '.json', 'application/json', UT.exportJSON(state, photos, list));
      });
    }).then(function () {
      state.settings.lastExport = today(); save();
      if (dlg.dataset.kind === 'settings') openSettings();
    }).catch(showError);
  }
  function exportGpx() {
    var list = visibleOrAll().filter(hasPos), trs = filt.cats || filt.fav || filt.q ? [] : tracks;
    if (!list.length && !trs.length) { toast(t('gpxNone')); return; }
    saveFile('spitalik-tracker-' + today() + '.gpx', 'application/gpx+xml', UT.toGPX(list, catName, t('appName'), trs)).catch(showError);
  }
  function exportCsv() {
    var rows = visibleOrAll().map(function (f) {
      return [catName(f.cat), f.title, f.date, f.time, f.lat, f.lon, f.acc, f.alt, f.qty, f.rating || '', f.fav ? '1' : '', f.note, f.photos.length];
    });
    var head = ['csvCat', 'fTitle', 'fDate', 'fTime', 'csvLat', 'csvLon', 'fAccuracy', 'fAltitude', 'fQty', 'fRating', 'fFav', 'fNote', 'fPhotos'].map(function (k) { return t(k); });
    saveFile('spitalik-tracker-' + today() + '.csv', 'text/csv', '﻿' + UT.toCSV(head, rows)).catch(showError);
  }
  function visibleOrAll() { return filt.cats || filt.fav || filt.q ? visibleFinds() : state.finds; }

  // Obnova: v prehliadači výber súboru (JSON záloha alebo GPX), v natívnej appke aj zoznam z priečinka.
  function openRestore() {
    var FS = fsPlugin();
    if (!FS) { pickFile(); return; }
    fsReady(FS).then(function () {
      return FS.readdir({ path: BACKUP_DIR, directory: 'DOCUMENTS' }).then(function (r) { return r.files || []; }, function () { return []; });
    }).then(function (list) {
      var files = list.map(function (x) { return typeof x === 'string' ? { name: x } : x; })
        .filter(function (x) { return x && typeof x.name === 'string' && FILE_RE.test(x.name) && x.type !== 'directory'; });
      files.sort(function (a, b) { return (Number(b.mtime) || 0) - (Number(a.mtime) || 0) || (a.name < b.name ? 1 : -1); });
      openDialog(t('importTitle'), '<p class="muted">' + esc(t('restoreFrom', { dir: t('docsDir', { dir: BACKUP_DIR }) })) + '</p>' +
        '<div class="backup-list">' + (files.length ? files.map(function (x) {
          var when = x.mtime ? new Date(Number(x.mtime)).toLocaleString(htmlLang(), { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
          return '<div class="backup-row"><button type="button" class="backup-pick" data-backup="' + esc(x.name) + '"><span class="b-name">' + esc(x.name) + '</span><span class="muted">' + esc(when) + '</span></button>' +
            '<button type="button" class="backup-del" data-backup-del="' + esc(x.name) + '" aria-label="' + esc(t('delete')) + '">' + icon('trash') + '</button></div>';
        }).join('') : '<p class="muted">' + esc(t('noBackups')) + '</p>') + '</div>' +
        '<button type="button" class="btn" data-act="pick-file">' + esc(t('pickOther')) + '</button>', { kind: 'restore' });
    }).catch(showError);
  }
  function pickFile() {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,.gpx,application/json,application/gpx+xml';
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      if (f.size > 200 * 1024 * 1024) { toast(t('err_bad-backup')); return; }
      f.text().then(function (txt) { handleImport(txt, f.name); }).catch(showError);
    });
    inp.click();
  }
  function restoreNative(name) {
    var FS = fsPlugin();
    if (!FS || !FILE_RE.test(name)) return;
    FS.readFile({ path: BACKUP_DIR + '/' + name, directory: 'DOCUMENTS', encoding: 'utf8' }).then(function (r) { handleImport(String(r.data), name); }, function () { toast(t('err_bad-backup')); });
  }
  function deleteBackupFile(name) {
    var FS = fsPlugin();
    if (!FS || !FILE_RE.test(name)) return;
    confirmBox(t('delFileConfirm', { name: name })).then(function (ok) {
      if (!ok) return;
      return FS.deleteFile({ path: BACKUP_DIR + '/' + name, directory: 'DOCUMENTS' }).then(function () { toast(t('deleted')); }, function () { toast(t('errGeneric')); }).then(openRestore);
    });
  }
  var pending = null;
  function handleImport(text, name) {
    if (UT.isBackup(text)) {
      try { pending = UT.importJSON(text); } catch (e) { showError(e); return; }
      var np = Object.keys(pending.photos).length;
      openDialog(t('importTitle'), '<p>' + esc(t('importInfo', { n: pending.state.finds.length, p: np })) + (pending.tracks.length ? ' ' + esc(t('importTracks', { n: pending.tracks.length })) : '') + '</p>' +
        '<div class="stack"><button type="button" class="btn primary" data-act="imp-merge">' + esc(t('importMerge')) + '</button>' +
        '<button type="button" class="btn danger" data-act="imp-replace">' + esc(t('importReplace')) + '</button></div>' +
        '<p class="muted small-note">' + esc(t('importHint')) + '</p>', { kind: 'import' });
      return;
    }
    var pts = UT.parseGPX(text), gtr = UT.parseGPXTracks(text) || [];
    if (!pts) { toast(t('err_bad-backup')); return; }
    if (!pts.length && gtr.length) { importGpxTracks(gtr); return; }
    if (!pts.length) { toast(t('gpxEmpty')); return; }
    if (gtr.length) importGpxTracks(gtr, true);
    pending = { gpx: pts };
    openDialog(t('gpxImportTitle'), '<p>' + esc(t('gpxImportInfo', { n: pts.length, name: name || '' })) + '</p>' +
      '<label>' + esc(t('fCategory')) + '<select name="gcat">' + state.cats.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (c.id === 'other' ? ' selected' : '') + '>' + esc(catName(c)) + '</option>';
      }).join('') + '</select></label><p class="muted small-note">' + esc(t('gpxDupHint')) + '</p>', { kind: 'import', saveText: t('importBtn'), onSubmit: function () {
      var cat = dlgForm.elements.gcat.value, now = Date.now(), added = 0;
      pending.gpx.forEach(function (p) {
        // Bod na rovnakom mieste s rovnakým názvom už existuje → preskočí sa
        if (state.finds.some(function (f) { return hasPos(f) && f.title === p.title && UT.distance(f, p) < 1; })) return;
        var rec = UT.cleanFind({ id: UT.newId(), cat: cat, title: p.title, note: p.note, lat: p.lat, lon: p.lon, alt: p.alt, date: p.date, time: p.time, created: now, updated: now }, state.cats.map(function (c) { return c.id; }));
        if (rec) { state.finds.push(rec); added++; }
      });
      pending = null; save(); closeDialog(); render();
      toast(t('gpxImported', { n: added }));
      return null;
    } });
  }
  // Trasy z GPX sa pridajú ako nové (rovnaká trasa – rovnaký začiatok a počet bodov – sa preskočí).
  function importGpxTracks(list, quiet) {
    var now = Date.now(), add = [];
    list.forEach(function (g) {
      if (tracks.some(function (x) { return x.start === g.start && x.pts.length === g.pts.length; })) return;
      var c = UT.cleanTrack({ id: UT.newId(), name: g.name, start: g.start, pts: g.pts, updated: now });
      if (c && c.pts.length > 1) add.push(c);
    });
    Promise.all(add.map(UTStore.putTrack)).then(function () {
      tracks = tracks.concat(add).sort(function (a, b) { return b.start - a.start; });
      if (!quiet) { render(); toast(t('trkImported', { n: add.length })); }
      else if (add.length) toast(t('trkImported', { n: add.length }));
    }).catch(showError);
  }
  function runImport(replace) {
    var imp = pending;
    if (!imp || !imp.state) return;
    var go = function () {
      pending = null;
      var ids = Object.keys(imp.photos);
      // Fotky sa uložia po jednej (nižšia spotreba pamäte pri veľkej zálohe).
      var chain = Promise.resolve();
      if (replace) {
        chain = UTStore.photoKeys().then(function (keys) {
          return Promise.all(keys.map(function (k) { dropUrl(k); return UTStore.deletePhoto(k); }));
        });
      }
      ids.forEach(function (id) {
        chain = chain.then(function () { dropUrl(id); return UTStore.putPhoto({ id: id, blob: b64ToBlob(imp.photos[id].b64, imp.photos[id].mime), mime: imp.photos[id].mime }); });
      });
      chain.then(function () {
        state = replace ? imp.state : UT.mergeState(state, imp.state);
        return save();
      }).then(function () {
        // Trasy: rozpracovaná trasa sa nikdy neprepíše ani nezmaže.
        var recId = rec ? rec.id : null;
        var keep = replace ? [] : tracks;
        var merged = UT.mergeTracks(keep, imp.tracks || []).filter(function (x) { return x.id !== recId; });
        var ops = replace ? UTStore.listTracks().then(function (all) {
          return Promise.all(all.filter(function (x) { return x && x.id !== recId; }).map(function (x) { return UTStore.deleteTrack(x.id); }));
        }) : Promise.resolve();
        return ops.then(function () { return Promise.all(merged.map(UTStore.putTrack)); }).then(function () {
          tracks = merged.sort(function (a, b) { return b.start - a.start; }); mapTrack = null;
        });
      }).then(function () {
        closeDialog(); filt = { q: '', cats: null, fav: false, sort: filt.sort }; mapV = null; render();
        toast(replace ? t('importReplaced') : t('importMerged'));
      }).catch(showError);
    };
    if (replace) confirmBox(t('confirmReplace'), t('importReplace')).then(function (ok) { if (ok) go(); });
    else go();
  }
  function wipeAll() {
    confirmBox(t('confirmWipe'), t('wipeBtn')).then(function (ok) {
      if (!ok) return;
      if (rec) {
        var TR = rec.native ? trackPlugin() : null;
        if (TR) TR.stop({ clear: true }).catch(function () {});
        if (rec.watch != null) navigator.geolocation.clearWatch(rec.watch);
        if (rec.wake) rec.wake.release().catch(function () {});
        clearInterval(recTimer); clearInterval(recSaveTimer);
        rec = null; setPref('rec', null); document.body.classList.remove('recording'); $('rec-bar').hidden = true;
      }
      tracks = []; mapTrack = null; areas = [];
      Object.keys(urlCache).forEach(dropUrl);
      UTStore.clearAll().then(function () {
        state = UT.emptyState(); filt = { q: '', cats: null, fav: false, sort: 'date' }; mapV = null; mapSel = null;
        return save();
      }).then(function () { closeDialog(); setView('list'); toast(t('wiped')); }).catch(showError);
    });
  }

  // ---------- Nastavenia ----------
  function openSettings() {
    var langOpts = I18N.languages().map(function (l) {
      return '<option value="' + esc(l.code) + '"' + (l.code === I18N.lang() ? ' selected' : '') + '>' + esc(l.flag + ' ' + l.name) + '</option>';
    }).join('');
    var cur = curPalette();
    var nPhotos = UT.photoIds(state).length;
    var html =
      '<label>' + esc(t('langLabel')) + '<select id="s-lang">' + langOpts + '</select></label>' +
      '<fieldset><legend>' + esc(t('palLabel')) + '</legend><div class="swatches">' + PALETTE_KEYS.map(function (k) {
        return '<button type="button" data-pal="' + k + '" aria-label="' + PALETTES[k].label + '" title="' + PALETTES[k].label + '" aria-pressed="' + (k === cur) + '" style="background:' + PALETTES[k].swatch + '"></button>';
      }).join('') + '</div></fieldset>' +
      '<div class="two"><label>' + esc(t('palMode')) + '<select id="s-mode"><option value="dark">' + esc(t('modeDark')) + '</option><option value="light"' + (getPref('mode') === 'light' ? ' selected' : '') + '>' + esc(t('modeLight')) + '</option></select></label>' +
      '<label>' + esc(t('fontLabel')) + '<select id="s-font">' + FONT_SCALES.map(function (z, i) {
        return '<option value="' + z + '"' + (z === fontScale() ? ' selected' : '') + '>' + esc(t(['fontNormal', 'fontLarge', 'fontXLarge'][i])) + '</option>';
      }).join('') + '</select></label></div>' +
      '<label>' + esc(t('coordFmtLabel')) + '<select id="s-coord">' + [['dec', '48.148600, 17.107700'], ['dm', 'N 48° 08.916′ E 17° 06.462′'], ['dms', '48° 08′ 55.0″ N 17° 06′ 27.7″ E']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.settings.coordFmt === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="check-row"><input type="checkbox" id="s-autogps"' + (getPref('autoGps') !== false ? ' checked' : '') + '> ' + esc(t('autoGps')) + '</label>' +
      areasSettingsHtml() +
      '<h3 class="sec">' + esc(t('dataTitle')) + '</h3>' +
      '<p class="muted">' + esc(t('dataCount', { n: state.finds.length, p: nPhotos })) + '<br>' + esc(state.settings.lastExport ? t('lastExport', { date: fmtDate(state.settings.lastExport) }) : t('noExport')) + '</p>' +
      '<div class="stack"><button type="button" class="btn" data-act="export">' + icon('download') + ' ' + esc(t('exportBackup')) + '</button>' +
      '<button type="button" class="btn" data-act="restore">' + icon('upload') + ' ' + esc(t('importBtnLong')) + '</button>' +
      '<div class="two"><button type="button" class="btn" data-act="export-gpx">' + icon('map') + ' GPX</button><button type="button" class="btn" data-act="export-csv">' + icon('download') + ' CSV</button></div>' +
      '<p class="muted small-note">' + esc(t('exportHint')) + '</p>' +
      '<button type="button" class="btn danger" data-act="wipe">' + icon('trash') + ' ' + esc(t('wipeBtn')) + '</button></div>' +
      (trackPlugin() ? '<h3 class="sec">' + esc(t('tabTracks')) + '</h3><p class="muted small-note">' + esc(t('trkPowerText')) + '</p><button type="button" class="btn" data-act="power-dlg">' + esc(t('trkPowerTitle')) + '</button>' : '') +
      '<h3 class="sec">' + esc(t('privacyTitle')) + '</h3>' +
      '<div class="legal"><ul><li>' + esc(t('priv1')) + '</li><li>' + esc(t('priv2')) + '</li><li>' + esc(t('priv3')) + '</li><li>' + esc(t('priv4')) + '</li><li>' + esc(t('priv6')) + '</li><li>' + esc(t('priv5')) + '</li></ul>' +
      '<p style="margin-top:6px">' + esc(t('aboutText')) + ' <a href="THIRD-PARTY-NOTICES.txt" target="_blank" rel="noopener">' + esc(t('licenses')) + '</a> · <a href="LICENSE" target="_blank" rel="noopener">' + esc(t('appLicense')) + '</a></p></div>';
    openDialog(t('settings'), html, { kind: 'settings' });
  }

  // ---------- Udalosti ----------
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target : null;
    if (!el) return;
    // Filtre kategórií (zoznam aj mapa)
    if (el.closest('main') && el.closest('.chips') && onChipClick(e)) return;
    var open = el.closest('[data-open]');
    if (open) { openFind(open.dataset.open); return; }
    var vp = el.closest('[data-view-photo]');
    if (vp) { openViewer(dlg.dataset.find, Number(vp.dataset.viewPhoto)); return; }
    var vw = el.closest('[data-viewer]');
    if (vw) { openViewer(dlg.dataset.find, Number(vw.dataset.viewer)); return; }
    var pc = el.closest('[data-pick-cat]');
    if (pc) {
      draft.cat = pc.dataset.pickCat;
      dlgBody.querySelectorAll('[data-pick-cat]').forEach(function (b) { b.classList.toggle('on', b === pc); });
      return;
    }
    var rt = el.closest('[data-rate]');
    if (rt) {
      var n = Number(rt.dataset.rate);
      draft.rating = draft.rating === n ? 0 : n;
      dlgBody.querySelectorAll('[data-rate]').forEach(function (b) { b.classList.toggle('on', Number(b.dataset.rate) <= draft.rating); });
      return;
    }
    var ep = el.closest('[data-edit-photo]');
    if (ep) { readEditor(); editPhoto(Number(ep.dataset.editPhoto)); return; }
    var ph = el.closest('[data-ph]');
    if (ph) { onPhotoAction(ph.dataset.ph); return; }
    if (el.closest('#gps-btn')) { startGps(); return; }
    if (el.closest('#gps-stop')) { useGpsBest(); stopGps(); refreshGpsUi(); return; }
    if (el.closest('#gps-clear')) { stopGps(); draft.lat = draft.lon = draft.acc = draft.alt = null; refreshGpsUi(); return; }
    if (el.closest('#exif-btn')) { readEditor(); applyExif(); showEditor(); toast(t('gpsTakenFromPhoto')); return; }
    var pal = el.closest('[data-pal]');
    if (pal) { setPref('palette', pal.dataset.pal); applyPalette(); openSettings(); return; }
    var ci = el.closest('[data-cicon]'), cc = el.closest('[data-ccolor]');
    if (ci || cc) {
      var attr = ci ? 'data-cicon' : 'data-ccolor', btn = ci || cc;
      dlgBody.querySelectorAll('[' + attr + ']').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      return;
    }
    var bk = el.closest('[data-backup]');
    if (bk) { restoreNative(bk.dataset.backup); return; }
    var ad = el.closest('[data-area-del]');
    if (ad) { deleteArea(ad.dataset.areaDel); return; }
    var bd = el.closest('[data-backup-del]');
    if (bd) { deleteBackupFile(bd.dataset.backupDel); return; }
    var trk = el.closest('[data-track]');
    if (trk) { openTrack(trk.dataset.track); return; }
    var act = el.closest('[data-act]');
    if (!act) return;
    var a = act.dataset.act, id = act.dataset.id;
    if (a === 'add') openEditor(null);
    else if (a === 'open') openFind(id);
    else if (a === 'edit') openEditor(id);
    else if (a === 'delete') deleteFind(id);
    else if (a === 'fav') { var f = findById(id); if (f) { f.fav = !f.fav; f.updated = Date.now(); save(); openFind(id); render(); } }
    else if (a === 'navigate') openNavigate(id);
    else if (a === 'show-on-map') showOnMap(id);
    else if (a === 'copy-coords') { var fc = findById(id); if (fc) copyText(coordsText(fc)); }
    else if (a === 'locate-list') { locateOnce(false).then(function (p) { if (p) { if (filt.sort === 'date') filt.sort = 'dist'; render(); } }); }
    else if (a === 'cat-new') openCat(null);
    else if (a === 'cat-edit') openCat(id);
    else if (a === 'cat-del') deleteCat(id);
    else if (a === 'cat-show') { filt.cats = [id]; filt.fav = false; setView('list'); }
    else if (a === 'export') exportBackup();
    else if (a === 'export-gpx') exportGpx();
    else if (a === 'export-csv') exportCsv();
    else if (a === 'restore') openRestore();
    else if (a === 'pick-file') pickFile();
    else if (a === 'imp-merge') runImport(false);
    else if (a === 'imp-replace') runImport(true);
    else if (a === 'wipe') wipeAll();
    else if (a === 'base-dl') openBaseDialog();
    else if (a === 'rec-start') startRecording();
    else if (a === 'rec-stop') stopRecording();
    else if (a === 'track-map') trackOnMap(id);
    else if (a === 'track-gpx') { var tg = tracks.filter(function (x) { return x.id === id; })[0]; if (tg) saveFile('spitalik-track-' + UT.isoDate(new Date(tg.start)) + '-' + (UT.slug(tg.name) || 'track') + '.gpx', 'application/gpx+xml', UT.toGPX([], catName, t('appName'), [tg])).catch(showError); }
    else if (a === 'track-del') deleteTrack(id);
    else if (a === 'track-maps') trackInMaps(id);
    else if (a === 'power-dlg') openPowerDialog();
    else if (a === 'power-ask' || a === 'power-vendor') { var TRp = trackPlugin(); if (TRp) (a === 'power-ask' ? TRp.askBattery() : TRp.vendorSettings()).catch(function () {}).then(closeDialog); }
    else if (a === 'close') closeDialog();
  });
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el.matches('[data-photo-in]')) { addPhotos(el.files); return; }
    if (el.matches('[data-track-vis]')) { setTrackVisible([el.dataset.trackVis], el.checked); return; }
    if (el.id === 'trk-all') { setTrackVisible(tracks.map(function (x) { return x.id; }), el.checked); return; }
    if (el.id === 'sort') {
      filt.sort = el.value;
      if (filt.sort === 'dist' && !here) locateOnce(false).then(render); else render();
      return;
    }
    if (el.id === 's-lang') { setPref('lang', el.value); applyLang(el.value); render(); openSettings(); }
    else if (el.id === 's-mode') { setPref('mode', el.value); applyPalette(); }
    else if (el.id === 's-font') { setPref('fontScale', Number(el.value)); applyFont(); if (view === 'map') sizeMap(); }
    else if (el.id === 's-coord') { state.settings.coordFmt = el.value; save(); }
    else if (el.id === 's-autogps') setPref('autoGps', el.checked);
    else if (el.id === 's-areakm') setPref('areaKm', Number(el.value));
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'q') {
      filt.q = e.target.value;
      var box = $('finds');
      if (!box) return;
      var list = visibleFinds();
      box.innerHTML = list.length ? list.map(findRow).join('') : '<p class="muted empty">' + esc(t('noMatch')) + '</p>';
      main.querySelector('.count-line span').textContent = t('countFinds', { n: list.length, total: state.finds.length });
      hydrate(box);
    }
  });
  document.querySelectorAll('#tabs button').forEach(function (b) { b.addEventListener('click', function () { setView(b.dataset.tab); }); });
  $('btn-add').addEventListener('click', function () { openEditor(null); });
  $('rec-stop').addEventListener('click', stopRecording);
  $('btn-settings').addEventListener('click', openSettings);
  $('btn-home').addEventListener('click', function () { setView('list'); });

  // Inštalácia PWA
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredInstall = e; $('btn-install').hidden = false; });
  $('btn-install').addEventListener('click', function () {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    deferredInstall.userChoice.finally(function () { deferredInstall = null; $('btn-install').hidden = true; });
  });

  // Tlačidlo Späť v Androide: zavrie dialóg, potom prejde na zoznam, potom appku minimalizuje.
  var AppP = capPlugin('App');
  if (AppP) {
    AppP.addListener('backButton', function () {
      if ($('cdlg').open) $('cdlg').close();
      else if (dlg.open) {
        if (dlg.dataset.kind === 'editor' && photoIdx >= 0 && !dlgBody.querySelector('#f-coords')) { showEditor(); return; }
        closeDialog();
      }
      else if (view !== 'list') setView('list');
      else AppP.minimizeApp();
    });
  }
  // Pri odchode do pozadia sa sledovanie polohy na mape zastaví (šetrí batériu).
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && mapGps != null) { stopMapGps(); var b = main.querySelector('[data-map="me"]'); if (b) b.classList.remove('on'); }
    if (rec) {
      if (document.hidden) saveRec();
      else if (rec.native) { pollTick = 0; pollRec(); }
      else keepAwake();
    }
  });

  // ---------- Štart ----------
  function boot() {
    applyPalette();
    applyFont();
    applyLang(getPref('lang') || detectLang());
    setView('list');
    UTStore.open().then(UTStore.loadState).then(function (raw) {
      state = UT.normalizeState(raw || UT.emptyState());
      return Promise.all([loadTracks(), loadAreas()]).catch(function (e) { console.error(e); }).then(resumeRecording).catch(function (e) { console.error(e); });
    }).then(function () {
      render();
      // Ak je poloha už povolená, zistí sa potichu (vzdialenosti v zozname).
      if (geoOk && navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' }).then(function (p) {
          if (p.state === 'granted') locateOnce(true).then(function (h) { if (h && view === 'list') render(); });
        }).catch(function () {});
      }
    }).catch(function (e) {
      console.error(e);
      main.innerHTML = '<div class="card"><p>' + esc(t('errDb')) + '</p></div>';
    });
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* nič */ }
    if (!NATIVE && 'serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }
  boot();
})();
