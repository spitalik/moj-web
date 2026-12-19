/* Kontrola rozpoznávania výšky tónu (pitch.js) na umelých zvukoch.
   Spustenie (z priečinka universal-tuner-app):  node tools/test.js
   Na konci spustí aj scenárový test appky (tools/test-app.js). */
'use strict';
const assert = require('assert');
const P = require('../pitch.js');

let ok = 0;
function t(nazov, fn) {
  try { fn(); ok++; } catch (e) { console.error(`✗ ${nazov}\n  ${e.message}`); process.exitCode = 1; }
}

/* Tón ako zo struny: harmonické s klesajúcou silou. harm: pole amplitúd 1., 2., 3. … harmonickej. */
function tone(hz, opts) {
  opts = opts || {};
  const sr = opts.sr || 48000, n = opts.n || 8192, harm = opts.harm || [1, 0.6, 0.4, 0.25, 0.15, 0.1];
  const noise = opts.noise || 0, amp = opts.amp || 0.3;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let h = 0; h < harm.length; h++) v += harm[h] * Math.sin(2 * Math.PI * hz * (h + 1) * i / sr + h);
    out[i] = amp * v / harm.length + noise * rnd();
  }
  return out;
}
const near = (hz, want, maxCents) => Math.abs(P.cents(hz, want)) <= maxCents;

t('názvy tónov: anglické, slovenské, s béčkami', () => {
  assert.strictEqual(P.label(69), 'A4');
  assert.strictEqual(P.label(40), 'E2');
  assert.strictEqual(P.label(59), 'B3');
  assert.strictEqual(P.label(59, { notation: 'sk' }), 'H3');
  assert.strictEqual(P.label(58), 'A♯3');
  assert.strictEqual(P.label(58, { notation: 'sk' }), 'B3');
  assert.strictEqual(P.label(58, { accidental: 'flat' }), 'B♭3');
  assert.strictEqual(P.label(61, { accidental: 'flat' }), 'D♭4');
  assert.strictEqual(P.label(23), 'B0');
});

t('zápis tónov a frekvencie', () => {
  assert.strictEqual(P.parseNote('A4'), 69);
  assert.strictEqual(P.parseNote('F#3'), 54);
  assert.strictEqual(P.parseNote('Bb1'), 34);
  assert.strictEqual(P.parseNote('B0'), 23);
  assert.strictEqual(P.parseNote('H4'), null);
  assert.ok(Math.abs(P.midiToHz(40) - 82.4069) < 0.001);
  assert.ok(Math.abs(P.midiToHz(69, 442) - 442) < 1e-9);
  const n = P.noteOf(445);
  assert.strictEqual(n.midi, 69);
  assert.ok(Math.abs(n.cents - 19.56) < 0.05, 'centy ' + n.cents);
});

t('každý nástroj má platné struny', () => {
  P.INSTRUMENTS.forEach(i => i.tunings.forEach(tu => {
    assert.ok(tu.notes.length >= 3, i.id + '/' + tu.id);
    tu.notes.forEach(m => assert.ok(Number.isInteger(m) && m >= 20 && m <= 96, i.id + '/' + tu.id + ' ' + m));
  }));
  const cim = P.INSTRUMENTS.find(i => i.id === 'cimbal').tunings[0].notes;
  assert.strictEqual(cim.length, 51);
  assert.strictEqual(P.label(cim[0]) + '–' + P.label(cim[50]), 'D2–E6');
  const g = P.INSTRUMENTS.find(i => i.id === 'guitar').tunings[0].notes;
  assert.deepStrictEqual(g, [40, 45, 50, 55, 59, 64]);
});

t('čistý sínus 440 Hz', () => {
  const r = P.detect(tone(440, { harm: [1] }), 48000, P.rangeFor([69]));
  assert.ok(r && near(r.hz, 440, 0.5), JSON.stringify(r));
  assert.ok(r.clarity > 0.9);
});

t('všetky struny gitary, basy, huslí a ukulele do 1 centu (48 aj 44,1 kHz)', () => {
  [48000, 44100].forEach(sr => {
    ['guitar', 'bass', 'violin', 'ukulele', 'cello', 'banjo', 'cimbal'].forEach(id => {
      const ins = P.INSTRUMENTS.find(i => i.id === id);
      ins.tunings.forEach(tu => {
        const range = P.rangeFor(tu.notes);
        tu.notes.forEach(m => {
          const hz = P.midiToHz(m);
          const r = P.detect(tone(hz, { sr }), sr, range);
          assert.ok(r && near(r.hz, hz, 1), `${id}/${tu.id} ${P.label(m)} ${sr}: ${r && r.hz} namiesto ${hz}`);
        });
      });
    });
  });
});

