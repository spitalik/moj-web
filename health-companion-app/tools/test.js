// Testy logiky Spitalik Medication & Visits Tracker: node tools/test.js
'use strict';
const assert = require('assert');
const path = require('path');
// Prekladové jadro a všetky jazykové slovníky (logic.js číta texty cez globálne HCI18N)
global.HCI18N = require(path.join(__dirname, '..', 'i18n', 'core.js'));
const LANGS = ['sk', 'en', 'es', 'pt', 'de', 'fr', 'it', 'ru', 'tr', 'ja', 'ko', 'zh'];
LANGS.forEach(c => require(path.join(__dirname, '..', 'i18n', c + '.js')));
const HC = require(path.join(__dirname, '..', 'logic.js'));

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { console.error('FAIL ' + name + '\n  ' + e.message); process.exitCode = 1; }
}

test('mensesStats: priemerný cyklus, dĺžka a ďalšia menzes', () => {
  assert.strictEqual(HC.mensesStats([], '2026-03-01'), null);
  const st = HC.mensesStats([
    { start: '2026-01-01', end: '2026-01-05' }, { start: '2026-01-29', end: '2026-02-02' },
    { start: '2025-06-01' }, { start: '2026-02-28' }, { start: '2026-02-14', unusual: ['spotting'] }
  ], '2026-03-03');
  assert.strictEqual(st.last.start, '2026-02-28');
  assert.strictEqual(st.cycleDay, 4);
  assert.strictEqual(st.cycle, 29);          // 28 a 30; odstup 214 dní sa ignoruje
  assert.strictEqual(st.length, 5);
  assert.strictEqual(st.next, '2026-03-29');
  assert.strictEqual(st.nextIn, 26);
  assert.strictEqual(st.spread, 2);
  assert.strictEqual(st.regular, true);
});

test('medDosesOn: budík len pri zvolených časoch', () => {
  const m = [{ id: 'n', name: 'Noc', times: ['02:00', '08:00'], alarms: ['02:00'], startDate: '2026-01-01' }];
  const d = HC.medDosesOn(m, {}, '2026-12-07');
  assert.deepStrictEqual(d.map(x => x.time + ':' + x.alarm), ['02:00:true', '08:00:false']);
  assert.strictEqual(HC.medDosesOn([{ id: 'o', name: 'Starý', times: ['09:00'] }], {}, '2026-12-07')[0].alarm, false);
});

test('záznam: zmeny polí, filter, čistenie a zlúčenie', () => {
  const ch = HC.diffFields({ name: 'A', dose: '1', times: ['08:00'], notes: '', photo: 'data:x' }, { name: 'A', dose: '2', times: ['08:00', '20:00'], notes: null, photo: 'data:y' }, ['name', 'dose', 'times', 'notes', 'photo'], ['photo']);
  assert.deepStrictEqual(ch, [['dose', '1', '2'], ['times', ['08:00'], ['08:00', '20:00']], ['photo', true, true]]);
  assert.deepStrictEqual(HC.diffFields({}, { name: 'B', stock: null }, ['name', 'stock']), [['name', null, 'B']]);
  const day = 86400000, now = Date.UTC(2026, 11, 9);
  const pr = HC.pruneLog([{ at: now - 500 * day, ev: 'dose' }, { at: now, ev: 'dose' }, { at: now - day, ev: 'med-add' }], now);
  assert.deepStrictEqual(pr.map(e => e.at), [now - day, now]);
  const e1 = { ev: 'dose', medId: 'm1', name: 'Flektor' }, e2 = { ev: 'notif', what: 'visit', visitId: 'v1', contactId: 'c1', name: 'MUDr. Makara' };
  assert.strictEqual(HC.logMatches(e1, { kind: 'med', medId: 'm1' }), true);
  assert.strictEqual(HC.logMatches(e1, { kind: 'visit' }), false);
  assert.strictEqual(HC.logMatches(e2, { kind: 'visit', contactId: 'c1' }), true);
  assert.strictEqual(HC.logMatches(e2, { kind: 'notif' }), true);
  assert.strictEqual(HC.logMatches(e2, { q: 'makara' }), true);
  const e3 = { ev: 'contact-edit', contactId: 'c1', name: 'MUDr. Makara' };
  assert.strictEqual(HC.logGroup(e3), 'contact');
  assert.strictEqual(HC.logMatches(e3, { kind: 'contact', contactId: 'c1' }), true);
  assert.strictEqual(HC.logMatches(e3, { kind: 'visit' }), false);
  assert.strictEqual(HC.logMatches(e2, { kind: 'contact' }), false);
  assert.strictEqual(HC.logMatches(e1, { q: 'budík' }, 'Budík zazvonil: Flektor'), true);
  const e4 = { ev: 'dose', medId: 'm1', at: new Date(2026, 11, 5, 23, 30).getTime() };
  assert.strictEqual(HC.logMatches(e4, { from: '2026-12-05', to: '2026-12-05' }), true);
  assert.strictEqual(HC.logMatches(e4, { from: '2026-12-06' }), false);
  assert.strictEqual(HC.logMatches(e4, { to: '2026-12-04' }), false);
  assert.strictEqual(HC.logMatches(e4, { from: '2026-12-01', to: '2026-12-10', kind: 'med' }), true);
  assert.strictEqual(HC.toCSV(['a', 'b'], [['x "y"', null], [1, 'z\nw']]), '"a","b"\n"x ""y""",""\n"1","z\nw"');
  const m = HC.mergeState({ log: [{ id: 'a', at: 2 }] }, { log: [{ id: 'a', at: 2 }, { id: 'b', at: 1 }] });
  assert.deepStrictEqual(m.log.map(e => e.id), ['b', 'a']);
});

