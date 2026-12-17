/* Kontrola rozpoznávania chrápania a hluku (sound.js) na umelých zvukoch.
   Spustenie (z priečinka sleep-detective):  node tools/test.js
   Na konci spustí aj scenárový test appky (tools/test-app.js). */
'use strict';
const assert = require('assert');
const S = require('../sound.js');

let ok = 0;
function t(nazov, fn) {
  try { fn(); ok++; } catch (e) { console.error(`✗ ${nazov}\n  ${e.message}`); process.exitCode = 1; }
}

/* Vyrobí noc: snímky každých 100 ms, ticho -60 dB. sounds: [{ at, dur, db, low }] v ms. */
function night(lengthMs, sounds, opts) {
  opts = opts || {};
  const d = new S.Detector({ sensitivity: opts.sensitivity });
  const out = [];
  for (let t = 0; t <= lengthMs; t += 100) {
    if (opts.skip && t > opts.skip[0] && t < opts.skip[1]) continue;
    let db = typeof opts.base === 'function' ? opts.base(t) : -60, low = 0.3, f0 = 0;
    for (const s of sounds) if (t >= s.at && t < s.at + s.dur) { db = s.db; low = s.low; f0 = typeof s.f0 === 'function' ? s.f0(t) : s.f0 || 0; }
    const r = d.feed(t, db, low, f0);
    if (r) out.push(r);
  }
  d.flush(lengthMs);
  return { d, out, sum: d.summary(lengthMs) };
}
const breaths = (from, count, every, dur, db, low) => Array.from({ length: count }, (_, i) => ({ at: from + i * every, dur, db, low }));

t('ticho nevytvorí žiadny zvuk', () => {
  const { sum } = night(10 * 60000, []);
  assert.strictEqual(sum.noise, 0);
  assert.strictEqual(sum.snoreMin, 0);
  assert.strictEqual(sum.loudest, null);
});

t('hlboké zvuky v rytme dychu sú chrápanie', () => {
  const { d, sum } = night(5 * 60000, breaths(60000, 30, 4000, 1200, -35, 0.8));
  assert.ok(d.events.length === 30, 'počet zvukov ' + d.events.length);
  assert.ok(d.events.every(e => e.kind === 'snore'), 'nie všetko je chrápanie');
  assert.strictEqual(sum.episodes, 1);
  assert.strictEqual(sum.snoreMin, 2);          // 29 × 4 s + 1,2 s ≈ 1,95 min
  assert.strictEqual(sum.noise, 0);
});

t('dve ojedinelé hlboké zvuky nie sú chrápanie', () => {
  const { sum } = night(3 * 60000, [{ at: 20000, dur: 1000, db: -35, low: 0.8 }, { at: 80000, dur: 1000, db: -35, low: 0.8 }]);
  assert.strictEqual(sum.snoreMin, 0);
  assert.strictEqual(sum.noise, 2);
});

t('vysoké zvuky v rytme (napr. kvapkanie) nie sú chrápanie', () => {
  const { sum } = night(3 * 60000, breaths(10000, 20, 4000, 800, -35, 0.2));
  assert.strictEqual(sum.snoreMin, 0);
  assert.strictEqual(sum.noise, 20);
});

t('buchnutie dverí je hluk a najhlasnejší moment', () => {
  const { sum } = night(10 * 60000, breaths(60000, 10, 4000, 1000, -38, 0.8).concat([{ at: 400000, dur: 300, db: -15, low: 0.4 }]));
  assert.strictEqual(sum.noise, 1);
  assert.strictEqual(sum.loudest.kind, 'noise');
  assert.strictEqual(sum.loudest.t, 400000);
  assert.ok(sum.loudest.peak > 40);
});

