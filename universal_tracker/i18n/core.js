/* Spitalik Universal Tracker – jadro prekladov. Slovníky sú v i18n/<kód>.js a registrujú sa cez add().
   Chýbajúci kľúč sa dopĺňa zo slovenčiny (zdrojový jazyk), inak sa vráti samotný kľúč. */
(function (root) {
  'use strict';

  var dicts = {};
  var ORDER = ['sk', 'en', 'es', 'pt', 'de', 'fr', 'it', 'ru', 'tr', 'ja', 'ko', 'zh'];
  var DEFAULT = 'en';
  var active = 'sk';

  function add(code, dict) { dicts[code] = dict; }
  function setLang(code) { if (dicts[code]) active = code; return active; }
  function lang() { return active; }

  // {name} v texte sa nahradí hodnotou z vars.name
  function t(key, vars) {
    var dict = dicts[active] || {};
    var s = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : null;
    if (s == null && dicts.sk && Object.prototype.hasOwnProperty.call(dicts.sk, key)) s = dicts.sk[key];
    if (s == null) s = key;
    if (vars) s = String(s).replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
    return s;
  }

  function info(code) {
    var d = dicts[code] || {};
    return { code: code, flag: d._flag || '', name: d._name || code, htmlLang: d._htmlLang || code };
  }
  function languages() { return ORDER.filter(function (c) { return !!dicts[c]; }).map(info); }

  // Jazyk telefónu (prehliadača) pri prvom spustení: prvý podporovaný z preferovaných jazykov
  // ("de-AT" → de, "zh-Hant-TW" → zh), inak angličtina. Uloženú voľbu používateľa nenahrádza – volá sa len bez nej.
  function detect(prefs) {
    var nav = typeof navigator !== 'undefined' ? navigator : {};
    if (!prefs) prefs = nav.languages && nav.languages.length ? nav.languages : [nav.language || ''];
    for (var i = 0; i < prefs.length; i++) {
      var p = String(prefs[i] || '').toLowerCase();
      for (var j = 0; j < ORDER.length; j++) {
        var c = ORDER[j];
        if (dicts[c] && (p === c || p.indexOf(c + '-') === 0)) return c;
      }
    }
    return DEFAULT;
  }

  var api = { add: add, setLang: setLang, lang: lang, t: t, info: info, languages: languages, detect: detect, ORDER: ORDER, DEFAULT: DEFAULT, dicts: dicts };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UTI18N = api;
})(typeof self !== 'undefined' ? self : this);