test('visitRemindersOn: deň vopred, pred časom, bez času, cez polnoc', () => {
  const f = (v, d) => HC.visitRemindersOn(Object.assign({ id: 'v' }, v), d).map(r => r.kind + '@' + r.time + (r.alarm ? '!' : ''));
  assert.deepStrictEqual(f({ date: '2026-12-08', time: '10:00' }, '2026-12-07'), ['day@18:00']);
  assert.deepStrictEqual(f({ date: '2026-12-08', time: '10:00' }, '2026-12-08'), ['before@08:00']);
  assert.deepStrictEqual(f({ date: '2026-12-08', time: '10:00', remDay: '', remBefore: 30, remAlarm: true }, '2026-12-08'), ['before@09:30!']);
  assert.deepStrictEqual(f({ date: '2026-12-08', time: '10:00', remDay: '20:15', remBefore: 0 }, '2026-12-07'), ['day@20:15']);
  assert.deepStrictEqual(f({ date: '2026-12-08', time: '10:00', remDay: '20:15', remAlarm: true }, '2026-12-07'), ['day@20:15!']);
  assert.deepStrictEqual(f({ date: '2026-12-08' }, '2026-12-08'), ['today@07:30']);
  assert.deepStrictEqual(f({ date: '2026-12-08', time: '01:00' }, '2026-12-07'), ['day@18:00', 'before@23:00']);
  assert.deepStrictEqual(f({ date: '2026-12-08', time: '01:00' }, '2026-12-08'), []);
});

test('visitHistory: posledná, najbližšia, odstup a mesiace', () => {
  const v = [
    { id: 'a', date: '2026-01-10', nextVisit: '2026-09-01' }, { id: 'b', date: '2026-04-10', time: '09:00' },
    { id: 'c', date: '2026-07-09' }, { id: 'd', date: '2026-08-20' }, { id: 'e', date: '2026-01-20' }
  ];
  const h = HC.visitHistory(v, '2026-08-01');
  assert.deepStrictEqual(h.list.map(x => x.id), ['d', 'c', 'b', 'e', 'a']);
  assert.strictEqual(h.past, 4); assert.strictEqual(h.planned, 1);
  assert.strictEqual(h.last, '2026-07-09');
  assert.strictEqual(h.next, '2026-08-20'); assert.strictEqual(h.nextKind, 'planned');
  assert.strictEqual(h.avgGap, 60); // (10 + 80 + 90) / 3
  assert.deepStrictEqual(h.months, { '2026-08': 1, '2026-07': 1, '2026-04': 1, '2026-01': 2 });
  const r = HC.visitHistory(v.filter(x => x.id !== 'd'), '2026-08-01');
  assert.strictEqual(r.next, '2026-09-01'); assert.strictEqual(r.nextKind, 'recommended');
  assert.strictEqual(HC.visitHistory([], '2026-08-01').avgGap, null);
});

test('medHistory: stav dávok a dní, aj dávka mimo aktuálneho rozvrhu', () => {
  const st = {
    meds: [{ id: 'm', name: 'A', times: ['08:00', '20:00'], startDate: '2026-03-01' }, { id: 'p', name: 'P', repeat: 'prn', times: [] }],
    taken: { '2026-03-01': { 'm|08:00': 'taken', 'm|20:00': 'taken' }, '2026-03-02': { 'm|08:00': 'skipped', 'm|12:00': 'taken' }, '2026-03-04': { 'm|08:00': 'taken' } },
    prnLog: [{ id: 'u1', medId: 'p', date: '2026-03-02', time: '10:00' }, { id: 'u2', medId: 'p', date: '2026-03-02', time: '09:00' }]
  };
  const h = HC.medHistory(st, 'm', '2026-02-28', '2026-03-04', '2026-03-04', '12:00');
  assert.deepStrictEqual(h.map(d => d.date + ':' + d.state), ['2026-03-04:ok', '2026-03-03:bad', '2026-03-02:part', '2026-03-01:ok', '2026-02-28:none']);
  assert.deepStrictEqual(h[0].doses, [{ time: '08:00', status: 'taken' }, { time: '20:00', status: 'pending' }]);
  assert.deepStrictEqual(h[2].doses.map(d => d.time + d.status), ['08:00skipped', '12:00taken', '20:00missed']);
  const p = HC.medHistory(st, 'p', '2026-03-01', '2026-03-02', '2026-03-04', '12:00');
  assert.deepStrictEqual(p.map(d => d.state), ['prn', 'none']);
  assert.deepStrictEqual(p[0].prn.map(u => u.time), ['09:00', '10:00']);
});

test('mensesCycles: dĺžka cyklu a krvácania pre graf', () => {
  const c = HC.mensesCycles([{ start: '2026-01-29', end: '2026-02-02', flow: 'heavy', pains: ['cramps'], unusual: ['heavy'] }, { start: '2026-01-01', end: '2026-01-05' }, { start: '2026-01-15', unusual: ['spotting'] }, { start: '2026-02-28', pms: ['fatigue', 'bloating'] }]);
  assert.deepStrictEqual(c.map(x => [x.start, x.cycle, x.length]), [['2026-01-01', 28, 5], ['2026-01-29', 30, 5], ['2026-02-28', null, null]]);
  assert.deepStrictEqual([c[1].flow, c[1].pains, c[1].heavy, c[2].pms.length, c[0].flow], ['heavy', ['cramps'], true, 2, '']);
});