t('rozladená struna (o 30 centov nižšie) sa zmeria presne', () => {
  const hz = P.midiToHz(45) * Math.pow(2, -30 / 1200);
  const r = P.detect(tone(hz), 48000, P.rangeFor([40, 64]));
  const c = P.nearestString(r.hz, [40, 45, 50, 55, 59, 64]);
  assert.strictEqual(c.index, 1);
  assert.ok(Math.abs(c.cents + 30) < 1, 'centy ' + c.cents);
});

t('chýbajúci základný tón (malý mikrofón) – stále správna výška, nie oktáva', () => {
  const hz = P.midiToHz(28);                    // E1 basgitary, 41,2 Hz
  const r = P.detect(tone(hz, { harm: [0, 1, 0.8, 0.6, 0.4, 0.3] }), 48000, P.rangeFor([28, 43]));
  assert.ok(r && near(r.hz, hz, 2), 'namerané ' + (r && r.hz));
});

t('tón so šumom', () => {
  const r = P.detect(tone(196, { noise: 0.05 }), 48000, P.rangeFor([55, 76]));
  assert.ok(r && near(r.hz, 196, 3), 'namerané ' + (r && r.hz));
});

t('šum a ticho nie sú tón', () => {
  const noise = tone(100, { harm: [0], noise: 0.5 });
  assert.strictEqual(P.detect(noise, 48000, P.rangeFor([40, 64])), null);
  assert.strictEqual(P.detect(new Float32Array(8192), 48000, P.rangeFor([40, 64])), null);
  assert.strictEqual(P.levelDb(new Float32Array(10)), -100);
  assert.ok(Math.abs(P.levelDb(new Float32Array(100).fill(0.1)) + 20) < 0.01);
});

t('chromatický rozsah: od 30 Hz po 2000 Hz', () => {
  [30.87, 55, 261.63, 1046.5, 1975.5].forEach(hz => {
    const r = P.detect(tone(hz, { n: 8192 }), 48000, P.rangeFor(null));
    assert.ok(r && near(r.hz, hz, 2), hz + ': ' + (r && r.hz));
  });
});

t('najbližšia struna a rovnaké struny', () => {
  assert.strictEqual(P.nearestString(84, [40, 45, 50, 55, 59, 64].map(m => m)).index, 0);
  assert.strictEqual(P.nearestString(P.midiToHz(64), [64, 64, 69]).index, 0);
  assert.strictEqual(P.nearestString(100, []), null);
});

t('vyhladenie: medián, osamotený skok, podržanie po stíchnutí', () => {
  const tr = new P.Tracker();
  assert.strictEqual(tr.feed(0, { hz: 110 }), null);            // prvé odčítanie ešte nestačí
  assert.ok(near(tr.feed(50, { hz: 110.2 }).hz, 110.1, 0.5));
  tr.feed(100, { hz: 110.1 });
  const glitch = tr.feed(150, { hz: 220 });                     // oktávový skok raz = chyba
  assert.ok(near(glitch.hz, 110.1, 2) && !glitch.live);
  const back = tr.feed(200, { hz: 110 });
  assert.ok(back.live && near(back.hz, 110.1, 2));
  tr.feed(250, null);
  assert.ok(tr.feed(800, null) && !tr.feed(800, null).live);    // podržané
  assert.strictEqual(tr.feed(200 + P.HOLD_MS + 10, null), null); // po chvíli zmizne
  // nový tón po dvoch zhodných odčítaniach
  tr.feed(3000, { hz: 147 }); const r = tr.feed(3050, { hz: 147.1 });
  assert.ok(r.live && near(r.hz, 147.05, 1));
  tr.feed(3100, { hz: 196 }); const s = tr.feed(3150, { hz: 196.2 });
  assert.ok(s.live && near(s.hz, 196.1, 1), 'prepnutie na nový tón');
});

t('oktáva pri zvolenej strune sa prepočíta, iné odchýlky nie', () => {
  const f = P.foldOctave(1205);
  assert.ok(Math.abs(f.cents - 5) < 1e-9 && f.octaves === 1);
  assert.strictEqual(P.foldOctave(-2390).octaves, -2);
  assert.deepStrictEqual(P.foldOctave(500), { cents: 500, octaves: 0 });     // kvarta ostane kvartou
  assert.strictEqual(P.foldOctave(1350).octaves, 0);                         // ďaleko od oktávy
});

