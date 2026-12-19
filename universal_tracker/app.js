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
  var filt = { q: '', cats: null, fav: false, minRate: 0, year: 0, month: 0, sort: 'date' };
  var here = null;          // posledná známa poloha { lat, lon, acc, at }
  var toastTimer = null;
  var saveChain = Promise.resolve();
  var deferredInstall = null;

  var $ = function (id) { return document.getElementById(id); };
  var main = $('view');
  var dlg = $('dlg'), dlgForm = $('dlg-form'), dlgBody = $('dlg-body'), dlgErr = $('dlg-error');
  var dlgSubmit = null, dlgClose = null;
  var dlgGuard = null, dlgSnap = null, dlgTouched = false, dlgToken = 0;   // kontrola neuložených zmien

  // ---------- Predvoľby zariadenia ----------
  function getPref(k) {
    try { var p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; return Object.prototype.hasOwnProperty.call(p, k) ? p[k] : null; } catch (e) { return null; }
  }
  function setPref(k, v) {
    try { var p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; p[k] = v; localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) { /* bez predvolieb */ }
  }

  // ---------- Jazyk ----------
  // prvé spustenie (bez uloženého jazyka): jazyk telefónu, inak angličtina
  function detectLang() { return I18N.detect(); }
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
  // Hláška dole. Pri otvorenom okne sa vloží doň (modálne okno je nad stránkou a stránka pod ním nereaguje).
  // actText + onAct: hláška s tlačidlom (napr. Vrátiť), ostane dlhšie; onGone sa zavolá, keď zmizne bez stlačenia.
  var toastGone = null;
  function toast(msg, actText, onAct, onGone) {
    var el = $('toast');
    clearTimeout(toastTimer);
    var prev = toastGone; toastGone = null;
    if (prev) prev();
    var host = document.body;
    ['dlg', 'cdlg', 'gal', 'sos'].forEach(function (id) { var d = $(id); if (d && d.open) host = d; });
    if (el.parentNode !== host) host.appendChild(el);
    el.textContent = msg;
    if (actText) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'toast-act'; b.textContent = actText;
      b.addEventListener('click', function () { clearTimeout(toastTimer); toastGone = null; el.hidden = true; onAct(); });
      el.appendChild(b);
      toastGone = onGone || null;
    }
    el.hidden = false;
    toastTimer = setTimeout(function () { el.hidden = true; var g = toastGone; toastGone = null; if (g) g(); }, actText ? 7000 : 2800);
  }
  // Neočakávaná chyba v kóde alebo v nespracovanom Promise: krátka hláška namiesto ticha (najviac raz za 5 s).
  var lastCrash = 0;
  function onCrash(e) {
    try {
      console.error(e && (e.error || e.reason || e.message) || e);
      // chyba pri načítaní obrázka či iného súboru nie je chyba appky
      if (e && e.type === 'error' && !e.error && !e.message) return;
      if (Date.now() - lastCrash < 5000) return;
      lastCrash = Date.now();
      toast(t('errUnexpected'));
    } catch (x) { /* hláška o chybe nesmie sama spadnúť */ }
  }
  window.addEventListener('error', onCrash);
  window.addEventListener('unhandledrejection', onCrash);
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
  // Čas „HH:MM“ podľa jazyka (napr. 14:05 alebo 2:05 PM).
  function fmtTime(hm) {
    var m = /^(\d{2}):(\d{2})$/.exec(hm || '');
    if (!m) return '';
    var d = new Date(2000, 0, 1, Number(m[1]), Number(m[2]));
    return d.toLocaleTimeString(htmlLang(), { hour: '2-digit', minute: '2-digit' });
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
    filter: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
    sms: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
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
    pause: '<path d="M8 5v14M16 5v14"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    car: '<path d="M5 16V11l2-5h10l2 5v5"/><path d="M3 16h18v3H3z"/><circle cx="7.5" cy="13" r="1"/><circle cx="16.5" cy="13" r="1"/>',
    home: '<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>',
    share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>',
    scissors: '<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.5 8.5 20 18M8.5 15.5 20 6"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    finger: '<path d="M12 11v4c0 2-.5 4-2 6"/><path d="M8 13v-2a4 4 0 0 1 8 0v3c0 2.5-.5 4.5-1.5 6"/><path d="M5 15v-4a7 7 0 0 1 14 0v2"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
    chart: '<path d="M4 20V11M10 20V5M16 20v-6M2 20h20"/>',
    ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M12 5l3 7h-6z" fill="currentColor"/><path d="M12 19l-3-7h6z"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',

    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    layers: '<path d="M12 3 2 8.5l10 5.5 10-5.5z"/><path d="M2 13l10 5.5L22 13"/><path d="M2 17.5 12 23l10-5.5"/>',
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
    // nový alebo zmenený nález počas nahrávania: služba dostane aktuálny zoznam nálezísk
    if (rec && rec.native) syncNear();
    scheduleSeasonSoon();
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
  function dropUrl(id) {
    if (urlCache[id]) { URL.revokeObjectURL(urlCache[id]); delete urlCache[id]; }
    if (thumbCache[id]) { URL.revokeObjectURL(thumbCache[id]); delete thumbCache[id]; }
  }
  // Malý náhľad fotky do zoznamu (strana najviac THUMB px). Uloží sa pri fotke ako `thumb`;
  // fotkám bez neho (staršie, zo zálohy, po úprave) sa dorobí pri prvom zobrazení, po jednej.
  var THUMB = 168, thumbCache = {}, thumbChain = Promise.resolve();
  function makeThumb(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () {
        try {
          var k = Math.min(1, THUMB / Math.max(img.naturalWidth, img.naturalHeight, 1));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          c.toBlob(function (b) { if (b) resolve(b); else reject(new Error('photo')); }, 'image/jpeg', 0.78);
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('photo')); };
      img.src = url;
    });
  }
  function thumbUrl(id) {
    if (thumbCache[id]) return Promise.resolve(thumbCache[id]);
    return UTStore.getPhoto(id).then(function (r) {
      if (!r || !(r.blob instanceof Blob)) return '';
      if (r.thumb instanceof Blob) return thumbCache[id] || (thumbCache[id] = URL.createObjectURL(r.thumb));
      var job = thumbChain.then(function () {
        if (thumbCache[id]) return thumbCache[id];
        return makeThumb(r.blob).then(function (tb) {
          // fotka sa medzitým mohla zmeniť alebo zmazať: náhľad sa zapíše len k tej istej
          return UTStore.getPhoto(id).then(function (cur) {
            if (cur && cur.blob instanceof Blob && cur.blob.size === r.blob.size) { cur.thumb = tb; return UTStore.putPhoto(cur); }
          }).then(function () { return thumbCache[id] || (thumbCache[id] = URL.createObjectURL(tb)); });
        });
      });
      thumbChain = job.catch(function () {});
      // keď sa náhľad nepodarí, ukáže sa celá fotka
      return job.catch(function () { return photoUrl(id); });
    });
  }
  // Doplní obrázky do <img data-pid> (celá fotka) a <img data-tid> (náhľad) v danom kontajneri.
  function hydrate(root) {
    root.querySelectorAll('img[data-tid]').forEach(function (img) {
      thumbUrl(img.dataset.tid).then(function (u) { if (u) img.src = u; else img.remove(); }).catch(function () {});
    });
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
    // Zrušiť dole má každé okno s ✕ (robí to isté ako ✕); Uložiť len formuláre
    $('dlg-actions').hidden = false;
    $('dlg-save').hidden = !opts.onSubmit;
    $('dlg-save').textContent = opts.saveText || t('save');
    // tlačidlo je spoločné pre všetky okná: zablokované z predchádzajúceho (napr. po stiahnutí mapy) sa znova povolí
    $('dlg-save').disabled = false;
    dlg.dataset.kind = opts.kind || '';
    // Neuložené zmeny: formulár s Uložiť sa pri zatvorení (✕, Zrušiť, Esc, Späť) opýta, či zmeny uložiť.
    // opts.guard: funkcia (vlastná kontrola, napr. editor nálezu) alebo false (okno bez údajov: zdieľanie, sťahovanie, import).
    dlgGuard = opts.onSubmit && opts.guard !== false ? (typeof opts.guard === 'function' ? opts.guard : 'form') : null;
    dlgTouched = false; dlgSnap = null;
    var tok = ++dlgToken;
    // odtlačok až po vložení hodnôt, ktoré volajúci doplní hneď po otvorení
    if (dlgGuard === 'form') setTimeout(function () { if (tok === dlgToken) dlgSnap = formSig(); }, 0);
    if (!dlg.open) dlg.showModal();
    dlgForm.scrollTop = 0;
    raiseLock();
  }
  function closeDialog() { stopDialogWork(); if (dlg.open) dlg.close(); }
  function stopDialogWork() {
    var f = dlgClose; dlgClose = null;
    if (f) try { f(); } catch (e) { console.error(e); }
  }
  // Udalosť close prichádza oneskorene: ak sa medzitým otvoril ďalší obsah (napr. detail po uložení), nič sa nemaže.
  dlg.addEventListener('close', function () { if (dlg.open) return; stopDialogWork(); dlgBody.innerHTML = ''; dlg.dataset.kind = ''; });
  [$('dlg-grab'), $('dlg-title')].forEach(function (el) {
    var y0 = null, dy = 0;
    function end() {
      if (y0 == null) return;
      y0 = null;
      dlg.style.transition = 'transform .18s ease-out'; dlg.style.transform = '';
      if (dy > 80) requestClose();
      dy = 0;
    }
    el.addEventListener('pointerdown', function (e) {
      if (!window.matchMedia || !window.matchMedia('(max-width: 640px)').matches) return;
      y0 = e.clientY; dy = 0; dlg.style.transition = 'none';
      try { el.setPointerCapture(e.pointerId); } catch (er) { /* bez zachytenia */ }
    });
    el.addEventListener('pointermove', function (e) { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); dlg.style.transform = dy ? 'translateY(' + dy + 'px)' : ''; });
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  });
  // Odtlačok hodnôt formulára v okne (bez súborov a tlačidiel).
  // Voľba ikony a farby kategórie sú tlačidlá s aria-pressed; prepínač Zobraziť na mape v detaile trasy sa ukladá hneď.
  var SIG_PRESSED = '[data-cicon][aria-pressed], [data-ccolor][aria-pressed], [data-tcolor][aria-pressed]';
  function formSig() {
    return Array.prototype.map.call(dlgBody.querySelectorAll('input, select, textarea, ' + SIG_PRESSED), function (el) {
      if (el.type === 'file' || el.type === 'button' && !el.hasAttribute('aria-pressed') || el.type === 'submit' || el.hasAttribute('data-track-vis')) return '';
      if (el.tagName === 'BUTTON') return el.getAttribute('aria-pressed');
      return (el.name || el.id || '') + '=' + (el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value);
    }).join('\n');
  }
  function dialogDirty() {
    if (!dlg.open || !dlgGuard) return false;
    if (typeof dlgGuard === 'function') { try { return !!dlgGuard(); } catch (e) { return false; } }
    return dlgTouched && dlgSnap != null && formSig() !== dlgSnap;
  }
  // Zatvorenie používateľom: pri zmenených údajoch otázka Uložiť / Neukladať / Zrušiť (zostať vo formulári).
  var asking = false;
  function requestClose() {
    if (asking) return;
    if (dlg.dataset.kind === 'editor' && photoIdx >= 0 && !dlgBody.querySelector('#f-coords')) showEditor();
    if (!dialogDirty()) { closeDialog(); return; }
    asking = true;
    choiceBox(t('unsavedMsg'), t('save'), t('unsavedDiscard')).then(function (a) {
      asking = false;
      if (a === 'yes') { if (dlgForm.requestSubmit) dlgForm.requestSubmit(); else $('dlg-save').click(); }
      else if (a === 'alt') closeDialog();
    });
  }
  // zmena urobená používateľom: appka sama udalosti input/change neposiela (hodnoty nastavené kódom ich nevyvolajú)
  dlgBody.addEventListener('input', function (e) { dlgTouched = true; });
  dlgBody.addEventListener('change', function (e) { dlgTouched = true; });
  dlgBody.addEventListener('click', function (e) { if (e.target.closest(SIG_PRESSED)) dlgTouched = true; });
  dlg.addEventListener('cancel', function (e) { if (dlgGuard) { e.preventDefault(); requestClose(); } });
  $('dlg-x').addEventListener('click', requestClose);
  $('dlg-cancel').addEventListener('click', requestClose);
  dlgForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!dlgSubmit) return;
    var r = dlgSubmit();
    Promise.resolve(r).then(function (err) {
      if (err) { dlgErr.textContent = err; dlgErr.hidden = false; } else buzz();
    }).catch(showError);
  });
  // Potvrdenie vo vlastnom okne. Vráti Promise<boolean>.
  var cdlg = $('cdlg');
  // Tri voľby: 'yes' (hlavné tlačidlo, napr. Uložiť), 'alt' (napr. Neukladať), 'no' (Zrušiť, Esc, Späť).
  function choiceBox(msg, yesText, altText) {
    return new Promise(function (resolve) {
      var yes = $('cdlg-yes'), alt = $('cdlg-alt');
      $('cdlg-msg').textContent = msg;
      yes.textContent = yesText; yes.classList.remove('danger-fill'); yes.classList.add('primary');
      alt.textContent = altText; alt.hidden = false;
      var done = function (v) {
        if (cdlg.open) cdlg.close();
        yes.onclick = alt.onclick = $('cdlg-no').onclick = null; cdlg.oncancel = null;
        alt.hidden = true; yes.classList.add('danger-fill'); yes.classList.remove('primary');
        resolve(v);
      };
      yes.onclick = function () { done('yes'); };
      alt.onclick = function () { done('alt'); };
      $('cdlg-no').onclick = function () { done('no'); };
      cdlg.oncancel = function () { done('no'); };
      cdlg.showModal();
      raiseLock();
    });
  }
  function confirmBox(msg, yesText) {
    return new Promise(function (resolve) {
      $('cdlg-msg').textContent = msg;
      $('cdlg-yes').textContent = yesText || t('delete');
      var done = function (v) { if (cdlg.open) cdlg.close(); $('cdlg-yes').onclick = null; $('cdlg-no').onclick = null; cdlg.oncancel = null; resolve(v); };
      $('cdlg-yes').onclick = function () { done(true); };
      $('cdlg-no').onclick = function () { done(false); };
      cdlg.oncancel = function () { done(false); };
      cdlg.showModal();
      // potvrdenie „Zabudnutý PIN“ patrí nad zámok, iné pod neho
      if (!(locked && msg === t('lockForgotConfirm'))) raiseLock();
    });
  }

  // ---------- Vykreslenie ----------
  // Tlačidlo + vpravo dole je len na kartách Nálezy (nový nález) a Trasy (plán trasy), nie na Mape a v Kategóriách.
  function fabOn() { return view === 'list' || view === 'tracks'; }
  var enterTimer = 0;
  var TAB_TITLE = { list: 'tabList', map: 'tabMap', tracks: 'tabTracks', cats: 'tabCats' };
  // krátke zavibrovanie ako odozva na uloženie a označenie
  function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms || 12); } catch (e) { /* bez vibrácie */ } }
  function setView(v) {
    if (view === 'map' && v !== 'map') stopMapGps();
    if (v !== 'map') mover = null;
    sel = null;
    view = v;
    $('btn-add').hidden = !fabOn();
    // na záložke Trasy tlačidlo + naplánuje trasu, inde pridá nález
    var lbl = t(v === 'tracks' ? 'planNew' : 'addFind');
    $('btn-add').setAttribute('aria-label', lbl); $('btn-add').title = lbl;
    main.dataset.tab = v;
    main.className = (v === 'map' ? 'map-view ' : '') + 'enter';
    document.body.classList.toggle('on-map', v === 'map');
    clearTimeout(enterTimer); enterTimer = setTimeout(function () { main.classList.remove('enter'); }, 260);
    document.querySelectorAll('#tabs button[data-tab]').forEach(function (b) {
      if (b.dataset.tab === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    render();
  }
  // ---------- Hromadný výber v zozname nálezov a trás ----------
  // sel = { kind: 'finds' | 'tracks', ids: { id: 1 } }; ťuknutie na riadok ho označí namiesto otvorenia.
  var sel = null;
  function selStart(kind, id) { sel = { kind: kind, ids: {} }; if (id) sel.ids[id] = 1; render(); }
  function selEnd() { if (sel) { sel = null; render(); } }
  function selIds() {
    if (!sel) return [];
    var have = sel.kind === 'finds' ? state.finds : tracks;
    return have.filter(function (x) { return sel.ids[x.id]; }).map(function (x) { return x.id; });
  }
  function selToggle(id) { if (sel.ids[id]) delete sel.ids[id]; else sel.ids[id] = 1; buzz(); render(); }
  function selBarHtml(kind) {
    if (!sel || sel.kind !== kind) return '';
    var n = selIds().length, dis = n ? '' : ' disabled';
    return '<div class="sel-bar" id="sel-bar"><b>' + esc(t('selCount', { n: n })) + '</b><div class="sel-acts">' +
      '<button type="button" class="btn small" data-act="sel-all">' + esc(t('selAll')) + '</button>' +
      (kind === 'finds' ? '<button type="button" class="btn small" data-act="sel-cat"' + dis + '>' + icon('tag') + ' ' + esc(t('fCategory')) + '</button>' : '') +
      '<button type="button" class="btn small" data-act="sel-gpx"' + dis + '>' + icon('download') + ' GPX</button>' +
      '<button type="button" class="btn small danger" data-act="sel-del"' + dis + '>' + icon('trash') + ' ' + esc(t('delete')) + '</button>' +
      '<button type="button" class="btn small primary" data-act="sel-done">' + icon('check') + ' ' + esc(t('done')) + '</button></div></div>';
  }
  function selAll() {
    var list = sel.kind === 'finds' ? visibleFinds() : tracks, all = list.length && list.every(function (x) { return sel.ids[x.id]; });
    sel.ids = {};
    if (!all) list.forEach(function (x) { sel.ids[x.id] = 1; });
    render();
  }
  function selDelete() {
    var ids = selIds(), kind = sel.kind;
    if (!ids.length) return;
    confirmBox(t(kind === 'finds' ? 'selConfirmFinds' : 'selConfirmTracks', { n: ids.length })).then(function (ok) {
      if (!ok) return;
      sel = null;
      if (kind === 'finds') removeFinds(state.finds.filter(function (f) { return ids.indexOf(f.id) >= 0; }));
      else return removeTracks(tracks.filter(function (x) { return ids.indexOf(x.id) >= 0; }));
    }).catch(showError);
  }
  function selGpx() {
    var ids = selIds();
    if (!ids.length) return;
    var fs = sel.kind === 'finds' ? state.finds.filter(function (f) { return ids.indexOf(f.id) >= 0 && hasPos(f); }) : [];
    var trs = sel.kind === 'tracks' ? tracks.filter(function (x) { return ids.indexOf(x.id) >= 0; }) : [];
    if (!fs.length && !trs.length) { toast(t('gpxNone')); return; }
    saveFile('spitalik-tracker-' + today() + '-' + (fs.length || trs.length) + '.gpx', 'application/gpx+xml', UT.toGPX(fs, catName, t('appName'), trs)).catch(showError);
  }
  function selCat() {
    var ids = selIds();
    if (!ids.length) return;
    openDialog(t('selCatTitle', { n: ids.length }), '<label>' + esc(t('fCategory')) + '<select name="scat">' + state.cats.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(catName(c)) + '</option>';
    }).join('') + '</select></label>', { kind: 'selcat', guard: false, onSubmit: function () {
      var cat = dlgForm.elements.scat.value, now = Date.now();
      if (!findCatOk(cat)) return t('errGeneric');
      state.finds.forEach(function (f) { if (ids.indexOf(f.id) >= 0) { f.cat = cat; f.updated = now; } });
      sel = null; save(); closeDialog(); render(); toast(t('saved'));
      return null;
    } });
  }
  // ---------- Úvod pri prvom spustení ----------
  var INTRO = [['pin', 'intro1Title', 'intro1Text'], ['map', 'intro2Title', 'intro2Text'], ['route', 'intro3Title', 'intro3Text'], ['phone', 'intro4Title', 'intro4Text']];
  function openIntro(i) {
    i = Math.max(0, Math.min(INTRO.length - 1, i || 0));
    setPref('intro', 1);
    var st = INTRO[i], last = i === INTRO.length - 1;
    openDialog(t('introTitle'), '<div class="intro"><div class="big">' + icon(st[0]) + '</div><h2>' + esc(t(st[1])) + '</h2><p>' + esc(t(st[2])) + '</p>' +
      '<div class="intro-dots" aria-hidden="true">' + INTRO.map(function (x, k) { return '<i' + (k === i ? ' class="on"' : '') + '></i>'; }).join('') + '</div>' +
      '<button type="button" class="btn primary block" data-act="intro-next" data-id="' + (last ? -1 : i + 1) + '">' + esc(last ? t('introStart') : t('introNext')) + '</button></div>', { kind: 'intro' });
  }
  function render() {
    $('top-title').textContent = t(TAB_TITLE[view] || 'tabList');
    if (view === 'map') renderMap();
    else if (view === 'cats') renderCats();
    else if (view === 'tracks') renderTracks();
    else renderList();
  }

  function catChips(withCounts) {
    var counts = {};
    state.finds.forEach(function (f) { counts[f.cat] = (counts[f.cat] || 0) + 1; });
    var h = '<button type="button" class="chip' + (!filt.cats && !filt.fav && !filt.minRate ? ' on' : '') + '" data-fcat="">' + esc(t('filterAll')) + '</button>';
    h += '<button type="button" class="chip' + (filt.fav ? ' on' : '') + '" data-ffav style="--cc:var(--warn)">' + icon('heart') + esc(t('filterFav')) + '</button>';
    // hodnotenie: každé ťuknutie zvýši požadovaný počet hviezdičiek (3+, 4+, 5), potom filter vypne
    if (state.finds.some(function (f) { return f.rating; }))
      h += '<button type="button" class="chip' + (filt.minRate ? ' on' : '') + '" data-frate style="--cc:var(--warn)" title="' + esc(t('filterRate')) + '" aria-label="' + esc(t('filterRate')) + '">★' + (filt.minRate ? ' ' + esc(filt.minRate < 5 ? t('rateMin', { n: filt.minRate }) : '5') : '') + '</button>';
    state.cats.forEach(function (c) {
      if (c.hidden || !counts[c.id]) return;
      var on = filt.cats && filt.cats.indexOf(c.id) >= 0;
      h += '<button type="button" class="chip' + (on ? ' on' : '') + '" data-fcat="' + esc(c.id) + '" style="--cc:' + esc(c.color) + '"><span class="dot"></span>' + esc(catName(c)) +
        (withCounts ? ' <span class="cnt">' + counts[c.id] + '</span>' : '') + '</button>';
    });
    return '<div class="chips">' + h + '</div>';
  }
  // Filter podľa vlastných štítkov (len v zozname, keď nejaké štítky existujú).
  function tagChipsHtml() {
    var tags = UT.allTags(state.finds);
    if (filt.tag && !tags.some(function (x) { return UT.fold(x.tag) === UT.fold(filt.tag); })) filt.tag = '';
    if (!tags.length) return '';
    return '<div class="chips tag-chips">' + tags.slice(0, 40).map(function (x) {
      var on = filt.tag && UT.fold(filt.tag) === UT.fold(x.tag);
      return '<button type="button" class="chip' + (on ? ' on' : '') + '" data-ftag="' + esc(x.tag) + '">#' + esc(x.tag) + ' <span class="cnt">' + x.n + '</span></button>';
    }).join('') + '</div>';
  }
  function onChipClick(e) {
    var fc = e.target.closest('[data-fcat]'), ff = e.target.closest('[data-ffav]'), fr = e.target.closest('[data-frate]');
    var ft = e.target.closest('[data-ftag]');
    if (ft) { filt.tag = filt.tag && UT.fold(filt.tag) === UT.fold(ft.dataset.ftag) ? '' : ft.dataset.ftag; render(); return true; }
    if (ff) { filt.fav = !filt.fav; render(); return true; }
    if (fr) { filt.minRate = filt.minRate >= 5 ? 0 : filt.minRate ? filt.minRate + 1 : 3; render(); return true; }
    if (!fc) return false;
    var id = fc.dataset.fcat;
    if (!id) { filt.cats = null; filt.fav = false; filt.minRate = 0; filt.year = 0; filt.month = 0; filt.tag = ''; }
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
    return UT.filterFinds(state.finds, { q: filt.q, cats: filt.cats, fav: filt.fav, minRate: filt.minRate, tag: filt.tag, year: filt.year, month: filt.month, sort: filt.sort, here: here }, catName);
  }
  function anyFilter() { return !!(filt.cats || filt.fav || filt.minRate || filt.q || filt.year || filt.month || filt.tag); }
  function monthName(m) { return new Date(2000, m - 1, 15).toLocaleDateString(htmlLang(), { month: 'long' }); }
  // Výber roka a mesiaca (sezóna): roky podľa nálezov a návštev.
  function periodFilterHtml() {
    var years = {};
    state.finds.forEach(function (f) { UT.findDates(f).forEach(function (d) { years[d.slice(0, 4)] = 1; }); });
    var ys = Object.keys(years).sort().reverse();
    return '<div class="two period">' +
      '<select id="f-year" aria-label="' + esc(t('filterYear')) + '"><option value="0">' + esc(t('filterYearAll')) + '</option>' + ys.map(function (y) {
        return '<option value="' + esc(y) + '"' + (String(filt.year) === y ? ' selected' : '') + '>' + esc(y) + '</option>';
      }).join('') + '</select>' +
      '<select id="f-month" aria-label="' + esc(t('filterMonth')) + '"><option value="0">' + esc(t('filterMonthAll')) + '</option>' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) {
        return '<option value="' + m + '"' + (filt.month === m ? ' selected' : '') + '>' + esc(monthName(m)) + '</option>';
      }).join('') + '</select></div>';
  }
  // Sezónny tip: náleziská z tohto mesiaca v minulých rokoch (dá sa skryť do konca mesiaca).
  function seasonCardHtml() {
    if (anyFilter()) return '';
    var now = new Date(), m = now.getMonth() + 1, key = now.getFullYear() + '-' + m;
    if (getPref('seasonHide') === key) return '';
    var n = UT.seasonFinds(state.finds, m, now.getFullYear()).length;
    if (!n) return '';
    return '<div class="card tip">' + icon('calendar') + '<div class="tip-body"><b>' + esc(t('seasonTitle', { month: monthName(m) })) + '</b>' +
      '<span class="muted">' + esc(t('seasonText', { n: n })) + '</span>' +
      '<div class="stack inline"><button type="button" class="btn small primary" data-act="season-show">' + esc(t('seasonShow')) + '</button>' +
      '<button type="button" class="btn small" data-act="season-hide">' + esc(t('later')) + '</button></div></div></div>';
  }
  // Pripomienka zálohy podľa nastaveného intervalu (dni od poslednej zálohy alebo od prvého nálezu).
  var BACKUP_EVERY = [0, 7, 14, 30, 90];
  function backupEvery() { var d = getPref('backupEvery'); return BACKUP_EVERY.indexOf(d) >= 0 ? d : 30; }
  function backupDue() {
    var every = backupEvery();
    if (!every || !state.finds.length) return null;
    var snooze = getPref('backupSnooze');
    if (typeof snooze === 'string' && UT.parseISO(snooze) && snooze > today()) return null;
    var last = state.settings.lastExport ? UT.parseISO(state.settings.lastExport).getTime() : Math.min.apply(null, state.finds.map(function (f) { return f.created || Date.now(); }));
    var days = Math.floor((Date.now() - last) / 86400000);
    return days >= every ? { days: days, never: !state.settings.lastExport } : null;
  }
  function backupCardHtml() {
    var due = backupDue();
    if (!due) return '';
    return '<div class="card tip warn">' + icon('download') + '<div class="tip-body"><b>' + esc(t('backupDueTitle')) + '</b>' +
      '<span class="muted">' + esc(due.never ? t('backupNever', { n: state.finds.length }) : t('backupDue', { days: due.days })) + '</span>' +
      '<div class="stack inline"><button type="button" class="btn small primary" data-act="export">' + esc(t('exportBackup')) + '</button>' +
      '<button type="button" class="btn small" data-act="backup-snooze">' + esc(t('later')) + '</button></div></div></div>';
  }

  function findRow(f) {
    var c = catById(f.cat);
    var dist = '';
    if (here && hasPos(f)) {
      var dd = UT.distance(here, f), br = UT.bearing(here, f);
      dist = '<div class="d"><b>' + esc(fmtDist(dd)) + '</b><svg class="arrow ico" viewBox="0 0 24 24" style="transform:rotate(' + Math.round(br) + 'deg)" aria-hidden="true">' + ICON_PATHS.arrow + '</svg> ' + esc(t('dir' + UT.compassIndex(br))) + '</div>';
    } else if (!hasPos(f)) dist = '<div class="d">' + esc(t('noPosShort')) + '</div>';
    // dátum a čas nálezu (novšia návšteva čas nemá, preto len dátum)
    var lastVisit = f.visits.length && f.visits[0].date > f.date;
    var when = lastVisit ? fmtDate(f.visits[0].date) : fmtDate(f.date) + (f.time && f.date ? ' ' + fmtTime(f.time) : '');
    var sub = [f.gone ? t('goneTag') : '', catName(c), when, f.qty, f.visits.length ? t('visitsShort', { n: f.visits.length }) : ''].filter(Boolean).join(' · ');
    return '<button type="button" class="find' + (f.gone ? ' gone' : '') + (sel && sel.kind === 'finds' ? ' pick' + (sel.ids[f.id] ? ' picked' : '') : '') + '"' + (sel && sel.kind === 'finds' ? ' aria-pressed="' + !!sel.ids[f.id] + '"' : '') + ' data-open="' + esc(f.id) + '" style="--cc:' + esc(c.color) + '">' +
      '<span class="thumb">' + (f.photos.length ? '<img alt="" loading="lazy" data-tid="' + esc(f.photos[0]) + '">' : icon(c.icon)) + '</span>' +
      '<span class="info"><span class="t">' + (f.fav ? '<span class="fav-mark">♥</span> ' : '') + esc(f.title || catName(c)) + '</span>' +
      '<span class="s"><i class="cdot"></i>' + esc(sub) + '</span>' + (f.rating ? '<span class="stars">' + stars(f.rating) + '</span>' : '') + '</span>' + dist + '</button>';
  }

  // Kresba do prázdneho stavu (len čiary vo farbách profilu).
  function emptyArt(kind) {
    return '<svg class="art" viewBox="0 0 160 110" aria-hidden="true">' + (kind === 'tracks'
      ? '<path class="dash" d="M26 92c34 0 22-36 52-36s26-28 52-28"/><circle cx="26" cy="92" r="5"/><path class="hl" d="M130 30V8l18 7-18 7"/><path d="M8 102h144"/>'
      : '<path d="M6 98h148M14 98l36-52 20 28M60 98l36-58 46 58M30 98V86"/><path d="M30 86l-7 0 7-13 7 13z"/><path class="hl" d="M96 34s-10-9-10-17a10 10 0 0 1 20 0c0 8-10 17-10 17z"/><circle cx="96" cy="17" r="3"/>') + '</svg>';
  }
  // Rok, mesiac, hodnotenie a triedenie sú v jednom okne; platia hneď po zmene.
  function filterOn() { return !!(filt.year || filt.month || filt.minRate || filt.sort !== 'date'); }
  function openFilter() {
    var sorts = [['date', 'sortDate'], ['dist', 'sortDist'], ['name', 'sortName'], ['rating', 'sortRating']];
    var rates = [[0, t('filterAll')], [3, '★ ' + t('rateMin', { n: 3 })], [4, '★ ' + t('rateMin', { n: 4 })], [5, '★ 5']];
    openDialog(t('filterTitle'), '<label>' + esc(t('sortLabel')) + '<select id="sort">' + sorts.map(function (x) {
      return '<option value="' + x[0] + '"' + (filt.sort === x[0] ? ' selected' : '') + '>' + esc(t(x[1])) + '</option>';
    }).join('') + '</select></label>' + periodFilterHtml() +
      '<label>' + esc(t('filterRate')) + '<select id="f-rate">' + rates.map(function (x) {
        return '<option value="' + x[0] + '"' + (filt.minRate === x[0] ? ' selected' : '') + '>' + esc(x[1]) + '</option>';
      }).join('') + '</select></label>' +
      '<button type="button" class="btn block" data-act="filter-reset">' + esc(t('filterReset')) + '</button>', { kind: 'filter' });
  }
  function filterReset() {
    filt.cats = null; filt.fav = false; filt.minRate = 0; filt.year = 0; filt.month = 0; filt.tag = ''; filt.sort = 'date';
    closeDialog(); render();
  }
  function renderList() {
    if (!state.finds.length) {
      main.innerHTML = '<div class="empty">' + emptyArt('finds') + '<h2>' + esc(t('emptyTitle')) + '</h2><p class="muted" style="margin:8px 0 14px">' + esc(t('emptyText')) + '</p>' +
        '<button type="button" class="btn primary" data-act="add">' + icon('plus') + ' ' + esc(t('addFind')) + '</button></div>';
      return;
    }
    var list = visibleFinds();
    main.innerHTML = selBarHtml('finds') + backupCardHtml() + seasonCardHtml() +
      '<div class="toolbar"><input type="search" id="q" placeholder="' + esc(t('searchPh')) + '" aria-label="' + esc(t('searchPh')) + '" value="' + esc(filt.q) + '" autocomplete="off">' +
      '<button type="button" class="btn icon filt-btn' + (filterOn() ? ' on' : '') + '" data-act="filter" aria-label="' + esc(t('filterTitle')) + '" title="' + esc(t('filterTitle')) + '">' + icon('filter') + '</button></div>' +
      '<div class="chips-row">' + catChips(true) + tagChipsHtml() + '</div>' +
      '<div class="count-line muted"><span>' + esc(t('countFinds', { n: list.length, total: state.finds.length })) + '</span>' +
      (sel ? '' : '<button type="button" class="btn small" data-act="sel-finds">' + icon('check') + ' ' + esc(t('selStart')) + '</button>') +
      '<button type="button" class="btn small" data-act="stats">' + icon('chart') + ' ' + esc(t('statsTitle')) + '</button>' +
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
    if (f.gone) rows.push([t('fGoneRow'), t('goneTag')]);
    if (f.tags && f.tags.length) rows.push([t('fTags'), f.tags.map(function (g) { return '#' + g; }).join('  ')]);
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
      visitsHtml(f) +
      '<div class="btn-row"><button type="button" class="btn" data-act="share-find" data-id="' + esc(f.id) + '">' + icon('share') + ' ' + esc(t('shareFind')) + '</button>' +
      (hasPos(f) ? '<button type="button" class="btn" data-act="base-here" data-id="' + esc(f.id) + '">' + icon('download') + ' ' + esc(t('baseHere')) + '</button>' : '') + '</div>' +
      '<button type="button" class="btn" data-act="move-find" data-id="' + esc(f.id) + '">' + icon('pin') + ' ' + esc(t('moveFind')) + '</button>' +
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
  // ---------- Návštevy náleziska ----------
  function visitsHtml(f) {
    return '<div class="visits"><div class="row"><h3>' + esc(t('visitsTitle')) + (f.visits.length ? ' <span class="muted">(' + f.visits.length + ')</span>' : '') + '</h3>' +
      '<button type="button" class="btn small" data-act="visit-add" data-id="' + esc(f.id) + '">' + icon('plus') + ' ' + esc(t('visitAdd')) + '</button></div>' +
      (f.visits.length ? '<ul class="visit-list">' + f.visits.map(function (v) {
        return '<li><span class="v-main"><b>' + esc(fmtDate(v.date)) + '</b>' + (v.qty ? ' · ' + esc(v.qty) : '') + (v.note ? '<span class="muted">' + esc(v.note) + '</span>' : '') + '</span>' +
          '<button type="button" class="btn small icon" data-act="visit-del" data-id="' + esc(f.id) + '" data-visit="' + esc(v.id) + '" aria-label="' + esc(t('delete')) + '">' + icon('trash') + '</button></li>';
      }).join('') + '</ul>' : '<p class="muted small-note">' + esc(t('visitsNone')) + '</p>') + '</div>';
  }
  function openVisit(fid) {
    var f = findById(fid);
    if (!f) return;
    openDialog(t('visitAdd'), '<p class="muted">' + esc(f.title || catName(f.cat)) + '</p>' +
      '<label>' + esc(t('fDate')) + '<input type="date" name="vdate" value="' + esc(today()) + '"></label>' +
      '<label>' + esc(t('fQty')) + '<input name="vqty" maxlength="40" placeholder="' + esc(t('fQtyPh')) + '" autocomplete="off"></label>' +
      '<label>' + esc(t('fNote')) + '<textarea name="vnote" maxlength="500" placeholder="' + esc(t('visitNotePh')) + '"></textarea></label>',
    { kind: 'visit', onSubmit: function () {
      var el = dlgForm.elements, d = el.vdate.value;
      if (!UT.parseISO(d)) return t('dateBad');
      f.visits = UT.cleanVisits([{ id: UT.newId(), date: d, qty: el.vqty.value, note: el.vnote.value }].concat(f.visits));
      f.updated = Date.now();
      save(); render(); openFind(fid); toast(t('saved'));
      return null;
    } });
  }
  function deleteVisit(fid, vid) {
    var f = findById(fid);
    if (!f) return;
    var v = f.visits.filter(function (x) { return x.id === vid; })[0];
    if (!v) return;
    confirmBox(t('visitConfirmDelete', { date: fmtDate(v.date) })).then(function (ok) {
      if (!ok) return;
      f.visits = f.visits.filter(function (x) { return x.id !== vid; });
      f.updated = Date.now();
      save(); render(); openFind(fid);
      toast(t('deleted'), t('undo'), function () {
        var g = findById(fid);
        if (!g) return;
        g.visits = UT.cleanVisits(g.visits.concat([v])); g.updated = Date.now();
        save(); render();
        if (dlg.open && dlg.dataset.kind === 'detail' && dlg.dataset.find === fid) openFind(fid);
      });
    });
  }

  // ---------- Zdieľanie nálezu ----------
  // Text s názvom, dátumom a polohou (voliteľne zaokrúhlenou na ~1 km) + titulná fotka (bez EXIF, je prekreslená).
  function openShare(fid) {
    var f = findById(fid);
    if (!f) return;
    openDialog(t('shareFind'), '<p class="muted">' + esc(f.title || catName(f.cat)) + '</p>' +
      (hasPos(f) ? '<label class="check-row"><input type="checkbox" name="sround" checked> ' + esc(t('shareRound')) + '</label>' +
        '<label class="check-row"><input type="checkbox" name="spos" checked> ' + esc(t('sharePos')) + '</label>' : '') +
      (f.photos.length ? '<label class="check-row"><input type="checkbox" name="sphoto" checked> ' + esc(t('sharePhoto')) + '</label>' : '') +
      '<p class="muted small-note">' + esc(t('shareHint')) + '</p>',
    { kind: 'share', guard: false, saveText: t('shareBtn'), onSubmit: function () {
      var el = dlgForm.elements;
      var withPos = hasPos(f) && el.spos.checked, round = withPos && el.sround.checked, withPhoto = f.photos.length && el.sphoto.checked;
      var lat = f.lat, lon = f.lon;
      if (round) { lat = Math.round(lat * 100) / 100; lon = Math.round(lon * 100) / 100; }
      var lines = [f.title || catName(f.cat), catName(f.cat) + (f.date ? ' · ' + fmtDate(f.date) : '') + (f.qty ? ' · ' + f.qty : '')];
      if (withPos) lines.push((round ? t('shareApprox') + ' ' : '') + UT.fmtCoords(lat, lon, round ? 'dec' : state.settings.coordFmt), UT.osmUrl(lat, lon));
      var text = lines.join('\n');
      var photo = withPhoto ? UTStore.getPhoto(f.photos[0]).then(function (r) { return r && r.blob instanceof Blob ? r.blob : null; }).catch(function () { return null; }) : Promise.resolve(null);
      return photo.then(function (blob) { return shareOut(text, blob, UT.slug(f.title || catName(f.cat)) || 'find'); }).then(function (ok) {
        if (ok) closeDialog();
        return null;
      });
    } });
  }
  // Odovzdá text (a fotku) inej aplikácii: v Androide cez vlastný plugin, v prehliadači Web Share, inak kopírovanie.
  function shareOut(text, blob, name) {
    var TR = trackPlugin();
    if (TR) {
      var b64 = blob ? blobToB64(blob) : Promise.resolve('');
      return b64.then(function (data) { return TR.share({ text: text, image: data, name: name }); }).then(function () { return true; }, function (e) { showError(e); return false; });
    }
    if (navigator.share) {
      var data = { text: text };
      if (blob && typeof File === 'function') {
        var file = new File([blob], name + '.jpg', { type: blob.type || 'image/jpeg' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) data.files = [file];
      }
      return navigator.share(data).then(function () { return true; }, function (e) { if (e && e.name === 'AbortError') return false; copyText(text); return true; });
    }
    copyText(text);
    return Promise.resolve(true);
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
      closeDialog();
      removeFinds([f]);
    });
  }
  // Zmaže nálezy s možnosťou vrátenia: fotky sa z úložiska zmažú až keď hláška s Vrátiť zmizne.
  // (Ak sa appka medzitým zavrie, osirotené fotky uprace boot.)
  function removeFinds(list) {
    var ids = list.map(function (f) { return f.id; });
    state.finds = state.finds.filter(function (x) { return ids.indexOf(x.id) < 0; });
    if (mapSel && ids.indexOf(mapSel) >= 0) mapSel = null;
    save(); render();
    toast(list.length > 1 ? t('deletedN', { n: list.length }) : t('deleted'), t('undo'), function () {
      list.forEach(function (f) { if (!findById(f.id)) state.finds.push(f); });
      save(); render();
    }, function () {
      list.forEach(function (f) { f.photos.forEach(function (p) { dropUrl(p); UTStore.deletePhoto(p).catch(function () {}); }); });
    });
  }
  // Fotky, na ktoré neodkazuje žiadny nález (zmazanie prerušené zavretím appky), sa odstránia pri štarte.
  function sweepPhotos() {
    var used = {};
    UT.photoIds(state).forEach(function (id) { used[id] = 1; });
    return UTStore.photoKeys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return !used[k]; }).map(function (k) { return UTStore.deletePhoto(k); }));
    }).catch(function () {});
  }

  // Prehliadač fotky s priblížením (dva prsty, dvojité ťuknutie, koliesko).
  // ---------- Galéria fotiek na celú obrazovku ----------
  // Vlastný <dialog> nad detailom nálezu: potiahnutie prstom do strany = ďalšia/predchádzajúca fotka,
  // potiahnutie nadol = zavrieť, dva prsty alebo dvojité ťuknutie = priblíženie (priblížená fotka sa posúva jedným prstom).
  var galDlg = $('gal'), galView = $('gal-view'), galTrack = $('gal-track'), gal = null;
  function openGallery(fid, idx) {
    var f = findById(fid);
    if (!f || !f.photos.length) return;
    galTrack.innerHTML = f.photos.map(function (p) {
      return '<div class="gal-slide"><img alt="" draggable="false" data-pid="' + esc(p) + '"></div>';
    }).join('');
    hydrate(galTrack);
    gal = { id: f.id, n: f.photos.length, idx: 0, s: 1, x: 0, y: 0, pts: {}, g: null, tap: null };
    $('gal-title').textContent = f.title || catName(f.cat);
    galDlg.classList.toggle('single', gal.n < 2);
    galDlg.classList.remove('hide-ui');
    if (!galDlg.open) { galDlg.showModal(); $('gal-title').focus({ preventScroll: true }); }
    galGo(idx, false);
  }
  function closeGallery() { if (galDlg.open) galDlg.close(); }
  galDlg.addEventListener('close', function () { galTrack.innerHTML = ''; gal = null; galView.style.opacity = ''; });
  function galImg() { var sl = gal && galTrack.children[gal.idx]; return sl ? sl.querySelector('img') : null; }
  function galApply(anim) {
    var im = galImg();
    if (!im) return;
    if (gal.s <= 1.001) { gal.s = 1; gal.x = 0; gal.y = 0; }
    var mx = Math.max(0, (im.offsetWidth * gal.s - galView.clientWidth) / 2), my = Math.max(0, (im.offsetHeight * gal.s - galView.clientHeight) / 2);
    gal.x = Math.min(mx, Math.max(-mx, gal.x)); gal.y = Math.min(my, Math.max(-my, gal.y));
    im.style.transition = anim ? 'transform .2s ease-out' : 'none';
    im.style.transform = gal.s === 1 ? '' : 'translate(' + gal.x + 'px,' + gal.y + 'px) scale(' + gal.s + ')';
  }
  // posun pásu fotiek: dx je rozpracované potiahnutie prstom v px
  function galSlide(dx, anim) {
    galTrack.style.transition = anim ? 'transform .25s ease-out' : 'none';
    galTrack.style.transform = 'translateX(calc(' + (-gal.idx * 100) + '% + ' + (dx || 0) + 'px))';
  }
  function galGo(i, anim) {
    if (!gal) return;
    var old = galImg();
    if (old) { old.style.transition = 'none'; old.style.transform = ''; }
    gal.idx = Math.max(0, Math.min(gal.n - 1, i | 0));
    gal.s = 1; gal.x = 0; gal.y = 0;
    galSlide(0, anim);
    $('gal-count').textContent = gal.n > 1 ? (gal.idx + 1) + ' / ' + gal.n : '';
    $('gal-prev').disabled = gal.idx === 0;
    $('gal-next').disabled = gal.idx === gal.n - 1;
  }
  function galLocal(p) { var r = galView.getBoundingClientRect(); return { x: p.x - r.left - r.width / 2, y: p.y - r.top - r.height / 2 }; }
  function galZoomAt(ns, c, anim) {
    ns = Math.min(ZOOM_MAX, Math.max(1, ns));
    gal.x = c.x - (c.x - gal.x) * ns / gal.s; gal.y = c.y - (c.y - gal.y) * ns / gal.s; gal.s = ns;
    galApply(anim);
  }
  function galMid() {
    var a = Object.keys(gal.pts).map(function (k) { return gal.pts[k]; });
    return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1 };
  }
  function galBegin() {
    var n = Object.keys(gal.pts).length;
    if (n >= 2) { gal.multi = true; var m = galMid(), c = galLocal(m); gal.g = { mode: 'pinch', d: m.d, s: gal.s, u: { x: (c.x - gal.x) / gal.s, y: (c.y - gal.y) / gal.s } }; }
    else if (n === 1) { var p = gal.pts[Object.keys(gal.pts)[0]]; gal.g = { mode: gal.s > 1 ? 'pan' : '', sx: p.x, sy: p.y, x: gal.x, y: gal.y, t: Date.now(), moved: false }; }
    else gal.g = null;
  }
  galView.addEventListener('pointerdown', function (e) {
    if (!gal || e.target.closest('button')) return;
    gal.pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    try { galView.setPointerCapture(e.pointerId); } catch (er) { /* nič */ }
    galBegin();
  });
  galView.addEventListener('pointermove', function (e) {
    if (!gal || !gal.pts[e.pointerId] || !gal.g) return;
    gal.pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    var g = gal.g;
    if (g.mode === 'pinch') {
      if (Object.keys(gal.pts).length < 2) return;
      var m = galMid(), c = galLocal(m);
      gal.s = Math.min(ZOOM_MAX, Math.max(1, g.s * m.d / g.d)); gal.x = c.x - g.u.x * gal.s; gal.y = c.y - g.u.y * gal.s;
      galApply(false);
      return;
    }
    var dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dx, dy) > 8) {
      g.moved = true;
      if (!g.mode) g.mode = Math.abs(dx) >= Math.abs(dy) ? 'swipe' : (dy > 0 ? 'down' : 'none');
    }
    if (g.mode === 'pan') { gal.x = g.x + dx; gal.y = g.y + dy; galApply(false); }
    else if (g.mode === 'swipe') {
      // na prvej a poslednej fotke len s odporom
      if ((gal.idx === 0 && dx > 0) || (gal.idx === gal.n - 1 && dx < 0)) dx /= 3;
      galSlide(dx, false);
    } else if (g.mode === 'down') {
      galTrack.style.transition = 'none';
      galTrack.style.transform = 'translate(' + (-gal.idx * 100) + '%, ' + Math.max(0, dy) + 'px)';
      galView.style.opacity = String(Math.max(0.3, 1 - Math.max(0, dy) / 400));
    }
  });
  function galUp(e) {
    if (!gal || !gal.pts[e.pointerId]) return;
    var g = gal.g, p = gal.pts[e.pointerId];
    delete gal.pts[e.pointerId];
    // po dvoch prstoch zdvihnutie posledného nie je ťuknutie ani potiahnutie
    var multi = gal.multi;
    if (Object.keys(gal.pts).length === 0) gal.multi = false;
    if (g && g.mode !== 'pinch' && !multi && Object.keys(gal.pts).length === 0) {
      var dx = e.clientX - g.sx, dy = e.clientY - g.sy, dt = Math.max(1, Date.now() - g.t), w = galView.clientWidth || 1;
      if (g.mode === 'swipe') {
        var fast = Math.abs(dx) / dt > 0.5 && Math.abs(dx) > 30;
        if ((dx < -w * 0.18 || (fast && dx < 0)) && gal.idx < gal.n - 1) galGo(gal.idx + 1, true);
        else if ((dx > w * 0.18 || (fast && dx > 0)) && gal.idx > 0) galGo(gal.idx - 1, true);
        else galSlide(0, true);
      } else if (g.mode === 'down') {
        if (dy > 120 || (dy > 40 && dy / dt > 0.6)) { closeGallery(); return; }
        galView.style.opacity = '';
        galSlide(0, true);
      } else if (!g.moved && e.type === 'pointerup') {
        // ťuknutie: dvojité = priblížiť/oddialiť, jednoduché = skryť/ukázať lištu
        var now = Date.now(), last = gal.tap;
        if (last && now - last.t < 320 && Math.hypot(p.x - last.x, p.y - last.y) < 40) {
          gal.tap = null;
          clearTimeout(last.timer);
          if (gal.s > 1) { gal.s = 1; galApply(true); } else galZoomAt(2.5, galLocal(p), true);
        } else {
          gal.tap = { t: now, x: p.x, y: p.y, timer: setTimeout(function () { if (gal) { gal.tap = null; galDlg.classList.toggle('hide-ui'); } }, 330) };
        }
      }
    }
    galBegin();
  }
  galView.addEventListener('pointerup', galUp);
  galView.addEventListener('pointercancel', galUp);
  galView.addEventListener('wheel', function (e) {
    if (!gal) return;
    e.preventDefault();
    galZoomAt(gal.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2), galLocal({ x: e.clientX, y: e.clientY }), false);
  }, { passive: false });
  galDlg.addEventListener('keydown', function (e) {
    if (!gal) return;
    if (e.key === 'ArrowLeft') { galGo(gal.idx - 1, true); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { galGo(gal.idx + 1, true); e.preventDefault(); }
  });
  $('gal-prev').addEventListener('click', function () { if (gal) galGo(gal.idx - 1, true); });
  $('gal-next').addEventListener('click', function () { if (gal) galGo(gal.idx + 1, true); });
  $('gal-close').addEventListener('click', closeGallery);
  window.addEventListener('resize', function () { if (gal) { galSlide(0, false); galApply(false); } });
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
      lat: null, lon: null, acc: null, alt: null, qty: '', rating: 0, note: '', fav: false, gone: false, tags: [], photos: []
    };
    draft.tags = UT.cleanTags(draft.tags);
    if (!findCatOk(draft.cat)) draft.cat = state.cats[0].id;
    draft.photos = (f ? f.photos : []).map(function (p) { return { id: p, src: '', dirty: false }; });
    draft.origPhotos = f ? f.photos.slice() : [];
    draft.exif = null;
    // Rýchly nález počas nahrávania trasy: hneď sa použije posledná poloha z trasy (meranie ju potom spresní).
    // Nález na zvolenom mieste (podržanie na mape, zdieľané miesto): poloha je daná, GPS sa nespúšťa.
    if (!f && preset && preset.pos) { draft.lat = preset.pos.lat; draft.lon = preset.pos.lon; if (preset.pos.name) draft.title = preset.pos.name; }
    if (!f && preset && preset.quick && here && Date.now() - here.at < 30000 && here.acc <= 50) {
      draft.lat = Math.round(here.lat * 1e7) / 1e7; draft.lon = Math.round(here.lon * 1e7) / 1e7; draft.acc = Math.round(here.acc);
    }
    Promise.all(draft.photos.map(function (p) { return photoUrl(p.id).then(function (u) { p.src = u; }); })).then(function () {
      draft.photos = draft.photos.filter(function (p) { return p.src; });
      editorSig0 = editorSig(); coordsTyped = false;
      showEditor();
      // Nový nález: poloha sa začne zisťovať hneď (najčastejšie sa zapisuje priamo na mieste).
      if (!f && geoOk && (getPref('autoGps') !== false || (preset && preset.quick)) && !(preset && (preset.cat || preset.pos))) startGps();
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
      '<label class="check-row"><input type="checkbox" name="gone"' + (d.gone ? ' checked' : '') + '> ' + esc(t('fGone')) + '</label>' +
      '<label>' + esc(t('fTags')) + '<input name="tags" maxlength="240" value="' + esc(d.tags.join(', ')) + '" placeholder="' + esc(t('fTagsPh')) + '" autocomplete="off" autocapitalize="none"></label>' +
      tagSuggestHtml() +
      '<label>' + esc(t('fNote')) + '<textarea name="note" maxlength="4000" placeholder="' + esc(t('fNotePh')) + '">' + esc(d.note) + '</textarea></label>';
    var isNew = !d.id;
    photoIdx = -1; photoFresh = false;
    // Návrat z úpravy fotky nezastaví prebiehajúce meranie polohy.
    openDialog(isNew ? t('newFind') : t('editFind'), html, { kind: 'editor', guard: editorDirty, onSubmit: submitEditor, onClose: function () { stopGps(); }, keepWork: dlg.open && dlg.dataset.kind === 'editor' });
    dlgBody.querySelector('#f-coords').addEventListener('change', onCoordsInput);
    dlgBody.querySelector('#f-coords').addEventListener('input', function () { coordsTyped = true; });
  }
  // Už použité štítky ako rýchla voľba pod poľom Štítky (ťuknutie štítok pridá alebo odoberie).
  function tagSuggestHtml() {
    var tags = UT.allTags(state.finds).slice(0, 16);
    if (!tags.length) return '';
    return '<div class="chips tag-pick" id="tag-pick">' + tags.map(function (x) {
      return '<button type="button" class="chip' + (UT.hasTag(draft, x.tag) ? ' on' : '') + '" data-add-tag="' + esc(x.tag) + '">#' + esc(x.tag) + '</button>';
    }).join('') + '</div>';
  }
  function toggleTag(tag) {
    var inp = dlgForm.elements.tags;
    if (!inp) return;
    var cur = UT.cleanTags(inp.value), k = UT.fold(tag);
    var next = cur.some(function (g) { return UT.fold(g) === k; }) ? cur.filter(function (g) { return UT.fold(g) !== k; }) : cur.concat([tag]);
    draft.tags = UT.cleanTags(next);
    inp.value = draft.tags.join(', ');
    dlgBody.querySelectorAll('[data-add-tag]').forEach(function (b) { b.classList.toggle('on', UT.hasTag(draft, b.dataset.addTag)); });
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
  // Neuložené zmeny v editore: porovnanie s nálezom pri otvorení. Poloha nového nálezu z GPS sa nepočíta
  // (zisťuje sa sama), len ručne zadané súradnice; pri uloženom náleze sa počíta aj zmena polohy.
  var editorSig0 = null, coordsTyped = false;
  function editorSig() {
    var d = draft;
    if (!d) return '';
    return JSON.stringify([d.cat, d.title, d.date, d.time, d.qty, d.rating, d.note, !!d.fav, !!d.gone, d.tags,
      d.id ? [d.lat, d.lon] : 0, d.photos.map(function (p) { return p.id + (p.dirty ? '*' : ''); })]);
  }
  function editorDirty() {
    if (!draft || editorSig0 == null) return false;
    readEditor();
    if (coordsTyped) return true;
    return editorSig() !== editorSig0;
  }
  function readEditor() {
    var el = dlgForm.elements;
    if (!el.title) return;
    draft.title = el.title.value;
    draft.date = el.date.value;
    draft.time = el.time.value;
    draft.qty = el.qty.value;
    draft.note = el.note.value;
    draft.fav = el.fav.checked;
    draft.gone = el.gone.checked;
    draft.tags = UT.cleanTags(el.tags.value);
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
        qty: d.qty, rating: d.rating, note: d.note, fav: d.fav, gone: d.gone, tags: d.tags, photos: keep, visits: old ? old.visits : [], created: old ? old.created : now, updated: now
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
      if (added.length === 1) { photoFresh = true; editPhoto(draft.photos.indexOf(added[0]), true); }
      else if (added.length && draft.id) savePhotoNow();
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
  // Fotka práve pridaná k uloženému nálezu: po orezaní (alebo jeho preskočení) sa nález uloží hneď, bez tlačidla Uložiť.
  var photoFresh = false;
  function savePhotoNow() {
    photoFresh = false;
    var id = draft && draft.id;
    if (!id) { showEditor(); return; }
    var r = submitEditor();
    if (typeof r === 'string') { showEditor(); dlgErr.textContent = r; dlgErr.hidden = false; return; }
    Promise.resolve(r).then(function () { if (findById(id)) openFind(id); }).catch(function (e) { showError(e); });
  }
  function editPhoto(i, cropNow) {
    if (!cropNow) photoFresh = false;     // úprava staršej fotky sa ukladá až tlačidlom Uložiť
    photoIdx = i;
    var p = draft.photos[i];
    if (!p) { showEditor(); return; }
    $('dlg-title').textContent = t('photoEdit');
    $('dlg-save').hidden = true;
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
    if (photoFresh && draft.id) { savePhotoNow(); return; }
    photoFresh = false;
    editPhoto(photoIdx);
  }
  function startCrop(src) {
    var ed = dlgBody.querySelector('.photo-crop');
    dlgBody.querySelector('.photo-edit').hidden = true;
    ed.hidden = false;
    ed.innerHTML = '<p class="muted small-note">' + esc(t('cropHint')) + '</p>' +
      '<div class="crop-stage"><img src="' + esc(src) + '" alt="" draggable="false"><div class="crop-box">' +
      ['nw', 'ne', 'sw', 'se'].map(function (h) { return '<i data-h="' + h + '"></i>'; }).join('') + '</div></div>' +
      // predvolené je Uložiť (fotka bez orezania); orezanie len keď si posunieš rámik a stlačíš Orezať
      '<div class="photo-btns"><button type="button" class="btn small primary" data-ph="crop-cancel">' + icon('check') + ' ' + esc(t('save')) + '</button>' +
      '<button type="button" class="btn small" data-ph="crop-ok">' + icon('crop') + ' ' + esc(t('cropApply')) + '</button>' +
      '<button type="button" class="btn small" data-ph="crop-rotate">' + icon('rotate') + ' ' + esc(t('photoRotate')) + '</button></div>';
    var dflt = ed.querySelector('[data-ph="crop-cancel"]');
    if (dflt) dflt.focus({ preventScroll: true });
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
    if (a === 'done') { photoFresh = false; showEditor(); return; }
    if (!p) return;
    if (a === 'rotate') rotateImage(p.src).then(setPhotoSrc).catch(showError);
    else if (a === 'crop') startCrop(p.src);
    else if (a === 'crop-ok') applyCrop();
    else if (a === 'crop-rotate') {
      var cimg = dlgBody.querySelector('.crop-stage img');
      rotateImage(cimg.src).then(function (d) { p.src = d; p.dirty = true; startCrop(d); }).catch(showError);
    }
    else if (a === 'crop-cancel') {
      // Ak sa pri orezaní fotka otočila, zmena ostane. Nová fotka k uloženému nálezu sa uloží hneď aj bez orezania.
      if (photoFresh && draft.id) { savePhotoNow(); return; }
      photoFresh = false;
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
    openNavigateTo({ lat: f.lat, lon: f.lon, label: f.title || catName(c), color: c.color, findId: f.id, title: t('navTitle') });
  }
  // Navigácia k ľubovoľnému cieľu { lat, lon, label, color, title, findId? } (nález, začiatok trasy, auto):
  // otvorí mapu s mojou polohou, čiarou k cieľu a lištou so vzdialenosťou a smerom.
  function openNavigateTo(f) { startMapNav(f); }
  // Kompas (okno) k cieľu – z lišty navigácie na mape.
  function openCompass(f) {
    openDialog(f.title, '<div class="compass">' +
      '<div class="muted">' + esc(f.label) + '</div>' +
      '<div class="dial"><div class="rose" id="nv-rose"><svg viewBox="0 0 220 220" aria-hidden="true"><text x="110" y="22" text-anchor="middle" font-weight="800" font-size="16" fill="var(--danger)">N</text>' +
      '<text x="204" y="116" text-anchor="middle" font-size="13" fill="var(--muted)">E</text><text x="110" y="210" text-anchor="middle" font-size="13" fill="var(--muted)">S</text><text x="16" y="116" text-anchor="middle" font-size="13" fill="var(--muted)">W</text></svg></div>' +
      '<div class="needle" id="nv-needle"><svg viewBox="0 0 220 220" aria-hidden="true"><path d="M110 30 L132 140 L110 124 L88 140 Z" fill="' + esc(f.color) + '" stroke="var(--fg)" stroke-width="2" stroke-linejoin="round"/><circle cx="110" cy="110" r="6" fill="var(--fg)"/></svg></div></div>' +
      '<div class="dist" id="nv-dist">…</div><div class="sub" id="nv-sub">' + esc(t('gpsSearching')) + '</div>' +
      '<div class="sub" id="nv-hint"></div>' +
      '<div class="btn-row" style="width:100%">' + extMapLink(f) + '<button type="button" class="btn" data-act="close">' + icon('map') + ' ' + esc(t('navToMap')) + '</button></div></div>',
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
    if (d <= arriveR(n.pos.acc)) $('nv-sub').textContent = t('navArrived', { acc: fmtDist(n.pos.acc) });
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
  var mapCanvas = null, mapPts = [], mapClusters = [];
  var mover = null;            // presun nálezu na mape: { id, pos: { lat, lon } | null }
  var CLUSTER_R = 34;          // nálezy bližšie ako toľko px sa na mape spoja do krúžku s počtom
  var mapNav = null;         // navigácia na mape { f: cieľ, follow: mapa sleduje mňa a cieľ }
  var MIN_WORLD = 256, MAX_WORLD = 256 * Math.pow(2, 22);

  function renderMap() {
    main.innerHTML = '<div class="map-wrap" id="map-wrap"><canvas id="map-c"></canvas>' +
      '<div class="map-top"><button type="button" class="map-search" data-map="search">' + icon('search') + ' ' + esc(t('searchTitle')) + '</button>' + catChips(false) + '</div>' +
      '<div class="map-ctrl">' +
      '<button type="button" class="btn" data-map="in" aria-label="' + esc(t('zoomIn')) + '">+</button>' +
      '<button type="button" class="btn" data-map="out" aria-label="' + esc(t('zoomOut')) + '">−</button>' +
      '<button type="button" class="btn" data-map="style" aria-label="' + esc(t('mapLayers')) + '" title="' + esc(t('mapLayers')) + '">' + icon('layers') + '</button>' +
      '<button type="button" class="btn" data-map="base" aria-label="' + esc(t('baseDownload')) + '" title="' + esc(t('baseDownload')) + '">' + icon('download') + '</button>' +
      '<button type="button" class="btn" data-map="fit" aria-label="' + esc(t('mapFit')) + '" title="' + esc(t('mapFit')) + '">' + icon('fit') + '</button>' +
      ((NATIVE || geoOk) ? '<button type="button" class="btn' + (rec ? ' rec' : '') + '" data-map="rec" aria-label="' + esc(rec ? t('trkStop') : t('trkRecord')) + '" title="' + esc(rec ? t('trkStop') : t('trkRecord')) + '">' + icon(rec ? 'stop' : 'route') + '</button>' : '') +
      (mapNav ? '<button type="button" class="btn' + (rotOn() ? ' on' : '') + '" data-map="rot" aria-pressed="' + rotOn() + '" aria-label="' + esc(t('mapRotate')) + '" title="' + esc(t('mapRotate')) + '">' + icon('compass') + '</button>' : '') +
      (geoOk ? '<button type="button" class="btn' + (mapGps != null ? ' on' : '') + '" data-map="me" aria-label="' + esc(t('mapMe')) + '" title="' + esc(t('mapMe')) + '">' + icon('locate') + '</button>' : '') +
      '</div><div class="map-note" id="map-note"></div><div class="map-pop" id="map-pop" hidden></div>' + navBarHtml() + planBarHtml() + moveBarHtml() + '</div>';
    mapCanvas = $('map-c');
    var wrap = $('map-wrap');
    wrap.classList.toggle('navigating', !!mapNav);
    wrap.classList.toggle('planning', !!plan);
    var ps = $('mp-snap');
    if (ps) ps.addEventListener('change', function () { planSnapChanged(ps.checked); });
    if (plan) updatePlanBar();
    bindMap(wrap);
    if (!mapV) fitMap(true);
    if (mapNav) { if (geoOk && mapGps == null) startMapGps(false); if (mapNav.follow) fitNav(); }
    var meBtn = wrap.querySelector('[data-map="me"]');
    if (meBtn) meBtn.classList.toggle('on', mapGps != null);
    sizeMap();
    renderPop();
    renderMapNote();
  }
  // Výška plávajúcej lišty (a lišty nahrávania) nad spodným okrajom mapy: mierka sa kreslí nad ňou.
  function mapPadB() {
    var top = Infinity;
    [$('tabs'), $('rec-bar')].forEach(function (el) {
      if (!el || el.hidden) return;
      var r = el.getBoundingClientRect();
      if (r.height > 0) top = Math.min(top, r.top);
    });
    return top === Infinity ? 0 : Math.max(0, Math.min(220, window.innerHeight - top));
  }
  function renderMapNote() {
    var withPos = state.finds.filter(hasPos).length;
    $('map-note').textContent = (withPos < state.finds.length ? t('mapNoteMissing', { n: state.finds.length - withPos }) + ' ' : '') +
      (areas.length ? t('mapNoteBase') + ' ' + OSM_ATTR : t('mapNote')) +
      (terrOn('terrShade') || terrOn('terrLines') ? ' · ' + t('mapNoteTerrain') + ' ' + DEM_ATTR : '') +
      (mapStyle() === 'air' ? ' · ' + ORTO_ATTR : '');
  }
  function sizeMap() {
    if (!mapCanvas) return;
    var r = mapCanvas.getBoundingClientRect(), k = window.devicePixelRatio || 1;
    mapCanvas.width = Math.max(1, Math.round(r.width * k)); mapCanvas.height = Math.max(1, Math.round(r.height * k));
    drawMap();
  }
  function mapFinds() {
    return UT.filterFinds(state.finds, { cats: filt.cats, fav: filt.fav, minRate: filt.minRate }).filter(hasPos);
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
  // Otočenie mapy počas navigácie (smer chôdze hore): mapa sa kreslí neotočená na väčšie plátno D × D (uhlopriečka
  // obrazovky) a celé plátno sa otočí okolo stredu. toScreen/fromScreen pracujú v súradniciach tohto plátna,
  // body z dotyku sa naň prepočítajú v unrot().
  var mapRot = 0, mapRotAt = 0;
  function mapDims() {
    var W = mapCanvas.clientWidth, H = mapCanvas.clientHeight;
    if (!mapRot) return { W: W, H: H, rw: W, rh: H };
    var D = Math.ceil(Math.sqrt(W * W + H * H));
    return { W: D, H: D, rw: W, rh: H };
  }
  function unrot(x, y) {
    if (!mapRot) return { x: x, y: y };
    var d = mapDims(), dx = x - d.rw / 2, dy = y - d.rh / 2, c = Math.cos(-mapRot), sn = Math.sin(-mapRot);
    return { x: d.W / 2 + dx * c - dy * sn, y: d.H / 2 + dx * sn + dy * c };
  }
  function rotOn() { return getPref('navRotate') !== false; }
  // Uhol otočenia: pri navigácii so známym smerom telefónu/pohybu; krátky výpadok smeru (do 10 s) nechá posledný.
  function rotNow() {
    if (!mapNav || !rotOn()) return 0;
    var hd = headingNow();
    if (hd == null) return Date.now() - mapRotAt < 10000 ? mapRot : 0;
    mapRotAt = Date.now();
    return -hd * Math.PI / 180;
  }
  // Texty na otočenej mape ostanú vzpriamené (kreslia sa otočené späť okolo svojho bodu).
  function uprightText(ctx, rot) {
    var P = CanvasRenderingContext2D.prototype;
    ['fillText', 'strokeText'].forEach(function (m) {
      ctx[m] = function (s, x, y, mw) {
        this.save(); this.translate(x, y); this.rotate(-rot);
        if (mw == null) P[m].call(this, s, 0, 0); else P[m].call(this, s, 0, 0, mw);
        this.restore();
      };
    });
  }
  function toScreen(lat, lon) {
    var p = UT.project(lat, lon), W = mapCanvas.clientWidth, H = mapCanvas.clientHeight;
    if (mapRot) W = H = Math.ceil(Math.sqrt(W * W + H * H));
    return { x: W / 2 + (p.x - mapV.cx) * mapV.world, y: H / 2 + (p.y - mapV.cy) * mapV.world };
  }
  function fromScreen(x, y) {
    var W = mapCanvas.clientWidth, H = mapCanvas.clientHeight;
    if (mapRot) W = H = Math.ceil(Math.sqrt(W * W + H * H));
    return UT.unproject(mapV.cx + (x - W / 2) / mapV.world, mapV.cy + (y - H / 2) / mapV.world);
  }
  function drawMap() {
    if (!mapCanvas || !mapV || view !== 'map') return;
    var ctx = mapCanvas.getContext('2d'), k = window.devicePixelRatio || 1, RW = mapCanvas.clientWidth, RH = mapCanvas.clientHeight;
    mapRot = rotNow();
    var dm = mapDims(), W = dm.W, H = dm.H;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    var pal = mapPal(), bg = pal.bg, line = pal.line, muted = pal.muted, fg = pal.fg, card = pal.card, me = cssVar('--me');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, RW, RH);
    if (mapRot) { ctx.translate(RW / 2, RH / 2); ctx.rotate(mapRot); ctx.translate(-W / 2, -H / 2); uprightText(ctx, mapRot); }
    if (mapStyle() === 'air') drawOrto(ctx, W, H);
    var cLat = fromScreen(W / 2, H / 2).lat;
    // podklad, nad ním terén (reliéf, vrstevnice) a až potom názvy
    drawBase(ctx, W, H, Math.cos(cLat * Math.PI / 180) * 2 * Math.PI * 6371008.8 / mapV.world, function () { drawTerrain(ctx, W, H); });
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
      if (!mapRot) ctx.fillText(lo.toFixed(dec) + '°', sx + 3, 52);
    }
    for (var la = Math.ceil(br.lat / latStep) * latStep; la <= tl.lat; la += latStep) {
      var sy = toScreen(la, tl.lon).y;
      ctx.beginPath(); ctx.moveTo(0, sy + 0.5); ctx.lineTo(W, sy + 0.5); ctx.stroke();
      if (!mapRot) ctx.fillText(la.toFixed(dec) + '°', 4, sy + 2);
    }
    // Mierka
    var center = fromScreen(W / 2, H / 2);
    var mpp = Math.cos(center.lat * Math.PI / 180) * 2 * Math.PI * 6371008.8 / mapV.world;
    drawTracks(ctx, W, H);
    drawPlan(ctx);
    drawNavTarget(ctx);
    drawAreaHi(ctx);
    drawBasePrev(ctx);
    drawPlace(ctx);
    // Moja poloha a presnosť
    var car = carPos();
    if (car) {
      var cp = toScreen(car.lat, car.lon);
      ctx.fillStyle = '#1f5fbf'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(cp.x - 9, cp.y - 9); ctx.lineTo(cp.x + 9, cp.y - 9); ctx.lineTo(cp.x + 9, cp.y + 9); ctx.lineTo(cp.x - 9, cp.y + 9); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '800 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('P', cp.x, cp.y + 1);
    }
    if (here) {
      var m = toScreen(here.lat, here.lon), rr = Math.max(0, here.acc / mpp);
      // kruh presnosti: výplň a obrys (vidno, aké presné je meranie)
      ctx.fillStyle = me; ctx.globalAlpha = 0.14;
      ctx.beginPath(); ctx.arc(m.x, m.y, rr, 0, 2 * Math.PI); ctx.fill();
      if (rr > 10) { ctx.globalAlpha = 0.55; ctx.strokeStyle = me; ctx.lineWidth = 1.5; ctx.stroke(); }
      ctx.globalAlpha = 1;
      // smer: kužeľ podľa kompasu alebo smeru pohybu
      var hd = headingNow();
      if (hd != null) {
        var a0 = (hd - 90) * Math.PI / 180, cone = ctx.createRadialGradient(m.x, m.y, 4, m.x, m.y, 46);
        cone.addColorStop(0, me); cone.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = cone; ctx.globalAlpha = 0.6;
        ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, 46, a0 - 0.45, a0 + 0.45); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
        // šípka na okraji bodky
        var ax = m.x + Math.cos(a0) * 13, ay = m.y + Math.sin(a0) * 13;
        ctx.fillStyle = me; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(ax + Math.cos(a0) * 6, ay + Math.sin(a0) * 6);
        ctx.lineTo(ax + Math.cos(a0 + 2.3) * 6, ay + Math.sin(a0 + 2.3) * 6); ctx.lineTo(ax + Math.cos(a0 - 2.3) * 6, ay + Math.sin(a0 - 2.3) * 6); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = me; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(m.x, m.y, 7, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    }
    // Nálezy
    var list = mapFinds();
    mapPts = [];
    var showLabels = list.length <= 150 && mapV.world > 256 * Math.pow(2, 12);
    var onScreen = [];
    list.forEach(function (f) {
      var p = toScreen(f.lat, f.lon);
      if (p.x < -40 || p.y < -40 || p.x > W + 40 || p.y > H + 40) return;
      // vybraný a presúvaný nález sa nezoskupuje
      if (f.id === mapSel || (mover && f.id === mover.id)) mapPts.push({ id: f.id, x: p.x, y: p.y });
      else onScreen.push({ id: f.id, x: p.x, y: p.y });
    });
    // Zoskupenie blízkych nálezov: krúžok s počtom (farba kategórie, ak je v skupine len jedna); ťuknutie priblíži.
    mapClusters = [];
    UT.clusterPoints(onScreen, CLUSTER_R).forEach(function (cl) {
      if (cl.items.length === 1) { mapPts.push(cl.items[0]); return; }
      var sx = 0, sy = 0, cat0 = findById(cl.items[0].id).cat, same = true;
      cl.items.forEach(function (it) { sx += it.x; sy += it.y; if (findById(it.id).cat !== cat0) same = false; });
      var cx = sx / cl.items.length, cy = sy / cl.items.length, n = cl.items.length, rr = n < 10 ? 13 : n < 100 ? 15 : 18;
      mapClusters.push({ x: cx, y: cy, r: rr, ids: cl.items.map(function (it) { return it.id; }) });
      ctx.fillStyle = same ? catById(cat0).color : card; ctx.strokeStyle = same ? card : fg; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (same) { ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.strokeText(String(n), cx, cy + 0.5); ctx.fillStyle = '#ffffff'; }
      else ctx.fillStyle = fg;
      ctx.fillText(String(n), cx, cy + 0.5);
    });
    drawMove(ctx);
    mapPts.forEach(function (p) {
      var f = findById(p.id), c = catById(f.cat), sel = p.id === mapSel;
      if (f.acc && sel) {
        ctx.fillStyle = c.color; ctx.globalAlpha = 0.15;
        ctx.beginPath(); ctx.arc(p.x, p.y, f.acc / mpp, 0, 2 * Math.PI); ctx.fill(); ctx.globalAlpha = 1;
      }
      var r = sel ? 11 : 8;
      // vyčerpané miesto („už nič“) bledšie
      if (f.gone && !sel) ctx.globalAlpha = 0.45;
      ctx.fillStyle = c.color; ctx.strokeStyle = sel ? fg : card; ctx.lineWidth = sel ? 3 : 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      if (f.fav) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, 2 * Math.PI); ctx.fill(); }
      ctx.globalAlpha = 1;
      if (showLabels || sel) {
        var label = f.title || catName(c);
        if (label.length > 28) label = label.slice(0, 27) + '…';
        ctx.font = (sel ? '600 ' : '') + '12px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = bg; ctx.strokeText(label, p.x + r + 4, p.y);
        ctx.fillStyle = fg; ctx.fillText(label, p.x + r + 4, p.y);
      }
    });
    // Mierka a sever: v rohu obrazovky, nie na otočenej mape
    if (mapRot) { delete ctx.fillText; delete ctx.strokeText; }
    ctx.setTransform(k, 0, 0, k, 0, 0);
    var sc = UT.niceStep(mpp * 110), px = sc / mpp;
    if (px > 150) { sc /= 2; px /= 2; }
    var bx = 14, by = RH - 64 - mapPadB();
    ctx.strokeStyle = fg; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(bx, by - 5); ctx.lineTo(bx, by); ctx.lineTo(bx + px, by); ctx.lineTo(bx + px, by - 5); ctx.stroke();
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(fmtDist(sc), bx + px / 2, by - 3);
    if (!mapRot) {
      ctx.fillStyle = muted; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText('N ↑', bx + px + 12, by + 2);
    } else {
      // otočená mapa: strelka ukazuje skutočný sever (vľavo hore, dole je lišta navigácie)
      ctx.save(); ctx.translate(24, 96); ctx.rotate(mapRot);
      ctx.fillStyle = card; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.arc(0, 0, 17, 0, 2 * Math.PI); ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = '#d7263d'; ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(7, 0); ctx.lineTo(-7, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = muted; ctx.beginPath(); ctx.moveTo(0, 15); ctx.lineTo(7, 0); ctx.lineTo(-7, 0); ctx.closePath(); ctx.fill();
      ctx.font = '700 8px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffffff';
      ctx.fillText('N', 0, -5);
      ctx.restore();
    }
  }
  function renderPop() {
    var pop = $('map-pop');
    if (!pop) return;
    var f = mapSel && findById(mapSel);
    $('btn-add').hidden = !fabOn();
    // pri plánovaní a meraní karta nálezu nezakryje lištu plánu
    if (!f || !hasPos(f) || plan || mover) { pop.hidden = true; pop.innerHTML = ''; return; }
    pop.hidden = false;
    pop.innerHTML = findRow(f) + '<div class="acts"><button type="button" class="btn small primary" data-act="navigate" data-id="' + esc(f.id) + '">' + icon('nav') + ' ' + esc(t('navigate')) + '</button>' +
      extMapLink(f).replace('class="btn"', 'class="btn small"') +
      '<button type="button" class="btn small" data-map="close">' + icon('close') + '</button></div>';
    hydrate(pop);
  }
  function zoomMap(f, x, y) {
    var dz = mapDims(), W = dz.W, H = dz.H;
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
    // body dotyku v súradniciach plátna mapy (pri otočenej mape prepočítané späť)
    function rel(e) { var r = c.getBoundingClientRect(); return unrot(e.clientX - r.left, e.clientY - r.top); }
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
    // Podržanie prsta na mieste mapy (550 ms bez posunu) otvorí ponuku miesta; pravé tlačidlo myši tiež.
    var hold = null, held = false;
    function holdCancel() { clearTimeout(hold); hold = null; }
    c.addEventListener('pointerdown', function (e) {
      pts[e.pointerId] = rel(e); moved = false; held = false;
      try { c.setPointerCapture(e.pointerId); } catch (er) { /* nič */ }
      begin();
      holdCancel();
      if (Object.keys(pts).length === 1 && !e.button) {
        var hp = pts[e.pointerId];
        hold = setTimeout(function () {
          hold = null;
          if (moved || Object.keys(pts).length !== 1) return;
          held = true;
          try { if (navigator.vibrate) navigator.vibrate(25); } catch (er) { /* bez vibrácie */ }
          var ll = fromScreen(hp.x, hp.y);
          openPlaceMenu({ lat: Math.round(ll.lat * 1e7) / 1e7, lon: Math.round(ll.lon * 1e7) / 1e7, name: '', src: 'map' });
        }, 550);
      }
    });
    c.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      if (held) return;
      // Android pošle contextmenu pri dlhom podržaní skôr ako náš časovač: zdvihnutie prsta potom nie je ťuk
      held = true;
      holdCancel();
      var p = rel(e), ll = fromScreen(p.x, p.y);
      openPlaceMenu({ lat: Math.round(ll.lat * 1e7) / 1e7, lon: Math.round(ll.lon * 1e7) / 1e7, name: '', src: 'map' });
    });
    c.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId] || !g) return;
      pts[e.pointerId] = rel(e);
      var ids = Object.keys(pts);
      if (g.pinch && ids.length >= 2) {
        var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        var nw = Math.max(MIN_WORLD, Math.min(MAX_WORLD, g.world * d / g.d));
        var dz = mapDims(), W = dz.W, H = dz.H, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        var wx = g.cx + (g.mx - W / 2) / g.world, wy = g.cy + (g.my - H / 2) / g.world;
        mapV.world = nw; mapV.cx = wx - (mx - W / 2) / nw; mapV.cy = wy - (my - H / 2) / nw;
        moved = true;
      } else if (!g.pinch) {
        var p = pts[e.pointerId];
        if (Math.abs(p.x - g.x) + Math.abs(p.y - g.y) > 6) { moved = true; holdCancel(); }
        if (moved) { mapV.cx = g.cx - (p.x - g.x) / mapV.world; mapV.cy = g.cy - (p.y - g.y) / mapV.world; }
      }
      if (moved && mapNav) mapNav.follow = false;
      clampMap();
      drawMap();
    });
    function up(e) {
      if (!pts[e.pointerId]) return;
      var p = pts[e.pointerId];
      delete pts[e.pointerId];
      holdCancel();
      if (!moved && !held && !Object.keys(pts).length) tapMap(p.x, p.y);
      begin();
    }
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', function (e) { delete pts[e.pointerId]; holdCancel(); begin(); });
    c.addEventListener('wheel', function (e) { e.preventDefault(); var p = rel(e); if (mapNav) mapNav.follow = false; zoomMap(e.deltaY < 0 ? 1.25 : 0.8, p.x, p.y); }, { passive: false });
    c.addEventListener('dblclick', function (e) { var p = rel(e); if (mapNav) mapNav.follow = false; zoomMap(2, p.x, p.y); });
    wrap.addEventListener('click', function (e) {
      var b = e.target.closest('[data-map]');
      if (!b) return;
      var a = b.dataset.map;
      if ((a === 'in' || a === 'out') && mapNav) mapNav.follow = false;
      if (a === 'in') zoomMap(2);
      else if (a === 'out') zoomMap(0.5);
      else if (mapNav && (a === 'fit' || a === 'me')) { mapNav.follow = true; if (mapGps == null) { startMapGps(false); var mb = wrap.querySelector('[data-map="me"]'); if (mb) mb.classList.add('on'); } fitNav(); drawMap(); updateNavBar(); }
      else if (a === 'nav-end') stopMapNav();
      else if (a === 'rot') { setPref('navRotate', !rotOn()); b.classList.toggle('on', rotOn()); b.setAttribute('aria-pressed', String(rotOn())); if (mapNav && mapNav.follow) fitNav(); drawMap(); }
      else if (a === 'move-cancel') moveEnd();
      else if (a === 'move-save') moveSave();
      else if (a === 'plan-undo') planUndo();
      else if (a === 'plan-cancel') planCancel();
      else if (a === 'plan-save') planSave();
      else if (a === 'nav-route') toggleNavRoute();
      else if (a === 'nav-compass') { if (mapNav) openCompass(mapNav.f); }
      else if (a === 'fit') { fitMap(); drawMap(); }
      else if (a === 'me') { if (mapGps != null) { stopMapGps(); b.classList.remove('on'); drawMap(); } else { startMapGps(false); b.classList.add('on'); } }
      else if (a === 'close') { mapSel = null; renderPop(); drawMap(); }
      else if (a === 'base') openBaseDialog();
      else if (a === 'style') openMapStyle();
      else if (a === 'search') openSearch();
      else if (a === 'rec') { if (rec) stopRecording(); else startRecording(); }
    });
  }
  function tapMap(x, y) {
    if (plan) { place = null; areaHi = null; planAdd(fromScreen(x, y)); return; }
    place = null; areaHi = null;
    if (mover) { mover.pos = fromScreen(x, y); updateMoveBar(); drawMap(); return; }
    var best = null, bd = 24 * 24;
    mapPts.forEach(function (p) { var d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y); if (d < bd) { bd = d; best = p; } });
    // skupina nálezov: priblíženie na ňu; na najväčšom priblížení (nálezy na tom istom mieste) ich zoznam
    var cl = null;
    if (!best) mapClusters.forEach(function (c) { var d = (c.x - x) * (c.x - x) + (c.y - y) * (c.y - y); if (d < (c.r + 8) * (c.r + 8)) cl = c; });
    if (cl) {
      mapSel = null; renderPop();
      if (mapV.world >= MAX_WORLD * 0.99) openClusterList(cl.ids); else zoomMap(3, cl.x, cl.y);
      return;
    }
    mapSel = best ? best.id : null;
    renderPop();
    drawMap();
  }
  function openClusterList(ids) {
    var list = ids.map(findById).filter(Boolean);
    openDialog(t('clusterTitle', { n: list.length }), '<div class="stack">' + list.map(findRow).join('') + '</div>', { kind: 'cluster' });
    hydrate(dlgBody);
  }
  // ---------- Presun nálezu na mape ----------
  // Z detailu nálezu: ťuknutie na mapu určí nové miesto (dá sa opakovať), Uložiť ho zapíše. Presnosť GPS sa tým zruší.
  function startMove(id) {
    var f = findById(id);
    if (!f) return;
    closeDialog();
    if (mapNav) stopMapNav();
    if (plan) planEnd();
    mover = { id: id, pos: null };
    mapSel = null; mapTrack = null; place = null;
    if (hasPos(f)) { var p = UT.project(f.lat, f.lon); mapV = { cx: p.x, cy: p.y, world: Math.max(mapV ? mapV.world : 0, 256 * Math.pow(2, 16)) }; }
    setView('map');
  }
  function moveBarHtml() {
    if (!mover) return '';
    var f = findById(mover.id);
    return '<div class="map-plan" id="map-move"><div class="plan-info"><b id="mv-title">' + esc(f ? f.title || catName(f.cat) : '') + '</b><span id="mv-sub">' + esc(t('moveHint')) + '</span></div>' +
      '<div class="plan-acts"><button type="button" class="btn small" data-map="move-cancel">' + icon('close') + ' ' + esc(t('cancel')) + '</button>' +
      '<button type="button" class="btn small primary" data-map="move-save" disabled>' + icon('check') + ' ' + esc(t('save')) + '</button></div></div>';
  }
  function updateMoveBar() {
    var sub = $('mv-sub'), bar = $('map-move'), f = mover && findById(mover.id);
    if (!sub || !bar || !f) return;
    var ok = !!mover.pos;
    bar.querySelector('[data-map="move-save"]').disabled = !ok;
    sub.textContent = !ok ? t('moveHint') : UT.fmtCoords(mover.pos.lat, mover.pos.lon, state.settings.coordFmt) + (hasPos(f) ? ' · ' + t('moveBy', { d: fmtDist(UT.distance(f, mover.pos)) }) : '');
  }
  function moveEnd() { mover = null; if (view === 'map') renderMap(); }
  function moveSave() {
    var f = mover && findById(mover.id);
    if (!f || !mover.pos) return;
    var old = { lat: f.lat, lon: f.lon, acc: f.acc, alt: f.alt, updated: f.updated }, id = f.id;
    var h = demHeight(mover.pos.lat, mover.pos.lon);
    f.lat = Math.round(mover.pos.lat * 1e7) / 1e7; f.lon = Math.round(mover.pos.lon * 1e7) / 1e7;
    f.acc = null; f.alt = h == null ? null : Math.round(h); f.updated = Date.now();
    mover = null; mapSel = id;
    save(); render();
    toast(t('moveDone'), t('undo'), function () {
      var g = findById(id);
      if (!g) return;
      g.lat = old.lat; g.lon = old.lon; g.acc = old.acc; g.alt = old.alt; g.updated = Date.now();
      save(); render();
    });
  }
  function drawMove(ctx) {
    var f = mover && findById(mover.id);
    if (!f || !mover.pos) return;
    var b = toScreen(mover.pos.lat, mover.pos.lon);
    ctx.save();
    if (hasPos(f)) {
      var a = toScreen(f.lat, f.lon);
      ctx.setLineDash([6, 6]); ctx.lineWidth = 2; ctx.strokeStyle = cssVar('--fg');
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.fillStyle = catById(f.cat).color; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(b.x, b.y, 11, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  // Smer pre šípku na mape: kompas (keď je zapnutá moja poloha na mape), inak smer pohybu z GPS.
  var mapHeading = null, mapHeadingAt = 0, mapHeadingDraw = 0;
  function headingNow() {
    if (mapHeading != null && Date.now() - mapHeadingAt < 3000) return mapHeading;
    if (here && here.hdg != null && Date.now() - here.at < 15000) return here.hdg;
    return null;
  }
  function onMapOrient(e) {
    var h = null;
    if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
    else if (e.absolute && e.alpha != null) h = (360 - e.alpha) % 360;
    if (h == null) return;
    var so = screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : 0;
    mapHeading = (h + so + 360) % 360; mapHeadingAt = Date.now();
    // prekreslenie najviac 8× za sekundu
    if (view === 'map' && Date.now() - mapHeadingDraw > 120) {
      mapHeadingDraw = Date.now();
      // otočená mapa pri sledovaní: pohľad sa posunie podľa nového smeru (ja dole, výhľad dopredu)
      if (mapNav && mapNav.follow && rotOn()) fitNav();
      drawMap(); updateNavBar();
    }
  }
  function startMapGps(fitAfter) {
    if (!geoOk || mapGps != null) return;
    var first = true;
    window.addEventListener('deviceorientationabsolute', onMapOrient);
    window.addEventListener('deviceorientation', onMapOrient);
    mapGps = navigator.geolocation.watchPosition(function (p) {
      var c = p.coords;
      here = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, at: Date.now(), hdg: c.heading != null && isFinite(c.heading) && c.speed > 0.7 ? c.heading : null };
      if (mapNav) {
        first = false;
        updateNavBar();
        if (mapNav.follow && mapV) fitNav();
      } else if (first && mapV) {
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
    window.removeEventListener('deviceorientationabsolute', onMapOrient);
    window.removeEventListener('deviceorientation', onMapOrient);
    mapHeading = null;
  }
  // ---------- Navigácia na mape ----------
  // route (voliteľne): { pts, to, name } – navigovať po trase až po miesto to (m od jej začiatku).
  function startMapNav(f, route) {
    closeDialog();
    mover = null;
    mapNav = { f: f, follow: true, arrived: false, offer: route || null, offerTried: !!route, route: null };
    if (route) mapNav.route = makeRoute(route);
    mapSel = null;
    primeArrivalAudio();
    if (!geoOk) toast(t('gpsUnavailable'));
    if (view === 'map') renderMap(); else setView('map');
    if (mapGps == null && geoOk) startMapGps(false);
    var b = main.querySelector('[data-map="me"]'); if (b) b.classList.add('on');
    updateNavBar(); fitNav(); drawMap();
  }
  function stopMapNav() {
    mapNav = null;
    var bar = $('map-nav'); if (bar) bar.remove();
    var w = $('map-wrap'); if (w) w.classList.remove('navigating');
    var rb = main.querySelector('[data-map="rot"]'); if (rb) rb.remove();
    if (view === 'map') renderPop(); else $('btn-add').hidden = !fabOn();
    drawMap();
  }
  // Pohľad tak, aby bol vidno mňa aj cieľ (bez polohy len cieľ zblízka).
  function fitNav() {
    if (!mapNav || !mapCanvas) return;
    var f = mapNav.f, r = mapNav.route, fresh = here && Date.now() - here.at < 120000;
    var b;
    if (r) {
      // po trase: ja a najbližších ~800 m trasy (cieľ, keď je bližšie); bez polohy celá trasa k cieľu
      var from = fresh && r.along != null ? r.along : r.from;
      var ahead = Math.min(Math.abs(r.to - from), 800);
      var part = UT.routePart(r.pts, r.cum, from, from + (r.to >= from ? ahead : -ahead));
      if (fresh) part.push(here);
      if (!fresh || Math.abs(r.to - from) <= 800) part.push(f);
      b = UT.bounds(part);
    } else if (!fresh) { var p = UT.project(f.lat, f.lon); mapV = { cx: p.x, cy: p.y, world: 256 * Math.pow(2, 16) }; return; }
    else b = UT.bounds([here, f]);
    // tesne pri cieli nepribližovať viac ako na ~ulicu
    var pad = 0.0004;
    fitTo({ minLat: b.minLat - pad, maxLat: b.maxLat + pad, minLon: b.minLon - pad, maxLon: b.maxLon + pad });
    var rr = rotNow();
    if (rr && fresh) {
      // otočená mapa: ja v dolnej časti obrazovky, pred sebou viac mapy (stred sa posunie v smere chôdze)
      var pm = UT.project(here.lat, here.lon), off = mapCanvas.clientHeight * 0.22 / mapV.world;
      mapV.cx = pm.x + Math.sin(-rr) * off; mapV.cy = pm.y - Math.cos(rr) * off;
      return;
    }
    // lišta navigácie zaberá spodok: obsah trochu vyššie
    mapV.cy += 40 / mapV.world;
  }
  // ---------- Plánovanie vlastnej trasy ----------
  // Ťuknutia na mapu pridávajú body; úseky medzi nimi idú po cestách zo stiahnutej mapy (keď je „Po cestách“ zapnuté)
  // alebo priamo. Uloží sa ako trasa so značkou plan (bez času), dá sa po nej navigovať ako po nahratej.
  var plan = null;             // { wps: [{lat, lon}], legs: [{ pts, snapped }], snap }
  var planG = null, planGKey = '';
  function planGraph() {
    var key = areas.map(function (a) { return a.id; }).join(',');
    if (key !== planGKey) { planG = key ? UT.routeGraph(areas) : null; planGKey = key; }
    return planG;
  }
  function startPlan() {
    if (!plan || plan.measure) {
      if (mapNav) stopMapNav();
      mover = null;
      plan = { wps: [], legs: [], snap: getPref('planSnap') !== false };
      mapSel = null; mapTrack = null; place = null;
      toast(t('planHint'));
    }
    setView('map');
  }
  function planLegFor(A, B) {
    if (!plan.snap) return { pts: [[A.lat, A.lon], [B.lat, B.lon]], snapped: false };
    var leg = UT.planLeg(planGraph(), A, B, 150);
    if (!leg.snapped) toast(areas.length ? t('planNoRoad') : t('planNoMap'));
    return leg;
  }
  function planAdd(p) {
    if (!plan) return;
    var prev = plan.wps[plan.wps.length - 1];
    plan.wps.push({ lat: p.lat, lon: p.lon });
    if (prev) plan.legs.push(planLegFor(prev, p));
    updatePlanBar(); drawMap();
  }
  function planUndo() {
    if (!plan || !plan.wps.length) return;
    plan.wps.pop();
    if (plan.legs.length >= plan.wps.length && plan.legs.length) plan.legs.pop();
    updatePlanBar(); drawMap();
  }
  function planSnapChanged(on) {
    if (!plan) return;
    // platí len pre ďalšie úseky; už nakreslené ostanú, ako boli
    plan.snap = on; setPref('planSnap', on);
  }
  function planEnd() {
    plan = null;
    if (view === 'map') renderMap();
  }
  function planCancel() {
    if (!plan) return;
    if (plan.wps.length < 2 || plan.measure) { planEnd(); return; }
    confirmBox(t('planConfirmCancel'), t('planDiscard')).then(function (ok) { if (ok) planEnd(); }).catch(showError);
  }
  // Výška bodu z terénu stiahnutých výrezov (ak je), inak null.
  function demHeight(lat, lon) {
    for (var i = 0; i < areas.length; i++) {
      var a = areas[i];
      if (a.dem && lat >= a.s && lat <= a.n && lon >= a.w && lon <= a.e) { var h = UT.demAt(a.dem, lat, lon); if (h != null) return Math.round(h); }
    }
    return null;
  }
  // Body plánu ako body trasy [lat, lon, t, acc, alt]; dlhé priame úseky sa zahustia (každých 25 m), aby mal profil výšky zmysel.
  function planPoints() {
    var out = [];
    plan.legs.forEach(function (leg, li) {
      leg.pts.forEach(function (q, i) {
        if (li && !i) return;            // spoj úsekov je ten istý bod
        var last = out[out.length - 1];
        if (last) {
          var d = UT.distance({ lat: last[0], lon: last[1] }, { lat: q[0], lon: q[1] }), n = Math.min(400, Math.floor(d / 25));
          for (var k = 1; k < n; k++) {
            var la = last[0] + (q[0] - last[0]) * k / n, lo = last[1] + (q[1] - last[1]) * k / n;
            out.push([la, lo, 0, 0, demHeight(la, lo)]);
          }
        }
        out.push([q[0], q[1], 0, 0, demHeight(q[0], q[1])]);
      });
    });
    return out;
  }
  function planBarHtml() {
    if (!plan) return '';
    // meranie: rovné úseky, vzdialenosť a od troch bodov plocha; nič sa neukladá
    if (plan.measure) return '<div class="map-plan measure" id="map-plan">' +
      '<div class="plan-info"><b id="mp-dist">0 m</b><span id="mp-sub">' + esc(t('measureHint')) + '</span></div>' +
      '<div class="plan-acts"><button type="button" class="btn small" data-map="plan-undo" aria-label="' + esc(t('planUndo')) + '" title="' + esc(t('planUndo')) + '">' + icon('back') + '</button>' +
      '<button type="button" class="btn small" data-map="plan-cancel">' + icon('close') + ' ' + esc(t('measureEnd')) + '</button></div></div>';
    return '<div class="map-plan" id="map-plan">' +
      '<div class="plan-info"><b id="mp-dist">0 m</b><span id="mp-sub">' + esc(t('planHint')) + '</span></div>' +
      '<canvas class="plan-prof" id="mp-prof" hidden aria-hidden="true"></canvas>' +
      '<label class="plan-snap"><input type="checkbox" id="mp-snap"' + (plan.snap ? ' checked' : '') + '> ' + esc(t('planSnap')) + '</label>' +
      '<div class="plan-acts"><button type="button" class="btn small" data-map="plan-undo" aria-label="' + esc(t('planUndo')) + '" title="' + esc(t('planUndo')) + '">' + icon('back') + '</button>' +
      '<button type="button" class="btn small" data-map="plan-cancel" aria-label="' + esc(t('cancel')) + '" title="' + esc(t('cancel')) + '">' + icon('close') + '</button>' +
      '<button type="button" class="btn small primary" data-map="plan-save">' + icon('check') + ' ' + esc(t('save')) + '</button></div></div>';
  }
  function updatePlanBar() {
    var dEl = $('mp-dist'), sub = $('mp-sub'), prof = $('mp-prof');
    if (!plan || !dEl) return;
    if (plan.measure) {
      var len = UT.pathLen(plan.wps);
      dEl.textContent = fmtDist(len);
      sub.textContent = plan.wps.length >= 3 ? t('measureArea', { area: fmtArea(UT.polyArea(plan.wps)), per: fmtDist(len + UT.distance(plan.wps[plan.wps.length - 1], plan.wps[0])) })
        : t('measureHint');
      return;
    }
    if (prof) prof.hidden = true;
    if (plan.wps.length < 2) { dEl.textContent = fmtDist(0); sub.textContent = plan.wps.length ? t('planNext') : t('planHint'); return; }
    var pts = planPoints(), st = UT.trackStats({ pts: pts });
    dEl.textContent = fmtDist(st.dist);
    sub.textContent = '≈ ' + fmtDur(UT.walkTime(st.dist, st.up)) +
      (st.hi !== null ? ' · ↑ ' + t('unitM', { n: fmtNum(st.up, 0) }) + ' ↓ ' + t('unitM', { n: fmtNum(st.down, 0) }) : '');
    if (prof && st.hi !== null && st.hi > st.lo) { prof.hidden = false; drawPlanProfile(prof, pts, st); }
  }
  // Výškový profil plánu (z terénu stiahnutých máp): plocha pod krivkou, najvyšší a najnižší bod.
  function drawPlanProfile(cv, pts, st) {
    var k = window.devicePixelRatio || 1, W = cv.clientWidth || 240, H = cv.clientHeight || 44;
    cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    var ctx = cv.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, W, H);
    var cum = [0];
    for (var i = 1; i < pts.length; i++) cum.push(cum[i - 1] + UT.distance({ lat: pts[i - 1][0], lon: pts[i - 1][1] }, { lat: pts[i][0], lon: pts[i][1] }));
    var total = cum[cum.length - 1] || 1, lo = st.lo, hi = st.hi, padL = 34, padT = 4, padB = 4;
    var X = function (d) { return padL + d / total * (W - padL - 2); }, Y = function (h) { return padT + (hi - h) / (hi - lo) * (H - padT - padB); };
    var line = [];
    pts.forEach(function (q, j) { if (q[4] != null) line.push([X(cum[j]), Y(q[4])]); });
    if (line.length < 2) return;
    ctx.beginPath(); ctx.moveTo(line[0][0], H - padB);
    line.forEach(function (q) { ctx.lineTo(q[0], q[1]); });
    ctx.lineTo(line[line.length - 1][0], H - padB); ctx.closePath();
    ctx.fillStyle = 'rgba(123,63,228,0.25)'; ctx.fill();
    ctx.beginPath(); line.forEach(function (q, j) { if (j) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
    ctx.strokeStyle = PLAN_COLOR; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.fillStyle = cssVar('--muted') || '#888'; ctx.font = '10px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.textBaseline = 'top'; ctx.fillText(fmtNum(hi, 0) + ' m', 0, 0);
    ctx.textBaseline = 'bottom'; ctx.fillText(fmtNum(lo, 0) + ' m', 0, H);
  }
  // Plocha: m², nad 1 ha v hektároch, nad 1 km² v km².
  function fmtArea(m2) {
    if (m2 < 10000) return t('unitM2', { n: fmtNum(Math.round(m2), 0) });
    if (m2 < 1000000) return t('unitHa', { n: fmtNum(m2 / 10000, m2 < 100000 ? 2 : 1) });
    return t('unitKm2', { n: fmtNum(m2 / 1000000, m2 < 10000000 ? 2 : 1) });
  }
  // Meranie vzdialenosti a plochy od miesta p (z ponuky miesta na mape).
  function startMeasure(p) {
    if (plan && !plan.measure && plan.wps.length >= 2) { toast(t('measureBusy')); return; }
    if (mapNav) stopMapNav();
    closeDialog();
    plan = { measure: true, wps: [{ lat: p.lat, lon: p.lon }], legs: [], snap: false };
    mapSel = null; place = null; areaHi = null;
    if (view === 'map') renderMap(); else setView('map');
    toast(t('measureHint'));
  }
  function planSave() {
    if (!plan) return;
    if (plan.wps.length < 2) { toast(t('planTooShort')); return; }
    var now = Date.now();
    var tr = UT.cleanTrack({ id: UT.newId(), name: t('planName', { date: new Date(now).toLocaleDateString(htmlLang(), { day: 'numeric', month: 'numeric', year: 'numeric' }) }),
      start: now, end: now, pts: planPoints(), updated: now, hidden: false, plan: true });
    if (!tr || tr.pts.length < 2) { toast(t('planTooShort')); return; }
    UTStore.putTrack(tr).then(function () {
      tracks = [tr].concat(tracks).sort(function (a, b) { return b.start - a.start; });
      onlyVisible(tr.id);
      freshTrack = tr.id; mapTrack = null;
      plan = null;
      toast(t('trkSaved', { dist: fmtDist(UT.trackStats(tr).dist) }));
      setView('tracks');
      var row = main.querySelector('.track-row.fresh');
      if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
    }).catch(showError);
  }
  var PLAN_COLOR = '#7b3fe4';
  function drawPlan(ctx) {
    if (!plan || !plan.wps.length) return;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (plan.measure && plan.wps.length >= 3) {
      // meraná plocha: výplň a prerušovaná spojnica posledného bodu s prvým
      var sp = plan.wps.map(function (w) { return toScreen(w.lat, w.lon); });
      ctx.beginPath(); sp.forEach(function (q, i) { if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }); ctx.closePath();
      ctx.fillStyle = 'rgba(123,63,228,0.16)'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(sp[sp.length - 1].x, sp[sp.length - 1].y); ctx.lineTo(sp[0].x, sp[0].y);
      ctx.setLineDash([8, 6]); ctx.strokeStyle = PLAN_COLOR; ctx.lineWidth = 2.5; ctx.stroke(); ctx.setLineDash([]);
    }
    plan.legs.forEach(function (leg) {
      ctx.beginPath();
      leg.pts.forEach(function (q, i) { var s = toScreen(q[0], q[1]); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); });
      ctx.setLineDash([]); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7; ctx.stroke();
      // priamy úsek (mimo ciest) prerušovane
      ctx.setLineDash(leg.snapped || plan.measure ? [] : [10, 7]); ctx.strokeStyle = PLAN_COLOR; ctx.lineWidth = 4; ctx.stroke();
    });
    ctx.setLineDash([]);
    plan.wps.forEach(function (w, i) {
      var s = toScreen(w.lat, w.lon), last = i === plan.wps.length - 1;
      ctx.beginPath(); ctx.arc(s.x, s.y, i === 0 || last ? 8 : 6, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? '#1f9d3a' : last ? '#d7263d' : '#ffffff'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = i === 0 || last ? '#ffffff' : PLAN_COLOR; ctx.stroke();
    });
    ctx.restore();
  }
  function navBarHtml() {
    if (!mapNav) return '';
    var f = mapNav.f;
    return '<div class="map-nav" id="map-nav" style="--cc:' + esc(f.color) + '">' +
      '<svg class="nav-arrow" id="mn-arrow" viewBox="0 0 24 24" aria-hidden="true">' + ICON_PATHS.arrow + '</svg>' +
      '<div class="nav-info"><span class="nav-t">' + esc(f.label) + '</span><b id="mn-dist">…</b><span id="mn-sub">' + esc(geoOk ? t('gpsSearching') : t('gpsUnavailable')) + '</span></div>' +
      '<div class="nav-acts">' + routeBtnHtml() + '<button type="button" class="btn small" data-map="nav-compass">' + icon('nav') + ' ' + esc(t('navCompass')) + '</button>' +
      '<button type="button" class="btn small" data-map="nav-end">' + icon('close') + ' ' + esc(t('navEnd')) + '</button></div></div>';
  }
  function updateNavBar() {
    var n = mapNav, dEl = $('mn-dist');
    if (!n || !dEl) return;
    var fresh = here && Date.now() - here.at < 120000;
    if (!fresh) return;
    navOfferCheck();
    var r = n.route, aim = n.f, sub = null, direct = UT.distance(here, n.f), d = direct;
    if (r) {
      // najprv hľadať pri doterajšom mieste na trase (trasa sa môže krížiť), inak na celej
      var nr = r.along != null ? UT.routeNearest(r.pts, r.cum, here, r.along - 300, r.along + 300) : null;
      if (!nr || nr.d > 80) nr = UT.routeNearest(r.pts, r.cum, here);
      r.along = nr.along; r.nr = nr;
      var rest = Math.abs(r.to - nr.along), dEnd = UT.distance(UT.routeAt(r.pts, r.cum, r.to), n.f);
      var offLim = Math.max(30, Math.min(60, here.acc * 1.5));
      if (!r.off && nr.d > offLim) {
        r.off = true; toast(t('routeOffToast'));
        try { if (navigator.vibrate) navigator.vibrate([150, 100, 150]); } catch (e) { /* bez vibrácie */ }
      } else if (r.off && nr.d < offLim * 0.6) r.off = false;
      d = nr.d + rest + dEnd;
      // šípka: mimo trasy k nej, inak na miesto trasy asi 30 m vpred, na konci k cieľu
      if (r.off) aim = nr;
      else if (rest > 15) aim = UT.routeAt(r.pts, r.cum, nr.along + (r.to > nr.along ? 1 : -1) * Math.min(rest, 30));
      if (r.off) sub = t('routeOffSub', { d: fmtDist(nr.d) });
    }
    var b = UT.bearing(here, aim), hd = headingNow();
    dEl.textContent = fmtDist(d);
    var ar = arriveR(here.acc), at = direct <= ar;
    // príchod ohlásiť raz; znova až keď sa človek vzdiali (3× polomer, aspoň 40 m)
    if (at && !n.arrived) { n.arrived = true; announceArrival(); }
    else if (!at && n.arrived && direct > Math.max(40, 3 * ar)) n.arrived = false;
    $('map-nav').classList.toggle('arrived', at);
    $('map-nav').classList.toggle('off-route', !!(r && r.off) && !at);
    $('mn-sub').textContent = at ? t('navArrived', { acc: fmtDist(here.acc) })
      : sub || t(r ? 'routeSub' : 'navSub', { dir: t('dir' + UT.compassIndex(b)), deg: Math.round(b), acc: fmtDist(here.acc) });
    // šípka: so známym smerom telefónu/pohybu ukazuje, kam sa otočiť; inak smer od severu (sever = hore, ako mapa)
    $('mn-arrow').style.transform = 'rotate(' + Math.round(hd != null ? b - hd : b) + 'deg)';
  }
  // ---------- Navigácia po trase ----------
  function makeRoute(o) {
    var cum = UT.routeCum(o.pts), last = cum[cum.length - 1];
    var to = Math.max(0, Math.min(last, o.to));
    return { pts: o.pts, cum: cum, to: to, from: o.from != null ? o.from : (to > last / 2 ? 0 : last), name: o.name || '', along: null, nr: null, off: false };
  }
  // Pri navigácii k cieľu raz (pri prvej polohe) pohľadá uloženú trasu, ktorá k nemu vedie, a ponúkne ju.
  function navOfferCheck() {
    var n = mapNav;
    if (!n || n.offerTried) return;
    n.offerTried = true;
    var c = UT.routeFor(tracks, here, n.f, 60);
    if (!c) return;
    var tr = tracks.filter(function (x) { return x.id === c.id; })[0];
    if (!tr) return;
    n.offer = { pts: tr.pts, to: c.to, from: c.from, name: trackName(tr) };
    toast(t('routeFound', { name: n.offer.name, d: fmtDist(c.total) }));
    syncRouteBtn();
  }
  function routeBtnHtml() {
    var n = mapNav;
    return '<button type="button" class="btn small" id="mn-route" data-map="nav-route"' + (n && n.offer ? '' : ' hidden') + '>' +
      (n && n.route ? icon('nav') + ' ' + esc(t('navDirect')) : icon('route') + ' ' + esc(t('navByRoute'))) + '</button>';
  }
  function syncRouteBtn() {
    var el = $('mn-route');
    if (el) el.outerHTML = routeBtnHtml();
  }
  function toggleNavRoute() {
    var n = mapNav;
    if (!n || !n.offer) return;
    n.route = n.route ? null : makeRoute(n.offer);
    n.follow = true;
    syncRouteBtn();
    var bar = $('map-nav'); if (bar) bar.classList.remove('off-route');
    updateNavBar(); fitNav(); drawMap();
  }
  // Výber smeru pri navigácii po uloženej trase.
  function openTrackNav(id) {
    var tr = tracks.filter(function (x) { return x.id === id; })[0];
    if (!tr || tr.pts.length < 2) return;
    var len = UT.trackStats(tr).dist;
    openDialog(t('navRoute'), '<p class="muted">' + esc(trackName(tr) + ' · ' + fmtDist(len)) + '</p><div class="menu-list">' +
      menuBtn('track-nav-end', id, 'route', t('routeToEnd')) +
      menuBtn('track-nav-start', id, 'route', t('routeToStart')) + '</div>', { kind: 'menu' });
  }
  function startTrackNav(id, toEnd) {
    var tr = tracks.filter(function (x) { return x.id === id; })[0];
    if (!tr || tr.pts.length < 2) return;
    var p = toEnd ? tr.pts[tr.pts.length - 1] : tr.pts[0], name = trackName(tr);
    startMapNav({ lat: p[0], lon: p[1], label: t(toEnd ? 'routeEndLabel' : 'routeStartLabel', { name: name }), color: toEnd ? '#c8463a' : '#1e9e4a', title: t('navRoute') },
      { pts: tr.pts, to: toEnd ? Infinity : 0, name: name });
  }
  // Cesta späť po práve nahrávanej trase (kópia bodov z tejto chvíle, aby sa cesta späť do nej nemiešala).
  function navBackRoute() {
    if (!rec || rec.pts.length < 2) return;
    var pts = rec.pts.map(function (q) { return [q[0], q[1]]; });
    startMapNav({ lat: pts[0][0], lon: pts[0][1], label: t('trkStartPoint'), color: '#1e9e4a', title: t('backRoute') },
      { pts: pts, to: 0, name: t('trkRecording') });
  }
  // Polomer „som v cieli“: podľa presnosti GPS, ale nie menej ako 8 m a nie viac ako 30 m.
  function arriveR(acc) { return Math.max(8, Math.min(30, acc || 0)); }
  function arriveOn() { return getPref('arriveAlert') !== false; }
  // Ohlásenie príchodu: vibrácia a krátky tón (Web Audio, nič sa nesťahuje); zvuk sa dá vypnúť v Nastaveniach.
  var arriveAc = null;
  function announceArrival() {
    toast(t('navArrivedToast', { name: mapNav ? mapNav.f.label : '' }));
    try { if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 500]); } catch (e) { /* bez vibrácie */ }
    if (!arriveOn()) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!arriveAc) arriveAc = new AC();
      var ac = arriveAc, t0 = ac.currentTime + 0.05;
      if (ac.state === 'suspended' && ac.resume) ac.resume();
      [659.25, 783.99, 1046.5].forEach(function (hz, i) {
        var o = ac.createOscillator(), g = ac.createGain(), s0 = t0 + i * 0.22;
        o.type = 'sine'; o.frequency.value = hz;
        g.gain.setValueAtTime(0.0001, s0);
        g.gain.exponentialRampToValueAtTime(0.5, s0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, s0 + (i === 2 ? 0.7 : 0.2));
        o.connect(g); g.connect(ac.destination);
        o.start(s0); o.stop(s0 + 0.75);
      });
    } catch (e) { /* bez zvuku */ }
  }
  // Prehliadač pustí zvuk až po dotyku: pri štarte navigácie (z kliknutia) audio pripraviť.
  function primeArrivalAudio() {
    if (!arriveOn()) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!arriveAc) arriveAc = new AC();
      if (arriveAc.state === 'suspended' && arriveAc.resume) arriveAc.resume();
    } catch (e) { /* bez zvuku */ }
  }
  function drawNavTarget(ctx) {
    if (!mapNav) return;
    var f = mapNav.f, tp = toScreen(f.lat, f.lon), r = mapNav.route;
    var fresh = here && Date.now() - here.at < 120000;
    if (r) {
      // zostávajúca časť trasy: hrubá čiara vo farbe cieľa s bielym lemom
      var part = UT.routePart(r.pts, r.cum, fresh && r.along != null ? r.along : r.from, r.to).map(function (q) { return toScreen(q.lat, q.lon); });
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      [['#ffffff', 10, 0.85], [f.color, 6, 1]].forEach(function (st) {
        ctx.strokeStyle = st[0]; ctx.lineWidth = st[1]; ctx.globalAlpha = st[2];
        ctx.beginPath(); part.forEach(function (q, i) { if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }); ctx.stroke();
      });
      // prerušované spojky: ja → trasa (mimo nej) a koniec trasy → cieľ
      var links = [];
      if (fresh && r.nr && r.nr.d > 3) links.push([toScreen(here.lat, here.lon), toScreen(r.nr.lat, r.nr.lon)]);
      var e = part[part.length - 1];
      if (Math.abs(e.x - tp.x) + Math.abs(e.y - tp.y) > 3) links.push([e, tp]);
      ctx.setLineDash([8, 6]); ctx.strokeStyle = f.color; ctx.lineWidth = 3; ctx.globalAlpha = 1;
      links.forEach(function (l) { ctx.beginPath(); ctx.moveTo(l[0].x, l[0].y); ctx.lineTo(l[1].x, l[1].y); ctx.stroke(); });
      ctx.restore();
    } else if (fresh) {
      var m = toScreen(here.lat, here.lon);
      ctx.save();
      ctx.setLineDash([10, 7]); ctx.lineCap = 'round';
      ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.8; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tp.x, tp.y); ctx.stroke();
      ctx.strokeStyle = f.color; ctx.globalAlpha = 1; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tp.x, tp.y); ctx.stroke();
      ctx.restore();
    }
    // cieľ: krúžok s terčom
    ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff'; ctx.fillStyle = f.color;
    ctx.beginPath(); ctx.arc(tp.x, tp.y, 16, 0, 2 * Math.PI); ctx.globalAlpha = 0.25; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
    ctx.strokeStyle = f.color; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(tp.x, tp.y, 16, 0, 2 * Math.PI); ctx.stroke();
    ctx.fillStyle = f.color; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(tp.x, tp.y, 6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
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
      // Raz po aktualizácii: na mape ostane len posledná trasa (dovtedy sa zobrazovali všetky).
      if (!getPref('visLast')) { setPref('visLast', true); if (tracks.length) onlyVisible(tracks[0].id); }
    });
  }
  // Na mape len trasa id, ostatné sa skryjú (zmena sa uloží); ďalšie si používateľ označí sám.
  var freshTrack = null;       // práve uložená trasa (zvýraznená v zozname)
  function onlyVisible(id) {
    var now = Date.now(), changed = tracks.filter(function (x) { return x.hidden !== (x.id !== id); });
    changed.forEach(function (x) { x.hidden = x.id !== id; x.updated = now; });
    Promise.all(changed.map(UTStore.putTrack)).catch(showError);
  }

  // Nový bod z GPS (zo služby aj z prehliadača): prejde filtrom a pridá sa do trasy.
  function recFix(p) {
    if (!rec) return;
    if (rec.paused) return;
    if (p.t < rec.start) p.t = rec.start;
    if (p.acc <= 100) {
      here = { lat: p.lat, lon: p.lon, acc: p.acc, at: Date.now(), hdg: here && here.hdg != null && Date.now() - here.at < 15000 ? here.hdg : null };
      checkNear(here);
    }
    // v prehliadači sa interval zápisu dodrží tu (služba v Androide meria GPS rovno v tomto intervale)
    if (!rec.native && rec.last && p.t - rec.last.t < recInt() * 1000 - 400) return;
    if (!UT.trackAccept(rec.last, p)) return;
    // smer pohybu (šípka na mape): z posledného úseku dlhšieho ako 8 m
    if (rec.last && UT.distance(rec.last, p) >= 8 && here) here.hdg = UT.bearing(rec.last, p);
    rec.pts.push([Math.round(p.lat * 1e6) / 1e6, Math.round(p.lon * 1e6) / 1e6, Math.round((p.t - rec.start) / 1000), Math.round(p.acc), p.alt == null || !isFinite(p.alt) ? null : Math.round(p.alt)]);
    rec.last = p;
    rec.dirty = true;
  }
  function startRecording() {
    if (rec) return;
    var TR = trackPlugin();
    if (TR) {
      TR.start({ title: t('trkNotifTitle'), text: t('trkNotifText'), fresh: true, interval: recInt() * 1000 }).then(function (st) {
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
    rec = { id: o.id, start: o.start, name: '', pts: [], last: null, native: o.native, from: 0, watch: null, wake: null, dirty: true, paused: false };
    nearSeen = {};
    recPref();
    runRec();
    saveRec();
    syncNear();
    render();
  }
  function recPref() { setPref('rec', { id: rec.id, start: rec.start, native: rec.native, paused: !!rec.paused }); }
  // Spustí čítanie bodov (aj po obnovení appky).
  function runRec() {
    document.body.classList.add('recording');
    $('rec-bar').hidden = false;
    clearInterval(recTimer); clearInterval(recSaveTimer);
    recSaveTimer = setInterval(function () { if (rec && rec.dirty) saveRec(); }, 15000);
    if (rec.paused) { recTimer = setInterval(updateRecBar, 1000); updateRecBar(); return; }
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
    updateRecBar();
  }
  // Pauza: GPS sa vypne (šetrí batériu), body počas pauzy sa nezapisujú. Pokračovanie nadviaže na posledný bod.
  function pauseRecording() {
    if (!rec || rec.paused) return;
    var TR = rec.native ? trackPlugin() : null;
    pollTick = 0; pollBusy = false;
    (TR ? pollRec() : Promise.resolve()).then(function () {
      if (!rec) return;
      rec.paused = true;
      if (TR) TR.stop({ clear: false }).catch(function () {});
      if (rec.watch != null) { navigator.geolocation.clearWatch(rec.watch); rec.watch = null; }
      if (rec.wake) { rec.wake.release().catch(function () {}); rec.wake = null; }
      recPref(); saveRec(); runRec(); render();
      toast(t('trkPaused'));
    });
  }
  function resumeRec() {
    if (!rec || !rec.paused) return;
    var TR = rec.native ? trackPlugin() : null;
    var go = function () { rec.paused = false; recPref(); runRec(); syncNear(); render(); toast(t('trkContinues')); };
    if (TR) TR.start({ title: t('trkNotifTitle'), text: t('trkNotifText'), fresh: false, interval: recInt() * 1000 }).then(go, function () { toast(t('trkStartFailed')); });
    else go();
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
    if (!rec || rec.native || rec.paused || !('wakeLock' in navigator) || document.hidden) return;
    navigator.wakeLock.request('screen').then(function (w) { if (rec) rec.wake = w; else w.release(); }).catch(function () {});
  }
  function updateRecBar() {
    if (!rec) return;
    var st = UT.trackStats(recTrack());
    $('rec-stats').textContent = fmtDist(st.dist) + ' · ' + fmtClock((Date.now() - rec.start) / 1000);
    var pb = $('rec-pause'), lbl = rec.paused ? t('trkResume') : t('trkPause');
    if (pb.dataset.state !== String(rec.paused)) {
      pb.dataset.state = String(rec.paused);
      pb.innerHTML = icon(rec.paused ? 'play' : 'pause');
      pb.setAttribute('aria-label', lbl); pb.title = lbl;
      $('rec-title').textContent = rec.paused ? t('trkPausedTitle') : t('trkRecording');
      document.body.classList.toggle('rec-paused', !!rec.paused);
    }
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
    document.body.classList.remove('recording', 'rec-paused');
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
        // Trasa sa uloží hneď a ukáže sa navrchu zoznamu trás; na mape ostane len ona (ostatné až po označení).
        var clean = UT.cleanTrack(tr);
        clean.hidden = false;
        return UTStore.putTrack(clean).then(function () {
          tracks = [clean].concat(tracks.filter(function (x) { return x.id !== clean.id; })).sort(function (a, b) { return b.start - a.start; });
          onlyVisible(clean.id);
          mapTrack = null;
          freshTrack = clean.id;
          toast(t('trkSaved', { dist: fmtDist(UT.trackStats(clean).dist) }));
          closeDialog();
          setView('tracks');
          var row = main.querySelector('.track-row.fresh');
          if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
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
      rec = { id: p.id, start: start, name: saved ? saved.name : '', pts: [], last: null, native: !!p.native, from: 0, watch: null, wake: null, dirty: true, paused: p.paused === true };
      nearSeen = {};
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
          if (!st.running && !rec.paused) return TR.start({ title: t('trkNotifTitle'), text: t('trkNotifText'), fresh: false, interval: recInt() * 1000 }).catch(function () {});
        }).then(function () {
          // pri pauze sa body zo služby len dočítajú (služba nebeží)
          if (rec.paused) { rec.paused = false; pollTick = 0; return pollRec().then(function () { rec.paused = true; }); }
        }).then(function () { runRec(); syncNear(); toast(t('trkResumed')); });
      }
      if (rec.native) { rec.native = false; recPref(); }
      fromSaved();
      runRec();
      toast(t('trkResumed'));
    });
  }
  // ---------- Upozornenie pri známom nálezisku (počas nahrávania trasy) ----------
  // V Androide stráži vzdialenosť služba (aj so zhasnutou obrazovkou) a ohlási nález upozornením s vibráciou;
  // v prehliadači to robí appka, kým je otvorená.
  var nearSeen = {};
  var NEAR_RADII = [30, 50, 100, 200];
  // Interval zápisu polohy pri nahrávaní (s): 2 najpresnejšie, 10 šetrí batériu.
  var REC_INTS = [2, 5, 10];
  function recInt() { var v = getPref('recInt'); return REC_INTS.indexOf(v) >= 0 ? v : 2; }
  function nearOn() { return getPref('nearAlert') !== false; }
  function nearR() { var r = getPref('nearR'); return NEAR_RADII.indexOf(r) >= 0 ? r : 50; }
  function checkNear(pos) {
    if (!rec || rec.native || rec.paused || !nearOn()) return;
    var hits = UT.nearFinds(pos, state.finds.filter(function (f) { return !f.gone; }), nearR(), nearSeen);
    if (!hits.length) return;
    var h = hits[0];
    toast(t('nearToast', { name: h.f.title || catName(h.f.cat), dist: fmtDist(h.d) }));
    try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) { /* bez vibrácie */ }
  }
  // Pošle službe zoznam nálezísk (súradnice a názov); pri vypnutom upozornení prázdny zoznam.
  function syncNear() {
    var TR = rec && rec.native ? trackPlugin() : null;
    if (!TR) return;
    var pts = nearOn() ? state.finds.filter(function (f) { return hasPos(f) && !f.gone; }).slice(0, 20000).map(function (f) { return [f.lat, f.lon, String(f.title || catName(f.cat)).slice(0, 60)]; }) : [];
    Promise.resolve().then(function () { return TR.setNear({ r: nearR(), title: t('nearTitle'), pts: pts }); }).catch(function () {});
  }

  // ---------- Cesta späť: k začiatku trasy alebo k autu ----------
  function carPos() {
    var c = getPref('car');
    if (!c || typeof c !== 'object') return null;
    var la = Number(c.lat), lo = Number(c.lon);
    if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
    return { lat: la, lon: lo, at: Number(c.at) || 0 };
  }
  function openBackDialog() {
    var car = carPos(), start = rec && rec.pts.length ? rec.pts[0] : null;
    var h = '<p class="muted">' + esc(t('backInfo')) + '</p><div class="stack">';
    if (start && rec.pts.length > 1) h += '<button type="button" class="btn primary" data-act="back-route">' + icon('route') + ' ' + esc(t('backRoute')) + '</button>';
    if (start) h += '<button type="button" class="btn' + (rec.pts.length > 1 ? '' : ' primary') + '" data-act="back-start">' + icon('nav') + ' ' + esc(t('backToStart')) + '</button>';
    if (car) h += '<button type="button" class="btn' + (start ? '' : ' primary') + '" data-act="back-car">' + icon('car') + ' ' + esc(t('backToCar')) + '</button>' +
      '<p class="muted small-note">' + esc(t('carSavedAt', { when: new Date(car.at).toLocaleString(htmlLang(), { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) })) + '</p>';
    h += '<button type="button" class="btn" data-act="car-set">' + icon('car') + ' ' + esc(car ? t('carMove') : t('carSet')) + '</button>';
    if (car) h += '<button type="button" class="btn danger" data-act="car-clear">' + icon('trash') + ' ' + esc(t('carClear')) + '</button>';
    if (!start && !car) h += '<p class="muted small-note">' + esc(t('backNone')) + '</p>';
    openDialog(t('backTitle'), h + '</div>', { kind: 'back' });
  }
  function setCarHere() {
    var fresh = here && Date.now() - here.at < 30000 && here.acc <= 50 ? Promise.resolve(here) : locateOnce(false);
    toast(t('gpsSearching'));
    fresh.then(function (p) {
      if (!p) return;
      setPref('car', { lat: Math.round(p.lat * 1e7) / 1e7, lon: Math.round(p.lon * 1e7) / 1e7, at: Date.now() });
      toast(t('carSaved', { acc: fmtDist(p.acc) }));
      if (dlg.dataset.kind === 'back') openBackDialog();
      if (view === 'map') drawMap();
    });
  }
  function navBack(which) {
    var car = carPos();
    if (which === 'car' && car) openNavigateTo({ lat: car.lat, lon: car.lon, label: t('carLabel'), color: '#1f5fbf', title: t('backToCar') });
    else if (which === 'start' && rec && rec.pts.length) openNavigateTo({ lat: rec.pts[0][0], lon: rec.pts[0][1], label: t('trkStartPoint'), color: '#1e9e4a', title: t('backToStart') });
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
    return '<div class="track-row' + (!live && tr.id === freshTrack ? ' fresh' : '') + (!live && sel && sel.kind === 'tracks' ? ' pick' + (sel.ids[tr.id] ? ' picked' : '') : '') + '">' + (live ? '<span class="vis-box" aria-hidden="true"></span>' : '<label class="vis-box" title="' + esc(t('trkVisible')) + '"><input type="checkbox" data-track-vis="' + esc(tr.id) + '"' + (tr.hidden ? '' : ' checked') + ' aria-label="' + esc(t('trkVisible') + ': ' + trackName(tr)) + '"></label>') +
      '<button type="button" class="track' + (live ? ' live' : '') + '" data-track="' + esc(tr.id) + '">' +
      '<span class="ti"' + (!live && tr.color ? ' style="color:' + esc(tr.color) + '"' : '') + '>' + icon(live && rec && rec.paused ? 'pause' : 'route') + '</span><span class="info"><span class="t">' + esc(live ? (rec && rec.paused ? t('trkPausedTitle') : t('trkRecording')) : trackName(tr)) + '</span>' +
      '<span class="s">' + esc((tr.plan ? [t('planTag'), fmtDist(st.dist), '≈ ' + fmtDur(UT.walkTime(st.dist, st.up))] : [fmtDist(st.dist), fmtDur(st.dur)]).concat([st.up ? '↑ ' + t('unitM', { n: fmtNum(st.up, 0) }) : '']).filter(Boolean).join(' · ')) + '</span>' +
      (live ? '' : '<span class="s">' + esc(new Date(tr.start).toLocaleDateString(htmlLang(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })) + '</span>') + '</span></button></div>';
  }
  function renderTracks() {
    var head = '<div class="card"><div class="row">' +
      (rec ? '<button type="button" class="btn small danger" data-act="rec-stop">' + icon('stop') + ' ' + esc(t('trkStop')) + '</button>'
        : '<button type="button" class="btn primary" data-act="rec-start">' + icon('route') + ' ' + esc(t('trkRecord')) + '</button>') +
      '<div class="stack inline">' +
      (rec ? '<button type="button" class="btn small" data-act="rec-pause">' + icon(rec.paused ? 'play' : 'pause') + ' ' + esc(rec.paused ? t('trkResume') : t('trkPause')) + '</button>' : '') +
      '<button type="button" class="btn small" data-act="back-dlg">' + icon('car') + ' ' + esc(t('backTitle')) + '</button></div></div>' +
      (!trackPlugin() ? '<p class="muted small-note" style="margin-top:8px">' + esc(t('trkWebNote')) + '</p>' : '') + '</div>';
    var nVis = tracks.filter(function (x) { return !x.hidden; }).length;
    var all = tracks.length ? '<label class="check-row vis-all"><input type="checkbox" id="trk-all"' + (nVis === tracks.length ? ' checked' : '') + '> ' + esc(t('trkVisibleAll')) +
      ' <span class="muted">(' + esc(nVis + ' / ' + tracks.length) + ')</span></label>' +
      (sel ? '' : '<button type="button" class="btn small sel-open" data-act="sel-tracks">' + icon('check') + ' ' + esc(t('selStart')) + '</button>') : '';
    main.innerHTML = selBarHtml('tracks') + head + (!tracks.length && !rec ? '<div class="empty">' + emptyArt('tracks') + '<p class="muted">' + esc(t('trkEmptyText')) + '</p></div>' : '') + (all ? '<div class="vis-line">' + all + '</div>' : '') + '<div class="stack">' + (rec ? trackRow(recTrack(), true) : '') + tracks.map(function (tr) { return trackRow(tr, false); }).join('') + '</div>';
    var ab = $('trk-all');
    if (ab) ab.indeterminate = nVis > 0 && nVis < tracks.length;
  }
  function openTrack(id) {
    if (rec && id === rec.id) { mapTrack = null; setView('map'); return; }
    var tr = tracks.filter(function (x) { return x.id === id; })[0];
    if (!tr) return;
    var st = UT.trackStats(tr);
    var speed = st.moving > 0 ? st.dist / st.moving * 3.6 : 0;
    var cells = tr.plan ? [[t('trkDist'), fmtDist(st.dist)], [t('planWalk'), '≈ ' + fmtDur(UT.walkTime(st.dist, st.up))]]
      : [[t('trkDist'), fmtDist(st.dist)], [t('trkDur'), fmtDur(st.dur)], [t('trkMoving'), fmtDur(st.moving)], [t('trkSpeed'), t('unitKmh', { n: fmtNum(speed, 1) })]];
    if (st.hi !== null) cells.push([t('trkUp'), '↑ ' + t('unitM', { n: fmtNum(st.up, 0) }) + '  ↓ ' + t('unitM', { n: fmtNum(st.down, 0) })], [t('trkAlt'), fmtNum(st.lo, 0) + ' – ' + t('unitM', { n: fmtNum(st.hi, 0) })]);
    openDialog(t('trkDetail'), '<label>' + esc(t('trkName')) + '<input name="tname" maxlength="80" value="' + esc(tr.name) + '" placeholder="' + esc(trackName({ start: tr.start, name: '' })) + '" autocomplete="off"></label>' +
      '<p class="muted">' + esc(new Date(tr.start).toLocaleString(htmlLang(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })) + '</p>' +
      '<div class="stat-grid">' + cells.map(function (c) { return '<div><span>' + esc(c[0]) + '</span><b>' + esc(c[1]) + '</b></div>'; }).join('') + '</div>' +
      '<fieldset><legend>' + esc(t('trkColor')) + '</legend><div class="swatches small">' + UT.TRACK_COLORS.map(function (c) {
        return '<button type="button" data-tcolor="' + c + '" aria-label="' + c + '" aria-pressed="' + ((tr.color || TRACK_RED) === c) + '" style="background:' + c + '"></button>';
      }).join('') + '</div></fieldset>' +
      '<label class="check-row"><input type="checkbox" data-track-vis="' + esc(tr.id) + '"' + (tr.hidden ? '' : ' checked') + '> ' + esc(t('trkVisible')) + '</label>' +
      '<div class="btn-row"><button type="button" class="btn primary" data-act="track-map" data-id="' + esc(tr.id) + '">' + icon('map') + ' ' + esc(t('showOnMap')) + '</button>' +
      '<button type="button" class="btn" data-act="track-gpx" data-id="' + esc(tr.id) + '">' + icon('download') + ' GPX</button></div>' +
      (tr.pts.length > 1 ? '<button type="button" class="btn" data-act="track-nav" data-id="' + esc(tr.id) + '">' + icon('nav') + ' ' + esc(t('navRoute')) + '</button>' : '') +
      (trackPlugin() ? '<button type="button" class="btn" data-act="track-maps" data-id="' + esc(tr.id) + '">' + icon('external') + ' ' + esc(t('openInMaps')) + '</button>'
        : extMapLink({ lat: tr.pts[0][0], lon: tr.pts[0][1] })) +
      '<button type="button" class="btn" data-act="track-base" data-id="' + esc(tr.id) + '">' + icon('download') + ' ' + esc(t('baseRouteTitle')) + '</button>' +
      '<button type="button" class="btn" data-act="track-edit" data-id="' + esc(tr.id) + '">' + icon('scissors') + ' ' + esc(t('trkEdit')) + '</button>' +
      '<button type="button" class="btn danger" data-act="track-del" data-id="' + esc(tr.id) + '">' + icon('trash') + ' ' + esc(t('delete')) + '</button>',
    { kind: 'track', onSubmit: function () {
      tr.name = UT.str(dlgForm.elements.tname.value, 80);
      var tcol = dlgBody.querySelector('[data-tcolor][aria-pressed="true"]');
      tr.color = tcol && UT.TRACK_COLORS.indexOf(tcol.dataset.tcolor) > 0 ? tcol.dataset.tcolor : '';
      tr.updated = Date.now();
      return UTStore.putTrack(tr).then(function () { closeDialog(); render(); toast(t('saved')); return null; });
    } });
    var host = dlgBody.querySelector('.stat-grid');
    if (host && tr.pts.length > 1 && !(tr.plan && st.hi === null)) {
      host.insertAdjacentHTML('afterend', '<div class="profile"><div class="seg">' +
        '<button type="button" data-prof="alt" aria-pressed="' + (st.hi !== null) + '"' + (st.hi === null ? ' disabled' : '') + '>' + esc(t('profAlt')) + '</button>' +
        // plánovaná trasa nemá časy, takže ani rýchlosť
        (tr.plan ? '' : '<button type="button" data-prof="v" aria-pressed="' + (st.hi === null) + '">' + esc(t('profSpeed')) + '</button>') + '</div>' +
        '<canvas class="prof-c" aria-hidden="true"></canvas><div class="prof-read muted small-note">' + esc(t('profHint')) + '</div></div>');
      initProfile(dlgBody.querySelector('.profile'), tr, st.hi !== null ? 'alt' : 'v');
    }
  }
  // Graf výšky alebo rýchlosti podľa vzdialenosti; prst/myš ukáže hodnotu v bode.
  function initProfile(box, tr, mode) {
    var prof = UT.trackProfile(tr, 400), cv = box.querySelector('canvas'), read = box.querySelector('.prof-read');
    var pad = { l: 40, r: 8, t: 8, b: 20 }, sel = null;
    function key() { return mode === 'alt' ? 'alt' : 'v'; }
    function range() {
      var vals = prof.map(function (p) { return p[key()]; }).filter(function (v) { return v != null; });
      if (!vals.length) return null;
      var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
      if (mode === 'v') lo = 0;
      if (hi - lo < (mode === 'alt' ? 20 : 2)) { var m = (hi + lo) / 2, h = mode === 'alt' ? 10 : 1; lo = mode === 'v' ? 0 : m - h; hi = m + h; }
      return { lo: lo, hi: hi };
    }
    function draw() {
      var k = window.devicePixelRatio || 1, W = cv.clientWidth || 300, H = cv.clientHeight || 140;
      cv.width = Math.round(W * k); cv.height = Math.round(H * k);
      var ctx = cv.getContext('2d'); ctx.setTransform(k, 0, 0, k, 0, 0); ctx.clearRect(0, 0, W, H);
      var rg = range(), total = prof[prof.length - 1].d || 1;
      if (!rg) return;
      var x = function (d) { return pad.l + d / total * (W - pad.l - pad.r); }, y = function (v) { return pad.t + (1 - (v - rg.lo) / (rg.hi - rg.lo)) * (H - pad.t - pad.b); };
      var col = mode === 'alt' ? cssVar('--accent') : TRACK_RED, fg = cssVar('--muted');
      ctx.strokeStyle = cssVar('--line'); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, H - pad.b); ctx.lineTo(W - pad.r, H - pad.b); ctx.stroke();
      ctx.beginPath();
      var started = false;
      prof.forEach(function (p) { var v = p[key()]; if (v == null) return; if (!started) { ctx.moveTo(x(p.d), y(v)); started = true; } else ctx.lineTo(x(p.d), y(v)); });
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.lineTo(x(total), H - pad.b); ctx.lineTo(pad.l, H - pad.b); ctx.closePath();
      ctx.globalAlpha = 0.18; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = fg; ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      var unit = function (v) { return mode === 'alt' ? t('unitM', { n: fmtNum(v, 0) }) : t('unitKmh', { n: fmtNum(v, 0) }); };
      ctx.fillText(unit(rg.hi), pad.l - 4, pad.t + 4); ctx.fillText(unit(rg.lo), pad.l - 4, H - pad.b - 4);
      ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText('0', pad.l, H - pad.b + 4);
      ctx.textAlign = 'right'; ctx.fillText(fmtDist(total), W - pad.r, H - pad.b + 4);
      if (sel) {
        var sx = x(sel.d), sv = sel[key()];
        ctx.strokeStyle = cssVar('--fg'); ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(sx, pad.t); ctx.lineTo(sx, H - pad.b); ctx.stroke(); ctx.setLineDash([]);
        if (sv != null) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(sx, y(sv), 4, 0, 2 * Math.PI); ctx.fill(); }
        read.textContent = fmtDist(sel.d) + (sel.alt != null ? ' · ' + t('unitM', { n: fmtNum(sel.alt, 0) }) : '') + ' · ' + t('unitKmh', { n: fmtNum(sel.v, 1) });
      }
    }
    function pick(e) {
      var r = cv.getBoundingClientRect(), W = r.width, total = prof[prof.length - 1].d || 1;
      var d = Math.max(0, Math.min(1, (e.clientX - r.left - pad.l) / (W - pad.l - pad.r))) * total, best = prof[0];
      prof.forEach(function (p) { if (Math.abs(p.d - d) < Math.abs(best.d - d)) best = p; });
      sel = best; draw();
    }
    cv.addEventListener('pointerdown', function (e) { try { cv.setPointerCapture(e.pointerId); } catch (er) { /* nič */ } pick(e); });
    cv.addEventListener('pointermove', function (e) { if (e.buttons || e.pointerType !== 'mouse') pick(e); });
    box.querySelector('.seg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-prof]');
      if (!b || b.disabled) return;
      mode = b.dataset.prof;
      box.querySelectorAll('[data-prof]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      draw();
    });
    requestAnimationFrame(draw);
  }

  // Úprava trasy: orezanie (ponechať úsek) alebo rozdelenie na dve trasy.
  function openTrackEdit(id) {
    var tr = tracks.filter(function (x) { return x.id === id; })[0];
    if (!tr || tr.pts.length < 3) { toast(t('trkTooShort')); return; }
    var n = tr.pts.length;
    openDialog(t('trkEdit'), '<div class="seg"><button type="button" data-tmode="trim" aria-pressed="true">' + esc(t('trkTrim')) + '</button>' +
      '<button type="button" data-tmode="split" aria-pressed="false">' + esc(t('trkSplit')) + '</button></div>' +
      '<canvas class="tedit-c" aria-hidden="true"></canvas>' +
      '<label id="te-a-l">' + esc(t('trkTrimFrom')) + '<input type="range" id="te-a" min="0" max="' + (n - 1) + '" value="0"></label>' +
      '<label id="te-b-l">' + esc(t('trkTrimTo')) + '<input type="range" id="te-b" min="0" max="' + (n - 1) + '" value="' + (n - 1) + '"></label>' +
      '<p class="muted" id="te-info"></p><p class="muted small-note" id="te-hint">' + esc(t('trkTrimHint')) + '</p>',
    { kind: 'tedit', saveText: t('trkApply'), onSubmit: function () { return applyTrackEdit(tr, te); } });
    var te = { mode: 'trim', a: 0, b: n - 1 };
    var cv = dlgBody.querySelector('.tedit-c'), A = $('te-a'), B = $('te-b');
    function upd() {
      te.a = Number(A.value); te.b = Number(B.value);
      if (te.mode === 'trim' && te.a > te.b) { if (document.activeElement === A) { te.b = te.a; B.value = te.a; } else { te.a = te.b; A.value = te.b; } }
      var info;
      if (te.mode === 'trim') {
        var part = UT.trackSlice(tr, te.a, te.b), s = UT.trackStats(part);
        info = t('trkTrimInfo', { dist: fmtDist(s.dist), dur: fmtDur(s.dur), n: part.pts.length });
      } else {
        var k = Math.max(1, Math.min(n - 2, te.a)), s1 = UT.trackStats(UT.trackSlice(tr, 0, k)), s2 = UT.trackStats(UT.trackSlice(tr, k, n - 1));
        info = t('trkSplitInfo', { d1: fmtDist(s1.dist), d2: fmtDist(s2.dist) });
      }
      $('te-info').textContent = info;
      drawTrackEdit(cv, tr, te);
    }
    A.addEventListener('input', upd); B.addEventListener('input', upd);
    dlgBody.querySelector('.seg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tmode]');
      if (!b) return;
      te.mode = b.dataset.tmode;
      dlgBody.querySelectorAll('[data-tmode]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      $('te-b-l').hidden = te.mode === 'split';
      $('te-a-l').firstChild.textContent = te.mode === 'split' ? t('trkSplitAt') : t('trkTrimFrom');
      $('te-hint').textContent = te.mode === 'split' ? t('trkSplitHint') : t('trkTrimHint');
      if (te.mode === 'split') A.value = Math.round((n - 1) / 2);
      upd();
    });
    requestAnimationFrame(upd);
  }
  // Náhľad: celá trasa sivo, vybraný úsek (alebo druhá časť po rozdelení) červeno, bod rezu krúžkom.
  function drawTrackEdit(cv, tr, te) {
    var k = window.devicePixelRatio || 1, W = cv.clientWidth || 300, H = cv.clientHeight || 200;
    cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    var ctx = cv.getContext('2d'); ctx.setTransform(k, 0, 0, k, 0, 0); ctx.clearRect(0, 0, W, H);
    var P = tr.pts.map(function (p) { return UT.project(p[0], p[1]); });
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    P.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
    var sc = Math.min((W - 24) / Math.max(x1 - x0, 1e-12), (H - 24) / Math.max(y1 - y0, 1e-12));
    var ox = (W - (x1 - x0) * sc) / 2, oy = (H - (y1 - y0) * sc) / 2;
    var S = function (p) { return { x: ox + (p.x - x0) * sc, y: oy + (p.y - y0) * sc }; };
    function seg(i, j, color, w) {
      if (j <= i) return;
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
      for (var q = i; q <= j; q++) { var s = S(P[q]); if (q === i) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y); }
      ctx.stroke();
    }
    var n = P.length;
    seg(0, n - 1, cssVar('--line'), 4);
    if (te.mode === 'trim') seg(te.a, te.b, TRACK_RED, 4);
    else { var kk = Math.max(1, Math.min(n - 2, te.a)); seg(0, kk, cssVar('--accent'), 4); seg(kk, n - 1, TRACK_RED, 4); }
    var dot = function (i, c) { var s = S(P[i]); ctx.fillStyle = c; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(s.x, s.y, 6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); };
    if (te.mode === 'trim') { dot(te.a, '#1e9e4a'); dot(te.b, '#1b1b1b'); } else dot(Math.max(1, Math.min(n - 2, te.a)), '#1b1b1b');
  }
  function applyTrackEdit(tr, te) {
    var n = tr.pts.length, now = Date.now();
    if (te.mode === 'trim') {
      if (te.a === 0 && te.b === n - 1) { closeDialog(); return null; }
      if (te.b - te.a < 1) return t('trkTooShort');
      return confirmBox(t('trkTrimConfirm'), t('trkApply')).then(function (ok) {
        if (!ok) return null;
        var part = UT.cleanTrack(UT.trackSlice(tr, te.a, te.b));
        part.updated = now;
        return UTStore.putTrack(part).then(function () {
          tracks = tracks.map(function (x) { return x.id === tr.id ? part : x; }).sort(function (a, b) { return b.start - a.start; });
          toast(t('saved')); render(); openTrack(part.id); return null;
        });
      });
    }
    var parts = UT.trackSplit(tr, Math.max(1, Math.min(n - 2, te.a)), UT.newId());
    if (!parts) return t('trkTooShort');
    return confirmBox(t('trkSplitConfirm'), t('trkApply')).then(function (ok) {
      if (!ok) return null;
      var a = UT.cleanTrack(parts[0]), b = UT.cleanTrack(parts[1]);
      a.updated = now; b.updated = now;
      b.name = UT.str((tr.name || trackName(tr)) + ' (2)', 80);
      return Promise.all([UTStore.putTrack(a), UTStore.putTrack(b)]).then(function () {
        tracks = tracks.filter(function (x) { return x.id !== tr.id; }).concat([a, b]).sort(function (x, y) { return y.start - x.start; });
        toast(t('trkSplitDone')); closeDialog(); render(); return null;
      });
    });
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
      closeDialog();
      return removeTracks([tr]);
    }).catch(showError);
  }
  // Zmaže trasy; Vrátiť ich uloží späť.
  function removeTracks(list) {
    var ids = list.map(function (x) { return x.id; });
    return Promise.all(ids.map(UTStore.deleteTrack)).then(function () {
      tracks = tracks.filter(function (x) { return ids.indexOf(x.id) < 0; });
      if (ids.indexOf(mapTrack) >= 0) mapTrack = null;
      render();
      toast(list.length > 1 ? t('deletedN', { n: list.length }) : t('deleted'), t('undo'), function () {
        Promise.all(list.map(UTStore.putTrack)).then(function () {
          list.forEach(function (x) { if (!tracks.some(function (y) { return y.id === x.id; })) tracks.push(x); });
          tracks.sort(function (a, b) { return b.start - a.start; });
          render();
        }).catch(showError);
      });
    });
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
  // Kreslenie trás: červenou, aby boli výrazné aj na zelenom lese a sivých cestách podkladu.
  // Zobrazené trasy tenšie, vybraná (Na mape z detailu) hrubá so svetlým lemom, nahrávaná farbou polohy.
  var TRACK_RED = '#e5262b';
  function drawTracks(ctx, W, H) {
    var me = cssVar('--me'), halo = document.documentElement.dataset.theme === 'light' ? '#ffffff' : '#fff4f0';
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
    tracks.forEach(function (tr) { if (tr.id !== mapTrack && !tr.hidden) { line(tr, halo, 6, 0.35); line(tr, tr.color || TRACK_RED, 3.5, 0.85); } });
    var sel = mapTrack && tracks.filter(function (x) { return x.id === mapTrack; })[0];
    if (sel && sel.pts.length) {
      line(sel, halo, 12, 0.9);
      line(sel, sel.color || TRACK_RED, 7, 1);
      var a = toScreen(sel.pts[0][0], sel.pts[0][1]), z = toScreen(sel.pts[sel.pts.length - 1][0], sel.pts[sel.pts.length - 1][1]);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
      // začiatok: zelený krúžok, koniec: tmavý štvorček (oba s bielym lemom)
      ctx.fillStyle = '#1e9e4a'; ctx.beginPath(); ctx.arc(a.x, a.y, 8, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1b1b1b'; ctx.fillRect(z.x - 7, z.y - 7, 14, 14); ctx.strokeRect(z.x - 7, z.y - 7, 14, 14);
    }
    if (rec) { line(recTrack(), halo, 10, 0.8); line(recTrack(), me, 6, 1); }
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
    // cesty priradené štvorcu môžu siahať aj za jeho hranu
    var db = a.pb.slice();
    a.feats.forEach(function (f) { db[0] = Math.min(db[0], f.b[0]); db[1] = Math.min(db[1], f.b[1]); db[2] = Math.max(db[2], f.b[2]); db[3] = Math.max(db[3], f.b[3]); });
    a.db = db;
  }
  function fmtMB(bytes) { return t('unitMB', { n: fmtNum(Math.max(0.1, bytes / 1048576), 1) }); }

  // Stred výrezu: moja poloha, stred mapy (keď je mapa otvorená) alebo zadaný nález.
  var baseCenters = null;
  // set (voliteľne): pevná sada štvorcov namiesto bloku okolo stredu – pozdĺž trasy alebo obnovenie starej mapy:
  // { cells, km, label, force (stiahnuť aj už uložené), replace (id výrezov, ktoré nová mapa nahradí), dem, orto }
  var baseSet = null, MAX_SET_CELLS = 80;
  function openBaseDialog(find, pl, set) {
    if (baseCtl) { toast(t('baseBusy')); return; }
    baseSet = set || null;
    var km = set ? set.km : areaKm();
    baseCenters = [{ k: 'me', label: t('baseCenterMe') }];
    if (mapV && mapCanvas && view === 'map') {
      var mc = UT.unproject(mapV.cx, mapV.cy);
      baseCenters.push({ k: 'map', label: t('baseCenterMap'), lat: mc.lat, lon: mc.lon });
    }
    if (find && hasPos(find)) baseCenters.unshift({ k: 'find', label: t('baseCenterFind', { name: find.title || catName(find.cat) }), lat: find.lat, lon: find.lon });
    if (pl) baseCenters.unshift({ k: 'place', label: t('baseCenterPlace', { name: pl.name || UT.fmtCoords(pl.lat, pl.lon, 'dec') }), lat: pl.lat, lon: pl.lon });
    baseCenters.push({ k: 'coords', label: t('baseCenterCoords') });
    openDialog(set ? set.title : t('baseTitle'), (set ? '<p class="base-set"><b>' + esc(set.label) + '</b></p>' : '') +
      '<label' + (set ? ' hidden' : '') + '>' + esc(t('baseCenter')) + '<select name="center">' + baseCenters.map(function (c, i) {
      return '<option value="' + i + '">' + esc(c.label) + '</option>';
    }).join('') + '</select></label>' +
      '<div id="base-coords" hidden><label>' + esc(t('baseCoordsLabel')) + '<textarea name="bcoords" rows="2" maxlength="2000" autocomplete="off" placeholder="48.7366, 19.1460"></textarea></label>' +
      '<p class="muted small-note" id="base-coords-out" aria-live="polite">' + esc(t('baseCoordsHint')) + '</p></div>' +
      '<label' + (set ? ' hidden' : '') + '>' + esc(t('baseSize')) + '<select name="km">' + UT.AREA_SIZES.map(function (k) {
      return '<option value="' + k + '"' + (k === km ? ' selected' : '') + '>' + esc(t('baseSizeOpt', { km: k })) + '</option>';
    }).join('') + '</select></label>' +
      '<label class="check-row"><input type="checkbox" name="dem"' + (set && set.dem === false ? '' : ' checked') + '> ' + esc(t('demDownload')) + '</label>' +
      '<label class="check-row"><input type="checkbox" name="orto"' + ((set && set.orto != null ? set.orto : getPref('ortoDl') !== false) ? ' checked' : '') + '> <span id="orto-lbl">' + esc(ortoLabel(km)) + '</span></label>' +
      '<p class="base-cells" id="base-cells" aria-live="polite"></p>' +
      (set ? '' : '<p class="muted small-note">' + esc(t('baseInfo')) + '</p>') +
      '<p class="muted small-note">' + esc(t(set ? (set.force ? 'baseRenewInfo' : 'baseSetInfo') : 'baseCellsInfo')) + '</p>' +
      '<p class="muted small-note">' + esc(t('basePrivacy')) + ' ' + esc(t('demPrivacy')) + ' ' + esc(t('ortoPrivacy')) + '</p>' +
      '<div class="base-prog" id="base-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" hidden><div class="base-prog-bar"></div></div>' +
      '<p class="base-status" id="base-status" aria-live="polite" hidden></p>',
    { kind: 'base', guard: false, saveText: t('baseDownload'), onSubmit: startBaseDownload, onClose: function () { if (baseCtl) baseCtl.abort(); basePrev = null; baseSet = null; if (view === 'map') drawMap(); } });
    dlgForm.elements.bcoords.addEventListener('input', function () { baseCoordsPreview(); baseCellsUpdate(); });
    baseCellsUpdate();
  }
  // Text voľby leteckej mapy s odhadom veľkosti pre zvolenú veľkosť výrezu (asi 30 kB na dlaždicu).
  function ortoLabel(km) {
    var k = UT.CELL_N[km] || 2, cells = baseSet ? baseSet.cells.length : k * k, n = cells * Math.pow(4, (UT.ORTO_Z[km] || 17) - UT.CELL_Z);
    return t('ortoDownload', { size: fmtMB(n * 30 * 1024) });
  }
  function baseKmChanged() {
    var el = $('orto-lbl'), km = Number(dlgForm.elements.km.value);
    if (el && UT.AREA_SIZES.indexOf(km) >= 0) el.textContent = ortoLabel(km);
    baseCellsUpdate();
  }
  // Ukážka v okne aj na mape za ním: ktoré štvorce sa stiahnu a ktoré už sú.
  var basePrev = null;
  function baseCellsUpdate() {
    var out = $('base-cells');
    if (!out || dlg.dataset.kind !== 'base') return;
    var km = Number(dlgForm.elements.km.value), c = baseCenters && baseCenters[Number(dlgForm.elements.center.value)], pos = null;
    if (baseSet) pos = { lat: 0, lon: 0 };
    else if (c && c.k === 'coords') pos = baseCoordsPick();
    else if (c && c.k === 'me') pos = here && Date.now() - here.at < 120000 && here.acc <= 100 ? here : null;
    else if (c) pos = { lat: c.lat, lon: c.lon };
    if (!pos || UT.AREA_SIZES.indexOf(km) < 0) { basePrev = null; out.textContent = c && c.k === 'me' ? t('baseCellsMe') : ''; if (view === 'map') drawMap(); return; }
    var need = { km: km, dem: !!dlgForm.elements.dem.checked, orto: !!dlgForm.elements.orto.checked };
    var cells = baseCellsFor(pos, km), todo = baseTodo(cells, need);
    if (baseSet) {
      // trasa alebo obnovenie: počet štvorcov (ohraničenie by pri dlhej trase nič nepovedalo)
      out.textContent = !todo.length ? t('baseCellsNone') : todo.length > MAX_SET_CELLS ? t('baseSetTooMany', { n: todo.length, max: MAX_SET_CELLS }) : t('baseSetCells', { n: todo.length, total: cells.length });
    } else {
      var b = UT.cellsBox(cells);
      var wk = UT.distance({ lat: (b.s + b.n) / 2, lon: b.w }, { lat: (b.s + b.n) / 2, lon: b.e }) / 1000, hk = UT.distance({ lat: b.s, lon: b.w }, { lat: b.n, lon: b.w }) / 1000;
      var size = fmtNum(wk, 1) + ' × ' + fmtNum(hk, 1) + ' km';
      out.textContent = !todo.length ? t('baseCellsNone') : todo.length === cells.length ? t('baseCellsAllNew', { n: todo.length, size: size }) : t('baseCellsSome', { n: todo.length, total: cells.length, size: size });
    }
    basePrev = { cells: cells, todo: todo };
    if (view === 'map') drawMap();
  }
  // Štvorce sťahovania: pevná sada (trasa, obnovenie) alebo blok okolo stredu; chýbajúce (pri obnovení všetky).
  function baseCellsFor(pos, km) { return baseSet ? baseSet.cells : UT.cellBlock(pos.lat, pos.lon, km); }
  function baseTodo(cells, need) {
    if (baseSet && baseSet.force) return cells.slice();
    return cells.filter(function (q) { return !areas.some(function (a) { return UT.cellDone(a, q, need); }); });
  }
  // Mapa pozdĺž uloženej trasy: štvorce, ktorými trasa prechádza, a susedné, ku ktorým má bližšie ako 300 m.
  function openRouteBase(id) {
    var tr = tracks.filter(function (x) { return x.id === id; })[0];
    if (!tr || !tr.pts.length) return;
    // mapa s trasou za oknom, aby bolo vidno, ktoré štvorce sa stiahnu
    baseShowBox(UT.trackBounds(tr));
    mapTrack = tr.id;
    openBaseDialog(null, null, { cells: UT.routeCells(tr.pts, 300), km: 5, title: t('baseRouteTitle'), label: trackName(tr) });
  }
  // Obnovenie staršej mapy: tie isté štvorce znova (staré sa po stiahnutí nahradia), s terénom a leteckou mapou ako mala.
  function renewGroup(key) {
    var g = groupOf(key);
    if (!g) return;
    var km = UT.AREA_SIZES.indexOf(g.list[0].km) >= 0 ? g.list[0].km : 5, cells;
    if (g.list.every(function (a) { return a.cell; })) cells = g.list.map(function (a) { return { x: a.cell.x, y: a.cell.y }; });
    else { var b = groupBox(g.list); cells = UT.cellBlock((b.s + b.n) / 2, (b.w + b.e) / 2, km); }
    var gb = groupBox(g.list);
    baseShowBox({ minLat: gb.s, maxLat: gb.n, minLon: gb.w, maxLon: gb.e });
    openBaseDialog(null, null, { cells: cells, km: km, title: t('areaRenew'), label: groupName(g), force: true, replace: g.ids,
      dem: g.list.some(function (a) { return a.dem; }), orto: g.list.some(function (a) { return a.orto; }) });
  }
  function baseShowBox(b) {
    if (baseCtl || !b) return;
    closeDialog();
    if (mapNav) stopMapNav();
    place = null; mapSel = null; areaHi = null;
    if (view !== 'map') setView('map'); else renderMap();
    fitTo(b);
    drawMap();
  }
  function drawBasePrev(ctx) {
    if (!basePrev || dlg.dataset.kind !== 'base') return;
    var isTodo = function (c) { return basePrev.todo.some(function (q) { return q.x === c.x && q.y === c.y; }); };
    var have = basePrev.cells.filter(function (c) { return !isTodo(c); }).map(function (c) { return UT.cellBox(c.x, c.y); });
    var todo = basePrev.todo.map(function (c) { return UT.cellBox(c.x, c.y); });
    ctx.save();
    todo.forEach(function (b) { var p1 = toScreen(b.n, b.w), p2 = toScreen(b.s, b.e); ctx.fillStyle = 'rgba(31,95,191,0.12)'; ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y); });
    ctx.restore();
    strokeBoxes(ctx, have, '#1f9d3a', [4, 4]);
    strokeBoxes(ctx, todo, '#1f5fbf');
  }
  // Zadané súradnice alebo vložený odkaz: hneď ukáže, aké miesto appka rozpoznala.
  function baseCoordsPick() {
    var r = UT.sharedPlace(dlgForm.elements.bcoords.value);
    return r && !r.short ? r : null;
  }
  function baseCoordsPreview() {
    var out = $('base-coords-out'), v = dlgForm.elements.bcoords.value.trim();
    if (!out) return;
    var r = UT.sharedPlace(v);
    out.classList.toggle('bad', !!v && !(r && !r.short));
    out.textContent = !v ? t('baseCoordsHint') : r && r.short ? t('shareShort') : r ? t('baseCoordsOk', { c: UT.fmtCoords(r.lat, r.lon, state.settings.coordFmt) + (r.name ? ' · ' + r.name : '') }) : t('baseCoordsBad');
  }
  function baseCenterChanged() {
    var c = baseCenters && baseCenters[Number(dlgForm.elements.center.value)], box = $('base-coords');
    if (!box) return;
    box.hidden = !(c && c.k === 'coords');
    if (!box.hidden) dlgForm.elements.bcoords.focus();
  }
  // Priebeh celého sťahovania: mapa, potom terén a letecká mapa, každá časť má svoj podiel podľa obvyklého trvania.
  var baseW = null, BASE_PH = ['map', 'dem', 'orto'];
  function baseStatus(msg, ph, f) {
    var el = $('base-status');
    if (!el || dlg.dataset.kind !== 'base') return;
    el.hidden = !msg; el.textContent = msg;
    var box = $('base-prog');
    if (!box || !ph || !baseW) return;
    var tot = 0, done = 0;
    BASE_PH.forEach(function (k) { tot += baseW[k]; });
    for (var i = 0; i < BASE_PH.length && BASE_PH[i] !== ph; i++) done += baseW[BASE_PH[i]];
    done += baseW[ph] * Math.max(0, Math.min(1, f || 0));
    var pc = tot ? Math.round(done / tot * 100) : 0;
    // pri prvom zobrazení posunúť okno tak, aby bolo priebeh vidno (je pod dlhým textom)
    if (box.hidden) { box.hidden = false; el.hidden = false; if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
    box.classList.toggle('busy', f == null);
    box.firstChild.style.width = pc + '%';
    box.setAttribute('aria-valuenow', String(pc));
    if (f != null || pc) el.textContent = msg + ' ' + pc + ' %';
  }

  function startBaseDownload() {
    if (baseCtl) return null;
    var km = Number(dlgForm.elements.km.value);
    if (UT.AREA_SIZES.indexOf(km) < 0) km = 5;
    if (!baseSet) setPref('areaKm', km);
    // terén je predvolene zapnutý pri každom sťahovaní (odškrtnutie platí len pre toto stiahnutie)
    var wantDem = !!dlgForm.elements.dem.checked, demFailed = false;
    // letecká mapa: voľba sa pamätá; mimo Slovenska sa ani neskúša
    var wantOrto = !!dlgForm.elements.orto.checked, ortoMsg = '';
    setPref('ortoDl', wantOrto);
    var set = baseSet;
    var center = set ? { k: 'set', lat: 0, lon: 0 } : baseCenters && baseCenters[Number(dlgForm.elements.center.value)] || { k: 'me' };
    if (set && baseTodo(set.cells, { km: km, dem: wantDem, orto: wantOrto }).length > MAX_SET_CELLS) return t('baseSetTooMany', { n: baseTodo(set.cells, { km: km, dem: wantDem, orto: wantOrto }).length, max: MAX_SET_CELLS });
    if (center.k === 'coords') {
      var pc = baseCoordsPick();
      if (!pc) return t('baseCoordsBad');
      center = { k: 'coords', lat: pc.lat, lon: pc.lon };
    }
    if (typeof AbortController === 'undefined' || !window.fetch) return t('errGeneric');
    var ctl = baseCtl = new AbortController();
    $('dlg-save').disabled = true;
    baseW = { map: 1, dem: wantDem ? 0.3 : 0, orto: wantOrto ? 3 : 0 };
    baseStatus(center.k === 'me' ? t('baseLocating') : t('baseWaiting'), 'map', null);
    var fresh = center.k !== 'me' ? Promise.resolve({ lat: center.lat, lon: center.lon }) :
      here && Date.now() - here.at < 120000 && here.acc <= 100 ? Promise.resolve(here) : locateOnce(false);
    return fresh.then(function (pos) {
      if (ctl.signal.aborted) throw new Error('aborted');
      if (!pos) throw new Error('no-pos');
      // štvorce siete okolo stredu; tie, ktoré už sú stiahnuté v potrebnej podrobnosti, sa preskočia
      var need = { km: km, dem: wantDem, orto: wantOrto };
      var cells = baseCellsFor(pos, km);
      var todo = baseTodo(cells, need);
      var box = UT.cellsBox(cells);
      if (!todo.length) return { box: box, made: [], had: cells.length };
      var grp = UT.newId(), rects = UT.cellRects(todo), made = [], now = Date.now(), n13 = Math.pow(2, UT.CELL_Z);
      var ortoCells = wantOrto ? todo.filter(function (c) { return UT.ortoCovers(UT.cellBox(c.x, c.y)); }) : [];
      baseW.orto = ortoCells.length ? 3 : 0;
      if (wantOrto && !ortoCells.length) ortoMsg = t('ortoOutside');
      // mapa a terén po obdĺžnikoch chýbajúcich štvorcov, potom letecká mapa po štvorcoch
      var chain = Promise.resolve();
      rects.forEach(function (rc, ri) {
        chain = chain.then(function () {
          if (ctl.signal.aborted) throw new Error('aborted');
          var rcells = todo.filter(function (c) { return c.x >= rc.x0 && c.x <= rc.x1 && c.y >= rc.y0 && c.y <= rc.y1; });
          var rb = UT.cellsBox(rcells);
          baseStatus(t('baseWaiting'), 'map', ri / rects.length);
          return fetchOverpass(UT.overpassQuery(rb, km), ctl.signal).then(function (r) {
            baseStatus(t('baseProcessing'), 'map', (ri + 0.9) / rects.length);
            return new Promise(function (res) { setTimeout(res, 30); }).then(function () {
              var parsed = UT.parseOverpass(r.json), per = {};
              rcells.forEach(function (c) { per[c.x + ':' + c.y] = { id: UT.newId(), grp: grp, cell: { x: c.x, y: c.y }, km: km, created: now, pts: 0, bytes: 0, feats: [] }; });
              // každý prvok patrí štvorcu, v ktorom leží stred jeho ohraničenia (cesta môže siahať aj do susedného)
              parsed.feats.forEach(function (f) {
                var cx = Math.max(rc.x0, Math.min(rc.x1, Math.floor((f.b[0] + f.b[2]) / 2 * n13)));
                var cy = Math.max(rc.y0, Math.min(rc.y1, Math.floor((f.b[1] + f.b[3]) / 2 * n13)));
                var ar = per[cx + ':' + cy];
                if (!ar) return;
                ar.feats.push(f);
                f.p.forEach(function (q) { ar.pts += q.length / 2; });
              });
              var list = rcells.map(function (c) { var ar = per[c.x + ':' + c.y], cb = UT.cellBox(c.x, c.y); ar.s = cb.s; ar.w = cb.w; ar.n = cb.n; ar.e = cb.e; return ar; });
              var totalPts = list.reduce(function (sum, ar) { return sum + ar.pts; }, 0) || 1;
              list.forEach(function (ar) { ar.bytes = Math.round(r.bytes * ar.pts / totalPts); });
              // terén: keď sa nepodarí, mapa sa uloží bez neho
              var dem = !wantDem ? Promise.resolve() : fetchDem(rb, ctl.signal).then(function (x) {
                list.forEach(function (ar) {
                  var d = UT.demCrop(x.dem, ar);
                  if (d) { ar.dem = d; ar.bytes += Math.round(x.bytes / list.length); }
                });
              }, function (e) {
                if (ctl.signal.aborted) throw new Error('aborted');
                console.error(e);
                demFailed = true;
              });
              return dem.then(function () { made = made.concat(list); });
            });
          });
        });
      });
      // letecká mapa po štvorcoch; nedostupný server ukončí aj zvyšné štvorce
      var oz = UT.ORTO_Z[km] || 17, oDone = 0, oDown = false, oPartial = false, oFail = false;
      chain = chain.then(function () {
        var oc = Promise.resolve();
        ortoCells.forEach(function (c) {
          oc = oc.then(function () {
            var ar = made.filter(function (x) { return x.cell.x === c.x && x.cell.y === c.y; })[0];
            if (!ar || oDown) return;
            return fetchOrto(UT.ortoCellTiles(c.x, c.y, oz), ctl.signal, function (f) {
              baseStatus(t('ortoLoading', { n: oDone + 1, total: ortoCells.length }) , 'orto', (oDone + f) / ortoCells.length);
            }).then(function (x) {
              ar.orto = x.orto; ar.bytes += x.bytes;
              if (x.missing) oPartial = true;
            }, function (e) {
              if (ctl.signal.aborted) throw new Error('aborted');
              console.error(e);
              if (e && e.message === 'orto-down') oDown = true;
              else if (!(e && e.message === 'orto-none')) oFail = true;
            }).then(function () { oDone++; });
          });
        });
        return oc.then(function () {
          if (!ortoCells.length) return;
          var got = made.some(function (x) { return x.orto; });
          ortoMsg = !got ? (oDown || oFail ? t('ortoFailed') : t('ortoOutside')) : oPartial || oDown || oFail ? t('ortoPartial') : t('ortoSaved');
        });
      });
      return chain.then(function () {
        if (!made.some(function (x) { return x.feats.length; }) && !made.some(function (x) { return x.dem || x.orto; })) throw new Error('map-empty');
        // staršie štvorce tých istých miest (hrubšie alebo bez terénu či leteckej mapy) sa nahradia
        var old = areas.filter(function (a) { return (a.cell && made.some(function (x) { return x.cell.x === a.cell.x && x.cell.y === a.cell.y; })) || (set && set.replace && set.replace.indexOf(a.id) >= 0); });
        // terén a letecká mapa, ktoré sa teraz nesťahovali, sa prenesú zo staršieho štvorca
        made.forEach(function (ar) {
          var o = old.filter(function (a) { return a.cell.x === ar.cell.x && a.cell.y === ar.cell.y; })[0];
          if (!o) return;
          if (!ar.dem && o.dem) { ar.dem = o.dem; ar.bytes += Math.round(o.dem.w * o.dem.h * 4); }
          if (!ar.orto && o.orto) { ar.orto = o.orto; ar.bytes += o.orto.t.reduce(function (sum, b) { return sum + (b ? b.size : 0); }, 0) + (o.orto.ov ? o.orto.ov.size : 0); }
        });
        return Promise.all(made.map(function (ar) { return UTStore.putArea(ar); })).then(function () {
          return Promise.all(old.map(function (a) { delete demCache[a.id]; ortoForget(a.id); return UTStore.deleteArea(a.id); }));
        }).then(function () {
          made.forEach(prepArea);
          areas = areas.filter(function (a) { return old.indexOf(a) < 0; }).concat(made);
          areas.forEach(function (a) { a.label = null; });
          planGKey = '';
          return { box: box, made: made, had: cells.length - todo.length };
        });
      });
    }).then(function (res) {
      baseCtl = null;
      basePrev = null; baseSet = null;
      $('dlg-save').disabled = false;
      closeDialog();
      var size = res.made.reduce(function (sum, a) { return sum + a.bytes; }, 0);
      if (!res.made.length) toast(t('baseCellsNone'));
      else toast(t('baseCellsSaved', { n: res.made.length, size: fmtMB(size) }) + (res.had ? ' ' + t('baseCellsHad', { n: res.had }) : '') +
        (demFailed ? ' ' + t('demFailed') : res.made.some(function (a) { return a.dem; }) ? ' ' + t('demSaved') : '') + (ortoMsg ? ' ' + ortoMsg : ''));
      // po prvom stiahnutí leteckej mapy sa rovno zapne
      if (res.made.some(function (a) { return a.orto; }) && mapStyle() !== 'air' && !getPref('ortoSeen')) { setPref('ortoSeen', true); setPref('mapStyle', 'air'); baseColors = null; }
      var bx = res.box;
      if (view === 'map') { mapV = null; render(); fitTo({ minLat: bx.s, maxLat: bx.n, minLon: bx.w, maxLon: bx.e }); drawMap(); }
      else { setView('map'); fitTo({ minLat: bx.s, maxLat: bx.n, minLon: bx.w, maxLon: bx.e }); drawMap(); }
      return null;
    }, function (e) {
      baseCtl = null;
      var b = $('dlg-save'); if (b) b.disabled = false;
      if (ctl.signal.aborted || (e && e.message === 'aborted')) return null;
      console.error(e);
      var k = 'err_' + (e && e.message);
      baseStatus('');
      var pb = $('base-prog'); if (pb) pb.hidden = true;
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
          baseStatus(t('baseRetry'), 'map', null);
          return wait(i >= UT.OVERPASS.length ? 8000 * (i - UT.OVERPASS.length + 1) : 500).then(attempt);
        }
        throw new Error(e && e.message === 'map-too-big' ? 'map-too-big' : 'map-server');
      });
    }
    return attempt();
  }
  // Letecká mapa k výrezu: dlaždice ortofotomozaiky po 4 naraz, každá s jedným opakovaním.
  // Dlaždica, ktorá ani tak nepríde (okraj územia SR), ostane prázdna; keď nepríde žiadna, chyba orto-none.
  function fetchOrto(plan, signal, prog) {
    var n = plan.tiles.length, out = new Array(n), next = 0, done = 0, bytes = 0, missing = 0;
    // Server nedostupný (bez signálu, výpadok): po ORTO_DOWN zlyhaniach spojenia bez jedinej dlaždice sa skončí hneď,
    // aby sa nečakalo na stovky opakovaní. Chyba servera (mimo územia SR) sa tak nepočíta.
    var ok = 0, netFail = 0, down = false, ORTO_DOWN = 8;
    if (n > UT.ORTO_MAX_TILES) return Promise.reject(new Error('orto-big'));
    if (prog) prog(0);
    function one(i, tries) {
      if (down) return Promise.resolve(null);
      return ortoTile(plan.tiles[i].url, signal).catch(function (e) {
        if (signal.aborted) throw new Error('aborted');
        if (e && e.net && !ok && ++netFail >= ORTO_DOWN) down = true;
        if (down || tries >= 1) return null;
        return new Promise(function (res) { setTimeout(res, 600); }).then(function () { return one(i, tries + 1); });
      });
    }
    function worker() {
      if (next >= n || down) return Promise.resolve();
      var i = next++;
      return one(i, 0).then(function (blob) {
        out[i] = blob; done++;
        if (blob) { bytes += blob.size; ok++; } else missing++;
        if (prog && (done % 8 === 0 || done === n)) prog(done / n * 0.97);
        return worker();
      });
    }
    return Promise.all([worker(), worker(), worker(), worker()]).then(function () {
      if (down) throw new Error('orto-down');
      if (missing === n) throw new Error('orto-none');
      var orto = { z: plan.z, x0: plan.x0, y0: plan.y0, w: plan.w, h: plan.h, t: out.map(function (x) { return x || null; }) };
      return ortoOverview(orto).then(function (ov) {
        if (ov) { orto.ov = ov; bytes += ov.size; }
        return { orto: orto, bytes: bytes, missing: missing };
      });
    });
  }
  function ortoTile(url, signal) {
    return fetch(url, { signal: signal, credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'cors' }).catch(function (e) {
      // spojenie zlyhalo (nie odpoveď servera)
      var er = new Error('orto-net'); er.net = true; throw er;
    }).then(function (res) {
      if (!res.ok) throw new Error('orto-server');
      return res.blob();
    }).then(function (blob) {
      if (blob.size < 100 || blob.size > 1048576) throw new Error('orto-server');
      return blob.slice(0, 4).arrayBuffer().then(function (head) {
        var type = UT.imageKind(new Uint8Array(head));
        if (!type) throw new Error('orto-server');
        // typ podľa obsahu, nie podľa hlavičky servera
        return new Blob([blob], { type: type });
      });
    });
  }
  // Náhľad celého výrezu (pri oddialení sa kreslí on, nie stovky dlaždíc): najviac 2048 px, JPEG.
  function ortoOverview(o) {
    if (typeof createImageBitmap !== 'function') return Promise.resolve(null);
    var ts = Math.max(8, Math.min(64, Math.floor(2048 / Math.max(o.w, o.h))));
    var cv = document.createElement('canvas'); cv.width = o.w * ts; cv.height = o.h * ts;
    var cx = cv.getContext('2d'), i = 0;
    cx.fillStyle = '#26302a'; cx.fillRect(0, 0, cv.width, cv.height);
    function step() {
      // po kúskoch, aby sa stránka nezasekla
      var end = Math.min(o.t.length, i + 24), jobs = [];
      for (; i < end; i++) (function (k) {
        if (!o.t[k]) return;
        jobs.push(createImageBitmap(o.t[k]).then(function (bmp) {
          cx.drawImage(bmp, (k % o.w) * ts, Math.floor(k / o.w) * ts, ts, ts); if (bmp.close) bmp.close();
        }, function () { /* poškodená dlaždica: ostane prázdna */ }));
      })(i);
      return Promise.all(jobs).then(function () { return i < o.t.length ? step() : null; });
    }
    return step().then(function () {
      return new Promise(function (res) { cv.toBlob(function (b) { res(b && b.type === 'image/jpeg' ? b : null); }, 'image/jpeg', 0.82); });
    }).catch(function () { return null; });
  }
  // Výškové dáta k výrezu: dlaždice Terrarium (PNG), po 4 naraz, každá s jedným opakovaním.
  function fetchDem(b, signal) {
    var plan = UT.demTiles(b), n = plan.tiles.length, out = new Array(n), next = 0, done = 0, bytes = 0;
    if (n > UT.DEM_MAX_TILES) return Promise.reject(new Error('dem-big'));
    if (typeof createImageBitmap !== 'function') return Promise.reject(new Error('dem-decode'));
    baseStatus(t('demLoading', { n: 0, total: n }), 'dem', 0);
    function one(i, tries) {
      return demTile(plan.tiles[i].url, signal).catch(function (e) {
        if (signal.aborted || tries >= 1) throw e;
        return new Promise(function (res) { setTimeout(res, 800); }).then(function () { return one(i, tries + 1); });
      });
    }
    function worker() {
      if (next >= n) return Promise.resolve();
      var i = next++;
      return one(i, 0).then(function (r) {
        out[i] = r.px; bytes += r.bytes; done++;
        baseStatus(t('demLoading', { n: done, total: n }), 'dem', done / n);
        return worker();
      });
    }
    return Promise.all([worker(), worker(), worker(), worker()]).then(function () {
      return { dem: UT.demFromTiles(plan, out), bytes: bytes };
    });
  }
  function demTile(url, signal) {
    return fetch(url, { signal: signal, credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'cors' }).then(function (res) {
      if (!res.ok) throw new Error('dem-server');
      return res.blob();
    }).then(function (blob) {
      if (blob.size < 60 || blob.size > 2 * 1048576) throw new Error('dem-server');
      return blob.slice(0, 8).arrayBuffer().then(function (head) {
        var h = new Uint8Array(head);
        // len PNG (89 50 4E 47)
        if (h[0] !== 0x89 || h[1] !== 0x50 || h[2] !== 0x4E || h[3] !== 0x47) throw new Error('dem-server');
        return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      }).then(function (bmp) {
        if (bmp.width !== 256 || bmp.height !== 256) throw new Error('dem-server');
        var cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
        var cx = cv.getContext('2d', { willReadFrequently: true });
        cx.drawImage(bmp, 0, 0);
        if (bmp.close) bmp.close();
        return { px: cx.getImageData(0, 0, 256, 256).data, bytes: blob.size };
      });
    });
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
        if (bytes - last > 262144) { last = bytes; baseStatus(t('baseLoading', { size: fmtMB(bytes) }), 'map', 0.9 * (1 - Math.exp(-bytes / 11e6))); }
        if (signal.aborted) { reader.cancel(); throw new Error('aborted'); }
        return pump();
      });
    }
    return pump();
  }
  // ---------- Stiahnuté mapy: prehľad a mazanie ----------
  // Názov výrezu: najväčšie sídlo blízko stredu (z dát výrezu), inak súradnice stredu.
  // Stiahnuté mapy sa zobrazujú po skupinách: štvorce z jedného sťahovania (grp) sú jedna položka; starý výrez bez siete je sám.
  function areaGroups() {
    var map = {}, out = [];
    areas.forEach(function (a) {
      var k = a.grp || a.id;
      if (!map[k]) { map[k] = { key: k, list: [] }; out.push(map[k]); }
      map[k].list.push(a);
    });
    out.forEach(function (g) {
      g.created = Math.max.apply(null, g.list.map(function (a) { return a.created; }));
      g.bytes = g.list.reduce(function (s, a) { return s + a.bytes; }, 0);
      g.ids = g.list.map(function (a) { return a.id; });
    });
    return out.sort(function (a, b) { return b.created - a.created; });
  }
  function groupOf(key) { return areaGroups().filter(function (g) { return g.key === key; })[0] || null; }
  function groupBox(list) {
    return list.reduce(function (b, a) { return !b ? { s: a.s, w: a.w, n: a.n, e: a.e } : { s: Math.min(b.s, a.s), w: Math.min(b.w, a.w), n: Math.max(b.n, a.n), e: Math.max(b.e, a.e) }; }, null);
  }
  // Názov skupiny: najväčšie sídlo blízko stredu (z dát jej štvorcov), inak súradnice stredu.
  function groupName(g) {
    if (g.list[0].label != null && g.list.every(function (a) { return a.label === g.list[0].label; })) return g.list[0].label;
    var b = groupBox(g.list), p1 = UT.project(b.n, b.w), p2 = UT.project(b.s, b.e);
    var cx = (p1.x + p2.x) / 2, cy = (p1.y + p2.y) / 2, span = Math.max(p2.x - p1.x, 1e-9), best = null, bs = Infinity;
    g.list.forEach(function (a) {
      a.feats.forEach(function (f) {
        if (f.k !== 'pl' || !f.n) return;
        var q = f.p[0], d = Math.hypot(q[0] - cx, q[1] - cy) / span;
        if (d > 0.75) return;
        var sc = d * 4 + (f.r || 5);       // väčšie sídlo (menší rank) má prednosť, bližšie k stredu tiež
        if (sc < bs) { bs = sc; best = f.n; }
      });
    });
    var name = best || UT.fmtCoords((b.s + b.n) / 2, (b.w + b.e) / 2, 'dec');
    g.list.forEach(function (a) { a.label = name; });
    return name;
  }
  function areaName(a) { return groupName(groupOf(a.grp || a.id) || { list: [a] }); }
  // Mapa staršia ako rok (cesty a les sa menia): ponúkne sa obnovenie.
  var AREA_OLD_DAYS = 365;
  function areaOld(g) { return Date.now() - g.created > AREA_OLD_DAYS * 86400000; }
  function groupInfo(g) {
    var a = g.list[0], b = groupBox(g.list);
    var wk = UT.distance({ lat: (b.s + b.n) / 2, lon: b.w }, { lat: (b.s + b.n) / 2, lon: b.e }) / 1000, hk = UT.distance({ lat: b.s, lon: b.w }, { lat: b.n, lon: b.w }) / 1000;
    return new Date(g.created).toLocaleDateString(htmlLang(), { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' +
      (a.cell ? t('areaCellsSize', { size: fmtNum(wk, 1) + ' × ' + fmtNum(hk, 1) }) : t('baseSizeOpt', { km: a.km })) + ' · ' + fmtMB(g.bytes) +
      (g.list.some(function (x) { return x.dem; }) ? ' · ' + t('areaHasTerrain') : '') + (g.list.some(function (x) { return x.orto; }) ? ' · ' + t('areaHasOrto') : '') +
      (areaOld(g) ? ' · ' + t('areaOld') : '');
  }
  // Zoznam stiahnutých máp s výberom (pre okno Stiahnuté mapy aj Nastavenia); sel = vopred vybrané id štvorcov.
  function areasListHtml(sel) {
    if (!areas.length) return '<p class="muted small-note">' + esc(t('baseNone')) + '</p>';
    var groups = areaGroups(), total = areas.reduce(function (s, a) { return s + a.bytes; }, 0), any = false;
    return '<div class="area-list">' + groups.map(function (g) {
      var on = !!sel && g.ids.some(function (id) { return sel.indexOf(id) >= 0; });
      if (on) any = true;
      return '<div class="area-row"><label class="area-pick"><input type="checkbox" data-area-sel="' + esc(g.ids.join(',')) + '"' + (on ? ' checked' : '') + '>' +
        '<span class="a-txt"><b>' + esc(groupName(g)) + '</b><span class="muted">' + esc(groupInfo(g)) + '</span></span></label>' +
        (areaOld(g) ? '<button type="button" class="area-btn" data-area-renew="' + esc(g.key) + '" aria-label="' + esc(t('areaRenew')) + '" title="' + esc(t('areaRenew')) + '">' + icon('refresh') + '</button>' : '') +
        '<button type="button" class="area-btn" data-area-show="' + esc(g.key) + '" aria-label="' + esc(t('showOnMap')) + '" title="' + esc(t('showOnMap')) + '">' + icon('map') + '</button>' +
        '<button type="button" class="area-btn del" data-area-del="' + esc(g.ids.join(',')) + '" aria-label="' + esc(t('delete')) + '" title="' + esc(t('delete')) + '">' + icon('trash') + '</button></div>';
    }).join('') + '</div>' +
      '<p class="muted small-note">' + esc(t('baseTotal', { n: groups.length, size: fmtMB(total) })) + '</p>' +
      '<div class="area-acts"><button type="button" class="btn danger" data-act="areas-del-sel" id="areas-del-sel"' + (any ? '' : ' disabled') + '>' + icon('trash') + ' ' + esc(t('areasDelSel')) + '</button>' +
      '<button type="button" class="btn danger" data-act="areas-del-all">' + icon('trash') + ' ' + esc(t('areasDelAll')) + '</button></div>';
  }
  function openAreas(sel) {
    openDialog(t('areasTitle'), '<p class="muted small-note">' + esc(t('areasHint')) + '</p>' + areasListHtml(sel) +
      '<button type="button" class="btn" data-act="base-dl">' + icon('download') + ' ' + esc(t('baseDownload')) + '</button>', { kind: 'areas' });
  }
  function areasSelected() {
    var out = [];
    Array.prototype.forEach.call(dlgBody.querySelectorAll('[data-area-sel]:checked'), function (el) { out = out.concat(el.dataset.areaSel.split(',')); });
    return out;
  }
  function syncAreasSel() {
    var b = $('areas-del-sel');
    if (b) b.disabled = !areasSelected().length;
  }
  function deleteArea(ids) { deleteAreas(String(ids).split(',')); }
  // Zmaže vybrané štvorce či výrezy (po potvrdení). Nálezy, trasy ani zálohy sa nemenia; mapa sa dá stiahnuť znova.
  function deleteAreas(ids, msg) {
    var list = areas.filter(function (x) { return ids.indexOf(x.id) >= 0; });
    if (!list.length) return;
    var size = fmtMB(list.reduce(function (s, a) { return s + a.bytes; }, 0));
    var keys = {};
    list.forEach(function (a) { keys[a.grp || a.id] = 1; });
    var nG = Object.keys(keys).length;
    if (!msg) msg = nG === 1 ? t('areaConfirmDel', { name: areaName(list[0]), size: size }) : t('areasConfirmDel', { n: nG, size: size });
    var kind = dlg.dataset.kind;
    confirmBox(msg).then(function (ok) {
      if (!ok) return;
      return Promise.all(list.map(function (a) { return UTStore.deleteArea(a.id); })).then(function () {
        areas = areas.filter(function (x) { return list.indexOf(x) < 0; });
        list.forEach(function (a) { delete demCache[a.id]; ortoForget(a.id); });
        areas.forEach(function (a) { a.label = null; });
        if (areaHi && !areas.some(function (a) { return (a.grp || a.id) === areaHi; })) areaHi = null;
        toast(t('areasDeleted', { size: size }));
        if (kind === 'settings' && dlg.open) openSettings();
        else if (kind === 'areas' && dlg.open) openAreas();
        if (view === 'map') renderMap();
      });
    }).catch(showError);
  }
  // Na mape: obrys skupiny (každý štvorec zvlášť), kým sa neťukne do mapy.
  var areaHi = null;
  function showArea(key) {
    var g = groupOf(key);
    if (!g) return;
    closeDialog();
    areaHi = key; place = null; mapSel = null;
    if (mapNav) stopMapNav();
    if (view !== 'map') setView('map'); else renderMap();
    var b = groupBox(g.list);
    fitTo({ minLat: b.s, maxLat: b.n, minLon: b.w, maxLon: b.e });
    drawMap();
  }
  function strokeBoxes(ctx, boxes, color, dash) {
    ctx.save();
    ctx.setLineDash(dash || [10, 6]);
    boxes.forEach(function (b) {
      var p1 = toScreen(b.n, b.w), p2 = toScreen(b.s, b.e);
      ctx.lineWidth = 5; ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.8;
      ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
      ctx.globalAlpha = 1; ctx.lineWidth = 2.5; ctx.strokeStyle = color;
      ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
    });
    ctx.restore();
  }
  function boxLabel(ctx, b, txt, color) {
    var p1 = toScreen(b.n, b.w);
    ctx.save();
    ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.lineWidth = 4; ctx.strokeStyle = '#ffffff'; ctx.strokeText(txt, p1.x + 4, p1.y - 4);
    ctx.fillStyle = color; ctx.fillText(txt, p1.x + 4, p1.y - 4);
    ctx.restore();
  }
  function drawAreaHi(ctx) {
    var g = areaHi && groupOf(areaHi);
    if (!g) return;
    strokeBoxes(ctx, g.list, '#1f5fbf');
    boxLabel(ctx, groupBox(g.list), groupName(g), '#1f5fbf');
  }
  function areasSettingsHtml() {
    return '<h3 class="sec">' + esc(t('baseSection')) + '</h3>' +
      '<label>' + esc(t('baseSize')) + '<select id="s-areakm">' + UT.AREA_SIZES.map(function (k) {
        return '<option value="' + k + '"' + (k === areaKm() ? ' selected' : '') + '>' + esc(t('baseSizeOpt', { km: k })) + '</option>';
      }).join('') + '</select></label>' +
      areasListHtml() +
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
    var pal = mapPal(), st = mapStyle(), bg = pal.bg, fg = pal.fg, key = bg + fg + st;
    if (baseColors && baseColorsKey === key) return baseColors;
    var dark = pal.dark;
    baseColorsKey = key;
    baseColors = {
      fa: mix(bg, '#d6c06a', dark ? 0.12 : 0.18), ur: mix(bg, '#9a9a9a', dark ? 0.13 : 0.16), gr: mix(bg, '#7bbf4a', dark ? 0.18 : 0.22),
      sc: mix(bg, '#9aa83a', 0.24), we: mix(bg, '#3fb0a0', 0.22), ro: mix(bg, '#a08a7a', 0.26), fo: mix(bg, '#2f8a3a', dark ? 0.34 : 0.3),
      wa: mix(bg, '#3b8fd9', dark ? 0.45 : 0.4), bu: mix(bg, fg, dark ? 0.2 : 0.2), buLine: mix(bg, fg, 0.34),
      ws: mix(bg, '#3b8fd9', 0.7), wr: mix(bg, '#3b8fd9', 0.8), tk: mix(bg, '#b5895a', 0.85), pa: mix(bg, fg, 0.6),
      r4: mix(bg, fg, 0.38), r3: mix(bg, fg, 0.58), r2: mix(bg, '#f2c14e', 0.85), r1: mix(bg, '#ec8f3b', 0.9), rl: mix(bg, fg, 0.55),
      text: fg, halo: bg, peak: mix(bg, fg, 0.75),
      // turistické značky (farby ako v teréne, aby sa dali spoznať)
      hr: '#d7263d', hb: '#1e63d6', hg: '#1f9d3a', hy: dark ? '#f2c200' : '#c99a00', ho: '#9b4fd1',
      // vrstevnice (hnedé ako na turistických mapách)
      ct: mix(bg, '#a8682e', dark ? 0.42 : 0.45), ctI: mix(bg, '#a8682e', dark ? 0.7 : 0.75)
    };
    var C = baseColors;
    if (st === 'hike') {
      // turistická: les a chodníky výraznejšie, domy potlačené
      C.fo = mix(bg, '#2f8a3a', dark ? 0.42 : 0.4); C.bu = mix(bg, fg, 0.12); C.buLine = mix(bg, fg, 0.2);
      C.pa = mix(bg, '#b8402a', 0.9); C.tk = mix(bg, '#8f5a26', 0.95); C.r4 = mix(bg, fg, 0.3);
      C.ct = mix(bg, '#a8682e', dark ? 0.55 : 0.6); C.ctI = mix(bg, '#a8682e', 0.85);
    } else if (st === 'simple') {
      C.ur = mix(bg, '#9a9a9a', 0.1); C.wa = mix(bg, '#3b8fd9', 0.3);
    } else if (st === 'night') {
      C.r2 = mix(bg, '#c9a04a', 0.6); C.r1 = mix(bg, '#c97a3b', 0.65); C.pa = mix(bg, fg, 0.45);
    } else if (st === 'air') {
      // nad leteckou snímkou: svetlé čiary, aby boli vidno na lese aj na poliach
      C.pa = 'rgba(255,255,255,0.9)'; C.tk = 'rgba(255,208,138,0.9)'; C.r4 = 'rgba(255,255,255,0.5)'; C.r3 = 'rgba(255,255,255,0.6)';
      C.r2 = 'rgba(246,196,69,0.75)'; C.r1 = 'rgba(240,145,62,0.8)'; C.rl = 'rgba(224,224,224,0.8)';
      C.ws = '#7cc8ff'; C.wr = '#7cc8ff'; C.halo = '#1b231d'; C.text = '#ffffff'; C.peak = '#ffffff';
      C.ct = 'rgba(255,214,160,0.55)'; C.ctI = 'rgba(255,214,160,0.9)';
    }
    return baseColors;
  }
  // Najnižší zoom (z = log2(world / 256)), od ktorého sa druh kreslí.
  var BASE_MINZ = { bu: 14.5, pa: 13, tk: 12.5, r4: 13.5, ws: 12.5, gr: 11.5, sc: 11.5, we: 11.5, ro: 11.5, fa: 11, ur: 11, hr: 11, hb: 11, hg: 11, hy: 11, ho: 11.5 };
  // Šírka čiar v metroch a najmenšia šírka v px.
  var BASE_W = { r1: [14, 2.5], r2: [10, 2], r3: [7, 1.4], r4: [4, 1], tk: [3, 1.3], pa: [1.8, 1.1], wr: [12, 1.8], ws: [2.5, 1], rl: [3, 1.3], hr: [3, 2.6], hb: [3, 2.6], hg: [3, 2.6], hy: [3, 2.6], ho: [3, 2.2] };
  // Turistická: chodníky a značky skôr a hrubšie. Jednoduchá: bez plôch (okrem vody), domov a značiek.
  var BASE_MINZ_HIKE = Object.assign({}, BASE_MINZ, { pa: 12, tk: 11.5, bu: 15, hr: 9.5, hb: 9.5, hg: 9.5, hy: 9.5, ho: 10 });
  var BASE_W_HIKE = Object.assign({}, BASE_W, { pa: [2.4, 1.7], tk: [3.5, 1.9], hr: [4, 3.2], hb: [4, 3.2], hg: [4, 3.2], hy: [4, 3.2], ho: [4, 2.8] });
  var BASE_SKIP_SIMPLE = { fa: 1, gr: 1, sc: 1, we: 1, ro: 1, fo: 1, bu: 1, hr: 1, hb: 1, hg: 1, hy: 1, ho: 1 };
  function drawBase(ctx, W, H, mpp, after) {
    if (!areas.length) return false;
    var st = mapStyle(), MINZ = st === 'hike' ? BASE_MINZ_HIKE : BASE_MINZ, BW = st === 'hike' ? BASE_W_HIKE : BASE_W, SKIP = st === 'simple' ? BASE_SKIP_SIMPLE : st === 'air' ? UT.BASE_AREA : {};
    var world = mapV.world, z = Math.log(world / 256) / Math.LN2;
    var vx0 = mapV.cx - W / 2 / world, vx1 = mapV.cx + W / 2 / world, vy0 = mapV.cy - H / 2 / world, vy1 = mapV.cy + H / 2 / world;
    var ox = W / 2 - mapV.cx * world, oy = H / 2 - mapV.cy * world;
    var C = getBaseColors(), drawn = false, labels = [];
    var minStep = 1.2 / world;           // body bližšie ako ~1 px sa vynechajú
    areas.forEach(function (a) {
      var ab = a.db || a.pb;
      if (ab[2] < vx0 || ab[0] > vx1 || ab[3] < vy0 || ab[1] > vy1) return;
      drawn = true;
      var cur = null, isArea = false;
      function flush() {
        if (!cur) return;
        if (isArea) {
          ctx.fillStyle = C[cur]; ctx.fill();
          if (cur === 'bu' && z >= 16) { ctx.strokeStyle = C.buLine; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.stroke(); }
        } else {
          // nad leteckou snímkou užšie, aby cesty nezakryli to, čo je na snímke
          var w = BW[cur] || [2, 1], px = Math.max(w[1], Math.min(w[0] / mpp, st === 'air' ? 6 : 18));
          ctx.strokeStyle = C[cur]; ctx.lineWidth = px; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          var hike = UT.HIKE_KINDS[cur];
          ctx.setLineDash(cur === 'pa' ? [Math.max(3, px * 2.5), Math.max(2.5, px * 1.8)] : cur === 'tk' ? [Math.max(6, px * 4), Math.max(3, px * 1.6)] : cur === 'rl' ? [Math.max(8, px * 5), Math.max(4, px * 2)] : hike ? [px * 3.2, px * 1.6] : []);
          if (hike) ctx.globalAlpha = 0.9;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.setLineDash([]);
        cur = null;
      }
      var feats = a.feats;
      for (var i = 0; i < feats.length; i++) {
        var f = feats[i], k = f.k;
        if (k === 'pl' || k === 'pk' || k === 'po') { labels.push(f); continue; }
        if (SKIP[k] || (MINZ[k] && z < MINZ[k])) continue;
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
    if (after) after();
    if (labels.length) drawBaseLabels(ctx, labels, z, world, ox, oy, W, H, C);
    return drawn;
  }
  // ---------- Typ mapy a terén ----------
  // Štýl kreslenia vlastnej mapy (pref mapStyle); nič nové sa nesťahuje.
  var MAP_STYLES = ['std', 'hike', 'simple', 'night', 'air'];
  function mapStyle() {
    var v = getPref('mapStyle');
    if (v === 'air' && !hasOrto()) return 'std';
    return MAP_STYLES.indexOf(v) >= 0 ? v : 'std';
  }
  // Letecká mapa je v ponuke, len keď sa k niektorému výrezu stiahla.
  var ORTO_ATTR = 'Ortofoto © GKÚ, NLC (CC BY 4.0)';
  function hasOrto() { return areas.some(function (a) { return !!a.orto; }); }
  // Farby plátna mapy: podľa motívu appky, nočná mapa je tmavá vždy.
  function mapPal() {
    if (mapStyle() === 'air') return { bg: '#26302a', fg: '#ffffff', line: 'rgba(255,255,255,0.16)', muted: '#e8eee8', card: '#1a2229', dark: true };
    if (mapStyle() === 'night') return { bg: '#10161b', fg: '#c3ccd4', line: 'rgba(150,170,190,0.13)', muted: '#7f8c98', card: '#1a2229', dark: true };
    return { bg: cssVar('--bg'), fg: cssVar('--fg'), line: cssVar('--line'), muted: cssVar('--muted'), card: cssVar('--card'), dark: document.documentElement.dataset.theme !== 'light' };
  }
  // Terén je v ponuke, len keď sa k niektorému výrezu podarilo stiahnuť výškové dáta.
  var DEM_ATTR = 'Terrain Tiles (Mapzen, AWS Open Data) · EU-DEM © Copernicus · SRTM/GMTED USGS';
  function hasDem() { return areas.some(function (a) { return !!a.dem; }); }
  function terrOn(k) { return hasDem() && getPref(k) !== false; }
  var demCache = {};             // id výrezu → { dem, shade: canvas, shadeKey, blocks: { 'krok:bx:by': vrstevnice } }
  function demView(a) {
    var c = demCache[a.id];
    if (!c || c.dem !== a.dem) c = demCache[a.id] = { dem: a.dem, shade: null, shadeKey: '', blocks: {} };
    return c;
  }
  // Tieňovanie ako priehľadný obrázok: tiene tmavé, svahy k svetlu svetlé, rovina priehľadná.
  function shadeCanvas(a, dark) {
    var c = demView(a), key = dark ? 'd' : 'l';
    if (c.shade && c.shadeKey === key) return c.shade;
    var d = a.dem, hs = UT.hillshade(d), cv = document.createElement('canvas');
    cv.width = d.w; cv.height = d.h;
    var cx = cv.getContext('2d'), img = cx.createImageData(d.w, d.h), px = img.data, FLAT = 180;
    for (var i = 0; i < hs.length; i++) {
      var v = hs[i] - FLAT, o = i * 4;
      if (v < 0) { px[o] = px[o + 1] = px[o + 2] = dark ? 0 : 25; px[o + 3] = Math.min(255, -v * (dark ? 2.4 : 1.5)); }
      else { px[o] = px[o + 1] = px[o + 2] = 255; px[o + 3] = Math.min(255, v * (dark ? 0.7 : 1.6)); }
    }
    cx.putImageData(img, 0, 0);
    c.shade = cv; c.shadeKey = key;
    return cv;
  }
  // ---------- Kreslenie leteckej mapy ----------
  // Dekódované dlaždice sa držia v pamäti len obmedzene (najdlhšie nepoužité sa uvoľnia);
  // pri oddialení sa kreslí náhľad celého výrezu.
  // Dlaždice použité v práve kreslenom obraze sa neuvoľnia (inak by sa pri viacerých štvorcoch
  // navzájom vytláčali a mapa by stále preblikávala).
  var ortoBmp = new Map(), ortoPend = {}, ORTO_KEEP = 140, ortoRedraw = 0, ortoFrame = 0, ortoUse = {};
  // Náhľady štvorcov sú malé (najviac 2048 px) a držia sa zvlášť, aby ich dlaždice nevytlačili.
  var ortoOv = new Map();
  function ortoGet(key, blob) {
    if (/:ov$/.test(key)) return ortoOvGet(key, blob);
    ortoUse[key] = ortoFrame;
    var v = ortoBmp.get(key);
    if (v) { ortoBmp.delete(key); ortoBmp.set(key, v); return v; }
    if (ortoPend[key] || !blob || typeof createImageBitmap !== 'function') return null;
    ortoPend[key] = 1;
    createImageBitmap(blob).then(function (bmp) {
      ortoBmp.set(key, bmp);
      while (ortoBmp.size > ORTO_KEEP) {
        var old = ortoBmp.keys().next().value, ob = ortoBmp.get(old);
        if (ortoUse[old] === ortoFrame) break;      // najstaršia je ešte na obrazovke: ostatné tiež
        ortoBmp.delete(old); delete ortoUse[old]; if (ob && ob.close) ob.close();
      }
    }, function () { /* poškodená dlaždica sa nekreslí */ }).then(function () {
      delete ortoPend[key];
      if (!ortoRedraw) ortoRedraw = requestAnimationFrame(function () { ortoRedraw = 0; drawMap(); });
    });
    return null;
  }
  function ortoOvGet(key, blob) {
    var v = ortoOv.get(key);
    if (v || ortoPend[key] || !blob || typeof createImageBitmap !== 'function') return v || null;
    ortoPend[key] = 1;
    createImageBitmap(blob).then(function (bmp) { ortoOv.set(key, bmp); }, function () { /* poškodený náhľad */ }).then(function () {
      delete ortoPend[key];
      if (!ortoRedraw) ortoRedraw = requestAnimationFrame(function () { ortoRedraw = 0; drawMap(); });
    });
    return null;
  }
  function ortoForget(id) {
    var ovb = ortoOv.get(id + ':ov');
    if (ovb) { ortoOv.delete(id + ':ov'); if (ovb.close) ovb.close(); }
    Array.from(ortoBmp.keys()).forEach(function (k) {
      if (k.indexOf(id + ':') === 0) { var b = ortoBmp.get(k); ortoBmp.delete(k); delete ortoUse[k]; if (b && b.close) b.close(); }
    });
  }
  function drawOrto(ctx, W, H) {
    var world = mapV.world, ox = W / 2 - mapV.cx * world, oy = H / 2 - mapV.cy * world;
    var vx0 = mapV.cx - W / 2 / world, vx1 = mapV.cx + W / 2 / world, vy0 = mapV.cy - H / 2 / world, vy1 = mapV.cy + H / 2 / world;
    ortoFrame++;
    // najprv sa zistí, koľko dlaždíc je na obrazovke spolu zo všetkých štvorcov
    var jobs = [], need = 0;
    areas.forEach(function (a) {
      var o = a.orto;
      if (!o || a.pb[2] < vx0 || a.pb[0] > vx1 || a.pb[3] < vy0 || a.pb[1] > vy1) return;
      var n = Math.pow(2, o.z), ts = world / n;        // veľkosť dlaždice na obrazovke v px
      var sx = o.x0 / n * world + ox, sy = o.y0 / n * world + oy;
      var tx0 = Math.max(0, Math.floor(-sx / ts)), tx1 = Math.min(o.w - 1, Math.floor((W - sx) / ts));
      var ty0 = Math.max(0, Math.floor(-sy / ts)), ty1 = Math.min(o.h - 1, Math.floor((H - sy) / ts));
      var j = { a: a, o: o, ts: ts, sx: sx, sy: sy, tx0: tx0, tx1: tx1, ty0: ty0, ty1: ty1 };
      if (!(o.ov && ts < 72)) need += Math.max(0, tx1 - tx0 + 1) * Math.max(0, ty1 - ty0 + 1);
      jobs.push(j);
    });
    var tilesOk = need <= ORTO_KEEP - jobs.length;   // inak by sa dlaždice nezmestili do pamäte: kreslia sa náhľady
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    jobs.forEach(function (j) {
      var a = j.a, o = j.o, ts = j.ts, sx = j.sx, sy = j.sy;
      var useOv = o.ov && (ts < 72 || !tilesOk);
      if (useOv) {
        var ov = ortoGet(a.id + ':ov', o.ov);
        if (ov) { ctx.drawImage(ov, sx, sy, o.w * ts, o.h * ts); return; }
        // náhľad sa ešte dekóduje: aspoň dlaždice, ktoré už sú v pamäti (bez nových dekódovaní)
        for (var k = 0; k < o.t.length; k++) {
          var tb = ortoBmp.get(a.id + ':' + k);
          if (tb) ctx.drawImage(tb, sx + (k % o.w) * ts, sy + Math.floor(k / o.w) * ts, ts + 0.5, ts + 0.5);
        }
        return;
      }
      if (!tilesOk) return;
      // náhľad pod dlaždicami, kým sa nenačítajú (iba ak už je v pamäti)
      var under = o.ov && ortoOvGet(a.id + ':ov', o.ov);
      for (var ty = j.ty0; ty <= j.ty1; ty++) {
        for (var tx = j.tx0; tx <= j.tx1; tx++) {
          var i = ty * o.w + tx, bmp = ortoGet(a.id + ':' + i, o.t[i]);
          // +0.5 px proti tenkým švom medzi dlaždicami
          if (bmp) ctx.drawImage(bmp, sx + tx * ts, sy + ty * ts, ts + 0.5, ts + 0.5);
          else if (under) ctx.drawImage(under, tx / o.w * under.width, ty / o.h * under.height, under.width / o.w, under.height / o.h, sx + tx * ts, sy + ty * ts, ts + 0.5, ts + 0.5);
        }
      }
    });
    ctx.restore();
  }
  var CT_BLOCK = 32;
  function drawTerrain(ctx, W, H) {
    var shade = terrOn('terrShade') && mapStyle() !== 'air', lines = terrOn('terrLines');
    if (!shade && !lines) return;
    var world = mapV.world, z = Math.log(world / 256) / Math.LN2;
    var ox = W / 2 - mapV.cx * world, oy = H / 2 - mapV.cy * world;
    var vx0 = mapV.cx - W / 2 / world, vx1 = mapV.cx + W / 2 / world, vy0 = mapV.cy - H / 2 / world, vy1 = mapV.cy + H / 2 / world;
    var pal = mapPal(), C = getBaseColors(), st = mapStyle();
    // rozostup vrstevníc podľa priblíženia (hlavná je každá piata)
    var step = z < 12.5 ? 100 : z < 13.5 ? 50 : z < 14.5 ? 20 : 10;
    areas.forEach(function (a) {
      var d = a.dem;
      if (!d || a.pb[2] < vx0 || a.pb[0] > vx1 || a.pb[3] < vy0 || a.pb[1] > vy1) return;
      var k = world / (256 * Math.pow(2, d.z)), sx = d.x0 * k + ox, sy = d.y0 * k + oy;
      if (shade) {
        ctx.save();
        ctx.globalAlpha = st === 'simple' ? 0.35 : st === 'hike' ? 0.7 : 0.55;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(shadeCanvas(a, pal.dark), sx, sy, d.w * k, d.h * k);
        ctx.restore();
      }
      if (!lines || z < 11) return;
      var c = demView(a), B = CT_BLOCK, nbx = Math.ceil((d.w - 1) / B), nby = Math.ceil((d.h - 1) / B);
      var bx0 = Math.max(0, Math.floor(-sx / k / B)), bx1 = Math.min(nbx - 1, Math.floor((W - sx) / k / B));
      var by0 = Math.max(0, Math.floor(-sy / k / B)), by1 = Math.min(nby - 1, Math.floor((H - sy) / k / B));
      var minor = new Path2D(), major = new Path2D();
      for (var by = by0; by <= by1; by++) {
        for (var bx = bx0; bx <= bx1; bx++) {
          var key = step + ':' + bx + ':' + by, r = c.blocks[key] || (c.blocks[key] = UT.contourBlock(d, bx * B, by * B, B, step));
          addSegs(minor, r.seg); addSegs(major, r.idx);
        }
      }
      function addSegs(path, s) {
        for (var i = 0; i < s.length; i += 4) { path.moveTo(sx + s[i] * k, sy + s[i + 1] * k); path.lineTo(sx + s[i + 2] * k, sy + s[i + 3] * k); }
      }
      ctx.save();
      ctx.lineCap = 'round'; ctx.setLineDash([]);
      ctx.strokeStyle = C.ct; ctx.lineWidth = z >= 15 ? 1 : 0.8; ctx.stroke(minor);
      ctx.strokeStyle = C.ctI; ctx.lineWidth = z >= 15 ? 1.8 : 1.4; ctx.stroke(major);
      ctx.restore();
    });
  }
  // Výber typu mapy (ako vrstvy v mapových appkách); zmena sa prejaví hneď.
  function openMapStyle() {
    var st = mapStyle();
    var html = '<fieldset><legend>' + esc(t('mapStyleTitle')) + '</legend><div class="style-pick">' + MAP_STYLES.filter(function (s) { return s !== 'air' || hasOrto(); }).map(function (s) {
      return '<label class="style-opt"><input type="radio" name="mstyle" value="' + s + '"' + (s === st ? ' checked' : '') + '>' +
        '<span class="sw sw-' + s + '" aria-hidden="true"></span><span class="st-txt"><b>' + esc(t('mapStyle_' + s)) + '</b><span class="muted">' + esc(t('mapStyleHint_' + s)) + '</span></span></label>';
    }).join('') + '</div></fieldset>' +
      (hasDem() ? '<fieldset><legend>' + esc(t('terrTitle')) + '</legend>' +
        '<label class="check-row"><input type="checkbox" id="m-tshade"' + (terrOn('terrShade') ? ' checked' : '') + '> ' + esc(t('terrShade')) + '</label>' +
        '<label class="check-row"><input type="checkbox" id="m-tlines"' + (terrOn('terrLines') ? ' checked' : '') + '> ' + esc(t('terrLines')) + '</label>' +
        '<p class="muted small-note">' + esc(t('terrHint')) + '</p></fieldset>' : '');
    if (areas.length) html += '<button type="button" class="btn" data-act="areas-open">' + icon('download') + ' ' + esc(t('areasTitle')) + ' (' + areaGroups().length + ')</button>';
    openDialog(t('mapLayers'), html, { kind: 'mapstyle' });
  }
  function mapStyleChanged() {
    baseColors = null;
    if (view === 'map') { drawMap(); var n = $('map-note'); if (n) renderMapNote(); }
  }

  var POI_COLORS = { 1: '#9c5b2e', 2: '#7d6b4f', 3: '#1f78d1', 4: '#d9730d' };
  var PLACE_MINZ = { 1: 7, 2: 9.5, 3: 11.5, 4: 13, 5: 14.5 };
  function drawBaseLabels(ctx, labels, z, world, ox, oy, W, H, C) {
    // najdôležitejšie sídla prvé; prekrývajúce sa názvy sa vynechajú
    labels.sort(function (a, b) { return (a.k === 'pl' ? a.r : 6) - (b.k === 'pl' ? b.r : 6); });
    var boxes = [];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    labels.forEach(function (f) {
      var minz = f.k === 'pl' ? PLACE_MINZ[f.r] || 15 : f.k === 'po' ? 14 : 13;
      if (z < minz) return;
      var x = f.p[0][0] * world + ox, y = f.p[0][1] * world + oy;
      if (x < -50 || y < -20 || x > W + 50 || y > H + 20) return;
      if (f.k === 'po') {
        // chata, prístrešok, prameň, vyhliadka: farebný bod, názov pod ním (ak sa zmestí)
        ctx.fillStyle = POI_COLORS[f.r] || POI_COLORS[1]; ctx.strokeStyle = C.halo; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
        if (!f.n || z < 15) return;
      }
      var txt = f.n;
      if (f.k === 'pk') txt = (f.n || '') + (f.r ? (f.n ? ' ' : '') + fmtNum(f.r, 0) + ' m' : '');
      if (!txt) return;
      var size = f.k === 'pl' ? [0, 16, 15, 13, 12, 11][f.r] || 11 : 11;
      ctx.font = (f.k === 'pl' && f.r <= 3 ? '700 ' : f.k === 'pl' ? '600 ' : 'italic ') + size + 'px system-ui, sans-serif';
      var w = ctx.measureText(txt).width, ty = f.k === 'pk' || f.k === 'po' ? y + 11 : y;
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
    main.innerHTML = '<div class="card"><div class="row"><p class="muted">' + esc(t('catsTitle')) + '</p>' +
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
  // Text zálohy (nálezy, fotky, trasy); s nastaveným heslom zálohy zašifrovaný.
  function buildBackup() {
    var photos = {};
    var ids = UT.photoIds(state);
    return Promise.all(ids.map(function (id) {
      return UTStore.getPhoto(id).then(function (r) {
        if (r && r.blob) return blobToB64(r.blob).then(function (b) { photos[id] = b; });
      }).catch(function () { /* chýbajúca fotka sa vynechá */ });
    })).then(function () { return UTStore.listTracks(); }).then(function (list) {
      var text = UT.exportJSON(state, photos, list), kd = backupKd();
      return kd ? UT.encryptBackup(text, kd) : text;
    });
  }
  function exportBackup() {
    toast(t('exportWorking'));
    return buildBackup().then(function (text) {
      return saveFile('spitalik-tracker-' + today() + '.json', 'application/json', text);
    }).then(function () {
      state.settings.lastExport = today(); save();
      if (dlg.dataset.kind === 'settings') openSettings();
    }).catch(showError);
  }
  // ---------- Heslo zálohy ----------
  // Heslo sa neukladá: v predvoľbách je len soľ a odvodený kľúč (PBKDF2), aby sa dali šifrovať aj automatické zálohy.
  // Chráni súbor zálohy mimo appky; údaje v appke nešifruje.
  var B64K_RE = /^[A-Za-z0-9+/]+={0,2}$/;
  function backupKd() {
    var k = getPref('bkey');
    return k && typeof k === 'object' && typeof k.salt === 'string' && k.salt.length === 24 && B64K_RE.test(k.salt) &&
      typeof k.key === 'string' && k.key.length === 44 && B64K_RE.test(k.key) ? { salt: k.salt, key: k.key } : null;
  }
  function openBackupPass() {
    if (!cryptoOk()) { toast(t('errGeneric')); return; }
    openDialog(t('bpassTitle'), '<p class="muted">' + esc(t('bpassInfo')) + '</p>' +
      '<label>' + esc(t('bpassNew')) + '<input type="password" name="bp1" autocomplete="new-password" maxlength="100"></label>' +
      '<label>' + esc(t('bpassAgain')) + '<input type="password" name="bp2" autocomplete="new-password" maxlength="100"></label>' +
      (backupKd() ? '<button type="button" class="btn danger" data-act="bpass-off">' + esc(t('bpassOff')) + '</button>' : ''),
    { kind: 'bpass', onSubmit: function () {
      var a = dlgForm.elements.bp1.value, b = dlgForm.elements.bp2.value;
      if (a.length < 6) return t('bpassShort');
      if (a !== b) return t('bpassMismatch');
      return UT.backupKey(a).then(function (kd) { setPref('bkey', kd); toast(t('bpassOn')); openSettings(); return null; });
    } });
  }
  function backupPassOff() {
    confirmBox(t('bpassOffConfirm'), t('bpassOff')).then(function (ok) {
      if (!ok) return;
      setPref('bkey', null); toast(t('bpassOffDone')); openSettings();
    });
  }
  // Zašifrovaná záloha: najprv zapamätaný kľúč (záloha z tohto zariadenia), inak sa appka opýta na heslo.
  function openEncrypted(text, name) {
    UT.decryptBackup(text, null, backupKd()).then(function (plain) { handleImport(plain, name, true); }, function (e) {
      if (!e || e.message !== 'bad-pass') { showError(e); return; }
      openDialog(t('bpassAskTitle'), '<p class="muted">' + esc(t('bpassAsk')) + '</p>' +
        '<label>' + esc(t('bpassLabel')) + '<input type="password" name="bp" autocomplete="off" maxlength="100"></label>',
      { kind: 'bpass', guard: false, saveText: t('bpassOpen'), onSubmit: function () {
        var p = dlgForm.elements.bp.value;
        if (!p) return t('bpassWrong');
        return UT.decryptBackup(text, p).then(function (plain) { handleImport(plain, name, true); return null; },
          function (e2) { return e2 && e2.message === 'bad-pass' ? t('bpassWrong') : t('errGeneric'); });
      } });
    });
  }
  // ---------- Automatická záloha (len natívna appka) ----------
  // Raz za zvolený počet dní sa záloha potichu uloží do Documents/SpitalikTracker; ostávajú posledné 3 automatické.
  var AUTO_DAYS = [0, 1, 7, 30], AUTO_KEEP = 3, AUTO_RE = /^spitalik-tracker-auto-\d{4}-\d{2}-\d{2}\.json$/;
  var autoBusy = false;
  function autoDays() { var d = getPref('autoBackup'); return AUTO_DAYS.indexOf(d) >= 0 ? d : 7; }
  function autoBackup() {
    var FS = fsPlugin(), days = autoDays();
    if (!FS || !days || autoBusy || locked || (!state.finds.length && !tracks.length)) return;
    var last = UT.parseISO(getPref('autoLast') || '');
    if (last && (UT.parseISO(today()) - last) / 86400000 < days) return;
    // Minulý pokus sa nedokončil (napr. málo pamäte pri veľa fotkách): vypne sa, aby appka nepadala pri každom štarte.
    if (getPref('autoTry')) { setPref('autoTry', null); setPref('autoBackup', 0); toast(t('autoFailedOff')); return; }
    autoBusy = true;
    Promise.resolve().then(function () { return FS.checkPermissions ? FS.checkPermissions() : null; }).then(function (p) {
      if (p && p.publicStorage && p.publicStorage !== 'granted') return null;      // bez povolenia potichu nič (pýta sa len ručná záloha)
      setPref('autoTry', today());
      return buildBackup().then(function (text) {
        return FS.writeFile({ path: BACKUP_DIR + '/spitalik-tracker-auto-' + today() + '.json', directory: 'DOCUMENTS', recursive: true, data: text, encoding: 'utf8' });
      }).then(function () {
        setPref('autoLast', today()); setPref('autoTry', null);
        state.settings.lastExport = today(); save();
        return FS.readdir({ path: BACKUP_DIR, directory: 'DOCUMENTS' });
      }).then(function (r) {
        var old = (r.files || []).map(function (x) { return typeof x === 'string' ? x : x && x.name; })
          .filter(function (n) { return typeof n === 'string' && AUTO_RE.test(n); }).sort().reverse().slice(AUTO_KEEP);
        return Promise.all(old.map(function (n) { return FS.deleteFile({ path: BACKUP_DIR + '/' + n, directory: 'DOCUMENTS' }).catch(function () {}); }));
      });
    }).catch(function (e) { console.error(e); setPref('autoTry', null); }).then(function () { autoBusy = false; });
  }
  function exportGpx() {
    var list = visibleOrAll().filter(hasPos), trs = anyFilter() ? [] : tracks;
    if (!list.length && !trs.length) { toast(t('gpxNone')); return; }
    saveFile('spitalik-tracker-' + today() + '.gpx', 'application/gpx+xml', UT.toGPX(list, catName, t('appName'), trs)).catch(showError);
  }
  function exportCsv() {
    var rows = visibleOrAll().map(function (f) {
      return [catName(f.cat), f.title, f.date, f.time, f.lat, f.lon, f.acc, f.alt, f.qty, f.rating || '', f.fav ? '1' : '', (f.tags || []).join(', '), f.note, f.photos.length, f.visits.length, f.visits.length ? f.visits[0].date : ''];
    });
    var head = ['csvCat', 'fTitle', 'fDate', 'fTime', 'csvLat', 'csvLon', 'fAccuracy', 'fAltitude', 'fQty', 'fRating', 'fFav', 'fTags', 'fNote', 'fPhotos', 'visitsTitle', 'csvLastVisit'].map(function (k) { return t(k); });
    saveFile('spitalik-tracker-' + today() + '.csv', 'text/csv', '﻿' + UT.toCSV(head, rows)).catch(showError);
  }
  function visibleOrAll() { return anyFilter() ? visibleFinds() : state.finds; }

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
  function handleImport(text, name, decrypted) {
    if (!decrypted && UT.isEncBackup(text)) { openEncrypted(text, name); return; }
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
      }).join('') + '</select></label><p class="muted small-note">' + esc(t('gpxDupHint')) + '</p>', { kind: 'import', guard: false, saveText: t('importBtn'), onSubmit: function () {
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
      var c = UT.cleanTrack({ id: UT.newId(), name: g.name, start: g.start, pts: g.pts, updated: now, hidden: true });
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
        closeDialog(); filt = { q: '', cats: null, fav: false, year: 0, month: 0, sort: filt.sort }; mapV = null; render();
        toast(replace ? t('importReplaced') : t('importMerged'));
      }).catch(showError);
    };
    if (replace) confirmBox(t('confirmReplace'), t('importReplace')).then(function (ok) { if (ok) go(); });
    else go();
  }
  function wipeAll() {
    confirmBox(t('confirmWipe'), t('wipeBtn')).then(function (ok) {
      if (!ok) return;
      wipeEverything().then(function () { toast(t('wiped')); }).catch(showError);
    });
  }
  // Zmaže všetky údaje (nálezy, fotky, trasy, výrezy mapy, polohu auta). Vráti Promise.
  function wipeEverything() {
    {
      if (rec) {
        var TR = rec.native ? trackPlugin() : null;
        if (TR) TR.stop({ clear: true }).catch(function () {});
        if (rec.watch != null) navigator.geolocation.clearWatch(rec.watch);
        if (rec.wake) rec.wake.release().catch(function () {});
        clearInterval(recTimer); clearInterval(recSaveTimer);
        rec = null; setPref('rec', null); document.body.classList.remove('recording', 'rec-paused'); $('rec-bar').hidden = true;
      }
      tracks = []; mapTrack = null; areas = [];
      setPref('car', null); setPref('backupSnooze', null);
      Object.keys(urlCache).forEach(dropUrl);
      return UTStore.clearAll().then(function () {
        state = UT.emptyState(); filt = { q: '', cats: null, fav: false, year: 0, month: 0, sort: 'date' }; mapV = null; mapSel = null;
        return save();
      }).then(function () { closeDialog(); setView('list'); });
    }
  }

  // ---------- Zámok aplikácie (PIN, v Androide aj odtlačok prsta) ----------
  // PIN sa neukladá: v predvoľbách je len soľ a odtlačok PBKDF2-SHA256. Zámok bráni pohľadu cudzích, údaje nešifruje.
  var LOCK_DELAYS = [0, 60, 300, 1800];
  var lockDlg = $('lock'), locked = false, hiddenAt = 0;
  function lockCfg() {
    var l = getPref('lock');
    if (!l || typeof l !== 'object' || typeof l.s !== 'string' || typeof l.h !== 'string' || !/^[A-Za-z0-9+/=]{16,64}$/.test(l.s) || !/^[A-Za-z0-9+/=]{40,64}$/.test(l.h)) return null;
    var it = Number(l.it);
    if (!(it >= 10000 && it <= 2000000)) return null;
    return { s: l.s, h: l.h, it: it, bio: l.bio === true };
  }
  function lockDelay() { var d = getPref('lockDelay'); return LOCK_DELAYS.indexOf(d) >= 0 ? d : 60; }
  function b64(bytes) { var s = ''; bytes = new Uint8Array(bytes); for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function unb64(s) { var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function cryptoOk() { return !!(window.crypto && crypto.subtle && crypto.getRandomValues); }
  function hashPin(pin, salt, it) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']).then(function (key) {
      return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: it }, key, 256);
    }).then(b64);
  }
  var PIN_RE = /^\d{4,8}$/;
  function savePin(pin) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), it = 150000, old = lockCfg();
    return hashPin(pin, salt, it).then(function (h) { setPref('lock', { s: b64(salt), h: h, it: it, bio: !!(old && old.bio) }); });
  }
  function checkPin(pin) {
    var c = lockCfg();
    if (!c) return Promise.resolve(true);
    return hashPin(pin, unb64(c.s), c.it).then(function (h) {
      var d = h.length ^ c.h.length;
      for (var i = 0; i < Math.min(h.length, c.h.length); i++) d |= h.charCodeAt(i) ^ c.h.charCodeAt(i);
      return d === 0;
    });
  }
  function lockNow() {
    if (!lockCfg() || locked) return;
    locked = true;
    $('lock-pin').value = ''; $('lock-err').hidden = true;
    $('lock-bio').hidden = !(lockCfg().bio && trackPlugin());
    if (!lockDlg.open) lockDlg.showModal();
    raiseSos();
    lockWait();
    if (lockCfg().bio && trackPlugin() && !document.hidden) setTimeout(tryBio, 300);
  }
  // Nový dialóg appky sa otvorí nad zámkom: zámok sa vráti navrch.
  function raiseLock() { if (locked && lockDlg.open) { lockDlg.close(); lockDlg.showModal(); raiseSos(); } }
  function unlock() {
    locked = false;
    setPref('lockFails', 0);
    if (lockDlg.open) lockDlg.close();
    setTimeout(autoBackup, 3000);
  }
  // Po 5 chybných pokusoch sa čaká 30 s (aj po reštarte appky).
  var lockWaiting = false;
  function lockWait() {
    var until = Number(getPref('lockUntil')) || 0, left = Math.ceil((until - Date.now()) / 1000);
    var btn = $('lock-ok');
    if (left > 0) {
      lockWaiting = true;
      btn.disabled = true; $('lock-err').hidden = false; $('lock-err').textContent = t('lockWait', { s: Math.min(left, 30) });
      setTimeout(lockWait, 1000);
    } else {
      btn.disabled = false;
      if (lockWaiting) { lockWaiting = false; $('lock-err').hidden = true; }
    }
  }
  function submitPin() {
    var pin = $('lock-pin').value.trim();
    if ((Number(getPref('lockUntil')) || 0) > Date.now() || !pin) return;
    checkPin(pin).then(function (ok) {
      if (ok) { unlock(); return; }
      var fails = (Number(getPref('lockFails')) || 0) + 1;
      setPref('lockFails', fails);
      $('lock-pin').value = '';
      $('lock-err').hidden = false; $('lock-err').textContent = t('lockBad');
      if (fails % 5 === 0) { setPref('lockUntil', Date.now() + 30000); lockWait(); }
    }).catch(showError);
  }
  function tryBio() {
    var TR = trackPlugin();
    if (!TR || !locked) return;
    TR.bioAuth({ title: t('lockTitle'), subtitle: t('appName'), cancel: t('lockUsePin') }).then(unlock, function () { $('lock-pin').focus(); });
  }
  $('lock-form').addEventListener('submit', function (e) { e.preventDefault(); submitPin(); });
  $('lock-bio').addEventListener('click', tryBio);
  $('lock-forgot').addEventListener('click', function () {
    confirmBox(t('lockForgotConfirm'), t('wipeBtn')).then(function (ok) {
      if (!ok) return;
      wipeEverything().then(function () { setPref('lock', null); unlock(); toast(t('wiped')); }).catch(showError);
    });
  });
  lockDlg.addEventListener('cancel', function (e) { e.preventDefault(); });
  function openPinSetup() {
    if (!cryptoOk()) { toast(t('errGeneric')); return; }
    openDialog(lockCfg() ? t('lockChange') : t('lockSet'), '<p class="muted">' + esc(t('lockSetInfo')) + '</p>' +
      '<label>' + esc(t('lockPin')) + '<input type="password" name="pin1" inputmode="numeric" autocomplete="new-password" maxlength="8"></label>' +
      '<label>' + esc(t('lockPin2')) + '<input type="password" name="pin2" inputmode="numeric" autocomplete="new-password" maxlength="8"></label>',
    { kind: 'pin', onSubmit: function () {
      var a = dlgForm.elements.pin1.value.trim(), b = dlgForm.elements.pin2.value.trim();
      if (!PIN_RE.test(a)) return t('lockPinBad');
      if (a !== b) return t('lockPinMismatch');
      return savePin(a).then(function () { toast(t('lockOn')); openSettings(); return null; });
    } });
  }
  function lockSettingsHtml() {
    var c = lockCfg();
    return '<h3 class="sec">' + esc(t('lockSection')) + '</h3>' +
      '<p class="muted small-note">' + esc(t('lockNote')) + '</p>' +
      (c ? '<label>' + esc(t('lockDelay')) + '<select id="s-lockdelay">' + LOCK_DELAYS.map(function (d) {
        return '<option value="' + d + '"' + (d === lockDelay() ? ' selected' : '') + '>' + esc(d ? t('lockAfter', { m: d / 60 }) : t('lockImmediately')) + '</option>';
      }).join('') + '</select></label>' +
        (trackPlugin() ? '<label class="check-row" id="s-bio-row" hidden><input type="checkbox" id="s-bio"' + (c.bio ? ' checked' : '') + '> ' + esc(t('lockBio')) + '</label>' : '') +
        '<div class="two"><button type="button" class="btn" data-act="lock-set">' + icon('lock') + ' ' + esc(t('lockChange')) + '</button>' +
        '<button type="button" class="btn danger" data-act="lock-off">' + esc(t('lockOff')) + '</button></div>'
        : '<button type="button" class="btn" data-act="lock-set">' + icon('lock') + ' ' + esc(t('lockSet')) + '</button>');
  }
  // Odtlačok sa ponúkne len ak ho telefón má nastavený.
  function showBioOption() {
    var row = $('s-bio-row'), TR = trackPlugin();
    if (!row || !TR) return;
    TR.bioCheck().then(function (r) { if (r && r.available) row.hidden = false; }).catch(function () {});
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
      '<button type="button" class="btn" data-act="bpass">' + icon('lock') + ' ' + esc(backupKd() ? t('bpassChange') : t('bpassSet')) + '</button>' +
      '<p class="muted small-note">' + esc(backupKd() ? t('bpassStateOn') : t('bpassStateOff')) + '</p>' +
      (fsPlugin() ? '<label>' + esc(t('autoBackup')) + '<select id="s-autobackup">' + AUTO_DAYS.map(function (d) {
        return '<option value="' + d + '"' + (d === autoDays() ? ' selected' : '') + '>' + esc(d === 1 ? t('everyDay') : d ? t('everyDays', { n: d }) : t('off')) + '</option>';
      }).join('') + '</select></label><p class="muted small-note">' + esc(t('autoBackupHint', { dir: t('docsDir', { dir: BACKUP_DIR }), n: AUTO_KEEP })) + '</p>' : '') +
      '<label>' + esc(t('backupRemind')) + '<select id="s-backupevery">' + BACKUP_EVERY.map(function (d) {
        return '<option value="' + d + '"' + (d === backupEvery() ? ' selected' : '') + '>' + esc(d ? t('everyDays', { n: d }) : t('off')) + '</option>';
      }).join('') + '</select></label>' +
      '<button type="button" class="btn danger" data-act="wipe">' + icon('trash') + ' ' + esc(t('wipeBtn')) + '</button></div>' +
      '<h3 class="sec">' + esc(t('storageTitle')) + '</h3><div class="storage" id="s-storage"><p class="muted">' + esc(t('storageCounting')) + '</p></div>' +
      (notifPlugin() ? '<h3 class="sec">' + esc(t('seasonNotifSec')) + '</h3><label class="check-row"><input type="checkbox" id="s-seasonnotify"' + (seasonNotifyOn() ? ' checked' : '') + '> ' + esc(t('seasonNotifSetting')) + '</label>' +
        '<p class="muted small-note">' + esc(t('seasonNotifHint')) + '</p>' : '') +
      '<h3 class="sec">' + esc(t('tabTracks')) + '</h3>' +
      '<label class="check-row"><input type="checkbox" id="s-near"' + (nearOn() ? ' checked' : '') + '> ' + esc(t('nearSetting')) + '</label>' +
      '<label>' + esc(t('nearRadius')) + '<select id="s-nearr">' + NEAR_RADII.map(function (r) {
        return '<option value="' + r + '"' + (r === nearR() ? ' selected' : '') + '>' + esc(fmtDist(r)) + '</option>';
      }).join('') + '</select></label>' +
      '<p class="muted small-note">' + esc(t('nearHint')) + '</p>' +
      '<label class="check-row"><input type="checkbox" id="s-arrive"' + (arriveOn() ? ' checked' : '') + '> ' + esc(t('arriveSetting')) + '</label>' +
      '<label>' + esc(t('recInt')) + '<select id="s-recint">' + REC_INTS.map(function (v) {
        return '<option value="' + v + '"' + (v === recInt() ? ' selected' : '') + '>' + esc(t('recIntOpt' + v)) + '</option>';
      }).join('') + '</select></label>' +
      '<p class="muted small-note">' + esc(t('recIntHint')) + '</p>' +
      '<label class="check-row"><input type="checkbox" id="s-navrot"' + (rotOn() ? ' checked' : '') + '> ' + esc(t('mapRotate')) + '</label>' +
      (trackPlugin() ? '<p class="muted small-note">' + esc(t('trkPowerText')) + '</p><button type="button" class="btn" data-act="power-dlg">' + esc(t('trkPowerTitle')) + '</button>' : '') +
      sosSettingsHtml() +
      lockSettingsHtml() +
      '<h3 class="sec">' + esc(t('privacyTitle')) + '</h3>' +
      '<div class="legal"><ul><li>' + esc(t('priv1')) + '</li><li>' + esc(t('priv2') + ' ' + t('sosPriv')) + '</li><li>' + esc(t('priv3')) + '</li><li>' + esc(t('priv4') + ' ' + t('demPrivacy') + ' ' + t('ortoPrivacy')) + '</li><li>' + esc(t('priv6')) + '</li><li>' + esc(t('priv7')) + '</li><li>' + esc(t('privBackup')) + '</li><li>' + esc(t('priv5')) + '</li></ul>' +
      '<p style="margin-top:6px">' + esc(t('aboutText')) + ' <a href="THIRD-PARTY-NOTICES.txt" target="_blank" rel="noopener">' + esc(t('licenses')) + '</a> · <a href="LICENSE" target="_blank" rel="noopener">' + esc(t('appLicense')) + '</a></p></div>';
    html += '<button type="button" class="btn" data-act="intro">' + esc(t('introAgain')) + '</button>';
    openDialog(t('settings'), html, { kind: 'settings' });
    showBioOption();
    storageInfo();
  }

  // ---------- Úložisko ----------
  // Koľko miesta zaberajú fotky, mapy a trasy; mapy staršie ako rok sa dajú obnoviť v Stiahnutých mapách.
  function storageInfo() {
    var box = $('s-storage');
    if (!box) return;
    var trBytes = tracks.reduce(function (sum, tr) { return sum + tr.pts.length * 40; }, 0);
    var mapBytes = areas.reduce(function (sum, a) { return sum + a.bytes; }, 0), groups = areaGroups(), old = groups.filter(areaOld).length;
    var est = navigator.storage && navigator.storage.estimate ? navigator.storage.estimate().catch(function () { return null; }) : Promise.resolve(null);
    Promise.all([UTStore.photoStats().catch(function () { return null; }), est]).then(function (r) {
      var ph = r[0], e = r[1], el = $('s-storage');
      if (!el) return;
      var mb = function (x) { return x ? fmtMB(x) : t('unitMB', { n: fmtNum(0, 0) }); };
      var rows = [[t('storagePhotos', { n: ph ? ph.n : UT.photoIds(state).length }), ph ? mb(ph.bytes) : '–'],
        [t('storageMaps', { n: groups.length }), mb(mapBytes)], [t('storageTracks', { n: tracks.length }), mb(trBytes)]];
      if (e && e.usage) rows.push([t('storageUsed'), fmtMB(e.usage)]);
      if (e && e.quota && e.usage != null) rows.push([t('storageFree'), t('unitGB', { n: fmtNum(Math.max(0, e.quota - e.usage) / 1073741824, 1) })]);
      el.innerHTML = '<div class="stat-grid">' + rows.map(function (q) { return '<div><span>' + esc(q[0]) + '</span><b>' + esc(q[1]) + '</b></div>'; }).join('') + '</div>' +
        (old ? '<p class="warn-note">' + esc(t('storageOldMaps', { n: old })) + '</p><button type="button" class="btn" data-act="areas-open">' + icon('refresh') + ' ' + esc(t('areasTitle')) + '</button>' : '');
    });
  }

  // ---------- Sezónne pripomienky (natívna appka) ----------
  // Ráno o 8:00 na najbližších 7 dní: miesta, kde si v minulých rokoch okolo toho dňa (±3 dni) niečo našiel.
  // Plánujú sa v telefóne (@capacitor/local-notifications) pri štarte a po zmene nálezov; nič neodchádza mimo telefón.
  var SEASON_ID0 = 7300, SEASON_DAYS = 7, seasonTimer = null;
  function notifPlugin() { return capPlugin('LocalNotifications'); }
  function seasonNotifyOn() { return getPref('seasonNotify') === true; }
  function scheduleSeason() {
    var LN = notifPlugin();
    if (!LN) return Promise.resolve();
    var old = [];
    for (var i = 0; i < SEASON_DAYS; i++) old.push({ id: SEASON_ID0 + i });
    return LN.cancel({ notifications: old }).catch(function () {}).then(function () {
      if (!seasonNotifyOn()) return null;
      var now = new Date(), list = [];
      for (var d = 0; d < SEASON_DAYS; d++) {
        var at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, 8, 0, 0);
        if (at <= now) continue;
        var hits = UT.seasonDigest(state.finds, at, 3);
        if (!hits.length) continue;
        // najbližšie k poslednej známej polohe (ak je), inak podľa hodnotenia
        if (here) hits.sort(function (a, b) { return (hasPos(a) ? UT.distance(here, a) : 1e9) - (hasPos(b) ? UT.distance(here, b) : 1e9); });
        else hits.sort(function (a, b) { return b.rating - a.rating; });
        var names = hits.slice(0, 3).map(function (f) { return f.title || catName(f.cat); });
        list.push({ id: SEASON_ID0 + d, title: t('seasonNotifTitle'), body: names.join(', ') + (hits.length > 3 ? ' ' + t('seasonNotifMore', { n: hits.length - 3 }) : ''),
          schedule: { at: at, allowWhileIdle: true }, smallIcon: 'ic_stat_tracker', extra: { kind: 'season' } });
      }
      return list.length ? LN.schedule({ notifications: list }) : null;
    }).catch(function (e) { console.error(e); });
  }
  function scheduleSeasonSoon() {
    if (!notifPlugin() || !seasonNotifyOn()) return;
    clearTimeout(seasonTimer);
    seasonTimer = setTimeout(scheduleSeason, 2000);
  }
  function setSeasonNotify(on, el) {
    var LN = notifPlugin();
    if (!LN) return;
    var ask = on ? LN.requestPermissions().then(function (p) { return p && p.display === 'granted'; }, function () { return false; }) : Promise.resolve(true);
    ask.then(function (ok) {
      if (!ok) { if (el) el.checked = false; setPref('seasonNotify', false); toast(t('notifDenied')); return; }
      setPref('seasonNotify', !!on);
      scheduleSeason();
      if (on) toast(t('seasonNotifOn'));
    });
  }
  // Ťuk na pripomienku: zoznam nálezov z tohto mesiaca.
  function showSeasonList() {
    var nw = new Date();
    filt.month = nw.getMonth() + 1; filt.year = 0;
    if (here && filt.sort === 'date') filt.sort = 'dist';
    setView('list');
  }

  // ---------- Skratky z ikony appky ----------
  // Android: podržanie ikony (shortcuts.xml, plugin vráti { shortcut }); PWA: manifest shortcuts → index.html?a=find|rec|sos.
  function runShortcut(k) {
    if (k === 'find') { closeDialog(); setView('list'); openEditor(null); }
    else if (k === 'rec') { closeDialog(); setView('tracks'); if (!rec) startRecording(); }
    else if (k === 'sos') openSos();
  }

  // ---------- Núdzové volanie (SOS) ----------
  // Tlačidlo v hlavičke (všetky karty), na zámku a ako skratka ikony. Prvé ťuknutie len otvorí obrazovku,
  // volanie aj SMS sú až druhé ťuknutie (odkazy tel:/sms: otvoria telefón, appka sama nevolá ani neposiela).
  // Tiesňová linka: krajina zvolená v Nastaveniach, inak podľa jazyka appky (UT.emergencyCountry, zoznam z appky Health).
  var sosDlg = $('sos'), sosWatch = null, sosPos = null, sosErr = false, sosRaising = false, sosTick = null;
  function phoneLangs() { return (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || '']).slice(0, 10); }
  function sosCountry() { return UT.emergencyCountry(getPref('sosCountry'), I18N.lang(), phoneLangs()); }
  function sosNumber() { return UT.emergencyNumber(sosCountry(), getPref('sosNum')); }
  function sosContact() { return UT.cleanEmergency(getPref('sosSms')); }
  function countryName(code) {
    if (!code || code === 'custom') return '';
    try { return new Intl.DisplayNames([htmlLang()], { type: 'region' }).of(code) || code; } catch (e) { return code; }
  }
  // Voľby krajiny do Nastavení: prvá „podľa jazyka“ (ukáže, čo sa vybralo), potom krajiny podľa abecedy, nakoniec vlastné číslo.
  function sosCountryOptions() {
    var cur = getPref('sosCountry') || '';
    var auto = UT.emergencyCountry('', I18N.lang(), phoneLangs());
    var opts = Object.keys(UT.EMERGENCY_NUMBERS).map(function (code) {
      return { value: code, label: countryName(code) + ' – ' + UT.EMERGENCY_NUMBERS[code] };
    }).sort(function (a, b) { return a.label.localeCompare(b.label, htmlLang()); });
    opts.unshift({ value: '', label: t('sosCountryAuto', { country: auto ? countryName(auto) : t('sosEU'), num: UT.emergencyNumber(auto) }) });
    opts.push({ value: 'custom', label: t('sosCustomOpt') });
    return opts.map(function (o) {
      return '<option value="' + esc(o.value) + '"' + (o.value === cur ? ' selected' : '') + '>' + esc(o.label) + '</option>';
    }).join('');
  }
  function sosSettingsHtml() {
    var custom = getPref('sosCountry') === 'custom';
    return '<h3 class="sec">' + esc(t('sosSec')) + '</h3>' +
      '<label>' + esc(t('sosCountryLabel')) + '<select id="s-soscountry">' + sosCountryOptions() + '</select></label>' +
      '<label id="s-sosnum-row"' + (custom ? '' : ' hidden') + '>' + esc(t('sosCustomLabel')) + '<input id="s-sosnum" type="tel" inputmode="tel" maxlength="20" autocomplete="off" placeholder="112" value="' + esc(UT.cleanEmergency(getPref('sosNum'))) + '"></label>' +
      '<label>' + esc(t('sosContactLabel')) + '<input id="s-sossms" type="tel" inputmode="tel" maxlength="20" autocomplete="off" value="' + esc(sosContact()) + '"></label>' +
      '<p class="muted small-note">' + esc(t('sosContactHint')) + '</p>' +
      '<p class="muted small-note">' + esc(t('sosLegal')) + '</p>';
  }
  function sosSettingChanged(el) {
    if (el.id === 's-soscountry') {
      var v = el.value;
      setPref('sosCountry', v === 'custom' || UT.EMERGENCY_NUMBERS.hasOwnProperty(v) ? v : '');
      var row = $('s-sosnum-row');
      if (row) { row.hidden = v !== 'custom'; if (v === 'custom') setTimeout(function () { var n = $('s-sosnum'); if (n) n.focus(); }, 50); }
    } else if (el.id === 's-sosnum' || el.id === 's-sossms') {
      var raw = el.value.trim(), num = UT.cleanEmergency(raw);
      if (raw && !num) { toast(t('sosNumBad')); return; }
      el.value = num;
      setPref(el.id === 's-sosnum' ? 'sosNum' : 'sosSms', num || null);
    }
  }
  function sosNearText(pos) {
    var np = UT.nearestPlace(areas, pos, 15000);
    if (!np) return '';
    return np.d < 150 ? np.name : t('sosNear', { d: fmtDist(np.d), dir: t('dir' + UT.compassIndex(np.brg)), place: np.name });
  }
  function sosMessage() {
    if (!sosPos) return t('sosSmsNoPos');
    var c = UT.fmtCoords(sosPos.lat, sosPos.lon, 'dec'), near = sosNearText(sosPos);
    return t('sosSmsText', { coords: c, acc: fmtDist(Math.round(sosPos.acc || 0)) }) + (near ? ' ' + t('sosSmsNear', { place: near }) : '') + ' ' + UT.osmUrl(sosPos.lat, sosPos.lon);
  }
  // Statická kostra (tlačidlá sa pri aktualizácii polohy neprekresľujú, aby ťuknutie nepadlo do prázdna).
  function renderSos() {
    var country = sosCountry(), num = sosNumber(), mr = UT.mountainRescue(country), contact = sosContact();
    $('sos-body').innerHTML =
      '<div class="stack">' +
      '<div class="sos-pos"><div class="sos-coords" id="sos-coords"></div><div class="sos-dm" id="sos-dm"></div>' +
      '<div class="sos-meta" id="sos-meta"></div><div class="sos-near" id="sos-near"></div></div>' +
      '<a class="btn block sos-call" id="sos-call" href="' + esc(UT.telHref(num)) + '">' + icon('phone') + ' ' + esc(t('sosCall', { num: num })) + '</a>' +
      (mr ? '<a class="btn block sos-mr" href="' + esc(UT.telHref(mr)) + '">' + icon('phone') + ' ' + esc(t('sosMountain', { num: mr.replace(/^(\d{2})(\d{3})$/, '$1 $2') })) + '</a>' : '') +
      (contact ? '<a class="btn block sos-sms" id="sos-sms-c" href="#">' + icon('sms') + ' ' + esc(t('sosSmsTo', { num: contact })) + '</a>' : '') +
      '<a class="btn block' + (contact ? '' : ' sos-sms') + '" id="sos-sms" href="#">' + icon('sms') + ' ' + esc(t('sosSms')) + '</a>' +
      '<div class="two"><button type="button" class="btn" data-sos="copy">' + icon('copy') + ' ' + esc(t('copyCoords')) + '</button>' +
      '<button type="button" class="btn" data-sos="share">' + icon('share') + ' ' + esc(t('shareBtn')) + '</button></div>' +
      (locked ? '' : '<button type="button" class="btn block" data-sos="back">' + esc(t('backTitle')) + '</button>') +
      '<p class="sos-note">' + esc(t('sosNote', { num: num, country: country === 'custom' ? t('sosCustomLabel') : (country ? countryName(country) : t('sosEU')) })) + ' ' + esc(t('sosLegal')) + '</p>' +
      '</div>';
    updateSos();
  }
  function updateSos() {
    if (!sosDlg.open) return;
    var c = $('sos-coords'), dm = $('sos-dm'), meta = $('sos-meta'), near = $('sos-near');
    if (!c) return;
    if (sosPos) {
      c.textContent = UT.fmtCoords(sosPos.lat, sosPos.lon, 'dec');
      dm.textContent = UT.fmtCoords(sosPos.lat, sosPos.lon, 'dms');
      var age = Math.round((Date.now() - sosPos.at) / 60000), bits = [t('sosAcc', { acc: fmtDist(Math.round(sosPos.acc || 0)) })];
      if (sosPos.alt != null && isFinite(sosPos.alt)) bits.push(t('sosAlt', { alt: Math.round(sosPos.alt) }));
      if (age >= 2) bits.push(t('sosOld', { min: age }));
      meta.textContent = bits.join(' · ');
      near.textContent = sosNearText(sosPos);
    } else {
      c.textContent = sosErr ? '–' : t('sosLocating');
      dm.textContent = ''; near.textContent = '';
      meta.textContent = sosErr ? t('sosNoGps') : '';
    }
    var msg = sosMessage(), sms = $('sos-sms'), smsC = $('sos-sms-c');
    if (sms) sms.href = UT.smsHref('', msg);
    if (smsC) smsC.href = UT.smsHref(sosContact(), msg);
  }
  function openSos() {
    if (sosDlg.open) return;
    sosErr = false;
    // posledná známa poloha (aj staršia) sa ukáže hneď, kým GPS nedá novú
    sosPos = here && isFinite(here.lat) ? { lat: here.lat, lon: here.lon, acc: here.acc, alt: null, at: here.at || Date.now() } : null;
    sosDlg.showModal();
    // fokus na nadpis, nie na ✕ (inak okolo neho prehliadač kreslí rámik)
    $('sos-title').focus({ preventScroll: true });
    renderSos();
    if (!areas.length) loadAreas().then(updateSos).catch(function () {});
    if (navigator.geolocation) {
      sosWatch = navigator.geolocation.watchPosition(function (p) {
        var c = p.coords;
        sosPos = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude, at: Date.now() };
        here = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, at: Date.now(), hdg: here ? here.hdg : null };
        sosErr = false; updateSos();
      }, function () { sosErr = true; updateSos(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    } else sosErr = true;
    sosTick = setInterval(updateSos, 30000);
  }
  function stopSos() {
    if (sosWatch != null && navigator.geolocation) navigator.geolocation.clearWatch(sosWatch);
    sosWatch = null;
    if (sosTick) clearInterval(sosTick);
    sosTick = null;
  }
  function closeSos() { if (sosDlg.open) sosDlg.close(); }
  sosDlg.addEventListener('close', function () { if (!sosRaising) stopSos(); });
  sosDlg.addEventListener('cancel', function (e) { if (sosRaising) e.preventDefault(); });
  // Zámok sa môže zobraziť aj pri otvorenom SOS: SOS sa vráti navrch (sledovanie polohy beží ďalej).
  function raiseSos() {
    if (!sosDlg || !sosDlg.open) return;
    sosRaising = true;
    sosDlg.close(); sosDlg.showModal();
    sosRaising = false;
    renderSos();
  }
  $('btn-sos').addEventListener('click', openSos);
  $('lock-sos').addEventListener('click', openSos);
  $('sos-close').addEventListener('click', closeSos);
  $('sos-cancel').addEventListener('click', closeSos);
  sosDlg.addEventListener('click', function (e) {
    var b = e.target.closest('[data-sos]');
    if (!b) return;
    var k = b.dataset.sos;
    if (k === 'copy') { if (sosPos) copyText(UT.fmtCoords(sosPos.lat, sosPos.lon, 'dec')); else toast(t('sosLocating')); }
    else if (k === 'share') shareOut(sosMessage(), null, 'sos');
    else if (k === 'back' && !locked) { closeSos(); openBackDialog(); }
  });

  // ---------- Miesto mimo nálezov (podržanie prsta na mape, zdieľanie z inej appky) ----------
  var place = null;           // { lat, lon, name, src: 'map' | 'share' } – ukáže sa na mape ako krížik
  var menuPlace = null;       // miesto otvorenej ponuky (ťuk na mapu zruší len krížik, nie ponuku)
  function openPlaceMenu(p) {
    place = p; menuPlace = p;
    var c = UT.fmtCoords(p.lat, p.lon, state.settings.coordFmt);
    var android = NATIVE || /android/i.test(navigator.userAgent);
    openDialog(p.name || t('placeTitle'), '<p class="muted small-note place-coords">' + esc(c) + (here ? ' · ' + esc(t('placeFromMe', { d: fmtDist(UT.distance(here, p)) })) : '') + '</p>' +
      '<div class="menu-list">' +
      menuBtn('place-base', '', 'download', t('placeBase')) +
      menuBtn('place-find', '', 'plus', t('placeFind')) +
      menuBtn('place-nav', '', 'nav', t('navigate')) +
      menuBtn('place-measure', '', 'ruler', t('measureFrom')) +
      (p.src !== 'map' ? menuBtn('place-map', '', 'map', t('showOnMap')) : '') +
      menuBtn('place-copy', '', 'copy', t('copyCoords')) +
      (placeAreas(p).length ? menuBtn('place-areas', '', 'trash', t('placeAreas', { n: placeAreas(p).length })) : '') +
      (placeCell(p) ? menuBtn('place-cell-del', '', 'trash', t('placeCellDel')) : '') +
      '<a class="menu-item" href="' + esc(android ? UT.geoUri(p.lat, p.lon) : UT.osmUrl(p.lat, p.lon)) + '" target="_blank" rel="noopener noreferrer">' + icon('external') + '<span>' + esc(t('openInMaps')) + '</span></a>' +
      '</div>', { kind: 'menu' });
    if (view === 'map') drawMap();
  }
  // Stiahnuté výrezy, v ktorých miesto leží.
  // Štvorec siete v mieste, ktorý patrí väčšiemu sťahovaniu (zmazať sa dá aj sám).
  function placeCell(p) {
    var c = areas.filter(function (a) { return a.cell && p.lat >= a.s && p.lat <= a.n && p.lon >= a.w && p.lon <= a.e; })[0];
    return c && areas.some(function (a) { return a !== c && a.grp && a.grp === c.grp; }) ? c : null;
  }
  function placeAreas(p) { return areas.filter(function (a) { return p.lat >= a.s && p.lat <= a.n && p.lon >= a.w && p.lon <= a.e; }); }
  function placeAct(a) {
    var p = menuPlace;
    if (!p) return;
    if (a === 'place-base') openBaseDialog(null, p);
    else if (a === 'place-find') { closeDialog(); openEditor(null, { pos: p }); }
    else if (a === 'place-nav') { place = null; startMapNav({ lat: p.lat, lon: p.lon, label: p.name || t('placeTitle'), color: '#1f5fbf', title: p.name || t('placeTitle') }); }
    else if (a === 'place-measure') startMeasure(p);
    else if (a === 'place-copy') { closeDialog(); copyText(UT.fmtCoords(p.lat, p.lon, state.settings.coordFmt)); }
    else if (a === 'place-map') { closeDialog(); showPlace(p); }
    else if (a === 'place-areas') openAreas(placeAreas(p).map(function (x) { return x.id; }));
    else if (a === 'place-cell-del') { var pc = placeCell(p); if (pc) { closeDialog(); deleteAreas([pc.id], t('areaCellConfirmDel', { size: fmtMB(pc.bytes) })); } }
  }
  // Mapa so stredom v mieste (približne 1 km na šírku obrazovky).
  function showPlace(p) {
    var q = UT.project(p.lat, p.lon);
    if (mapNav) stopMapNav();
    mapV = { cx: q.x, cy: q.y, world: 256 * Math.pow(2, 15) };
    mapSel = null;
    if (view === 'map') { renderMap(); } else setView('map');
  }
  function drawPlace(ctx) {
    if (!place) return;
    var s = toScreen(place.lat, place.lon);
    ctx.save();
    ctx.lineCap = 'round';
    [['#ffffff', 6], ['#1f5fbf', 3]].forEach(function (st) {
      ctx.strokeStyle = st[0]; ctx.lineWidth = st[1];
      ctx.beginPath(); ctx.moveTo(s.x - 12, s.y); ctx.lineTo(s.x - 4, s.y); ctx.moveTo(s.x + 4, s.y); ctx.lineTo(s.x + 12, s.y);
      ctx.moveTo(s.x, s.y - 12); ctx.lineTo(s.x, s.y - 4); ctx.moveTo(s.x, s.y + 4); ctx.lineTo(s.x, s.y + 12); ctx.stroke();
      ctx.beginPath(); ctx.arc(s.x, s.y, 9, 0, 2 * Math.PI); ctx.stroke();
    });
    ctx.restore();
  }
  // ---------- Hľadanie v offline mape ----------
  // Názvy zo stiahnutých máp (sídla, vrcholy, chaty, prístrešky, pramene, vyhliadky) a vlastné nálezy; bez internetu.
  var srchRes = [];
  function openSearch() {
    openDialog(t('searchTitle'), '<input type="search" id="srch-q" placeholder="' + esc(t('searchMapPh')) + '" aria-label="' + esc(t('searchMapPh')) + '" autocomplete="off" enterkeyhint="search" maxlength="60">' +
      '<div class="menu-list srch-res" id="srch-res" aria-live="polite"></div>' +
      '<p class="muted small-note">' + esc(areas.length ? t('searchHint') : t('searchNoMaps')) + '</p>', { kind: 'search' });
    var q = $('srch-q');
    if (q) setTimeout(function () { try { q.focus(); } catch (e) { /* nič */ } }, 60);
  }
  function srchUpdate() {
    var q = $('srch-q'), box = $('srch-res');
    if (!q || !box) return;
    var v = q.value.trim(), pos = here || (mapV ? UT.unproject(mapV.cx, mapV.cy) : null);
    srchRes = [];
    if (v.length >= 2) {
      UT.filterFinds(state.finds, { q: v }, catName).filter(hasPos).slice(0, 8).forEach(function (f) {
        srchRes.push({ find: f.id, name: f.title || catName(f.cat), sub: catName(f.cat), lat: f.lat, lon: f.lon, ic: catById(f.cat).icon });
      });
      UT.searchPlaces(areas, v, pos, 40).forEach(function (r) {
        srchRes.push({ name: r.name, sub: t(r.k === 'po' ? 'kind_po' + (r.r || 1) : 'kind_' + r.k) + (r.k === 'pk' && r.r ? ' · ' + t('unitM', { n: fmtNum(r.r, 0) }) : ''), lat: r.lat, lon: r.lon, ic: r.k === 'pl' ? 'home' : 'pin' });
      });
    }
    box.innerHTML = srchRes.map(function (r, i) {
      var d = pos ? ' · ' + fmtDist(UT.distance(pos, r)) : '';
      return '<button type="button" class="menu-item" data-act="srch-go" data-id="' + i + '">' + icon(r.ic) + '<span>' + esc(r.name) + '<small class="muted">' + esc(r.sub + d) + '</small></span></button>';
    }).join('') + (v.length >= 2 && !srchRes.length ? '<p class="muted">' + esc(t('noMatch')) + '</p>' : '');
  }
  function srchGo(i) {
    var r = srchRes[Number(i)];
    if (!r) return;
    if (r.find) { showOnMap(r.find); return; }
    closeDialog();
    var p = { lat: r.lat, lon: r.lon, name: r.name, src: 'map' };
    showPlace(p);
    openPlaceMenu(p);
  }

  // ---------- Štatistiky nálezov ----------
  // Záznamy podľa kategórie: mesiace (najlepší zvýraznený) a roky; záznam = nález alebo návšteva.
  function openStats() {
    var st = UT.findStats(state.finds), keys = Object.keys(st.cats);
    if (!keys.length) { toast(t('statsEmpty')); return; }
    keys.sort(function (a, b) { return st.cats[b].n - st.cats[a].n || st.cats[b].finds - st.cats[a].finds; });
    var total = keys.reduce(function (sum, k) { return sum + st.cats[k].n; }, 0);
    var mName = function (m, fmt) { return new Date(2000, m - 1, 15).toLocaleDateString(htmlLang(), { month: fmt }); };
    var html = '<p>' + esc(t('statsTotal', { n: state.finds.length, r: total })) + '</p><p class="muted small-note">' + esc(t('statsHint')) + '</p>';
    keys.forEach(function (k) {
      var c = st.cats[k], cat = catById(k), max = Math.max.apply(null, c.months) || 1;
      var aria = c.months.map(function (v, i) { return v ? mName(i + 1, 'long') + ' ' + v : ''; }).filter(Boolean).join(', ');
      html += '<div class="stat-cat" style="--cc:' + esc(cat.color) + '"><div class="stat-h">' + icon(cat.icon) + '<b>' + esc(catName(cat)) + '</b><span class="muted">' + esc(t('statsCat', { n: c.finds, r: c.n })) + '</span></div>' +
        '<div class="mbars" role="img" aria-label="' + esc(aria) + '">' + c.months.map(function (v, i) {
          return '<div class="mbar' + (i + 1 === c.best ? ' best' : '') + '"><span style="height:' + Math.round(v / max * 100) + '%"></span><i>' + esc(mName(i + 1, 'narrow')) + '</i></div>';
        }).join('') + '</div>' +
        (c.best ? '<p class="small-note">' + esc(t('statsBest', { month: mName(c.best, 'long') })) + '</p>' : '') +
        '<p class="muted small-note">' + esc(Object.keys(c.years).sort().map(function (y) { return y + ': ' + c.years[y]; }).join(' · ')) + '</p></div>';
    });
    openDialog(t('statsTitle'), html, { kind: 'stats' });
  }

  // Text alebo odkaz zdieľaný z inej appky (Android: Zdieľať → Tracker, odkaz geo:; PWA: share_target).
  // Skrátené odkazy (maps.app.goo.gl…) sa nerozbaľujú: to by poslalo požiadavku serveru Google.
  function receiveShared(text) {
    var r = UT.sharedPlace(text);
    if (r && !r.short) { r.src = 'share'; if (view !== 'map') { showPlace(r); } openPlaceMenu(r); return; }
    openDialog(t('shareTitle'), '<p>' + esc(r && r.short ? t('shareShort') : t('shareNoCoords')) + '</p><p class="muted small-note">' + esc(t('shareHowTo')) + '</p>', { kind: 'share-info' });
  }
  // PWA: share_target otvorí index.html?title=…&text=…&url=…; parametre sa hneď odstránia z adresy.
  function sharedFromUrl() {
    if (NATIVE || !location.search) return;
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { return; }
    var sc = q.get('a');
    if (sc === 'find' || sc === 'rec' || sc === 'sos') {
      try { history.replaceState(null, '', location.pathname); } catch (e) { /* nič */ }
      runShortcut(sc);
      return;
    }
    var txt = ['title', 'text', 'url'].map(function (k) { return q.get(k) || ''; }).filter(Boolean).join('\n');
    if (!txt) return;
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* nič */ }
    receiveShared(txt.slice(0, 4000));
  }
  function checkShared() {
    var TR = trackPlugin();
    if (!TR || !TR.takeShared) return;
    TR.takeShared().then(function (r) {
      if (r && (r.shortcut === 'find' || r.shortcut === 'rec' || r.shortcut === 'sos')) runShortcut(r.shortcut);
      if (r && typeof r.text === 'string' && r.text) receiveShared(r.text);
    }).catch(function () { /* staršie APK */ });
  }

  // ---------- Menu po dlhom podržaní prsta na zázname (nález alebo trasa) ----------
  function menuBtn(act, id, ic, label, cls) {
    return '<button type="button" class="menu-item' + (cls ? ' ' + cls : '') + '" data-act="' + act + '" data-id="' + esc(id) + '">' + icon(ic) + '<span>' + esc(label) + '</span></button>';
  }
  function openFindMenu(id) {
    var f = findById(id);
    if (!f) return;
    var pos = hasPos(f);
    openDialog(f.title || catName(f.cat), '<div class="menu-list">' +
      menuBtn('open', id, 'pin', t('menuOpen')) +
      (pos ? menuBtn('navigate', id, 'nav', t('navigate')) + menuBtn('show-on-map', id, 'map', t('showOnMap')) : '') +
      menuBtn('edit', id, 'edit', t('edit')) +
      menuBtn('share-find', id, 'share', t('shareFind')) +
      (pos ? menuBtn('copy-coords', id, 'copy', t('copyCoords')) : '') +
      menuBtn('sel-one', id, 'check', t('selStart')) +
      menuBtn('delete', id, 'trash', t('delete'), 'danger') + '</div>', { kind: 'menu' });
  }
  function openTrackMenu(id) {
    var tr = tracks.filter(function (x) { return x.id === id; })[0];
    if (!tr) return;
    openDialog(trackName(tr), '<div class="menu-list">' +
      menuBtn('track-open', id, 'route', t('menuOpen')) +
      menuBtn('track-map', id, 'map', t('showOnMap')) +
      (tr.pts.length > 1 ? menuBtn('track-nav', id, 'nav', t('navRoute')) : '') +
      menuBtn('track-base', id, 'download', t('baseRouteTitle')) +
      (tr.hidden ? menuBtn('track-show', id, 'check', t('trkShowOn')) : menuBtn('track-hide', id, 'close', t('trkHide'))) +
      menuBtn('track-maps', id, 'external', t('openInMaps')) +
      menuBtn('track-gpx', id, 'download', 'GPX') +
      menuBtn('track-edit', id, 'scissors', t('trkEdit')) +
      menuBtn('sel-one-track', id, 'check', t('selStart')) +
      menuBtn('track-del', id, 'trash', t('delete'), 'danger') + '</div>', { kind: 'menu' });
  }
  // Dlhé podržanie (550 ms bez posunu prsta) otvorí menu; klik, ktorý po ňom prehliadač pošle, sa zahodí.
  // Pravé tlačidlo myši (contextmenu) urobí to isté.
  (function () {
    var timer = null, start = null, swallowUntil = 0;
    function target(el) {
      if (!el || !el.closest || !el.closest('main')) return null;
      var f = el.closest('[data-open]');
      if (f) return { kind: 'find', id: f.dataset.open };
      var tr = el.closest('[data-track]');
      if (tr && !tr.classList.contains('live')) return { kind: 'track', id: tr.dataset.track };
      return null;
    }
    function fire(tg) {
      swallowUntil = Date.now() + 900;
      try { if (navigator.vibrate) navigator.vibrate(25); } catch (e) { /* bez vibrácie */ }
      if (sel) { if (sel.kind === (tg.kind === 'find' ? 'finds' : 'tracks')) selToggle(tg.id); return; }
      if (tg.kind === 'find') openFindMenu(tg.id); else openTrackMenu(tg.id);
    }
    function cancel() { clearTimeout(timer); timer = null; start = null; }
    document.addEventListener('pointerdown', function (e) {
      cancel();
      if (e.button) return;
      var tg = target(e.target);
      if (!tg) return;
      start = { x: e.clientX, y: e.clientY };
      timer = setTimeout(function () { timer = null; start = null; fire(tg); }, 550);
    }, true);
    document.addEventListener('pointermove', function (e) {
      if (start && Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) > 10) cancel();
    }, true);
    document.addEventListener('pointerup', cancel, true);
    document.addEventListener('pointercancel', cancel, true);
    window.addEventListener('scroll', cancel, true);
    document.addEventListener('contextmenu', function (e) {
      var tg = target(e.target);
      if (!tg) return;
      e.preventDefault();
      // na dotykovom displeji už menu otvoril časovač
      if (Date.now() < swallowUntil) return;
      cancel(); fire(tg);
    }, true);
    document.addEventListener('click', function (e) {
      if (Date.now() < swallowUntil && target(e.target)) { e.preventDefault(); e.stopPropagation(); swallowUntil = 0; }
    }, true);
  })();

  // ---------- Udalosti ----------
  // V natívnej appke ide odkaz geo: cez plugin: bez mapovej aplikácie sa bod otvorí na OpenStreetMap v prehliadači
  // (inak by klik potichu nič neurobil). Staršie APK bez openGeo nechá odkaz na systém ako doteraz.
  document.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a[href^="geo:"]') : null, TR = trackPlugin();
    if (!a || !TR || a.dataset.raw) return;
    var m = /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(a.getAttribute('href'));
    if (!m) return;
    e.preventDefault();
    var lat = Number(m[1]), lon = Number(m[2]);
    var go = function (href) {
      var l = document.createElement('a');
      l.href = href; l.target = '_blank'; l.rel = 'noopener noreferrer'; l.dataset.raw = '1';
      document.body.appendChild(l); l.click(); l.remove();
    };
    TR.openGeo({ lat: lat, lon: lon }).catch(function (err) {
      var code = String(err && (err.code || err.message) || '');
      if (/no-app/.test(code)) go(UT.osmUrl(lat, lon));
      else go(a.getAttribute('href'));
    });
  }, true);
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target : null;
    if (!el) return;
    // Filtre kategórií (zoznam aj mapa)
    if (el.closest('main') && el.closest('.chips') && onChipClick(e)) return;
    var open = el.closest('[data-open]');
    if (open && sel && sel.kind === 'finds' && open.closest('main')) { selToggle(open.dataset.open); return; }
    if (open) { openFind(open.dataset.open); return; }
    var vp = el.closest('[data-view-photo]');
    if (vp) { openGallery(dlg.dataset.find, Number(vp.dataset.viewPhoto)); return; }
    var at = el.closest('[data-add-tag]');
    if (at) { toggleTag(at.dataset.addTag); return; }
    var tc = el.closest('[data-tcolor]');
    if (tc) { dlgBody.querySelectorAll('[data-tcolor]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === tc)); }); return; }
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
    var arn = el.closest('[data-area-renew]');
    if (arn) { renewGroup(arn.dataset.areaRenew); return; }
    var ash = el.closest('[data-area-show]');
    if (ash) { showArea(ash.dataset.areaShow); return; }
    var bd = el.closest('[data-backup-del]');
    if (bd) { deleteBackupFile(bd.dataset.backupDel); return; }
    var trk = el.closest('[data-track]');
    if (trk && sel && sel.kind === 'tracks' && !trk.classList.contains('live')) { selToggle(trk.dataset.track); return; }
    if (trk) { openTrack(trk.dataset.track); return; }
    var act = el.closest('[data-act]');
    if (!act) return;
    var a = act.dataset.act, id = act.dataset.id;
    // z menu podržania: akcie bez vlastného okna menu najprv zavrú
    if (dlg.open && dlg.dataset.kind === 'menu' && /^(copy-coords|track-gpx|track-maps|delete|track-del)$/.test(a)) closeDialog();
    if (a === 'add') openEditor(null);
    else if (a === 'sel-finds') selStart('finds');
    else if (a === 'sel-tracks') selStart('tracks');
    else if (a === 'sel-one') { closeDialog(); selStart('finds', id); }
    else if (a === 'sel-one-track') { closeDialog(); selStart('tracks', id); }
    else if (a === 'sel-all') selAll();
    else if (a === 'sel-done') selEnd();
    else if (a === 'sel-del') selDelete();
    else if (a === 'sel-gpx') selGpx();
    else if (a === 'sel-cat') selCat();
    else if (a === 'intro') openIntro(0);
    else if (a === 'intro-next') { if (Number(id) < 0) closeDialog(); else openIntro(Number(id)); }
    else if (a === 'open') openFind(id);
    else if (a === 'edit') openEditor(id);
    else if (a === 'delete') deleteFind(id);
    else if (a === 'fav') { var f = findById(id); if (f) { f.fav = !f.fav; f.updated = Date.now(); save(); openFind(id); render(); } }
    else if (a === 'navigate') openNavigate(id);
    else if (a === 'show-on-map') showOnMap(id);
    else if (a === 'move-find') startMove(id);
    else if (a === 'copy-coords') { var fc = findById(id); if (fc) copyText(coordsText(fc)); }
    else if (/^place-/.test(a)) placeAct(a);
    else if (a === 'areas-open') openAreas();
    else if (a === 'stats') openStats();
    else if (a === 'srch-go') srchGo(id);
    else if (a === 'track-base') openRouteBase(id);
    else if (a === 'areas-del-sel') deleteAreas(areasSelected());
    else if (a === 'areas-del-all') deleteAreas(areas.map(function (x) { return x.id; }));
    else if (a === 'filter') openFilter();
    else if (a === 'filter-reset') filterReset();
    else if (a === 'locate-list') { locateOnce(false).then(function (p) { if (p) { if (filt.sort === 'date') filt.sort = 'dist'; render(); } }); }
    else if (a === 'cat-new') openCat(null);
    else if (a === 'cat-edit') openCat(id);
    else if (a === 'cat-del') deleteCat(id);
    else if (a === 'cat-show') { filt.cats = [id]; filt.fav = false; setView('list'); }
    else if (a === 'export') exportBackup();
    else if (a === 'export-gpx') exportGpx();
    else if (a === 'bpass') openBackupPass();
    else if (a === 'bpass-off') backupPassOff();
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
    else if (a === 'track-open') { closeDialog(); openTrack(id); }
    else if (a === 'track-show' || a === 'track-hide') { closeDialog(); setTrackVisible([id], a === 'track-show'); }
    else if (a === 'track-maps') trackInMaps(id);
    else if (a === 'power-dlg') openPowerDialog();
    else if (a === 'power-ask' || a === 'power-vendor') { var TRp = trackPlugin(); if (TRp) (a === 'power-ask' ? TRp.askBattery() : TRp.vendorSettings()).catch(function () {}).then(closeDialog); }
    else if (a === 'close') closeDialog();
    else if (a === 'season-show') { var nw = new Date(); filt.month = nw.getMonth() + 1; filt.year = 0; if (here && filt.sort === 'date') filt.sort = 'dist'; render(); }
    else if (a === 'season-hide') { var nh = new Date(); setPref('seasonHide', nh.getFullYear() + '-' + (nh.getMonth() + 1)); render(); }
    else if (a === 'backup-snooze') { setPref('backupSnooze', UT.isoDate(new Date(Date.now() + 7 * 86400000))); render(); }
    else if (a === 'visit-add') openVisit(id);
    else if (a === 'visit-del') deleteVisit(id, act.dataset.visit);
    else if (a === 'share-find') openShare(id);
    else if (a === 'base-here') openBaseDialog(findById(id));
    else if (a === 'rec-pause') { if (rec && rec.paused) resumeRec(); else pauseRecording(); }
    else if (a === 'back-dlg') openBackDialog();
    else if (a === 'back-start') navBack('start');
    else if (a === 'back-route') navBackRoute();
    else if (a === 'track-nav') openTrackNav(id);
    else if (a === 'track-nav-end') startTrackNav(id, true);
    else if (a === 'track-nav-start') startTrackNav(id, false);
    else if (a === 'back-car') navBack('car');
    else if (a === 'car-set') setCarHere();
    else if (a === 'car-clear') { setPref('car', null); openBackDialog(); if (view === 'map') drawMap(); }
    else if (a === 'track-edit') openTrackEdit(id);
    else if (a === 'lock-set') openPinSetup();
    else if (a === 'lock-off') { setPref('lock', null); toast(t('lockOffDone')); openSettings(); }
  });
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el.matches('[data-photo-in]')) { addPhotos(el.files); return; }
    if (el.matches('[data-area-sel]')) { syncAreasSel(); return; }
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
    else if (el.id === 'f-year') { filt.year = Number(el.value) || 0; render(); }
    else if (el.id === 'f-month') { filt.month = Number(el.value) || 0; render(); }
    else if (el.id === 'f-rate') { filt.minRate = Number(el.value) || 0; render(); }
    else if (el.id === 's-backupevery') setPref('backupEvery', Number(el.value));
    else if (el.id === 's-autobackup') { setPref('autoBackup', Number(el.value)); setPref('autoTry', null); }
    else if (el.id === 's-near') { setPref('nearAlert', el.checked); syncNear(); }
    else if (el.id === 's-arrive') setPref('arriveAlert', el.checked);
    else if (el.id === 's-recint') setPref('recInt', Number(el.value));
    else if (el.id === 's-navrot') setPref('navRotate', el.checked);
    else if (el.id === 's-soscountry' || el.id === 's-sosnum' || el.id === 's-sossms') sosSettingChanged(el);
    else if (el.id === 's-seasonnotify') setSeasonNotify(el.checked, el);
    else if (el.name === 'center' && dlg.dataset.kind === 'base') { baseCenterChanged(); baseCellsUpdate(); }
    else if (el.name === 'km' && dlg.dataset.kind === 'base') baseKmChanged();
    else if ((el.name === 'dem' || el.name === 'orto') && dlg.dataset.kind === 'base') baseCellsUpdate();
    else if (el.name === 'mstyle' && dlg.dataset.kind === 'mapstyle') { if (MAP_STYLES.indexOf(el.value) >= 0) setPref('mapStyle', el.value); mapStyleChanged(); }
    else if (el.id === 'm-tshade') { setPref('terrShade', el.checked); mapStyleChanged(); }
    else if (el.id === 'm-tlines') { setPref('terrLines', el.checked); mapStyleChanged(); }
    else if (el.id === 's-nearr') { setPref('nearR', Number(el.value)); syncNear(); }
    else if (el.id === 's-lockdelay') setPref('lockDelay', Number(el.value));
    else if (el.id === 's-bio') {
      var lc = lockCfg();
      if (!lc) return;
      if (!el.checked) { lc.bio = false; setPref('lock', lc); return; }
      // zapnutie sa potvrdí odtlačkom (overí, že funguje)
      var TRb = trackPlugin();
      TRb.bioAuth({ title: t('lockBio'), subtitle: t('appName'), cancel: t('cancel') }).then(function () { lc.bio = true; setPref('lock', lc); toast(t('lockOn')); }, function () { el.checked = false; });
    }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'srch-q') { srchUpdate(); return; }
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
  document.querySelectorAll('#tabs button[data-tab]').forEach(function (b) { b.addEventListener('click', function () { setView(b.dataset.tab); }); });
  $('btn-add').addEventListener('click', function () { if (view === 'tracks') startPlan(); else openEditor(null); });
  $('rec-stop').addEventListener('click', stopRecording);
  $('rec-add').addEventListener('click', function () { openEditor(null, { quick: true }); });
  $('rec-pause').addEventListener('click', function () { if (rec && rec.paused) resumeRec(); else pauseRecording(); });
  $('rec-back').addEventListener('click', openBackDialog);
  $('btn-settings').addEventListener('click', openSettings);
  $('btn-home').addEventListener('click', function () { setView('list'); });

  // Inštalácia PWA
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredInstall = e; $('btn-install').hidden = false; });
  $('btn-install').addEventListener('click', function () {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    deferredInstall.userChoice.finally(function () { deferredInstall = null; $('btn-install').hidden = true; });
  });

  // Zdieľanie z inej appky do bežiacej appky (Android): plugin ohlási nový text, appka si ho vyzdvihne.
  (function () {
    var TR = trackPlugin();
    if (TR && TR.addListener) { try { TR.addListener('shared', function () { checkShared(); }); } catch (e) { /* staršie APK */ } }
  })();

  // Ťuk na sezónnu pripomienku otvorí nálezy z tohto mesiaca.
  (function () {
    var LN = notifPlugin();
    if (LN && LN.addListener) {
      try { LN.addListener('localNotificationActionPerformed', function (ev) { if (ev && ev.notification && ev.notification.extra && ev.notification.extra.kind === 'season') showSeasonList(); }); } catch (e) { /* bez pluginu */ }
    }
  })();

  // Tlačidlo Späť v Androide: zavrie dialóg, potom prejde na zoznam, potom appku minimalizuje.
  var AppP = capPlugin('App');
  if (AppP) {
    AppP.addListener('backButton', function () {
      if (sosDlg.open) closeSos();
      else if (galDlg.open) closeGallery();
      else if ($('cdlg').open) $('cdlg').close();
      else if (locked) AppP.minimizeApp();
      else if (dlg.open) {
        if (dlg.dataset.kind === 'editor' && photoIdx >= 0 && !dlgBody.querySelector('#f-coords')) { showEditor(); return; }
        requestClose();
      }
      else if (view !== 'list') setView('list');
      else AppP.minimizeApp();
    });
  }
  // Pri odchode do pozadia sa sledovanie polohy na mape zastaví (šetrí batériu).
  document.addEventListener('visibilitychange', function () {
    // zámok: po návrate z pozadia (po nastavenom čase)
    if (document.hidden) hiddenAt = Date.now();
    else if (lockCfg() && !locked && hiddenAt && Date.now() - hiddenAt >= lockDelay() * 1000) lockNow();
    else if (locked && lockCfg() && lockCfg().bio && trackPlugin()) setTimeout(tryBio, 300);
    if (document.hidden && mapGps != null) { stopMapGps(); var b = main.querySelector('[data-map="me"]'); if (b) b.classList.remove('on'); }
    // navigácia na mape: po návrate do appky sa poloha znova sleduje
    else if (!document.hidden && mapNav && view === 'map' && geoOk && mapGps == null) { startMapGps(false); var bn = main.querySelector('[data-map="me"]'); if (bn) bn.classList.add('on'); }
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
    lockNow();
    setView('list');
    UTStore.open().then(UTStore.loadState).then(function (raw) {
      state = UT.normalizeState(raw || UT.emptyState());
      return Promise.all([loadTracks(), loadAreas()]).catch(function (e) { console.error(e); }).then(resumeRecording).catch(function (e) { console.error(e); });
    }).then(function () {
      render();
      sweepPhotos();
      setTimeout(autoBackup, 6000);
      // Úvod len pri úplne prvom spustení prázdnej appky (nie pri otvorení skratkou alebo zdieľaním).
      if (!getPref('intro')) {
        if (!state.finds.length && !tracks.length && !locked && !location.search && !dlg.open) openIntro(0);
        else if (state.finds.length || tracks.length) setPref('intro', 1);
      }
      // Miesto zdieľané do appky pri jej spustení (Android cez plugin, PWA cez share_target v manifeste).
      checkShared();
      sharedFromUrl();
      scheduleSeason();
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