test('addMonths ošetrí koniec mesiaca', () => {
  assert.strictEqual(HC.addMonths('2026-01-31', 1), '2026-02-28');
  assert.strictEqual(HC.addMonths('2024-01-31', 1), '2024-02-29');
  assert.strictEqual(HC.addMonths('2026-11-20', 12), '2027-11-20');
});

test('parseISO odmietne neexistujúci dátum', () => {
  assert.strictEqual(HC.parseISO('2026-02-31'), null);
  assert.strictEqual(HC.parseISO('nie'), null);
  assert.ok(HC.parseISO('2026-02-28'));
});

test('checkupStatus: nikdy neevidované, po termíne, blízko, v poriadku', () => {
  const today = '2026-11-20';
  assert.strictEqual(HC.checkupStatus({ intervalMonths: 12, lastDate: null }, today).status, 'unknown');
  assert.strictEqual(HC.checkupStatus({ intervalMonths: 12, lastDate: '2025-06-01' }, today).status, 'overdue');
  assert.strictEqual(HC.checkupStatus({ intervalMonths: 12, lastDate: '2025-12-10' }, today).status, 'soon');
  assert.strictEqual(HC.checkupStatus({ intervalMonths: 12, lastDate: '2026-06-01' }, today).status, 'ok');
});

const meds = [
  { id: 'a', name: 'Metformín', dose: '500 mg', times: ['20:00', '08:00'], startDate: '2026-11-01', endDate: null, active: true },
  { id: 'b', name: 'Vitamín D', dose: '1000 IU', times: ['08:00'], startDate: '2026-11-25', endDate: null, active: true },
  { id: 'c', name: 'Ukončený', dose: '', times: ['09:00'], startDate: '2026-10-01', endDate: '2026-11-10', active: true },
  { id: 'd', name: 'Pozastavený', dose: '', times: ['09:00'], startDate: '2026-10-01', endDate: null, active: false }
];

test('medDosesOn vracia len aktívne dávky v daný deň, zoradené podľa času', () => {
  const doses = HC.medDosesOn(meds, {}, '2026-11-20');
  assert.deepStrictEqual(doses.map(d => d.name + ' ' + d.time), ['Metformín 08:00', 'Metformín 20:00']);
  assert.ok(HC.medDosesOn(meds, {}, '2026-11-26').some(d => d.name === 'Vitamín D'));
  assert.ok(!HC.medDosesOn(meds, {}, '2026-11-12').some(d => d.name === 'Ukončený'));
});

test('setDoseTaken nemení pôvodný objekt a čistí prázdne dni', () => {
  const t1 = HC.setDoseTaken({}, '2026-11-20', 'a|08:00', true);
  assert.strictEqual(t1['2026-11-20']['a|08:00'], 'taken');
  const doses = HC.medDosesOn(meds, t1, '2026-11-20');
  assert.strictEqual(doses[0].taken, true);
  const t2 = HC.setDoseTaken(t1, '2026-11-20', 'a|08:00', false);
  assert.strictEqual(t2['2026-11-20'], undefined);
  assert.strictEqual(t1['2026-11-20']['a|08:00'], 'taken');
});

test('missedDoses: včerajšie nesplnené a dnešné po čase', () => {
  const doses = HC.medDosesOn(meds, {}, '2026-11-20');
  assert.deepStrictEqual(HC.missedDoses(doses, '2026-11-20', '2026-11-20', '10:00').map(d => d.time), ['08:00']);
  assert.strictEqual(HC.missedDoses(doses, '2026-11-20', '2026-11-20', '07:00').length, 0);
  assert.strictEqual(HC.missedDoses(doses, '2026-11-19', '2026-11-20', '07:00').length, 2);
});

test('validácie vrátia chybu pre zlé vstupy', () => {
  assert.ok(HC.validateMed({ name: '', times: ['08:00'] }));
  assert.ok(HC.validateMed({ name: 'X', times: ['25:00'] }));
  assert.ok(HC.validateMed({ name: 'X', times: ['08:00'], startDate: '2026-05-10', endDate: '2026-05-01' }));
  assert.strictEqual(HC.validateMed({ name: 'X', times: ['08:00'] }), null);
  assert.ok(HC.validateSymptom({ name: 'Bolesť', date: '2026-11-20', severity: 11 }));
  assert.strictEqual(HC.validateSymptom({ name: 'Bolesť', date: '2026-11-20', severity: 7 }), null);
  assert.ok(HC.validateCheckup({ name: 'Zubár', intervalMonths: 0 }));
  assert.ok(HC.validateVisit({ date: '2026-11-20', doctor: '' }));
});

test('export a import sa zhodujú; cudzí súbor sa odmietne', () => {
  const state = HC.emptyState();
  state.meds = meds;
  state.taken = { '2026-11-20': { 'a|08:00': true } };
  const back = HC.importJSON(HC.exportJSON(state)).state;
  assert.deepStrictEqual(back.meds, meds);
  assert.deepStrictEqual(back.taken, state.taken);
  assert.throws(() => HC.importJSON('{"foo":1}'), /nie je zálohou/);
  assert.throws(() => HC.importJSON('nie json'), /platný JSON/);
  assert.throws(() => HC.importJSON(JSON.stringify({ schema: 'health-companion', version: 9, data: {} })), /verzia/);
});

test('stavy dávok: užité, vynechané a zrušenie', () => {
  let t = HC.setDoseStatus({}, '2026-11-20', 'a|08:00', 'skipped');
  let d = HC.medDosesOn(meds, t, '2026-11-20')[0];
  assert.strictEqual(d.status, 'skipped');
  assert.strictEqual(d.taken, false);
  t = HC.setDoseStatus(t, '2026-11-20', 'a|08:00', 'taken');
  assert.strictEqual(HC.medDosesOn(meds, t, '2026-11-20')[0].status, 'taken');
  // stará hodnota true sa berie ako užité
  assert.strictEqual(HC.medDosesOn(meds, { '2026-11-20': { 'a|08:00': true } }, '2026-11-20')[0].status, 'taken');
  t = HC.setDoseStatus(t, '2026-11-20', 'a|08:00', null);
  assert.strictEqual(t['2026-11-20'], undefined);
});