t('temperovanie: rovnomerné = 0, čisté E v C dur −13,7 ¢, tónina posúva tabuľku', () => {
  assert.strictEqual(P.temperOffset(64, 'equal', 0), 0);
  assert.strictEqual(P.temperOffset(64, 'just', 0), -13.7);
  assert.strictEqual(P.temperOffset(66, 'just', 2), -13.7);                  // F♯ v D dur
  assert.strictEqual(P.temperOffset(60, 'meantone', 0), 0);
  assert.strictEqual(P.temperOffset(64, 'nic', 0), 0);
  assert.ok(Math.abs(P.cents(P.tempHz(64, 440, 'just', 0), P.midiToHz(64)) + 13.7) < 1e-6);
  P.TEMPERAMENTS.forEach(t => assert.ok(t.off.length === 12 && t.off[0] === 0 && t.off.every(v => Math.abs(v) < 30), t.id));
  // najbližšia struna podľa temperovaných frekvencií
  assert.strictEqual(P.nearestString(P.tempHz(64, 440, 'just', 0), [60, 64, 67], 440, m => P.tempHz(m, 440, 'just', 0)).cents < 1e-6, true);
});

t('kalibrácia A4 a intonácia', () => {
  assert.deepStrictEqual(P.calibrateA4(442), { a4: 442, midi: 69 });
  assert.strictEqual(P.calibrateA4(P.midiToHz(60, 443)).a4, 443);             // C4 z klavíra ladeného na 443
  assert.strictEqual(P.calibrateA4(P.midiToHz(40, 430)).a4, 430);
  // o poltón nižšie (415 Hz) sa od iného tónu pri 440 Hz rozlíšiť nedá – meria sa len ±štvrť tónu
  assert.strictEqual(P.calibrateA4(P.midiToHz(40, 415)).a4, 440);
  assert.strictEqual(P.intonation(164.8, 164.8 * Math.pow(2, 2 / 1200)).verdict, 'ok');
  assert.strictEqual(P.intonation(164.8, 164.8 * Math.pow(2, 8 / 1200)).verdict, 'sharp');
  assert.strictEqual(P.intonation(164.8, 164.8 * Math.pow(2, -8 / 1200)).verdict, 'flat');
});

t('nové nástroje: 12-strunová gitara, tenorové bendžo, viola da gamba, mandola', () => {
  const tu = (i, t) => P.INSTRUMENTS.find(x => x.id === i).tunings.find(x => x.id === t).notes.map(m => P.label(m)).join(' ');
  assert.strictEqual(tu('guitar12', 'std'), 'E3 E2 A3 A2 D4 D3 G4 G3 B3 B3 E4 E4');
  assert.strictEqual(tu('tbanjo', 'irish'), 'G2 D3 A3 E4');
  assert.strictEqual(tu('gamba', 'bass'), 'D2 G2 C3 E3 A3 D4');
  assert.strictEqual(tu('mandolin', 'mcello'), 'C2 G2 D3 A3');
  assert.strictEqual(tu('bass', 'std5c'), 'E1 A1 D2 G2 C3');
  assert.ok(P.FRETTED.includes('guitar12') && !P.FRETTED.includes('violin'));
});

// ---- spektrum: ladenie v hluku, kontrola akordu ----
function mix(parts, n, noise) {
  const sr = 48000, out = new Float32Array(n);
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let i = 0; i < n; i++) {
    let v = 0;
    parts.forEach((p, s) => (p.harm || [1, 0.6, 0.4, 0.25, 0.15]).forEach((h, k) => { v += p.amp * h * Math.sin(2 * Math.PI * p.hz * (k + 1) * i / sr + k + s); }));
    out[i] = v + (noise || 0) * rnd();
  }
  return out;
}
t('ladenie v hluku: struna E2 popri hlasnejšom cudzom tóne a šume', () => {
  const e2 = P.midiToHz(40), buf = mix([{ hz: e2 * Math.pow(2, -20 / 1200), amp: 0.05 }, { hz: 392, amp: 0.3, harm: [1] }], 16384, 0.2);
  const y = P.detect(buf.subarray(0, 8192), 48000, { minHz: 60, maxHz: 500 });
  assert.ok(!y || !near(y.hz, e2, 100), 'bežný detektor počuje cudzí tón');
  const r = P.specPitch(buf, 48000, e2);
  assert.ok(r && Math.abs(P.cents(r.hz, e2) + 20) < 4, 'v hluku: ' + (r && P.cents(r.hz, e2)));
  // len šum a cudzí tón: nič
  assert.strictEqual(P.specPitch(mix([{ hz: 392, amp: 0.3, harm: [1] }], 16384, 0.3), 48000, e2), null);
  assert.strictEqual(P.specPitch(mix([], 16384, 0.3), 48000, P.midiToHz(64)), null);
  // vysoká struna a struna ďaleko od cieľa (mimo ±5 poltónov) sa nenájde
  const e4 = P.specPitch(mix([{ hz: P.midiToHz(64) * Math.pow(2, 12 / 1200), amp: 0.05 }], 16384, 0.1), 48000, P.midiToHz(64));
  assert.ok(e4 && Math.abs(P.cents(e4.hz, P.midiToHz(64)) - 12) < 3);
});