t('zapnutý ventilátor sa po chvíli stane novým tichom', () => {
  // od 2. minúty trvalý šum o 20 dB hlasnejší
  const { sum, d } = night(15 * 60000, [], { base: t => (t < 120000 ? -60 : -40) });
  assert.ok(sum.noise <= 1, 'ventilátor vytvoril ' + sum.noise + ' zvukov');
  assert.ok(d.floor > -45, 'hladina ticha sa neprispôsobila: ' + d.floor);
  // a chrápanie nad ventilátorom sa stále rozpozná
  const r = night(15 * 60000, breaths(400000, 20, 4000, 1200, -25, 0.8), { base: t => (t < 120000 ? -60 : -40) });
  assert.ok(r.sum.snoreMin >= 1, 'chrápanie nad ventilátorom: ' + r.sum.snoreMin);
});

t('citlivosť: tichý zvuk zachytí len vysoká citlivosť', () => {
  const s = [{ at: 30000, dur: 1000, db: -52, low: 0.4 }];
  assert.strictEqual(night(60000, s, { sensitivity: 'low' }).sum.noise, 0);
  assert.strictEqual(night(60000, s, { sensitivity: 'medium' }).sum.noise, 0);
  assert.strictEqual(night(60000, s, { sensitivity: 'high' }).sum.noise, 1);
});

t('prerušený záznam (zamknutý telefón) sa zaznamená', () => {
  const { sum } = night(10 * 60000, [], { skip: [120000, 240000] });
  assert.strictEqual(sum.gapMin, 2);
});

t('časová os po 5 minútach', () => {
  const { sum } = night(20 * 60000, breaths(6 * 60000, 30, 4000, 1200, -35, 0.8).concat([{ at: 16 * 60000, dur: 500, db: -20, low: 0.3 }]));
  assert.strictEqual(sum.timeline.length, 4);
  assert.ok(sum.timeline[1].snore > 100, 'chrápanie v 2. úseku');
  assert.strictEqual(sum.timeline[3].noise, 1);
  assert.strictEqual(sum.timeline[0].snore + sum.timeline[0].noise, 0);
});

t('podiel nízkych frekvencií a hlasitosť', () => {
  const fft = 2048, rate = 48000, bins = new Float32Array(fft / 2).fill(-120);
  bins[Math.round(200 / (rate / fft))] = -20;        // energia len pri 200 Hz
  assert.ok(S.lowRatio(bins, rate, fft) > 0.99);
  bins.fill(-120); bins[Math.round(2000 / (rate / fft))] = -20;
  assert.ok(S.lowRatio(bins, rate, fft) < 0.01);
  assert.ok(Math.abs(S.levelDb(new Float32Array(1000).fill(0.1)) - -20) < 0.01);
  assert.strictEqual(S.levelDb(new Float32Array(10)), -100);
});

t('spektrum priamo z mikrofónu (bez Web Audio): tón na správnom mieste, chrápanie vs. pískanie', () => {
  const n = 2048, rate = 48000, out = new Float32Array(n / 2);
  const tone = (hz, amp) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin(2 * Math.PI * hz * i / rate));
  S.spectrumDb(tone(1500, 0.5), out);
  const peak = out.indexOf(Math.max(...out));
  assert.ok(Math.abs(peak - 1500 / (rate / n)) <= 1, 'vrchol na ' + peak);
  // ako AnalyserNode: amplitúda 0,5 s Blackmanovým oknom ≈ 20·log10(0,5·0,42/2) ≈ −19,6 dB
  assert.ok(Math.abs(out[peak] - -19.6) < 1.5, 'úroveň ' + out[peak]);
  assert.ok(S.lowRatio(S.spectrumDb(tone(150, 0.1), out), rate, n) > 0.95, 'nízky tón');
  assert.ok(S.lowRatio(S.spectrumDb(tone(2500, 0.1), out), rate, n) < 0.05, 'vysoký tón');
  S.spectrumDb(new Float32Array(n), out);
  assert.ok(out.every(v => v === -200), 'ticho');
});