test('vynechaná dávka sa nepovažuje za nesplnenú', () => {
  const doses = HC.medDosesOn(meds, { '2026-11-19': { 'a|08:00': 'skipped' } }, '2026-11-19');
  assert.strictEqual(HC.missedDoses(doses, '2026-11-19', '2026-11-20', '10:00').length, 1); // len 20:00
});

test('zásoby: dni a nízky stav', () => {
  assert.strictEqual(HC.daysOfSupply({ times: ['08:00', '20:00'], stock: 20 }), 10);
  assert.strictEqual(HC.daysOfSupply({ times: ['08:00'] }), null);
  assert.strictEqual(HC.lowStock({ times: ['08:00'], stock: 5 }), true);
  assert.strictEqual(HC.lowStock({ times: ['08:00'], stock: 30 }), false);
  assert.ok(HC.validateMed({ name: 'X', times: ['08:00'], stock: -1 }));
});

test('lieky užité pred príznakom (3 dni)', () => {
  const state = HC.normalizeState({
    meds: [{ id: 'a', name: 'Metformín', times: ['08:00'] }, { id: 'b', name: 'Ibuprofén', times: ['08:00'] }],
    taken: { '2026-11-17': { 'a|08:00': 'taken' }, '2026-11-19': { 'b|08:00': 'taken', 'a|08:00': 'skipped' }, '2026-11-10': { 'a|08:00': 'taken' } }
  });
  const names = HC.medsBeforeSymptom(state, { date: '2026-11-20' }, 3);
  assert.deepStrictEqual(names.sort(), ['Ibuprofén', 'Metformín']);
  assert.deepStrictEqual(HC.medsBeforeSymptom(state, { date: '2026-11-25' }, 3), []);
});

test('severityByDay berie najvyššiu hodnotu za deň', () => {
  const s = HC.severityByDay([{ date: '2026-11-01', severity: 3 }, { date: '2026-11-01', severity: 7 }, { date: '2026-12-01', severity: 9 }], '2026-11-01', '2026-11-30');
  assert.deepStrictEqual(s, [{ date: '2026-11-01', max: 7 }]);
});

test('otázky: patria k návšteve alebo sú nepriradené, vyriešené sa vynechajú', () => {
  const qs = [
    { id: '1', text: 'A', visitId: 'v1' },
    { id: '2', text: 'B', visitId: 'v2' },
    { id: '3', text: 'C', visitId: null },
    { id: '4', text: 'D', visitId: 'v1', done: true }
  ];
  assert.deepStrictEqual(HC.openQuestionsFor(qs, 'v1').map(q => q.id), ['1', '3']);
  assert.strictEqual(HC.openQuestionsFor(qs, null).length, 3);
});

test('prepSummary obsahuje lieky, problémy, príznaky a otázky', () => {
  const state = HC.normalizeState({
    meds: [{ id: 'a', name: 'Metformín', dose: '500 mg', times: ['08:00'] }],
    problems: [{ name: 'Astma', status: 'aktívny' }],
    symptoms: [{ date: '2026-11-18', name: 'Kašeľ', severity: 4 }],
    questions: [{ id: 'q', text: 'Môžem športovať?', visitId: 'v1' }]
  });
  const txt = HC.prepSummary(state, { id: 'v1' }, '2026-11-20');
  assert.ok(txt.includes('Metformín (500 mg)') && txt.includes('Astma') && txt.includes('Kašeľ (4/10)') && txt.includes('1. Môžem športovať?'));
});

test('štandardné prehliadky sa nepridajú dvakrát', () => {
  const missing = HC.missingStandardCheckups([{ name: 'kontrola zubov' }, { name: 'Očný lekár' }]);
  assert.ok(!missing.some(s => s.name === 'Očný lekár'));
  assert.strictEqual(HC.missingStandardCheckups(HC.STANDARD_CHECKUPS.map(s => ({ stdKey: s.key }))).length, 0);
});

test('zlúčenie záloh: rovnaké id sa nahradí, nové sa pridajú', () => {
  const a = HC.normalizeState({ meds: [{ id: 'x', name: 'Starý' }], taken: { '2026-11-20': { 'x|08:00': 'taken' } } });
  const b = HC.normalizeState({ meds: [{ id: 'x', name: 'Nový' }, { id: 'y', name: 'Iný' }], taken: { '2026-11-20': { 'y|09:00': 'skipped' } } });
  const m = HC.mergeState(a, b);
  assert.deepStrictEqual(m.meds.map(x => x.name), ['Nový', 'Iný']);
  assert.deepStrictEqual(m.taken['2026-11-20'], { 'x|08:00': 'taken', 'y|09:00': 'skipped' });
});

test('pripomienka zálohy: bez údajov nie, nikdy exportované áno, po 30 dňoch áno', () => {
  const full = HC.normalizeState({ meds: [{ id: 'x', name: 'L' }] });
  assert.strictEqual(HC.backupDue(HC.emptyState(), null, '2026-11-20'), false);
  assert.strictEqual(HC.backupDue(full, null, '2026-11-20'), true);
  assert.strictEqual(HC.backupDue(full, '2026-11-01', '2026-11-20'), false);
  assert.strictEqual(HC.backupDue(full, '2026-10-01', '2026-11-20'), true);
});