t('kontrola akordu: prázdne struny naraz, struny v oktáve sa nedajú odlíšiť', () => {
  const open = [40, 45, 50, 55, 59, 64].map(m => P.midiToHz(m));
  const det = open.map((f, i) => f * Math.pow(2, [0, 30, 0, -22, 0, 8][i] / 1200));
  const r = P.chordCheck(mix(det.map(hz => ({ hz, amp: 0.03 })), 32768, 0.004), 48000, open);
  [0, 30, 0, -22, 0, 8].forEach((c, i) => assert.ok(r[i] && Math.abs(r[i].cents - c) < 3, 'struna ' + i + ': ' + JSON.stringify(r[i])));
  // E dur (E2 H2 E3 G♯3 H3 E4): E3, H3 a E4 znejú v oktáve s nižšími strunami
  const e = [40, 47, 52, 56, 59, 64].map(m => P.midiToHz(m));
  const re = P.chordCheck(mix(e.map(hz => ({ hz, amp: 0.03 })), 32768, 0.004), 48000, e);
  assert.ok(Math.abs(re[0].cents) < 3 && Math.abs(re[3].cents) < 3 && re[2].unknown && re[5].unknown);
  // ticho: nič sa nenameria; tlmená struna (0 Hz) je null
  assert.deepStrictEqual(P.chordCheck(mix([], 32768, 0.001), 48000, [0, 110, 220]).map(x => x && !x.unknown ? 1 : 0), [0, 0, 0]);
});

t('hmaty akordov: gitara, ukulele, vlastné ladenie', () => {
  const v = (open, root, type) => P.voicings(open, root, type).map(x => x.frets.map(f => f < 0 ? 'x' : f).join(''));
  const g = [40, 45, 50, 55, 59, 64];
  assert.strictEqual(v(g, 0, 'maj')[0], 'x32010');
  assert.strictEqual(v(g, 7, 'maj')[0], '320003');
  assert.strictEqual(v(g, 4, 'maj')[0], '022100');
  assert.strictEqual(v(g, 9, 'm')[0], 'x02210');
  assert.strictEqual(v(g, 5, 'maj')[0], '133211');
  assert.strictEqual(v(g, 2, 'maj')[0], 'xx0232');
  assert.strictEqual(v(g, 9, '7')[0], 'x02020');
  assert.strictEqual(v([67, 60, 64, 69], 0, 'maj')[0], '0003');
  assert.strictEqual(v([67, 60, 64, 69], 7, '7')[0], '0212');
  // každý hmat obsahuje len tóny akordu, zmestí sa do 4 pražcov a na 4 prsty
  Object.keys(P.CHORDS).forEach(type => { for (let root = 0; root < 12; root++) P.voicings(g, root, type).forEach(x => {
    const pcs = P.CHORDS[type].map(i => (root + i) % 12), fr = x.frets.filter(f => f > 0);
    assert.ok(x.frets.every((f, i) => f < 0 || pcs.includes((g[i] + f) % 12)), type + root);
    assert.ok(!fr.length || Math.max(...fr) - Math.min(...fr) <= 3, 'rozpätie ' + type + root);
    assert.ok(x.fingers <= 4);
  }); assert.ok(P.voicings(g, 0, type).length > 0, type); });
  assert.deepStrictEqual(P.voicings(g, 0, 'zle'), []);
  assert.deepStrictEqual(P.voicings([40, 45], 0, 'maj'), []);
});

t('rozpoznanie nástroja podľa zahraných strún', () => {
  const list = [{ notes: [40, 45, 50, 55, 59, 64] }, { notes: [67, 60, 64, 69] }, { notes: [55, 62, 69, 76] }, { notes: [55, 62, 69, 76] }];
  const hz = (m, c) => P.midiToHz(m) * Math.pow(2, (c || 0) / 1200);
  assert.strictEqual(P.guessTuning([hz(67), hz(60, 20), hz(64, -15)], list, 440), 1);
  assert.strictEqual(P.guessTuning([hz(55), hz(62), hz(76)], list, 440), 2, 'pri zhode vyhrá prvý v poradí');
  assert.strictEqual(P.guessTuning([hz(40), hz(45), hz(61)], list, 440), -1, 'tón, ktorý nesedí nikam');
  assert.strictEqual(P.guessTuning([hz(64), hz(64, 30)], [{ notes: [40, 64] }], 440), -1, 'dva tóny nemôžu sedieť na tú istú strunu');
});

console.log(`Detektor tónu: ${ok} testov prešlo`);

console.log('Appka:');
require('./test-app.js');