// noc z akcelerometra: 30 s epochy, šum telefónu na matraci okolo 0,004 m/s²
function motionNight(fn, hours) {
  const start = Date.UTC(2027, 0, 1, 22, 0), e = [];
  for (let i = 0; i < hours * 120; i++) {
    const quiet = { act: 0.003 + (i % 7) * 0.0003, peak: 0.02 + (i % 5) * 0.002, tilt: 0.2 };
    e.push(Object.assign({ t: start + i * 30000 }, quiet, fn(i) || {}));
  }
  return { start, e, end: start + hours * 3600000 };
}
const MOVE = { act: 0.08, peak: 0.6, tilt: 2 };
t('pohyb: zaspávanie, jedno prebudenie, otočenie v spánku a vstávanie', () => {
  const n = motionNight(i => {
    if (i < 40 && i % 2 === 0) return MOVE;                 // prvých 20 min sa prehadzuje
    if (i === 240) return MOVE;                              // otočenie v spánku (jedna epocha) – nie je prebudenie
    if (i >= 360 && i < 376) return MOVE;                    // 8 minút hore o tretej
    if (i >= 940) return i === 950 ? Object.assign({}, MOVE, { tilt: 70 }) : MOVE;   // ráno vstáva, zdvihne telefón
  }, 8);
  const m = S.motionSummary(n.e, n.start, n.end);
  assert.ok(m && !m.still, 'telefón na posteli vyhodnotený ako mimo postele');
  assert.ok(m.latencyMin >= 18 && m.latencyMin <= 24, 'zaspávanie ' + m.latencyMin);
  assert.strictEqual(m.wakes, 1, 'prebudenia ' + m.wakes);
  assert.ok(Math.abs((m.final - n.start) / 60000 - 470) <= 3, 'koniec spánku ' + (m.final - n.start) / 60000);
  assert.ok(m.sleepMin >= 430 && m.sleepMin <= 445, 'spánok ' + m.sleepMin);
  assert.strictEqual(m.ups, 1, 'zdvihnutie telefónu');
  assert.strictEqual(m.act.length, 96);
  assert.ok(m.act[0] >= 4 && m.act[48] === 0, 'pohyb po 5 minútach');
});
t('pohyb: telefón na stolíku (takmer bez pohybu) a príliš krátky záznam', () => {
  const n = motionNight(() => null, 7);
  const m = S.motionSummary(n.e, n.start, n.end);
  assert.ok(m.still && !('onset' in m), 'telefón mimo postele dal odhad spánku');
  assert.strictEqual(S.motionSummary(n.e.slice(0, 30), n.start, n.end), null);
  assert.strictEqual(S.motionSummary([{ t: 'x' }, null, 5], 0, 1), null, 'nezmysly');
});

// ---- rozprávanie zo spánku ----
// slová: znelé snímky s meniacou sa výškou hlasu (melódia vety), medzi slovami krátke pauzy
const speech = (from, words, f0) => Array.from({ length: words }, (_, i) => ({ at: from + i * 2500, dur: 2000, db: -38, low: 0.5,
  f0: f0 || (t => (t % 700 < 150 ? 0 : 130 + 30 * Math.sin(t / 400))) }));

t('rozprávanie: veta je jedna epizóda reči, nie hluk ani chrápanie', () => {
  const { d, sum } = night(5 * 60000, speech(60000, 4));
  assert.ok(d.events.length === 4 && d.events.every(e => e.kind === 'talk'), d.events.map(e => e.kind).join());
  assert.strictEqual(sum.talk, 1);
  assert.ok(sum.talkSec >= 7 && sum.talkSec <= 9, 'sekundy reči ' + sum.talkSec);
  assert.strictEqual(sum.noise, 0);
  assert.strictEqual(sum.snoreMin, 0);
  assert.strictEqual(sum.timeline[0].talk, sum.talkSec);
  assert.strictEqual(sum.loudest.kind, 'talk');
  assert.strictEqual(d.kindAt(60000), 'talk');
});