test('dychová frekvencia: platný rozsah 4–80 za minútu', () => {
  const m = v => ({ type: 'resp', date: '2026-12-04', time: '08:00', value: v });
  assert.strictEqual(HC.validateMeasurement(m(16)), null);
  assert.ok(HC.validateMeasurement(m(2)));
  assert.ok(HC.validateMeasurement(m(120)));
  assert.strictEqual(HC.displayUnit('resp', {}), '/min');
});

test('vek z dátumu narodenia a kategória BMI', () => {
  assert.strictEqual(HC.ageYears('1974-12-05', '2026-12-04'), 51);
  assert.strictEqual(HC.ageYears('1974-12-04', '2026-12-04'), 52);
  assert.strictEqual(HC.ageYears('2030-01-01', '2026-12-04'), null);
  assert.strictEqual(HC.ageYears('', '2026-12-04'), null);
  assert.strictEqual(HC.bmi(80, 180), 24.7);
});

test('všetkých 12 jazykov má rovnaké kľúče ako slovenčina', () => {
  // každý jazyk musí vrátiť preklad (nie samotný kľúč) pre reprezentatívne kľúče
  const probe = ['appName', 'tabToday', 'errNameRequired', 'reminderTitle', 'dateUnknown', 'iosSteps', 'rptDisclaimer', 'stockLeft'];
  LANGS.forEach(lang => {
    global.HCI18N.setLang(lang);
    probe.forEach(k => assert.notStrictEqual(global.HCI18N.t(k), k, lang + ': chýba ' + k));
  });
  global.HCI18N.setLang('sk');
});

test('prepínanie jazyka mení texty a neznáme kľúče sa vracajú so zálohou v slovenčine', () => {
  const I = global.HCI18N;
  I.setLang('en');
  assert.strictEqual(I.t('tabMeds'), 'Medications');
  assert.strictEqual(I.t('neexistujuci'), 'neexistujuci');
  assert.strictEqual(I.t('stockLeft', { n: 5, days: 2 }), 'Remaining: 5 pcs (~2 days)');
  I.setLang('sk');
  assert.strictEqual(I.t('tabMeds'), 'Lieky');
});

test('chybové hlášky logiky idú v zvolenom jazyku', () => {
  global.HCI18N.setLang('en');
  assert.ok(HC.validateMed({ name: '', times: ['08:00'] }).includes('required'));
  global.HCI18N.setLang('sk');
  assert.ok(HC.validateMed({ name: '', times: ['08:00'] }).includes('povinné'));
});

test('tiesňové číslo: predvolené 112, krajiny podľa zoznamu, neznáma krajina -> 112', () => {
  assert.strictEqual(HC.emergencyNumber(undefined), '112');
  assert.strictEqual(HC.emergencyNumber(null), '112');
  assert.strictEqual(HC.emergencyNumber('SK'), '112');
  assert.strictEqual(HC.emergencyNumber('US'), '911');
  assert.strictEqual(HC.emergencyNumber('GB'), '999');
  assert.strictEqual(HC.emergencyNumber('XX'), '112');
  assert.strictEqual(HC.emergencyNumber('custom', '155'), '155');
  assert.strictEqual(HC.emergencyNumber('custom', ' +421  2 1234 '), '+421 2 1234');
  assert.strictEqual(HC.emergencyNumber('custom', 'abc'), '112');
  assert.strictEqual(HC.emergencyNumber('custom', ''), '112');
  assert.strictEqual(HC.cleanEmergency('1'), '');
  assert.strictEqual(HC.cleanEmergency('*#'), '');
});

test('cache verzia v sw.js zodpovedá obsahu appky (inak spustiť node tools/bump_cache.js)', () => {
  const cache = require(path.join(__dirname, 'bump_cache.js'));
  assert.strictEqual(cache.currentCache(), cache.expectedCache());
});

test('normalizeState zahodí neplatné polia', () => {
  const s = HC.normalizeState({ meds: 'x', symptoms: [null, { name: 'ok' }] });
  assert.deepStrictEqual(s.meds, []);
  assert.strictEqual(s.symptoms.length, 1);
});

test('questionsText vypíše očíslované otázky', () => {
  const txt = HC.questionsText([{ text: 'Môžem športovať?' }, { text: 'Aký liek?' }], '20. 11.');
  assert.ok(txt.includes('1. Môžem športovať?') && txt.includes('2. Aký liek?'));
});

test('adherencia: splatné dávky, užité, vynechané a nesplnené', () => {
  const state = HC.normalizeState({
    meds: [{ id: 'a', name: 'Metformín', times: ['08:00', '20:00'], startDate: '2026-11-18' }],
    taken: { '2026-11-18': { 'a|08:00': 'taken', 'a|20:00': 'skipped' }, '2026-11-19': { 'a|08:00': 'taken' } }
  });
  // 18.11. dve dávky (1 užitá, 1 vynechaná), 19.11. 08:00 užitá a 20:00 nesplnená, 20.11. do 10:00 len 08:00 (nesplnená)
  const r = HC.adherence(state, '2026-11-18', '2026-11-20', '2026-11-20', '10:00');
  assert.strictEqual(r.due, 5);
  assert.strictEqual(r.taken, 2);
  assert.strictEqual(r.skipped, 1);
  assert.strictEqual(r.missed, 2);
  assert.strictEqual(r.percent, 40);
  assert.strictEqual(HC.adherence(state, '2026-11-25', '2026-11-30', '2026-11-20', '10:00').percent, null);
});

