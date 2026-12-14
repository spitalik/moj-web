/* Spitalik Medication & Visits Tracker – čistá logika (bez DOM), testovateľná v Node.js.
   Dátumy sú reťazce YYYY-MM-DD v lokálnom čase, časy HH:MM.
   Texty (chyby, popisky) idú cez prekladové jadro i18n/core.js (HCI18N). */
(function (root) {
  'use strict';

  var SCHEMA = 'health-companion';
  var VERSION = 1;
  var LOW_STOCK_DAYS = 7;
  var BACKUP_EVERY_DAYS = 30;
  var SNOOZE_MINUTES = 10;
  var MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
  // Všetky zoznamy záznamov v stave (poradie nie je dôležité).
  var COLLECTIONS = ['meds', 'symptoms', 'problems', 'visits', 'checkups', 'questions', 'measurements', 'labs', 'vaccinations', 'contacts', 'attachments', 'prnLog', 'menses'];

  var I18N = (typeof HCI18N !== 'undefined') ? HCI18N
    : (typeof require === 'function' ? require('./i18n/core.js') : null);
  function T(key, vars) { return I18N ? I18N.t(key, vars) : key; }

  // Orientačné štandardné prehliadky. Intervaly musí potvrdiť lekár.
  var STANDARD_CHECKUPS = [
    { key: 'std1', intervalMonths: 12 },
    { key: 'std2', intervalMonths: 6 },
    { key: 'std3', intervalMonths: 12 },
    { key: 'std4', intervalMonths: 6 },
    { key: 'std5', intervalMonths: 24 }
  ];
  // Názvy z predchádzajúcich verzií (bez stdKey), aby sa štandardné prehliadky nepridali dvakrát.
  var LEGACY_STD_NAMES = {
    std1: 'Preventívna prehliadka u všeobecného lekára',
    std2: 'Kontrola krvného tlaku',
    std3: 'Krvné testy (glukóza, cholesterol)',
    std4: 'Zubár – kontrola a čistenie',
    std5: 'Očný lekár'
  };

  // Typy meraní: jednotka, rozsah platných hodnôt; krvný tlak má aj druhú hodnotu (diastolický).
  var MEASURE_TYPES = {
    bp: { unit: 'mmHg', min: 40, max: 300, two: true },
    pulse: { unit: '/min', min: 20, max: 250 },
    resp: { unit: '/min', min: 4, max: 80 },
    weight: { unit: 'kg', min: 1, max: 500 },
    glucose: { unit: 'mmol/L', min: 0.5, max: 50 },
    temp: { unit: '°C', min: 30, max: 45 }
  };

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function isoDate(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function parseISO(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return d.getMonth() === +m[2] - 1 ? d : null; // odmietni 2026-02-31
  }

  function isValidTime(s) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
  }

  function addMonths(iso, months) {
    var d = parseISO(iso);
    if (!d) return null;
    var day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return isoDate(d);
  }

  function addDays(iso, n) {
    var d = parseISO(iso);
    if (!d) return null;
    d.setDate(d.getDate() + n);
    return isoDate(d);
  }

  function daysBetween(fromIso, toIso) {
    var a = parseISO(fromIso), b = parseISO(toIso);
    return Math.round((b - a) / 86400000);
  }

  // Pripočíta minúty k času HH:MM (cez polnoc sa obalí).
  function addMinutes(time, mins) {
    var p = time.split(':');
    var tot = ((+p[0] * 60 + +p[1] + mins) % 1440 + 1440) % 1440;
    return pad(Math.floor(tot / 60)) + ':' + pad(tot % 60);
  }

  // ---- Lieky ----

  function medActiveOn(med, dateIso) {
    if (!med || med.active === false) return false;
    if (med.startDate && dateIso < med.startDate) return false;
    if (med.endDate && dateIso > med.endDate) return false;
    return true;
  }

  // Rozvrh lieku: repeat = 'daily' (predvolené), 'weekdays' (weekdays: 0 = pondelok … 6 = nedeľa),
  // 'interval' (každých everyDays dní od startDate) alebo 'prn' (podľa potreby, bez pevných časov).
  function isPrn(med) { return !!med && med.repeat === 'prn'; }
  function weekdayIdx(dateIso) { var d = parseISO(dateIso); return d ? (d.getDay() + 6) % 7 : -1; }
  function medScheduledOn(med, dateIso) {
    if (!medActiveOn(med, dateIso) || isPrn(med)) return false;
    if (med.repeat === 'weekdays') return Array.isArray(med.weekdays) && med.weekdays.indexOf(weekdayIdx(dateIso)) >= 0;
    if (med.repeat === 'interval') {
      var n = Number(med.everyDays);
      if (!med.startDate || !(n >= 2)) return true;
      var diff = daysBetween(med.startDate, dateIso);
      return diff >= 0 && diff % n === 0;
    }
    return true;
  }
  // Priemerný počet dávok za deň podľa rozvrhu (na odhad zásob).
  function dosesPerDay(med) {
    var t = (med.times || []).length;
    if (med.repeat === 'weekdays') return t * ((med.weekdays || []).length || 7) / 7;
    if (med.repeat === 'interval' && Number(med.everyDays) >= 2) return t / Number(med.everyDays);
    return t;
  }

  // Stav dávky z uloženej hodnoty: true (stará verzia) alebo 'taken' = užité, 'skipped' = vynechané.
  function doseStatus(value) {
    if (value === true || value === 'taken') return 'taken';
    if (value === 'skipped') return 'skipped';
    return null;
  }

  // taken = { "YYYY-MM-DD": { "medId|HH:MM": 'taken' | 'skipped' } }
  function medDosesOn(meds, taken, dateIso) {
    var doses = [];
    (meds || []).forEach(function (med) {
      if (!medScheduledOn(med, dateIso)) return;
      (med.times || []).forEach(function (time) {
        var key = med.id + '|' + time;
        var status = doseStatus(taken && taken[dateIso] ? taken[dateIso][key] : null);
        doses.push({
          key: key,
          medId: med.id,
          name: med.name,
          dose: med.dose || '',
          time: time,
          status: status,
          taken: status === 'taken',
          skipped: status === 'skipped',
          remindersOff: med.remindersOff === true,
          alarm: (med.alarms || []).indexOf(time) >= 0
        });
      });
    });
    doses.sort(function (x, y) {
      return x.time < y.time ? -1 : x.time > y.time ? 1 : (x.name < y.name ? -1 : 1);
    });
    return doses;
  }

  // status: 'taken', 'skipped' alebo null (zrušenie označenia)
  function setDoseStatus(taken, dateIso, key, status) {
    var next = JSON.parse(JSON.stringify(taken || {}));
    if (!next[dateIso]) next[dateIso] = {};
    if (status) next[dateIso][key] = status;
    else delete next[dateIso][key];
    if (Object.keys(next[dateIso]).length === 0) delete next[dateIso];
    return next;
  }

  function setDoseTaken(taken, dateIso, key, value) {
    return setDoseStatus(taken, dateIso, key, value ? 'taken' : null);
  }

  // Dávky, ktoré mali byť užité alebo vynechané (označené) pred "nowTime" a nemajú stav.
  function missedDoses(doses, dateIso, todayIso, nowTime) {
    return doses.filter(function (dose) {
      if (dose.status) return false;
      if (dateIso < todayIso) return true;
      return dateIso === todayIso && dose.time < nowTime;
    });
  }

  // Odloženie pripomienky: snoozes = { "YYYY-MM-DD": { "medId|HH:MM": "HH:MM" } }
  function setSnooze(snoozes, dateIso, key, time) {
    var next = JSON.parse(JSON.stringify(snoozes || {}));
    if (!next[dateIso]) next[dateIso] = {};
    if (time) next[dateIso][key] = time;
    else delete next[dateIso][key];
    if (Object.keys(next[dateIso]).length === 0) delete next[dateIso];
    return next;
  }

  // Čas, kedy sa má dávka pripomenúť (pôvodný alebo odložený).
  function reminderTime(dose, snoozes, dateIso) {
    var s = snoozes && snoozes[dateIso] && snoozes[dateIso][dose.key];
    return s || dose.time;
  }

  // Zásoby: koľko dní vystačí, ak je zadaný počet kusov (stock).
  // Pri lieku podľa potreby sa dni neodhadujú (null).
  function daysOfSupply(med) {
    if (!med || typeof med.stock !== 'number' || isPrn(med)) return null;
    var perDay = dosesPerDay(med) || 1;
    return Math.floor(med.stock / perDay);
  }

  function lowStock(med, thresholdDays) {
    var days = daysOfSupply(med);
    return days !== null && days <= (thresholdDays == null ? LOW_STOCK_DAYS : thresholdDays);
  }

  // Adherencia: z dávok, ktoré už mali byť (dátum < dnes, alebo dnes a čas <= teraz),
  // koľko je užitých, vynechaných a nesplnených. Voliteľne len pre jeden liek (medId).
  function adherence(state, fromIso, toIso, todayIso, nowTime, medId) {
    var r = { due: 0, taken: 0, skipped: 0, missed: 0, percent: null };
    var day = fromIso, guard = 0;
    while (day && day <= toIso && guard++ < 400) {
      medDosesOn(state.meds, state.taken, day).forEach(function (d) {
        if (medId && d.medId !== medId) return;
        if (day > todayIso || (day === todayIso && d.time > nowTime)) return;
        r.due++;
        if (d.status === 'taken') r.taken++;
        else if (d.status === 'skipped') r.skipped++;
        else r.missed++;
      });
      day = addDays(day, 1);
    }
    if (r.due) r.percent = Math.round(r.taken / r.due * 100);
    return r;
  }

  // Zoznam dávok označených ako užité v intervale [fromIso, toIso] (vrátane).
  function medsTakenBetween(state, fromIso, toIso) {
    var out = [];
    var byId = {};
    (state.meds || []).forEach(function (m) { byId[m.id] = m; });
    Object.keys(state.taken || {}).forEach(function (date) {
      if (date < fromIso || date > toIso) return;
      Object.keys(state.taken[date]).forEach(function (key) {
        if (doseStatus(state.taken[date][key]) !== 'taken') return;
        var medId = key.split('|')[0];
        if (byId[medId]) out.push({ date: date, name: byId[medId].name });
      });
    });
    (state.prnLog || []).forEach(function (u) {
      if (u.date >= fromIso && u.date <= toIso && byId[u.medId]) out.push({ date: u.date, name: byId[u.medId].name });
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }

  // Lieky užité v dňoch pred príznakom (vrátane dňa príznaku). Vráti unikátne názvy.
  function medsBeforeSymptom(state, symptom, days) {
    var from = addDays(symptom.date, -(days == null ? 3 : days));
    var names = [];
    medsTakenBetween(state, from, symptom.date).forEach(function (x) {
      if (names.indexOf(x.name) === -1) names.push(x.name);
    });
    return names;
  }

  // Najvyššia intenzita pre každý deň, v intervale.
  function severityByDay(symptoms, fromIso, toIso) {
    var byDay = {};
    (symptoms || []).forEach(function (s) {
      if (s.date < fromIso || s.date > toIso) return;
      byDay[s.date] = Math.max(byDay[s.date] || 0, Number(s.severity) || 0);
    });
    return Object.keys(byDay).sort().map(function (d) { return { date: d, max: byDay[d] }; });
  }

  // ---- Preventívne prehliadky ----

  // status: 'unknown' (nikdy evidované), 'overdue', 'soon' (do 30 dní), 'ok'
  function checkupStatus(checkup, todayIso) {
    if (!checkup.lastDate) return { status: 'unknown', dueDate: null, days: null };
    var due = addMonths(checkup.lastDate, checkup.intervalMonths);
    var days = daysBetween(todayIso, due);
    var status = days < 0 ? 'overdue' : days <= 30 ? 'soon' : 'ok';
    return { status: status, dueDate: due, days: days };
  }

  // Štandardné prehliadky, ktoré ešte používateľ nemá. Vracia názov v aktuálnom jazyku.
  function missingStandardCheckups(checkups) {
    var list = checkups || [];
    return STANDARD_CHECKUPS.filter(function (s) {
      return !list.some(function (c) {
        return c.stdKey === s.key || (!c.stdKey && c.name === LEGACY_STD_NAMES[s.key]);
      });
    }).map(function (s) {
      return { key: s.key, name: T(s.key), intervalMonths: s.intervalMonths };
    });
  }

  // Očkovanie: stav podľa termínu ďalšej dávky. Bez termínu -> status null.
  function vaccinationStatus(vacc, todayIso) {
    if (!vacc.nextDate) return { status: null, days: null };
    var days = daysBetween(todayIso, vacc.nextDate);
    return { status: days < 0 ? 'overdue' : days <= 30 ? 'soon' : 'ok', days: days };
  }

  // ---- Merania a výsledky ----

  // Merania daného typu v intervale, zoradené podľa dátumu a času.
  function measurementSeries(list, type, fromIso, toIso) {
    return (list || []).filter(function (m) {
      return m.type === type && m.date >= fromIso && m.date <= toIso;
    }).map(function (m) {
      return { id: m.id, date: m.date, time: m.time || '', value: Number(m.value), value2: m.value2 == null ? null : Number(m.value2), notes: m.notes || '' };
    }).sort(function (a, b) {
      return a.date + a.time < b.date + b.time ? -1 : a.date + a.time > b.date + b.time ? 1 : 0;
    });
  }

  // Stav výsledku voči referenčnému rozsahu: 'low', 'high', 'ok' alebo null (bez rozsahu).
  function labStatus(lab) {
    var hasLow = lab.refLow != null && lab.refLow !== '';
    var hasHigh = lab.refHigh != null && lab.refHigh !== '';
    if (!hasLow && !hasHigh) return null;
    var v = Number(lab.value);
    if (hasLow && v < Number(lab.refLow)) return 'low';
    if (hasHigh && v > Number(lab.refHigh)) return 'high';
    return 'ok';
  }

  // Názvy vyšetrení (bez duplicít, bez ohľadu na veľkosť písmen), so zachovaním prvého zápisu.
  function labNames(labs) {
    var seen = {}, out = [];
    (labs || []).forEach(function (l) {
      var k = String(l.name || '').trim().toLowerCase();
      if (k && !seen[k]) { seen[k] = true; out.push(String(l.name).trim()); }
    });
    return out;
  }

  // Výsledky jedného vyšetrenia, zoradené podľa dátumu.
  function labSeries(labs, name) {
    var key = String(name || '').trim().toLowerCase();
    return (labs || []).filter(function (l) {
      return String(l.name || '').trim().toLowerCase() === key;
    }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }

  // CSV: hodnoty v úvodzovkách, dvojité úvodzovky sa zdvojujú.
  function csvCell(v) {
    return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  }

  // CSV z hlavičky a riadkov (každá bunka v úvodzovkách, riadky oddelené \n).
  function toCSV(head, rows) {
    return [head].concat(rows || []).map(function (r) { return r.map(csvCell).join(','); }).join('\n');
  }

  // CSV meraní. Hodnoty sú v základných jednotkách (mmHg, /min, kg, mmol/L, °C).
  function measurementsCSV(list) {
    var lines = ['date,time,type,value,value2,pulse,unit,notes'];
    (list || []).slice().sort(function (a, b) { return a.date + (a.time || '') < b.date + (b.time || '') ? -1 : 1; }).forEach(function (m) {
      var unit = MEASURE_TYPES[m.type] ? MEASURE_TYPES[m.type].unit : '';
      lines.push([m.date, m.time || '', m.type, m.value, m.value2 == null ? '' : m.value2, hasPulse(m) ? m.pulse : '', unit, m.notes || ''].map(csvCell).join(','));
    });
    return lines.join('\n');
  }

  // Starý kontakt v núdzi „meno, telefón“ v jednom poli rozdelí na meno a telefón.
  function splitContact(text) {
    var s = String(text || '').trim();
    var m = s.match(/\+?\(?\d[\d\s()\/.-]{5,}\d/g);
    if (!m) return { name: s, phone: '' };
    var phone = m[m.length - 1].trim();
    var name = s.replace(phone, '').replace(/^[\s,;:、，–-]+|[\s,;:、，–-]+$/g, '').trim();
    return { name: name, phone: phone };
  }
  // Číslo pre odkaz tel: (bez medzier, zátvoriek a pomlčiek).
  function telHref(phone) { return 'tel:' + String(phone || '').replace(/[^\d+]/g, ''); }

  // ---- Grafy a štatistika meraní ----

  // Okrúhle hodnoty osi grafu (napr. 60, 80, 100…): krok 1, 2, 2,5 alebo 5 × 10^n, približne count intervalov.
  function niceTicks(min, max, count) {
    min = Number(min); max = Number(max); count = count || 4;
    if (!isFinite(min) || !isFinite(max)) return [0, 1];
    if (min === max) { min -= 1; max += 1; }
    var raw = (max - min) / count, mag = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / mag;
    var step = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
    var lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
    for (var v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }

  function hasPulse(m) { return m && m.pulse != null && m.pulse !== '' && isFinite(Number(m.pulse)); }
  function timeKey(p) { return p.date + ' ' + (p.time || ''); }
  function byTime(a, b) { var x = timeKey(a), y = timeKey(b); return x < y ? -1 : x > y ? 1 : 0; }

  // Merania s rovnakým dátumom a časom sa spoja do jedného bodu s priemernou hodnotou. Výsledok je zoradený.
  function averageSameTime(list) {
    var groups = {}, order = [];
    (list || []).forEach(function (p) {
      var k = timeKey(p);
      if (!groups[k]) { groups[k] = { date: p.date, time: p.time || '', sum: 0, n: 0, sum2: 0, n2: 0 }; order.push(k); }
      var g = groups[k];
      g.sum += Number(p.value); g.n++;
      if (p.value2 != null && p.value2 !== '' && !isNaN(p.value2)) { g.sum2 += Number(p.value2); g.n2++; }
    });
    return order.map(function (k) {
      var g = groups[k];
      return { date: g.date, time: g.time, value: g.sum / g.n, value2: g.n2 ? g.sum2 / g.n2 : null };
    }).sort(byTime);
  }

  // Pulz: samostatné meranie tepu aj pulz zapísaný pri krvnom tlaku. bpOnly = len pulz z merania tlaku.
  function pulseSeries(list, fromIso, toIso, bpOnly) {
    return (list || []).filter(function (m) {
      return m.date >= fromIso && m.date <= toIso && ((m.type === 'pulse' && !bpOnly) || (m.type === 'bp' && hasPulse(m)));
    }).map(function (m) {
      return { date: m.date, time: m.time || '', value: Number(m.type === 'pulse' ? m.value : m.pulse), value2: null };
    }).sort(byTime);
  }

  // Dátumy, ktoré patria do grafu daného typu (pri tepe aj pulz z merania tlaku).
  function measureDates(list, type) {
    return (list || []).filter(function (m) {
      return m.type === type || (type === 'pulse' && m.type === 'bp' && hasPulse(m));
    }).map(function (m) { return m.date; }).sort();
  }

  // Rozsah grafu. period: 'auto' (podľa meraní, max. 365 dní), '7', '30', '90' (dní do dnes), 'all'. Vždy aspoň 7 dní.
  function chartRange(dates, todayIso, period) {
    var from, to;
    if (period === '7' || period === '30' || period === '90') {
      to = todayIso; from = addDays(todayIso, -(Number(period) - 1));
      return { from: from, to: to };
    }
    to = dates.length ? dates[dates.length - 1] : todayIso;
    from = dates.length ? dates[0] : addDays(todayIso, -6);
    if (period !== 'all' && from < addDays(to, -365)) from = addDays(to, -365);
    if (daysBetween(from, to) < 6) to = addDays(from, 6);
    return { from: from, to: to };
  }

  // Priemer, minimum a maximum (pri tlaku aj pre dolnú hodnotu).
  function measureStats(points) {
    var v = [], v2 = [];
    (points || []).forEach(function (p) {
      if (isNumber(p.value)) v.push(Number(p.value));
      if (p.value2 != null && isNumber(p.value2)) v2.push(Number(p.value2));
    });
    function agg(a) {
      if (!a.length) return null;
      var s = 0; a.forEach(function (x) { s += x; });
      return { avg: s / a.length, min: Math.min.apply(null, a), max: Math.max.apply(null, a) };
    }
    return { n: v.length, main: agg(v), second: agg(v2) };
  }

  // Počet meraní tlaku od cieľovej hodnoty používateľa vyššie (stačí horný alebo dolný).
  function bpHighCount(points, sysLimit, diaLimit) {
    return (points || []).filter(function (p) { return Number(p.value) >= sysLimit || (p.value2 != null && Number(p.value2) >= diaLimit); }).length;
  }
  // Počet hodnôt mimo rozsahu (napr. tep mimo 60–100).
  function outsideCount(points, lo, hi) {
    return (points || []).filter(function (p) { return Number(p.value) < lo || Number(p.value) > hi; }).length;
  }

  // ---- Jednotky (údaje sa ukladajú v základných jednotkách mmol/L a °C) ----
  var GLUCOSE_MGDL = 18.016;
  function displayUnit(type, units) {
    units = units || {};
    if (type === 'glucose' && units.glucose === 'mgdl') return 'mg/dL';
    if (type === 'temp' && units.temp === 'f') return '°F';
    return MEASURE_TYPES[type] ? MEASURE_TYPES[type].unit : '';
  }
  function toDisplay(type, v, units) {
    if (v == null || v === '' || !isFinite(Number(v))) return v;
    v = Number(v); units = units || {};
    if (type === 'glucose' && units.glucose === 'mgdl') return v * GLUCOSE_MGDL;
    if (type === 'temp' && units.temp === 'f') return v * 9 / 5 + 32;
    return v;
  }
  function fromDisplay(type, v, units) {
    if (v == null || v === '' || !isFinite(Number(v))) return v;
    v = Number(v); units = units || {};
    if (type === 'glucose' && units.glucose === 'mgdl') return Math.round(v / GLUCOSE_MGDL * 1000) / 1000;
    if (type === 'temp' && units.temp === 'f') return Math.round((v - 32) * 5 / 9 * 100) / 100;
    return v;
  }

  // BMI z hmotnosti (kg) a výšky (cm), zaokrúhlené na desatiny; bez výšky null.
  function bmi(weightKg, heightCm) {
    var w = Number(weightKg), h = Number(heightCm) / 100;
    if (!(w > 0) || !(h > 0)) return null;
    return Math.round(w / (h * h) * 10) / 10;
  }

  // Vek v celých rokoch k danému dňu; dátum narodenia v budúcnosti alebo neplatný → null.
  function ageYears(birthIso, todayIso) {
    var b = parseISO(birthIso), d = parseISO(todayIso);
    if (!b || !d || b > d) return null;
    var a = d.getFullYear() - b.getFullYear();
    if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) a--;
    return a;
  }

  // Pripomienka merania: časy, ktoré v daný deň ešte čakajú.
  // Čas sa vynechá, ak už existuje meranie daného typu do 2 hodín pred ním.
  function measureRemindersFor(cfg, list, day) {
    if (!cfg || !cfg.on || !MEASURE_TYPES[cfg.type]) return [];
    var done = (list || []).filter(function (m) {
      return m.date === day && m.time && (m.type === cfg.type || (cfg.type === 'pulse' && m.type === 'bp' && hasPulse(m)));
    }).map(function (m) { return toMinutes(m.time); });
    return (cfg.times || []).filter(isValidTime).slice().sort().filter(function (rt) {
      var r = toMinutes(rt);
      return !done.some(function (x) { return x >= r - 120 && x <= r; });
    });
  }
  function toMinutes(tm) { var p = String(tm).split(':'); return Number(p[0]) * 60 + Number(p[1]); }

  // ---- Validácia ----

  function requireText(value, label) {
    if (!value || !String(value).trim()) return T('errRequired', { label: label });
    return null;
  }

  function isNumber(v) {
    return v !== '' && v != null && isFinite(Number(v));
  }

  // História lieku po dňoch (od toIso dozadu po fromIso). Plánované dávky podľa rozvrhu a k nim aj označené
  // dávky, ktoré už v rozvrhu nie sú (zmenený čas). Stav dávky: taken, skipped, missed (mala byť, neoznačená)
  // alebo pending (dnes, ešte nenastala). Stav dňa: ok (všetky splatné užité), part, bad (žiadna užitá),
  // pending (len budúce), none (žiadna dávka); pri lieku podľa potreby prn (počet užití) alebo none.
  function medHistory(state, medId, fromIso, toIso, todayIso, nowTime) {
    var med = null;
    (state.meds || []).forEach(function (m) { if (m.id === medId) med = m; });
    var out = [], day = toIso, guard = 0, prefix = medId + '|';
    while (day && day >= fromIso && guard++ < 400) {
      var rec = { date: day, doses: [], prn: [], state: 'none' };
      if (med && isPrn(med)) {
        rec.prn = prnUses(state, medId, day, day).slice().reverse();
        if (rec.prn.length) rec.state = 'prn';
      } else {
        var marks = (state.taken || {})[day] || {}, seen = {};
        if (med && medScheduledOn(med, day)) (med.times || []).forEach(function (time) { seen[time] = true; });
        Object.keys(marks).forEach(function (key) {
          if (key.indexOf(prefix) === 0 && doseStatus(marks[key])) seen[key.slice(prefix.length)] = true;
        });
        Object.keys(seen).sort().forEach(function (time) {
          var st = doseStatus(marks[prefix + time]);
          if (!st) st = day < todayIso || (day === todayIso && time <= nowTime) ? 'missed' : 'pending';
          rec.doses.push({ time: time, status: st });
        });
        var due = rec.doses.filter(function (d) { return d.status !== 'pending'; });
        var tk = due.filter(function (d) { return d.status === 'taken'; }).length;
        if (due.length) rec.state = tk === due.length ? 'ok' : tk ? 'part' : 'bad';
        else if (rec.doses.length) rec.state = 'pending';
      }
      out.push(rec);
      day = addDays(day, -1);
    }
    return out;
  }

  // História návštev (jedného lekára): zoznam od najnovšej, počet minulých, posledná, najbližšia
  // (plánovaná návšteva, inak odporúčaný termín z poľa nextVisit), priemerný odstup v dňoch a počty po mesiacoch.
  function visitHistory(visits, todayIso) {
    function key(v) { return v.date + ' ' + (v.time || ''); }
    var all = (visits || []).filter(function (v) { return v && parseISO(v.date); })
      .sort(function (a, b) { return key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0; });
    var past = all.filter(function (v) { return v.date < todayIso; });
    var planned = all.filter(function (v) { return v.date >= todayIso; });
    var next = planned.length ? planned[planned.length - 1].date : null, nextKind = next ? 'planned' : null;
    if (!next) {
      all.forEach(function (v) {
        if (v.nextVisit && parseISO(v.nextVisit) && v.nextVisit >= todayIso && (!next || v.nextVisit < next)) next = v.nextVisit;
      });
      if (next) nextKind = 'recommended';
    }
    var days = [];
    past.forEach(function (v) { if (days.indexOf(v.date) < 0) days.push(v.date); });
    days.sort();
    var gaps = [];
    for (var i = 1; i < days.length; i++) gaps.push(daysBetween(days[i - 1], days[i]));
    var months = {};
    all.forEach(function (v) { var m = v.date.slice(0, 7); months[m] = (months[m] || 0) + 1; });
    return {
      list: all, past: past.length, planned: planned.length, last: past.length ? past[0].date : null,
      next: next, nextKind: nextKind,
      avgGap: gaps.length ? Math.round(gaps.reduce(function (a, b) { return a + b; }, 0) / gaps.length) : null,
      months: months
    };
  }

  // Užitia lieku podľa potreby v intervale (najnovšie prvé).
  function prnUses(state, medId, fromIso, toIso) {
    return (state.prnLog || []).filter(function (u) {
      return u.medId === medId && (!fromIso || u.date >= fromIso) && (!toIso || u.date <= toIso);
    }).sort(function (a, b) { var x = a.date + ' ' + a.time, y = b.date + ' ' + b.time; return x < y ? 1 : x > y ? -1 : 0; });
  }

  function validateMed(m) {
    var prn = m.repeat === 'prn';
    return requireText(m.name, T('labelMedName')) ||
      (prn ? ((m.times || []).every(isValidTime) ? null : T('errTimeFormat')) :
        (m.times && m.times.length ? (m.times.every(isValidTime) ? null : T('errTimeFormat')) : T('errNeedTime'))) ||
      (m.repeat === 'weekdays' && !(m.weekdays || []).length ? T('errNeedWeekday') : null) ||
      (m.repeat === 'interval' && !(Number.isInteger(m.everyDays) && m.everyDays >= 2 && m.everyDays <= 90) ? T('errEveryDays') : null) ||
      (m.repeat === 'interval' && !m.startDate ? T('errIntervalStart') : null) ||
      (m.startDate && !parseISO(m.startDate) ? T('errStartDate') : null) ||
      (m.endDate && !parseISO(m.endDate) ? T('errEndDate') : null) ||
      (m.startDate && m.endDate && m.endDate < m.startDate ? T('errEndBeforeStart') : null) ||
      (m.stock != null && !(Number.isInteger(m.stock) && m.stock >= 0) ? T('errStock') : null);
  }

  function validateSymptom(s) {
    return requireText(s.name, T('labelSymptomName')) ||
      (parseISO(s.date) ? null : T('errDate')) ||
      (s.time && !isValidTime(s.time) ? T('errTime') : null) ||
      (s.severity >= 1 && s.severity <= 10 ? null : T('errSeverity'));
  }

  // Pripomienky návštevy: deň vopred o remDay (predvolene 18:00, '' = vypnuté) a remBefore minút pred časom
  // návštevy (predvolene 120, 0 = vypnuté; bez času návštevy v jej deň o 7:30). remAlarm = obe zvonia ako budík.
  var VISIT_REM_DAY = '18:00', VISIT_REM_BEFORE = 120, VISIT_REM_NOTIME = '07:30';
  var VISIT_REM_OPTIONS = [0, 15, 30, 60, 120, 180, 240, 360];
  function visitRemindersOn(v, day) {
    var out = [];
    if (!v || !parseISO(v.date)) return out;
    var remDay = v.remDay == null ? VISIT_REM_DAY : v.remDay;
    if (remDay && isValidTime(remDay) && v.date === addDays(day, 1)) out.push({ key: 'visit1|' + v.id, time: remDay, kind: 'day', alarm: !!v.remAlarm });
    var mins = v.remBefore == null || v.remBefore === '' ? VISIT_REM_BEFORE : +v.remBefore;
    if (!(mins > 0)) return out;
    if (v.time && isValidTime(v.time)) {
      var p = v.time.split(':'), tot = +p[0] * 60 + +p[1] - mins;
      if (addDays(v.date, Math.floor(tot / 1440)) === day) out.push({ key: 'visit2|' + v.id, time: addMinutes(v.time, -mins), kind: 'before', alarm: !!v.remAlarm });
    } else if (v.date === day) out.push({ key: 'visit0|' + v.id, time: VISIT_REM_NOTIME, kind: 'today', alarm: !!v.remAlarm });
    return out;
  }

  function validateVisit(v) {
    return (parseISO(v.date) ? null : T('errVisitDate')) ||
      (v.time && !isValidTime(v.time) ? T('errTime') : null) ||
      (v.remDay && !isValidTime(v.remDay) ? T('errTime') : null) ||
      (v.nextVisit && !parseISO(v.nextVisit) ? T('errNextVisit') : null) ||
      (v.nextVisitTime && !isValidTime(v.nextVisitTime) ? T('errTime') : null) ||
      (requireText(v.doctor || v.specialty, T('labelDoctorOrSpecialty')));
  }

  function validateCheckup(c) {
    return requireText(c.name, T('labelCheckupName')) ||
      (c.intervalMonths >= 1 && c.intervalMonths <= 120 ? null : T('errInterval')) ||
      (c.lastDate && !parseISO(c.lastDate) ? T('errLastCheckup') : null);
  }

  function validateMeasurement(m) {
    var type = MEASURE_TYPES[m.type];
    if (!type) return T('errMeasureType');
    if (!parseISO(m.date)) return T('errDate');
    if (m.time && !isValidTime(m.time)) return T('errTime');
    if (!isNumber(m.value) || Number(m.value) < type.min || Number(m.value) > type.max) return T('errMeasureValue');
    if (type.two && (!isNumber(m.value2) || Number(m.value2) < 20 || Number(m.value2) > 200)) return T('errMeasureValue2');
    if (type.two && m.pulse != null && m.pulse !== '' && (!isNumber(m.pulse) || Number(m.pulse) < 20 || Number(m.pulse) > 250)) return T('errMeasurePulse');
    return null;
  }

  function validateLab(l) {
    return requireText(l.name, T('labelLabName')) ||
      (parseISO(l.date) ? null : T('errDate')) ||
      (isNumber(l.value) ? null : T('errLabValue')) ||
      (l.refLow !== '' && l.refLow != null && !isNumber(l.refLow) ? T('errLabValue') : null) ||
      (l.refHigh !== '' && l.refHigh != null && !isNumber(l.refHigh) ? T('errLabValue') : null) ||
      (isNumber(l.refLow) && isNumber(l.refHigh) && Number(l.refLow) > Number(l.refHigh) ? T('errLabValue') : null);
  }

  function validateVaccination(v) {
    return requireText(v.name, T('labelVaccName')) ||
      (parseISO(v.date) ? null : T('errVaccDate')) ||
      (v.nextDate && !parseISO(v.nextDate) ? T('errVaccNext') : null);
  }

  function validateContact(c) {
    return requireText(c.name, T('labelContactName'));
  }

  // Príloha: len fotky a PDF, najviac 5 MB.
  function validateFile(mime, size) {
    if (!size) return T('errAttFile');
    if (!(String(mime || '').indexOf('image/') === 0 || mime === 'application/pdf')) return T('errAttType');
    if (size > MAX_ATTACHMENT_BYTES) return T('errAttSize');
    return null;
  }

  // ---- Otázky a príprava na návštevu ----

  // Otázky, ktoré patria k návšteve (alebo nie sú priradené k žiadnej) a nie sú vyriešené.
  function openQuestionsFor(questions, visitId) {
    return (questions || []).filter(function (q) {
      if (q.done) return false;
      return !visitId || !q.visitId || q.visitId === visitId;
    });
  }

  function questionsText(questions, visitLabel) {
    var lines = [T('questionsHeader') + (visitLabel ? ' (' + visitLabel + ')' : '') + ':', ''];
    (questions || []).forEach(function (q, i) {
      lines.push((i + 1) + '. ' + q.text);
    });
    if (!questions || !questions.length) lines.push(T('noQuestionsYet'));
    return lines.join('\n');
  }

  // Zhrnutie pre lekára pred návštevou: lieky, problémy, príznaky za 28 dní a otázky.
  // Stav problému sa ukladá ako 'aktívny' (filter je podľa uloženej hodnoty, nie podľa jazyka).
  function prepSummary(state, visit, todayIso) {
    var lines = [];
    var from = addDays(todayIso, -28);
    var meds = (state.meds || []).filter(function (m) { return medActiveOn(m, todayIso); });
    lines.push(T('prepCurrentMeds'));
    lines.push(meds.length ? meds.map(function (m) {
      return '- ' + m.name + (m.dose ? ' (' + m.dose + ')' : '') + ', ' + (m.times || []).join(', ');
    }).join('\n') : '- ' + T('none'));
    var problems = (state.problems || []).filter(function (p) { return p.status === 'aktívny'; });
    lines.push('', T('prepProblems'));
    lines.push(problems.length ? problems.map(function (p) { return '- ' + p.name; }).join('\n') : '- ' + T('none'));
    var symptoms = (state.symptoms || []).filter(function (s) { return s.date >= from && s.date <= todayIso; });
    lines.push('', T('prepSymptoms'));
    lines.push(symptoms.length ? symptoms.sort(function (a, b) { return a.date < b.date ? -1 : 1; }).map(function (s) {
      return '- ' + s.date + ' ' + s.name + ' (' + s.severity + '/10)';
    }).join('\n') : '- ' + T('none'));
    var questions = openQuestionsFor(state.questions, visit ? visit.id : null);
    lines.push('', T('prepQuestions'));
    lines.push(questions.length ? questions.map(function (q, i) { return (i + 1) + '. ' + q.text; }).join('\n') : '- ' + T('none'));
    return lines.join('\n');
  }

  // ---- Údaje: export / import / zlúčenie / zálohovanie ----

  // Menzes: záznamy { start, end?, flow? }. Cyklus = priemer posledných 6 odstupov začiatkov (15–60 dní),
  // dĺžka = priemer posledných 6 záznamov s koncom. Ďalšia menzes = posledný začiatok + cyklus.
  function mensesStats(list, tod) {
    // Záznam „špinenie mimo cyklu“ nie je menzes, do cyklu sa nepočíta.
    var rs = (list || []).filter(function (x) { return x && parseISO(x.start) && (x.unusual || []).indexOf('spotting') < 0; })
      .sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
    if (!rs.length) return null;
    var avg = function (a) { return a.length ? Math.round(a.reduce(function (n, x) { return n + x; }, 0) / a.length) : null; };
    var gaps = [];
    for (var i = 1; i < rs.length; i++) {
      var g = daysBetween(rs[i - 1].start, rs[i].start);
      if (g >= 15 && g <= 60) gaps.push(g);
    }
    var lens = rs.filter(function (x) { return x.end && parseISO(x.end); }).map(function (x) { return daysBetween(x.start, x.end) + 1; })
      .filter(function (n) { return n >= 1 && n <= 15; });
    var last = rs[rs.length - 1], recent = gaps.slice(-6), cycle = avg(recent);
    var next = cycle ? addDays(last.start, cycle) : null;
    // Pravidelnosť: rozdiel najdlhšieho a najkratšieho z posledných cyklov; do 7 dní = pravidelný.
    var spread = recent.length >= 2 ? Math.max.apply(null, recent) - Math.min.apply(null, recent) : null;
    return { last: last, cycleDay: daysBetween(last.start, tod) + 1, cycle: cycle, length: avg(lens.slice(-6)), next: next, nextIn: next ? daysBetween(tod, next) : null,
      spread: spread, regular: spread == null ? null : spread <= 7 };
  }
  // Cykly pre graf: pre každú menzes dĺžka cyklu (do ďalšej menzes, 15–60 dní, inak null) a dĺžka krvácania.
  function mensesCycles(list) {
    var rs = (list || []).filter(function (x) { return x && parseISO(x.start) && (x.unusual || []).indexOf('spotting') < 0; })
      .sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
    return rs.map(function (x, i) {
      var g = i + 1 < rs.length ? daysBetween(x.start, rs[i + 1].start) : null;
      var len = x.end && parseISO(x.end) ? daysBetween(x.start, x.end) + 1 : null;
      return { start: x.start, cycle: g >= 15 && g <= 60 ? g : null, length: len >= 1 && len <= 15 ? len : null,
        flow: x.flow || '', pains: (x.pains || []).slice(), pms: (x.pms || []).slice(), heavy: (x.unusual || []).indexOf('heavy') >= 0 };
    });
  }
  // ---- Záznam aktivity (lieky, návštevy, notifikácie a budíky) ----
  // Položka: { id, at (ms), ev, ... }. Uchováva sa LOG_DAYS dní, najviac LOG_MAX položiek.
  var LOG_MAX = 5000, LOG_DAYS = 400;
  function pruneLog(log, nowMs) {
    var min = nowMs - LOG_DAYS * 86400000;
    var a = (log || []).filter(function (e) { return e && typeof e.at === 'number' && e.at >= min; });
    a.sort(function (x, y) { return x.at - y.at; });
    return a.length > LOG_MAX ? a.slice(a.length - LOG_MAX) : a;
  }
  // Zmeny polí keys medzi starým a novým záznamom: [[pole, staré, nové], ...]. Prázdne hodnoty ('', [], null) sú rovnaké.
  // blobKeys (napr. fotka): namiesto obsahu sa zapíše len true (je) / null (nie je).
  function diffFields(oldObj, newObj, keys, blobKeys) {
    blobKeys = blobKeys || [];
    function norm(v) {
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return null;
      if (typeof v === 'number' && !isFinite(v)) return null;
      if (typeof v === 'string' && v.length > 300) return v.slice(0, 300) + '…';
      return v;
    }
    var out = [];
    keys.forEach(function (k) {
      var a = (oldObj || {})[k], b = (newObj || {})[k];
      if (blobKeys.indexOf(k) >= 0) {
        if ((a || null) !== (b || null)) out.push([k, a ? true : null, b ? true : null]);
        return;
      }
      a = norm(a); b = norm(b);
      if (JSON.stringify(a) !== JSON.stringify(b)) out.push([k, a, b]);
    });
    return out;
  }
  // Skupina udalosti: 'med' (liek a dávky), 'visit', 'notif' (notifikácia, budík, ťuknutie).
  var LOG_MED = ['med-add', 'med-edit', 'med-del', 'dose', 'snooze', 'prn', 'prn-del'];
  var LOG_VISIT = ['visit-add', 'visit-edit', 'visit-del', 'visit-next'];
  var LOG_NOTIF = ['notif', 'click', 'missed'];
  var LOG_CONTACT = ['contact-add', 'contact-edit', 'contact-del'];
  function logGroup(e) {
    if (LOG_MED.indexOf(e.ev) >= 0) return 'med';
    if (LOG_VISIT.indexOf(e.ev) >= 0) return 'visit';
    if (LOG_NOTIF.indexOf(e.ev) >= 0) return 'notif';
    if (LOG_CONTACT.indexOf(e.ev) >= 0) return 'contact';
    return '';
  }
  // Filter: { kind: 'med'|'visit'|'notif'|'contact'|'', medId, contactId, visitId, q }. hay = zobrazený text položky (na hľadanie).
  // Pri kind 'med'/'visit' patria k lieku/návšteve aj jej notifikácie a budíky.
  function logMatches(e, f, hay) {
    f = f || {};
    if (f.kind) {
      var g = logGroup(e);
      if (f.kind === 'notif' || f.kind === 'contact' ? g !== f.kind : !(g === f.kind || (g === 'notif' && e.what === (f.kind === 'med' ? 'dose' : 'visit')))) return false;
    }
    if (f.medId && e.medId !== f.medId) return false;
    if (f.contactId && e.contactId !== f.contactId) return false;
    if (f.visitId && e.visitId !== f.visitId) return false;
    // Dátum od – do (vrátane), podľa miestneho dňa záznamu.
    if (f.from || f.to) {
      var day = isoDate(new Date(e.at));
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
    }
    if (f.q) {
      var words = String(f.q).toLowerCase().split(/\s+/).filter(Boolean);
      var text = [hay || '', e.name || '', JSON.stringify(e.ch || [])].join(' ').toLowerCase();
      if (!words.every(function (w) { return text.indexOf(w) >= 0; })) return false;
    }
    return true;
  }

  function emptyState() {
    var s = { taken: {}, snoozes: {}, settings: {}, log: [] };
    COLLECTIONS.forEach(function (k) { s[k] = []; });
    return s;
  }

  function normalizeState(raw) {
    var s = emptyState();
    if (!raw || typeof raw !== 'object') return s;
    COLLECTIONS.forEach(function (k) {
      if (Array.isArray(raw[k])) s[k] = raw[k].filter(function (x) { return x && typeof x === 'object'; });
    });
    if (raw.taken && typeof raw.taken === 'object') s.taken = raw.taken;
    if (raw.snoozes && typeof raw.snoozes === 'object') s.snoozes = raw.snoozes;
    if (raw.settings && typeof raw.settings === 'object') s.settings = raw.settings;
    if (Array.isArray(raw.log)) s.log = raw.log.filter(function (e) { return e && typeof e === 'object' && typeof e.at === 'number'; });
    return s;
  }

  function dataCount(state) {
    return COLLECTIONS.reduce(function (n, k) {
      return n + (state[k] ? state[k].length : 0);
    }, 0);
  }

  // Zlúči dve stavy: záznamy s rovnakým id nahradí záznam z incoming, ostatné sa pridajú.
  function mergeState(current, incoming) {
    var a = normalizeState(current), b = normalizeState(incoming);
    var out = emptyState();
    COLLECTIONS.forEach(function (k) {
      var byId = {}, order = [];
      a[k].concat(b[k]).forEach(function (item) {
        if (!(item.id in byId)) order.push(item.id);
        byId[item.id] = item;
      });
      out[k] = order.map(function (id) { return byId[id]; });
    });
    Object.keys(a.taken).concat(Object.keys(b.taken)).forEach(function (date) {
      out.taken[date] = Object.assign({}, a.taken[date], b.taken[date]);
    });
    Object.keys(a.snoozes).concat(Object.keys(b.snoozes)).forEach(function (date) {
      out.snoozes[date] = Object.assign({}, a.snoozes[date], b.snoozes[date]);
    });
    out.settings = Object.assign({}, b.settings, a.settings);
    var seenLog = {};
    out.log = a.log.concat(b.log).filter(function (e) { if (!e.id || seenLog[e.id]) return !e.id; seenLog[e.id] = true; return true; })
      .sort(function (x, y) { return x.at - y.at; });
    return out;
  }

  // Záloha je potrebná, ak existujú údaje a posledný export bol pred aspoň 30 dňami (alebo nikdy).
  function backupDue(state, lastExportIso, todayIso) {
    if (dataCount(state) === 0) return false;
    if (!lastExportIso) return true;
    return daysBetween(lastExportIso, todayIso) >= BACKUP_EVERY_DAYS;
  }

  // attachmentData: { idPrílohy: base64 } – obsah príloh (voliteľné).
  function exportJSON(state, attachmentData) {
    var out = { schema: SCHEMA, version: VERSION, exportedAt: new Date().toISOString(), data: normalizeState(state) };
    if (attachmentData && Object.keys(attachmentData).length) out.attachmentData = attachmentData;
    return JSON.stringify(out, null, 2);
  }

  // Zašifrovaná záloha (obálka z securebox.js) sa najprv musí rozšifrovať.
  function isEncryptedBackup(text) {
    try { var o = JSON.parse(text); return !!(o && o.encrypted === true); } catch (e) { return false; }
  }

  // Vyhodí chybu, ak súbor nie je zálohou tejto appky. Vracia { state, attachmentData }.
  function importJSON(text) {
    var obj;
    try { obj = JSON.parse(text); } catch (e) { throw new Error(T('errImportJson')); }
    if (!obj || obj.schema !== SCHEMA || !obj.data) throw new Error(T('errImportNotBackup'));
    if (obj.version !== VERSION) throw new Error(T('errImportVersion', { v: obj.version }));
    return { state: normalizeState(obj.data), attachmentData: obj.attachmentData || {} };
  }

  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // ---- Tiesňové čísla podľa krajiny (ISO kód). Predvolené je 112 (EÚ). ----
  // Overte pred vydaním; ide o všeobecné tiesňové číslo krajiny.
  var EMERGENCY_DEFAULT = '112';
  var EMERGENCY_NUMBERS = {
    AT: '112', BE: '112', BG: '112', CH: '112', CY: '112', CZ: '112', DE: '112', DK: '112', EE: '112',
    ES: '112', FI: '112', FR: '112', GR: '112', HR: '112', HU: '112', IE: '112', IT: '112', LT: '112',
    LU: '112', LV: '112', MT: '112', NL: '112', NO: '112', PL: '112', PT: '112', RO: '112', SE: '112',
    SI: '112', SK: '112', IN: '112', RU: '112', UA: '112', TR: '112',
    GB: '999', AU: '000', NZ: '111', US: '911', CA: '911', MX: '911', JP: '119', KR: '119', CN: '120', BR: '192'
  };

  // Vlastné tiesňové číslo: číslice, +, *, # a medzery, 2–20 znakov; inak ''.
  function cleanEmergency(v) {
    v = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return /^[0-9+*#][0-9*# ]{1,19}$/.test(v) && /[0-9]/.test(v) ? v : '';
  }
  // Číslo pre zvolenú krajinu alebo vlastné číslo ('custom'); bez voľby alebo neznámy kód -> 112.
  function emergencyNumber(code, custom) {
    if (code === 'custom') return cleanEmergency(custom) || EMERGENCY_DEFAULT;
    return (code && EMERGENCY_NUMBERS[code]) || EMERGENCY_DEFAULT;
  }

  var api = {
    emergencyNumber: emergencyNumber, cleanEmergency: cleanEmergency, EMERGENCY_NUMBERS: EMERGENCY_NUMBERS, EMERGENCY_DEFAULT: EMERGENCY_DEFAULT,
    isoDate: isoDate, parseISO: parseISO, isValidTime: isValidTime, addMonths: addMonths, addDays: addDays, daysBetween: daysBetween, addMinutes: addMinutes,
    medActiveOn: medActiveOn, medDosesOn: medDosesOn, doseStatus: doseStatus, setDoseStatus: setDoseStatus, setDoseTaken: setDoseTaken, missedDoses: missedDoses,
    setSnooze: setSnooze, reminderTime: reminderTime, SNOOZE_MINUTES: SNOOZE_MINUTES,
    daysOfSupply: daysOfSupply, lowStock: lowStock, adherence: adherence,
    medsTakenBetween: medsTakenBetween, medsBeforeSymptom: medsBeforeSymptom,
    severityByDay: severityByDay,
    checkupStatus: checkupStatus, missingStandardCheckups: missingStandardCheckups, STANDARD_CHECKUPS: STANDARD_CHECKUPS,
    vaccinationStatus: vaccinationStatus,
    MEASURE_TYPES: MEASURE_TYPES, measurementSeries: measurementSeries, measurementsCSV: measurementsCSV,
    splitContact: splitContact, telHref: telHref, niceTicks: niceTicks,
    averageSameTime: averageSameTime, pulseSeries: pulseSeries, isPrn: isPrn, medScheduledOn: medScheduledOn, dosesPerDay: dosesPerDay, prnUses: prnUses, medHistory: medHistory, visitHistory: visitHistory, weekdayIdx: weekdayIdx, LOW_STOCK_DAYS: LOW_STOCK_DAYS, measureDates: measureDates, chartRange: chartRange,
    measureStats: measureStats, bpHighCount: bpHighCount, outsideCount: outsideCount,
    displayUnit: displayUnit, toDisplay: toDisplay, fromDisplay: fromDisplay, bmi: bmi, ageYears: ageYears, measureRemindersFor: measureRemindersFor,
    labStatus: labStatus, labNames: labNames, labSeries: labSeries,
    validateMed: validateMed, validateSymptom: validateSymptom, validateVisit: validateVisit, pruneLog: pruneLog, toCSV: toCSV, diffFields: diffFields, logGroup: logGroup, logMatches: logMatches, LOG_MAX: LOG_MAX, LOG_DAYS: LOG_DAYS, visitRemindersOn: visitRemindersOn, VISIT_REM_OPTIONS: VISIT_REM_OPTIONS, VISIT_REM_DAY: VISIT_REM_DAY, VISIT_REM_BEFORE: VISIT_REM_BEFORE, validateCheckup: validateCheckup,
    validateMeasurement: validateMeasurement, validateLab: validateLab, validateVaccination: validateVaccination,
    validateContact: validateContact, validateFile: validateFile, MAX_ATTACHMENT_BYTES: MAX_ATTACHMENT_BYTES,
    openQuestionsFor: openQuestionsFor, questionsText: questionsText, prepSummary: prepSummary,
    emptyState: emptyState, normalizeState: normalizeState, dataCount: dataCount, mergeState: mergeState, backupDue: backupDue,
    exportJSON: exportJSON, importJSON: importJSON, isEncryptedBackup: isEncryptedBackup,
    COLLECTIONS: COLLECTIONS, mensesStats: mensesStats, mensesCycles: mensesCycles,
    newId: newId
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HC = api;
})(typeof self !== 'undefined' ? self : this);