t('rozprávanie: dve vety s dlhou pauzou sú dve epizódy', () => {
  const { sum } = night(10 * 60000, speech(60000, 2).concat(speech(200000, 3)));
  assert.strictEqual(sum.talk, 2);
  assert.ok(sum.timeline[0].talk > 0 && sum.timeline[0].talk === sum.talkSec, 'časová os reči');
});

t('rozprávanie: stály tón (chladnička, 100 Hz) ani krátky znelý zvuk nie sú reč', () => {
  const hum = night(3 * 60000, [{ at: 30000, dur: 3000, db: -40, low: 0.7, f0: 100 }]);
  assert.strictEqual(hum.sum.talk, 0);
  assert.strictEqual(hum.sum.noise, 1);
  const short = night(3 * 60000, [{ at: 30000, dur: 300, db: -40, low: 0.4, f0: t => 120 + (t % 300) / 3 }]);
  assert.strictEqual(short.sum.talk, 0, 'krátky zvuk');
  const unvoiced = night(3 * 60000, [{ at: 30000, dur: 3000, db: -40, low: 0.3 }]);
  assert.strictEqual(unvoiced.sum.talk, 0, 'šum bez hlasu');
});

t('rozprávanie: chrápanie s pravidelným tónom ostane chrápaním, reč sériu preruší', () => {
  const steady = night(5 * 60000, breaths(60000, 20, 4000, 1200, -35, 0.8).map(b => Object.assign(b, { f0: 95 })));
  assert.ok(steady.sum.snoreMin >= 1 && steady.sum.talk === 0, 'chrápanie so stálym tónom: ' + steady.sum.snoreMin + ' / ' + steady.sum.talk);
  // dva nádychy, potom veta, potom dva nádychy: z ani jednej dvojice nie je séria chrápania
  const mixed = night(5 * 60000, breaths(60000, 2, 4000, 1200, -35, 0.8).concat(speech(68500, 1), breaths(71500, 2, 4000, 1200, -35, 0.8)));
  assert.strictEqual(mixed.sum.talk, 1);
  assert.strictEqual(mixed.sum.snoreMin, 0);
  assert.strictEqual(mixed.sum.episodes, 0);
  // nezmyselná výška hlasu sa ignoruje
  const bad = night(60000, [{ at: 10000, dur: 3000, db: -40, low: 0.4, f0: t => [NaN, -5, 5000, Infinity][t % 4] }]);
  assert.strictEqual(bad.sum.talk, 0);
});

t('rozprávanie: znelé chrápanie (85–120 Hz so skokmi o oktávu, ako v skutočnej noci) nie je reč', () => {
  // výdych 1,8 s každých 5 s; výška hlasu kolíše 85–115 Hz a občas skočí o oktávu (230–250 Hz)
  const f0 = t => { const k = Math.floor(t / 100) % 9; return [0, 88, 95, 104, 112, 236, 98, 0, 250][k]; };
  const { sum, d } = night(10 * 60000, breaths(60000, 40, 5000, 1800, -35, 0.7).map(b => Object.assign(b, { f0 })));
  assert.strictEqual(sum.talk, 0, 'znelé chrápanie označené ako reč: ' + sum.talk);
  assert.ok(sum.snoreMin >= 3, 'chrápanie: ' + sum.snoreMin);
  assert.ok(d.events.every(e => d.kindAt(e.start) === 'snore'), 'druhy: ' + d.events.map(e => d.kindAt(e.start)).join());
  // slovo s melódiou tesne pri chrápaní (do 30 s) sa neráta; to isté o 2 minúty neskôr áno
  const near = night(10 * 60000, breaths(60000, 10, 5000, 1800, -35, 0.7).concat(speech(120000, 2)));
  assert.strictEqual(near.sum.talk, 0, 'reč tesne po chrápaní');
  const far = night(10 * 60000, breaths(60000, 10, 5000, 1800, -35, 0.7).concat(speech(250000, 2)));
  assert.strictEqual(far.sum.talk, 1, 'reč 2 minúty po chrápaní');
  assert.ok(far.sum.snoreMin >= 0 && far.sum.episodes === 1);
  // osamotený výdych chrápania (skutočná noc 13. 12.): 0,8 s, znelý 93–178 Hz, takmer všetka energia pod 500 Hz
  const lone = night(10 * 60000, [{ at: 200000, dur: 800, db: -45, low: 0.97, f0: t => [130, 119, 95, 93, 0, 175, 160, 0][Math.floor(t / 100) % 8] }]);
  assert.strictEqual(lone.sum.talk, 0, 'osamotený hlboký výdych označený ako reč');
  assert.strictEqual(lone.sum.noise, 1);
});