test('odloženie pripomienky: čas + 10 min a obaľovanie cez polnoc', () => {
  assert.strictEqual(HC.addMinutes('08:00', 10), '08:10');
  assert.strictEqual(HC.addMinutes('23:55', 10), '00:05');
  const snoozes = HC.setSnooze({}, '2026-11-20', 'a|08:00', '08:10');
  const dose = HC.medDosesOn(meds, {}, '2026-11-20')[0];
  assert.strictEqual(HC.reminderTime(dose, snoozes, '2026-11-20'), '08:10');
  assert.strictEqual(HC.reminderTime(dose, HC.setSnooze(snoozes, '2026-11-20', 'a|08:00', null), '2026-11-20'), '08:00');
});

test('merania: validácia, rozsahy a séria podľa typu', () => {
  assert.strictEqual(HC.validateMeasurement({ type: 'bp', date: '2026-11-20', value: 120, value2: 80 }), null);
  assert.ok(HC.validateMeasurement({ type: 'bp', date: '2026-11-20', value: 120 }));
  assert.ok(HC.validateMeasurement({ type: 'pulse', date: '2026-11-20', value: 900 }));
  assert.strictEqual(HC.validateMeasurement({ type: 'bp', date: '2026-11-20', value: 120, value2: 80, pulse: 72 }), null);
  assert.ok(HC.validateMeasurement({ type: 'bp', date: '2026-11-20', value: 120, value2: 80, pulse: 500 }));
  assert.ok(HC.validateMeasurement({ type: 'xxx', date: '2026-11-20', value: 1 }));
  const list = [
    { id: '1', type: 'bp', date: '2026-11-20', time: '09:00', value: 130, value2: 85 },
    { id: '2', type: 'pulse', date: '2026-11-20', value: 70 },
    { id: '3', type: 'bp', date: '2026-10-01', value: 110, value2: 70 }
  ];
  const s = HC.measurementSeries(list, 'bp', '2026-11-01', '2026-11-30');
  assert.deepStrictEqual(s.map(x => x.value), [130]);
  assert.strictEqual(s[0].value2, 85);
});

test('výsledky vyšetrení: stav voči referencii a história podľa názvu', () => {
  assert.strictEqual(HC.labStatus({ value: 6.5, refLow: 3.9, refHigh: 5.6 }), 'high');
  assert.strictEqual(HC.labStatus({ value: 3.0, refLow: 3.9, refHigh: 5.6 }), 'low');
  assert.strictEqual(HC.labStatus({ value: 4.5, refLow: 3.9, refHigh: 5.6 }), 'ok');
  assert.strictEqual(HC.labStatus({ value: 4.5 }), null);
  assert.ok(HC.validateLab({ name: 'Glukóza', date: '2026-11-20', value: 'x' }));
  assert.ok(HC.validateLab({ name: 'Glukóza', date: '2026-11-20', value: 5, refLow: 9, refHigh: 2 }));
  const labs = [
    { name: 'Glukóza', date: '2026-11-01', value: 5 },
    { name: 'glukóza', date: '2026-10-01', value: 4.8 },
    { name: 'LDL', date: '2026-11-01', value: 3 }
  ];
  assert.deepStrictEqual(HC.labNames(labs), ['Glukóza', 'LDL']);
  assert.deepStrictEqual(HC.labSeries(labs, 'GLUKÓZA').map(x => x.value), [4.8, 5]);
});

test('očkovania: stav podľa ďalšej dávky', () => {
  assert.strictEqual(HC.vaccinationStatus({ nextDate: null }, '2026-11-20').status, null);
  assert.strictEqual(HC.vaccinationStatus({ nextDate: '2026-11-10' }, '2026-11-20').status, 'overdue');
  assert.strictEqual(HC.vaccinationStatus({ nextDate: '2026-12-05' }, '2026-11-20').status, 'soon');
  assert.strictEqual(HC.vaccinationStatus({ nextDate: '2027-06-05' }, '2026-11-20').status, 'ok');
});

test('CSV merania: úvodzovky, jednotky a pulz', () => {
  const csv = HC.measurementsCSV([
    { type: 'bp', date: '2026-11-20', time: '08:00', value: 120, value2: 80, pulse: 66, notes: 'po \"káve\"' },
    { type: 'weight', date: '2026-11-21', time: '', value: 80, value2: null }
  ]);
  const lines = csv.split('\n');
  assert.strictEqual(lines[0], 'date,time,type,value,value2,pulse,unit,notes');
  assert.strictEqual(lines[1], '"2026-11-20","08:00","bp","120","80","66","mmHg","po ""káve"""');
  assert.strictEqual(lines[2], '"2026-11-21","","weight","80","","","kg",""');
});

test('graf: priemer pri rovnakom čase, zoradenie, pulz z oboch zdrojov', () => {
  const avg = HC.averageSameTime([
    { date: '2026-11-20', time: '20:00', value: 130, value2: 85 },
    { date: '2026-11-20', time: '08:00', value: 120, value2: 80 },
    { date: '2026-11-20', time: '08:00', value: 140, value2: 90 }
  ]);
  assert.deepStrictEqual(avg.map(p => [p.time, p.value, p.value2]), [['08:00', 130, 85], ['20:00', 130, 85]]);
  const list = [
    { type: 'pulse', date: '2026-11-21', time: '09:00', value: 70 },
    { type: 'bp', date: '2026-11-20', time: '08:00', value: 120, value2: 80, pulse: 64 },
    { type: 'bp', date: '2026-11-20', time: '09:00', value: 120, value2: 80, pulse: null }
  ];
  assert.deepStrictEqual(HC.pulseSeries(list, '2026-11-01', '2026-11-30').map(p => p.value), [64, 70]);
  assert.deepStrictEqual(HC.pulseSeries(list, '2026-11-01', '2026-11-30', true).map(p => p.value), [64]);
  assert.deepStrictEqual(HC.measureDates(list, 'pulse'), ['2026-11-20', '2026-11-21']);
});

