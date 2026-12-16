// Nastaví CACHE v sw.js podľa obsahu appky: node tools/bump_cache.js
// Test (tools/test.js) zlyhá, ak je verzia cache neaktuálna, takže nikdy nezostane stará verzia pre používateľov.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const APP_DIR = path.join(__dirname, '..');
const LANGS = ['sk', 'en', 'es', 'pt', 'de', 'fr', 'it', 'ru', 'tr', 'ja', 'ko', 'zh'];
const FILES = ['index.html', 'boot.js', 'logic.js', 'store.js', 'app.js', 'manifest.webmanifest', 'i18n/core.js', 'fonts/fonts.css', 'THIRD-PARTY-NOTICES.txt', 'LICENSE']
  .concat(LANGS.map(c => 'i18n/' + c + '.js'));
const CACHE_LINE = /const CACHE = '[^']*';/;

function expectedCache() {
  const h = crypto.createHash('sha256');
  FILES.forEach(f => h.update(f + '\n').update(fs.readFileSync(path.join(APP_DIR, f))));
  return 'universal-tracker-' + h.digest('hex').slice(0, 8);
}
function currentCache() {
  const m = /const CACHE = '([^']*)';/.exec(fs.readFileSync(path.join(APP_DIR, 'sw.js'), 'utf8'));
  return m ? m[1] : null;
}
function bump() {
  const swPath = path.join(APP_DIR, 'sw.js');
  const sw = fs.readFileSync(swPath, 'utf8');
  if (!CACHE_LINE.test(sw)) throw new Error('V sw.js chýba riadok const CACHE = ...');
  const next = expectedCache();
  fs.writeFileSync(swPath, sw.replace(CACHE_LINE, "const CACHE = '" + next + "';"));
  return next;
}
module.exports = { expectedCache, currentCache, FILES };
if (require.main === module) console.log('CACHE nastavená na ' + bump());