t('rozprávanie: budík (tón okolo 1,2 kHz, YIN v ňom nájde skákajúce podtóny) nie je reč', () => {
  // skutočné ráno 17. 12.: 13 s hlasno, pod 500 Hz 0–8 % energie, „výška hlasu“ 131–393 Hz
  const f0 = t => [196, 0, 166, 393, 0, 131, 392, 167, 0, 332][Math.floor(t / 100) % 10];
  const { sum, d } = night(10 * 60000, [{ at: 300000, dur: 13000, db: -18, low: 0.03, f0 }]);
  assert.strictEqual(sum.talk, 0, 'budík označený ako reč');
  assert.strictEqual(sum.noise, 1);
  assert.strictEqual(sum.loudest.kind, 'noise');
  assert.strictEqual(d.kindAt(300000), 'noise');
});

t('výška hlasu (YIN): samohláska, šum, hukot a pípanie pri 16 aj 48 kHz', () => {
  let seed = 3; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
  const reson = (x, sr, f, bw) => {
    const r = Math.exp(-Math.PI * bw / sr), c = 2 * r * Math.cos(2 * Math.PI * f / sr), q = -r * r, y = new Float64Array(x.length);
    for (let i = 0; i < x.length; i++) y[i] = x[i] + c * (y[i - 1] || 0) + q * (y[i - 2] || 0);
    let m = 0; for (const v of y) m = Math.max(m, Math.abs(v));
    return Float32Array.from(y, v => v / m * 0.3);
  };
  [16000, 48000].forEach(sr => {
    const n = sr <= 16000 ? 512 : 2048;
    const pulses = f0 => { const x = new Float64Array(n); for (let i = 0; i < n; i += sr / f0) x[Math.floor(i)] = 1; return x; };
    [110, 180, 250].forEach(f0 => {
      const hz = S.pitchHz(reson(reson(pulses(f0), sr, 700, 110), sr, 1200, 120), sr);
      assert.ok(Math.abs(hz - f0) / f0 < 0.03, sr + ' Hz: hlas ' + f0 + ' → ' + hz);
    });
    assert.strictEqual(S.pitchHz(reson(Float64Array.from({ length: n }, rnd), sr, 300, 800), sr), 0, 'šum');
    const tone = f => Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin(2 * Math.PI * f * i / sr));
    assert.strictEqual(S.pitchHz(tone(1000), sr), 0, 'pípanie');
    assert.strictEqual(S.pitchHz(tone(50), sr), 0, 'hukot 50 Hz');
    assert.strictEqual(S.pitchHz(new Float32Array(n), sr), 0, 'ticho');
    assert.strictEqual(S.pitchHz(new Float32Array(100), sr), 0, 'krátky úsek');
  });
});

console.log(`Detektor zvuku: ${ok} testov prešlo`);

// scenáre celej appky (index.html) – potrebujú vlastné náhrady Date, DOM a mikrofónu, preto až po detektore
console.log('Appka:');
require('./test-app.js');