test('rozvrh lieku: dni v týždni, každých N dní, podľa potreby', () => {
  // 2026-11-30 je pondelok
  const wk = { id: 'a', name: 'A', times: ['08:00'], repeat: 'weekdays', weekdays: [0, 2, 4] };
  assert.strictEqual(HC.medScheduledOn(wk, '2026-11-30'), true);
  assert.strictEqual(HC.medScheduledOn(wk, '2026-12-01'), false);
  assert.strictEqual(HC.medScheduledOn(wk, '2026-12-02'), true);
  const iv = { id: 'b', name: 'B', times: ['08:00', '20:00'], repeat: 'interval', everyDays: 3, startDate: '2026-11-30' };
  assert.strictEqual(HC.medScheduledOn(iv, '2026-11-30'), true);
  assert.strictEqual(HC.medScheduledOn(iv, '2026-12-01'), false);
  assert.strictEqual(HC.medScheduledOn(iv, '2026-12-03'), true);
  assert.strictEqual(HC.medScheduledOn(iv, '2026-11-27'), false);
  const prn = { id: 'c', name: 'C', times: [], repeat: 'prn', stock: 10 };
  assert.strictEqual(HC.medDosesOn([wk, iv, prn], {}, '2026-12-03').map(d => d.medId).join(), 'b,b');
  assert.strictEqual(HC.daysOfSupply(Object.assign({ stock: 6 }, iv)), 9);
  assert.strictEqual(HC.daysOfSupply(Object.assign({ stock: 6 }, wk)), 14);
  assert.strictEqual(HC.daysOfSupply(prn), null);
  assert.strictEqual(HC.validateMed(prn), null);
  assert.ok(HC.validateMed({ name: 'X', times: ['08:00'], repeat: 'weekdays', weekdays: [] }));
  assert.ok(HC.validateMed({ name: 'X', times: ['08:00'], repeat: 'interval', everyDays: 1, startDate: '2026-11-30' }));
  assert.ok(HC.validateMed({ name: 'X', times: [] }));
  const st = { meds: [prn], taken: {}, prnLog: [{ id: '1', medId: 'c', date: '2026-12-01', time: '10:00' }, { id: '2', medId: 'c', date: '2026-12-02', time: '09:00' }] };
  assert.deepStrictEqual(HC.prnUses(st, 'c').map(u => u.id), ['2', '1']);
  assert.deepStrictEqual(HC.medsBeforeSymptom(st, { date: '2026-12-02' }, 3), ['C']);
});

test('rozsah grafu: podľa meraní, pevné obdobie, všetko', () => {
  assert.deepStrictEqual(HC.chartRange(['2026-11-20'], '2026-11-23', 'auto'), { from: '2026-11-20', to: '2026-11-26' });
  assert.deepStrictEqual(HC.chartRange(['2026-01-01', '2026-11-20'], '2026-11-23', 'auto'), { from: '2026-01-01', to: '2026-11-20' });
  assert.deepStrictEqual(HC.chartRange(['2024-01-01', '2026-11-20'], '2026-11-23', 'auto').from, '2025-11-20');
  assert.deepStrictEqual(HC.chartRange(['2024-01-01', '2026-11-20'], '2026-11-23', 'all').from, '2024-01-01');
  assert.deepStrictEqual(HC.chartRange([], '2026-11-23', '7'), { from: '2026-11-17', to: '2026-11-23' });
  assert.deepStrictEqual(HC.chartRange([], '2026-11-23', '30').from, '2026-10-25');
});

test('štatistika meraní a kategória tlaku', () => {
  const st = HC.measureStats([{ value: 120, value2: 80 }, { value: 140, value2: 90 }]);
  assert.strictEqual(st.n, 2);
  assert.deepStrictEqual(st.main, { avg: 130, min: 120, max: 140 });
  assert.deepStrictEqual(st.second, { avg: 85, min: 80, max: 90 });
  assert.strictEqual(HC.measureStats([]).main, null);
  assert.strictEqual(HC.bpHighCount([{ value: 136, value2: 70 }, { value: 120, value2: 85 }, { value: 120, value2: 80 }], 135, 85), 2);
  assert.strictEqual(HC.bpHighCount([{ value: 136, value2: 70 }, { value: 120, value2: 95 }], Infinity, 90), 1);
  assert.strictEqual(HC.outsideCount([{ value: 55 }, { value: 70 }, { value: 101 }], 60, 100), 2);
});

test('jednotky a BMI', () => {
  const u = { glucose: 'mgdl', temp: 'f' };
  assert.strictEqual(HC.displayUnit('glucose', u), 'mg/dL');
  assert.strictEqual(HC.displayUnit('glucose', {}), 'mmol/L');
  assert.strictEqual(HC.displayUnit('temp', u), '°F');
  assert.strictEqual(Math.round(HC.toDisplay('glucose', 5.5, u)), 99);
  assert.strictEqual(Math.round(HC.toDisplay('glucose', HC.fromDisplay('glucose', 100, u), u)), 100);
  assert.strictEqual(Math.round(HC.toDisplay('temp', 37, u) * 10) / 10, 98.6);
  assert.strictEqual(HC.fromDisplay('temp', 98.6, u), 37);
  assert.strictEqual(HC.toDisplay('weight', 80, u), 80);
  assert.strictEqual(HC.bmi(80, 180), 24.7);
  assert.strictEqual(HC.bmi(80, null), null);
});

test('návšteva: nepovinný čas sa kontroluje', () => {
  assert.strictEqual(HC.validateVisit({ date: '2026-11-27', doctor: 'MUDr. Nováková' }), null);
  assert.strictEqual(HC.validateVisit({ date: '2026-11-27', time: '09:30', doctor: 'MUDr. Nováková' }), null);
  assert.ok(HC.validateVisit({ date: '2026-11-27', time: '25:00', doctor: 'MUDr. Nováková' }));
  assert.strictEqual(HC.validateVisit({ date: '2026-11-27', doctor: 'MUDr. Nováková', nextVisit: '2027-02-15', nextVisitTime: '08:15' }), null);
  assert.ok(HC.validateVisit({ date: '2026-11-27', doctor: 'MUDr. Nováková', nextVisit: '2027-02-15', nextVisitTime: '8.15' }));
});

test('os grafu: okrúhle hodnoty', () => {
  assert.deepStrictEqual(HC.niceTicks(71.6, 136.4, 4), [60, 80, 100, 120, 140]);
  assert.deepStrictEqual(HC.niceTicks(36.4, 37.9, 4), [36, 36.5, 37, 37.5, 38]);
  assert.deepStrictEqual(HC.niceTicks(80, 80, 4), [79, 79.5, 80, 80.5, 81]);
});

test('kontakt v núdzi: rozdelenie mena a telefónu, odkaz tel:', () => {
  assert.deepStrictEqual(HC.splitContact('Anna Nováková, 0900 000 000'), { name: 'Anna Nováková', phone: '0900 000 000' });
  assert.deepStrictEqual(HC.splitContact('Иван +7 900 000 00 00'), { name: 'Иван', phone: '+7 900 000 00 00' });
  assert.deepStrictEqual(HC.splitContact('mama'), { name: 'mama', phone: '' });
  assert.deepStrictEqual(HC.splitContact('0905123456'), { name: '', phone: '0905123456' });
  assert.strictEqual(HC.telHref('+421 (905) 123-456'), 'tel:+421905123456');
});

test('pripomienka merania: vynechá čas, ak už bolo meranie do 2 hodín pred ním', () => {
  const cfg = { on: true, type: 'bp', times: ['19:00', '07:00', 'zle'] };
  assert.deepStrictEqual(HC.measureRemindersFor(cfg, [], '2026-11-23'), ['07:00', '19:00']);
  const list = [{ type: 'bp', date: '2026-11-23', time: '06:10', value: 120, value2: 80 }];
  assert.deepStrictEqual(HC.measureRemindersFor(cfg, list, '2026-11-23'), ['19:00']);
  assert.deepStrictEqual(HC.measureRemindersFor(cfg, list, '2026-11-24'), ['07:00', '19:00']);
  assert.deepStrictEqual(HC.measureRemindersFor({ on: false, type: 'bp', times: ['07:00'] }, [], '2026-11-23'), []);
});

test('prílohy: len fotky a PDF do 5 MB', () => {
  assert.ok(HC.validateFile('text/plain', 100));
  assert.ok(HC.validateFile('image/png', HC.MAX_ATTACHMENT_BYTES + 1));
  assert.ok(HC.validateFile('image/png', 0));
  assert.strictEqual(HC.validateFile('application/pdf', 1000), null);
  assert.strictEqual(HC.validateFile('image/jpeg', 1000), null);
});

test('export obsahuje prílohy a import ich vráti oddelene; zašifrovaná záloha sa rozpozná', () => {
  const st = HC.emptyState();
  const text = HC.exportJSON(st, { abc: 'QUJD' });
  const imp = HC.importJSON(text);
  assert.deepStrictEqual(imp.attachmentData, { abc: 'QUJD' });
  assert.strictEqual(HC.isEncryptedBackup(text), false);
  assert.strictEqual(HC.isEncryptedBackup('{"encrypted":true,"salt":"x"}'), true);
});

// Šifrovanie (WebCrypto) – asynchrónne testy na konci.
const SB = require(path.join(__dirname, '..', 'securebox.js'));
const pending = [];
function atest(name, fn) {
  pending.push(fn().then(() => { passed++; console.log('ok   ' + name); },
    e => { console.error('FAIL ' + name + '\n  ' + e.message); process.exitCode = 1; }));
}

atest('šifrovanie: text sa dá rozšifrovať len správnym heslom', async () => {
  const salt = SB.newSalt();
  const key = await SB.deriveKey('dlhe-heslo-123', salt);
  const r = await SB.encryptText(key, '{"meds":[]}');
  assert.notStrictEqual(r.ct, SB.toB64(new TextEncoder().encode('{"meds":[]}').buffer));
  assert.strictEqual(await SB.decryptText(key, r.iv, r.ct), '{"meds":[]}');
  const wrong = await SB.deriveKey('zle-heslo-123', salt);
  await assert.rejects(SB.decryptText(wrong, r.iv, r.ct));
});

atest('šifrovanie: záloha sa otvorí heslom z obálky, zlé heslo zlyhá', async () => {
  const salt = SB.newSalt();
  const key = await SB.deriveKey('dlhe-heslo-123', salt);
  const env = await SB.seal(key, salt, '{"schema":"health-companion"}');
  assert.strictEqual(env.encrypted, true);
  assert.strictEqual(await SB.open('dlhe-heslo-123', env), '{"schema":"health-companion"}');
  await assert.rejects(SB.open('zle-heslo-123', env));
});

Promise.all(pending).then(() => {
  console.log('\n' + passed + ' testov prešlo' + (process.exitCode ? ' (niektoré zlyhali)' : ''));
});
