/* Spitalik Sleep – obrazovky: záložky, vysúvacie okná, nastavenia, súkromie, pripomienky, hmotnosť, vlastné faktory.
   Súbory appky (app.js, views.js, backup.js, record.js, main.js) sa načítajú v tomto poradí a zdieľajú
   jeden rozsah (klasické skripty, nie moduly). Spúšťací kód je až v main.js, keď sú načítané všetky funkcie.
   Content-Security-Policy v index.html nedovoľuje skripty vložené priamo do stránky. */
"use strict";

// ---------- Obrazovky ----------
function greeting() {
  const h = new Date().getHours();
  const g = L(h < 11 ? "greetMorning" : h < 18 ? "greetDay" : "greetEvening");
  return g + (SET.name ? ", " + esc(SET.name) : "");
}
function stat(v, l) { return '<div class="stat"><b>' + v + "</b><span>" + l + "</span></div>"; }
const tag = (v, l) => '<span class="tag"><b>' + v + "</b> " + l + "</span>";
// Malé stĺpce dĺžky spánku posledných nocí (najviac 7); posledná noc je zvýraznená. Len obraz čísel, bez hodnotenia.
function miniBars(ns) {
  if (ns.length < 2) return "";
  const W = 280, H = 44, bw = W / 7, max = Math.max(1, ...ns.map(n => n.duration));
  let s = '<svg class="mini" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + L("statSleep") + '">';
  ns.forEach((n, i) => {
    const bh = Math.max(3, n.duration / max * H);
    s += "<rect" + (i === ns.length - 1 ? ' class="on"' : "") + ' x="' + (i * bw + 2).toFixed(1) + '" y="' + (H - bh).toFixed(1) + '" width="' + (bw - 4).toFixed(1) + '" height="' + bh.toFixed(1) + '"><title>' + short(n.date) + ": " + hmShort(n.duration) + "</title></rect>";
  });
  return s + "</svg>";
}
function nightCard() {
  const intro = SET.soundAudio ? (SET.soundFull ? "nightIntroFull" : "nightIntroClips") : "nightIntroNone";
  let h = '<div class="card"><div class="eyebrow">' + L("soundTitle") + "</div><h3>" + L("nightQ") + "</h3>" +
    '<p class="small muted">' + L(intro) + "</p>";
  if (SET.autoOn) h += '<p class="small">' + L("nightAuto", { from: esc(SET.autoFrom), to: esc(SET.autoTo) }) + "</p>";
  // Android: aktualizácia z Obchodu Play (najmä Android System WebView) ukončí appku aj s nahrávaním
  if (bgPlugin()) h += '<p class="small muted">' + L("nightMoveTip") + "</p>" + '<p class="small muted">' + L("nightNetTip") + "</p>";
  // hlavná akcia karty: plná farba a červený krúžok ako znak nahrávania
  h += '<button class="btn" data-act="startNight" type="button"><span class="rec-dot" aria-hidden="true"></span>' + L("btnStartNight") + "</button>";
  if (SET.autoOn && !autoWindow(Date.now())) h += '<button class="btn ghost" data-act="standby" type="button">' + L("btnStandby", { time: esc(SET.autoFrom) }) + "</button>";
  return h + "</div>";
}

function viewToday() {
  const t = today();
  const checked = D.nights.some(n => n.date === t);
  const list = analyzable();
  let h = '<div class="head"><div class="eyebrow">' + long(t) + "</div><h2>" + greeting() + "</h2></div>";
  h += installCard();
  // ranný check-in je hlavná akcia dňa: ide pred pripomienku zálohy
  if (!checked) {
    h += '<div class="card"><div class="eyebrow">' + L("ciEyebrow") + "</div><h3>" + L("ciQ") + '</h3><p class="small muted">' + L("ciHint") + '</p><button class="btn" data-act="checkin" type="button">' + L("btnCheckin") + "</button></div>";
  }
  h += backupCard();
  const hr = new Date().getHours();
  if (hr >= 17 && !D.evenings[t]) {
    h += '<div class="card"><div class="eyebrow">' + L("evEyebrow") + "</div><h3>" + L("evQ") + '</h3><p class="small muted">' + L("evHint") + '</p><button class="btn" data-act="gotoEvening" type="button">' + L("btnEvening") + "</button></div>";
  }
  if (hr >= 18 || hr < 4 || (SET.autoOn && hr >= 15)) h += nightCard();
  if (D.sounds[t]) {
    const s = D.sounds[t];
    h += '<div class="card"><div class="eyebrow">' + L("soundToday") + "</div><p>" + soundLine(s).replace(/^./, c => c.toUpperCase()) + "</p>" +
      (s.interrupted ? '<p class="small t-lamp">' + (s.cause ? L("stop." + s.cause, { time: clock(s.causeAt || s.end) }) : L("interruptedLine", { time: clock(s.end) })) + "</p>" : "") +
      '<button class="link" data-act="soundReport" data-key="' + t + '" type="button">' + L("soundTrackLink") + "</button></div>";
  }

  if (!D.nights.length) {
    h += '<div class="card"><div class="eyebrow">' + L("howEyebrow") + '</div><ol class="steps">' +
      "<li>" + L("how1") + "</li><li>" + L("how2") + "</li><li>" + L("how3", { min: MIN_NIGHTS, good: GOOD_NIGHTS }) + "</li><li>" + L("how4") + "</li></ol>" +
      '<p class="small muted">' + L("localOnly") + '</p><button class="link" data-act="privacy" type="button">' + L("privacyLink") + "</button></div>";
    return h;
  }

  const last = D.nights[D.nights.length - 1];
  h += '<div class="card"><div class="eyebrow">' + L("lastNight", { date: short(last.date) }) + "</div>" +
    '<div class="hero-num">' + hmShort(last.duration) + "</div>" + miniBars(D.nights.slice(-7)) +
    '<div class="tags">' + tag(L("unitMin", { n: last.latency }), L("statLatency")) + tag(last.wakes + "×", L("statWakes")) + tag(last.energy + "/5", L("statEnergyMorning")) + "</div>" +
    staleNote(last.date) + "</div>";

  if (list.length < MIN_NIGHTS) {
    h += '<div class="card"><div class="row"><div class="eyebrow">' + L("collecting") + '</div><span class="small muted">' + list.length + " / " + MIN_NIGHTS + "</span></div>" +
      '<span class="meter t-lamp"><i style="width:' + (list.length / MIN_NIGHTS * 100) + '%"></i></span>' +
      '<p class="small muted">' + L("collectingHint") + "</p></div>";
  } else {
    const ranked = analyze(list);
    // najprv podozrivý; keď žiadny nie je, aspoň spojenec
    const top = ranked.find(r => HARMFUL.includes(r.status)) || ranked.find(r => r.status === "helps" || r.status === "ally");
    if (top) {
      const st = STATUS[top.status];
      h += '<div class="card"><div class="row"><div class="eyebrow">' + L("fromCase") + '</div><span class="pill ' + st.cls + '">' + st.label + "</span></div>" +
        "<h3>" + top.F.icon + " " + top.F.name + '</h3><p class="small">' + sentence(top) + withNote(top) + "</p>" + confLine(top) +
        nightChart(top.F, top.best.M, list) +
        '<div class="legend"><span><i style="background:var(--lamp)"></i>' + L("legendNightAfter", { name: lc(top.F.name) }) + '</span><span><i style="background:var(--bar)"></i>' + L("legendOther") + "</span></div>" +
        '<button class="link" data-act="detail" data-k="' + top.F.k + '" type="button">' + L("openEvidence") + "</button></div>";
    } else {
      h += '<div class="card"><div class="eyebrow">' + L("fromCase") + '</div><p class="small">' + L("noSuspect") + '</p><button class="link" data-goto="case" type="button">' + L("openCase") + "</button></div>";
    }
  }

  if (D.exp) {
    const n = expNights().length;
    h += '<div class="card"><div class="row"><div class="eyebrow">' + L("expRunning") + '</div><span class="small muted">' + L("expNightOf", { n, total: D.exp.length }) + "</span></div>" +
      "<h3>" + FMAP[D.exp.k].icon + " " + expText(FMAP[D.exp.k], D.exp.dir) + "</h3>" +
      '<span class="meter t-lamp"><i style="width:' + (n / D.exp.length * 100) + '%"></i></span>' +
      '<button class="link" data-goto="exp" type="button">' + L("seeProgress") + "</button></div>";
  }
  return h;
}

function viewLog() {
  const t = today();
  let h = '<div class="head"><div class="eyebrow">' + L("logEyebrow") + "</div><h2>" + L("tabLog") + "</h2></div>";
  h += '<div class="seg" role="group" aria-label="' + L("logTypeAria") + '">' +
    '<button type="button" data-mode="evening" aria-pressed="' + (UI.logMode === "evening") + '">' + L("modeEvening") + "</button>" +
    '<button type="button" data-mode="morning" aria-pressed="' + (UI.logMode === "morning") + '">' + L("modeMorning") + "</button></div>";

  const y = addDays(t, -1);
  if (UI.logMode === "evening") {
    const day = UI.evDate || t;
    const ev = D.evenings[day];
    const f = ev ? ev.f : {};
    h += '<div class="card"><h3>' + (day === t ? L("evQ") : L("evQYesterday", { date: short(day) })) + '</h3><p class="small muted">' + L("evTapHint") + "</p>" + factorChips("data-chip", f) + eveningExtras(false, ev || { f: {} });
    h += '<button class="btn" data-act="saveEvening" type="button"' + (ev && ev.saved ? " disabled" : "") + ">" + L(ev && ev.saved ? "evSaved" : "evSave") + "</button>";
    if (day !== t) h += '<button class="link" data-act="evDay" data-date="" type="button">' + L("evBack") + "</button>";
    else if (!(D.evenings[y] && D.evenings[y].saved)) h += '<button class="link" data-act="evDay" data-date="' + y + '" type="button">' + L("evAddYesterday", { date: short(y) }) + "</button>";
    h += "</div>";
    if (day === t) h += nightCard();
  } else {
    const checked = D.nights.some(n => n.date === t), yChecked = D.nights.some(n => n.date === y);
    h += '<div class="card"><h3>' + L("ciEyebrow") + '</h3><p class="small muted">' + L(checked ? "ciDoneToday" : "ciWhat") + "</p>" +
      '<button class="btn" data-act="checkin" type="button"' + (checked ? " disabled" : "") + ">" + L(checked ? "done" : "btnCheckin") + "</button>" +
      (checked ? '<button class="link" data-act="checkinFor" data-date="' + t + '" type="button">' + L("fixToday") + "</button>" : "") +
      '<button class="link" data-act="checkinFor" data-date="' + y + '" type="button">' + L(yChecked ? "fixYesterday" : "addYesterday", { date: short(y) }) + "</button>" +
      '<button class="link" data-act="pickDay" type="button">' + L("otherDay") + "</button></div>";
  }

  // Posledné noci: jeden riadok na noc – ranný check-in, faktory večera a pod nimi zvuk z nočného záznamu.
  // Noc s check-inom otvorí detail noci (odkiaľ vedie odkaz na zvukovú stopu), noc len so zvukom rovno zvukovú stopu.
  h += '<div class="card"><div class="eyebrow">' + L("recentNights") + "</div>";
  const byDate = {};
  nightsF().forEach(n => { byDate[n.date] = n; });
  const allDates = Array.from(new Set(Object.keys(byDate).concat(Object.keys(D.sounds).filter(okDate)))).sort().reverse();
  const dates = allDates.slice(0, UI.logLimit || 7);
  if (!dates.length) {
    h += '<p class="small muted">' + L("noRecords") + "</p>";
  } else {
    h += '<div class="hist">';
    dates.forEach(d => {
      const n = byDate[d], s = D.sounds[d];
      let what;
      if (!n) what = '<span class="muted">' + L("noCheckinYet") + "</span>";
      else {
        // emoji má pre čítačku obrazovky názov faktora, nie názov obrázka („horúci nápoj“)
        let icons = n.f ? FACTORS.filter(F => n.f[F.k]).map(F => '<span role="img" title="' + F.name + '" aria-label="' + F.name + '">' + F.icon + "</span>").join(" ") : "";
        if (n.aid) icons += (icons ? " " : "") + '<span role="img" title="' + L("evAid") + '" aria-label="' + L("evAid") + '">💊</span>';
        what = !n.f ? '<span class="muted">' + L("noEvening") + "</span>" : (icons || '<span class="muted">' + L("nothingSpecial") + "</span>");
      }
      if (s) what += '<span class="hist-sound small muted">' + (s.snoreMin ? L("snoreMinLine", { m: s.snoreMin }) : L("noSnore")) + "</span>" +
        '<span class="hist-sound small muted">' + Ln("pl.sounds", s.noise) + "</span>";
      const act = n ? 'data-act="nightDetail" data-date="' + d + '"' : 'data-act="soundReport" data-key="' + d + '"';
      h += '<button class="hist-row" type="button" ' + act + '><span class="muted">' + short(d) + '</span><span class="hist-what">' + what + "</span>" +
        '<span class="small" style="text-align:right">' + (n ? L("unitMin", { n: n.latency }) + " · " + n.quality + "/5" : '<span class="t-lamp">→</span>') + "</span></button>";
    });
    h += "</div>";
    if (allDates.length > dates.length) h += '<button class="link" data-act="moreNights" type="button">' + L("olderNights", { n: allDates.length - dates.length }) + "</button>";
  }
  h += "</div>";
  return h;
}

function viewCase() {
  const list = analyzable();
  const n = list.length;
  let h = '<div class="head"><div class="eyebrow">' + L("caseEyebrow", { nights: nightsN(n) }) + "</div><h2>" + L("caseTitle") + "</h2></div>";
  if (n < MIN_NIGHTS) {
    h += '<div class="card"><div class="row"><h3>' + L("fewClues") + '</h3><span class="small muted">' + n + " / " + MIN_NIGHTS + "</span></div>" +
      '<span class="meter t-lamp"><i style="width:' + (n / MIN_NIGHTS * 100) + '%"></i></span>' +
      '<p class="small muted">' + L("fewCluesHint", { min: MIN_NIGHTS, good: GOOD_NIGHTS }) + "</p></div>";
  } else {
    h += '<p class="small muted">' + L("caseIntro") + (n < GOOD_NIGHTS ? " " + L("casePrelim") : "") + "</p>";
    const ranked = analyze(list);
    const row = r => {
      const st = STATUS[r.status];
      const strength = r.status === "few" ? 0 : clamp(r.score / 3.5, 0, 1);
      return '<button class="suspect" type="button" data-act="detail" data-k="' + r.F.k + '">' +
        '<span class="ico" aria-hidden="true">' + r.F.icon + "</span>" +
        '<span class="name">' + r.F.name + ' <span class="pill ' + st.cls + '">' + st.label + "</span></span>" +
        '<span class="small muted">' + sentence(r) + withNote(r) + confLine(r) + "</span>" +
        '<span class="meter ' + st.cls + '"><i style="width:' + (strength * 100) + '%"></i></span></button>';
    };
    // faktory s málo dôkazmi (podozriví aj spojenci) sú zbalené do jedného riadku, aby nezakryli tie podstatné
    const few = ranked.filter(r => r.status === "few"), known = ranked.filter(r => r.status !== "few");
    const suspects = known.filter(r => !r.ally), allies = known.filter(r => r.ally);
    if (suspects.length) h += '<div class="eyebrow case-group">' + L("caseSuspects") + "</div>" + suspects.map(row).join("");
    if (allies.length) h += '<div class="eyebrow case-group">' + L("caseAllies") + '</div><p class="small muted">' + L("alliesIntro") + "</p>" + allies.map(row).join("");
    if (few.length) {
      h += '<details class="few-group"><summary>' + L("fewGroup", { n: few.length }) + '</summary><p class="small muted">' + L("fewGroupHint") + "</p>" +
        few.map(r => '<button class="few-row" type="button" data-act="detail" data-k="' + r.F.k + '"><span><span aria-hidden="true">' + r.F.icon + "</span> " + r.F.name + "</span>" +
          '<span class="small muted">' + (r.nWith < 3 ? L("fewWith", { n: r.nWith }) : L("fewWithout", { n: r.nWithout })) + "</span></button>").join("") + "</details>";
    }
  }
  h += trendCard();
  h += rhythmCard();
  h += snoreCard();
  h += talkCard();
  h += weightCard();
  h += '<button class="btn ghost" data-act="report" type="button">' + L("btnReport") + "</button>";
  h += '<p class="small muted">' + L("disclaimerCase") + "</p>";
  return h;
}

// Celkový trend: posledných 30 rán bez ohľadu na faktory.
function trendChart(nights, key, max, fmt, label) {
  const W = 340, H = 104, pl = 30, pr = 4, pt = 8, pb = 20, ih = H - pt - pb;
  const bw = (W - pl - pr) / Math.max(nights.length, 7);
  const y = v => pt + ih - (v / max) * ih;
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + L("trendAria", { label }) + '">';
  [0, max / 2, max].forEach(t => {
    s += '<line class="grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(t) + '" y2="' + y(t) + '"/>';
    s += '<text x="' + (pl - 5) + '" y="' + (y(t) + 3) + '" text-anchor="end">' + fmt(t) + "</text>";
  });
  nights.forEach((n, i) => {
    const v = n[key], h = Math.max(1.5, (Math.min(v, max) / max) * ih);
    s += '<rect class="b-off" x="' + (pl + i * bw + 1.2).toFixed(1) + '" y="' + (pt + ih - h).toFixed(1) + '" width="' + Math.max(2, bw - 2.4).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.5"><title>' + short(n.date) + ": " + fmt(v) + "</title></rect>";
  });
  s += '<text x="' + pl + '" y="' + (H - 4) + '">' + short(nights[0].date) + "</text>";
  if (nights.length > 1) s += '<text x="' + (pl + nights.length * bw) + '" y="' + (H - 4) + '" text-anchor="end">' + short(nights[nights.length - 1].date) + "</text>";
  return '<div class="chart">' + s + "</svg></div>";
}
// Obdobie trendu (7 / 30 / 90 nocí) a porovnanie s rovnako dlhým obdobím pred ním.
const TREND_SPANS = [7, 30, 90];
function trendCard() {
  if (D.nights.length < 3) return "";
  // ponúkneme len obdobia, ktoré ukážu niečo iné: dlhšie až vtedy, keď je nocí viac ako v kratšom
  const spans = TREND_SPANS.filter((d, i) => i === 0 || D.nights.length > TREND_SPANS[i - 1]);
  const span = spans.includes(UI.trendDays) ? UI.trendDays : spans[Math.min(1, spans.length - 1)];
  const n = D.nights.slice(-span), prev = D.nights.slice(-2 * span, -span);
  const cmp = (key, f) => f(mean(n.map(x => x[key]))) + (prev.length >= 3 ? ' <span class="muted">' + L("trendBefore", { v: f(mean(prev.map(x => x[key]))) }) + "</span>" : "");
  const seg = spans.length < 2 ? "" : '<div class="seg" role="group" style="--n:' + spans.length + '" aria-label="' + L("trendSpanAria") + '">' +
    spans.map(d => '<button type="button" data-trend="' + d + '" aria-pressed="' + (d === span) + '">' + nightsN(d) + "</button>").join("") + "</div>";
  return '<div class="card"><div class="eyebrow">' + L("trendEyebrow", { nights: nightsN(n.length) }) + "</div>" + seg +
    '<p class="small">' + L("trendLine", { nights: nightsN(n.length), q: cmp("quality", v => dec(v)), d: cmp("duration", hmShort) }) + "</p>" +
    '<span class="small muted">' + L("qualityScale") + "</span>" + trendChart(n, "quality", 5, dec0, L("qualityLabel")) +
    '<span class="small muted">' + L("durationScale") + "</span>" + trendChart(n, "duration", 10, dec0, L("durationLabel")) + "</div>";
}

// Pravidelnosť: kedy chodíš spať a vstávaš (posledných 30 dní). Čas z ranného záznamu má prednosť,
// inak sa berie začiatok a koniec nočného nahrávania.
const dayMin = ms => { const d = new Date(ms); return (d.getHours() * 60 + d.getMinutes() + 720) % 1440; };   // minúty od poludnia
const minClock = m => { const t = Math.round(m + 720) % 1440; return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };
const sd = a => Math.sqrt(variance(a));
const RHYTHM_OK = 30, RHYTHM_VAR = 60;   // kolísanie v minútach: do 30 pravidelné, nad 60 nepravidelné
function rhythmRows(from, to) {
  const noon = v => { const m = hmMin(v); return m === null ? null : (m + 720) % 1440; };
  const keys = new Set(D.nights.filter(n => n.bed || n.up).map(n => n.date).concat(Object.keys(D.sounds)));
  return [...keys].filter(k => k >= from && k <= to).sort().map(k => {
    const n = D.nights.find(x => x.date === k) || {}, s = D.sounds[k];
    const rs = s && !s.partial && s.rec && s.end - s.rec >= 3 * 3600000 ? s : null;
    const bed = n.bed ? noon(n.bed) : rs ? dayMin(rs.rec) : null, up = n.up ? noon(n.up) : rs ? dayMin(rs.end) : null;
    return { k, bed, up, rec: !(n.bed && n.up), wk: [0, 6].includes(toD(k).getDay()) };
  }).filter(r => r.bed !== null && r.up !== null && r.up > r.bed);
}
function rhythmStats(rows) {
  const bed = rows.map(r => r.bed), up = rows.map(r => r.up);
  const st = { bed: mean(bed), up: mean(up), bsd: sd(bed), usd: sd(up), shift: null };
  st.level = Math.max(st.bsd, st.usd) <= RHYTHM_OK ? "ok" : Math.max(st.bsd, st.usd) <= RHYTHM_VAR ? "mid" : "bad";
  const we = rows.filter(r => r.wk), wd = rows.filter(r => !r.wk);
  if (we.length >= 2 && wd.length >= 3) st.shift = mean(we.map(r => (r.bed + r.up) / 2)) - mean(wd.map(r => (r.bed + r.up) / 2));
  return st;
}
// Graf: pre každú noc pásik od uloženia po vstávanie; víkendy inou farbou.
function rhythmChart(rows) {
  const W = 340, H = 120, pl = 34, pr = 4, pt = 6, pb = 18, ih = H - pt - pb;
  const lo = Math.floor(Math.min(...rows.map(r => r.bed)) / 60) * 60, hi = Math.ceil(Math.max(...rows.map(r => r.up)) / 60) * 60;
  const y = m => pt + (m - lo) / Math.max(60, hi - lo) * ih;
  const bw = (W - pl - pr) / Math.max(rows.length, 7);
  const step = hi - lo > 8 * 60 ? 180 : 120;
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + L("rhythmAria") + '">';
  for (let m = Math.ceil(lo / step) * step; m <= hi; m += step) {
    s += '<line class="grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(m).toFixed(1) + '" y2="' + y(m).toFixed(1) + '"/>' +
      '<text x="' + (pl - 5) + '" y="' + (y(m) + 3).toFixed(1) + '" text-anchor="end">' + minClock(m) + "</text>";
  }
  rows.forEach((r, i) => {
    s += '<rect class="' + (r.wk ? "b-on" : "b-off") + '" x="' + (pl + i * bw + 1.2).toFixed(1) + '" y="' + y(r.bed).toFixed(1) + '" width="' + Math.max(2, bw - 2.4).toFixed(1) +
      '" height="' + Math.max(1.5, y(r.up) - y(r.bed)).toFixed(1) + '" rx="1.5"><title>' + short(r.k) + ": " + minClock(r.bed) + "–" + minClock(r.up) + "</title></rect>";
  });
  s += '<text x="' + pl + '" y="' + (H - 4) + '">' + short(rows[0].k) + "</text>";
  if (rows.length > 1) s += '<text x="' + (pl + rows.length * bw) + '" y="' + (H - 4) + '" text-anchor="end">' + short(rows[rows.length - 1].k) + "</text>";
  return '<div class="chart">' + s + "</svg></div>";
}
const RHYTHM_PILL = { ok: ["t-good", "rhythmOk"], mid: ["t-mid", "rhythmMid"], bad: ["t-bad", "rhythmBad"] };
function rhythmCard() {
  const rows = rhythmRows(addDays(today(), -30), today());
  if (rows.length < 5) return "";
  const st = rhythmStats(rows), pill = RHYTHM_PILL[st.level];
  let h = '<div class="card"><div class="row"><div class="eyebrow">' + L("rhythmEyebrow", { nights: nightsN(rows.length) }) + '</div><span class="pill ' + pill[0] + '">' + L(pill[1]) + "</span></div>" +
    "<p>" + L("rhythmLine", { bed: minClock(st.bed), bsd: Math.round(st.bsd), up: minClock(st.up), usd: Math.round(st.usd) }) + "</p>" +
    '<span class="small muted">' + L("rhythmScale") + "</span>" + rhythmChart(rows);
  if (st.shift !== null) {
    if (Math.abs(st.shift) >= 30) h += '<p class="small">' + L(st.shift > 0 ? "rhythmLater" : "rhythmEarlier", { h: hmShort(Math.abs(st.shift) / 60) }) + "</p>";
    else h += '<p class="small">' + L("rhythmSame") + "</p>";
  }
  if (st.bsd > RHYTHM_VAR) h += '<p class="small muted">' + L("rhythmVar") + "</p>";
  h += '<p class="small muted">' + L("rhythmHow", { ok: RHYTHM_OK, bad: RHYTHM_VAR }) + "</p>";
  if (rows.some(r => r.rec)) h += '<p class="small muted">' + L("rhythmNote") + "</p>";
  return h + "</div>";
}

// Chrápanie a ráno: porovnanie nocí so zvukovým záznamom aj check-inom.
const SNORE_NIGHT = 15;   // od koľkých minút chrápania je noc „s chrápaním“
// Rozprávanie zo spánku za posledných 30 dní: v koľkých nociach so zvukom, posledné noci s odkazom na zvukovú stopu.
// Len záznam: appka ho nehodnotí a nespája s chorobou.
function talkCard() {
  const ks = Object.keys(D.sounds).filter(k => k >= addDays(today(), -30) && !D.sounds[k].partial).sort();
  const yes = ks.filter(k => D.sounds[k].talk > 0);
  if (ks.length < 3 || !yes.length) return "";
  const n = yes.reduce((a, k) => a + D.sounds[k].talk, 0);
  return '<div class="card"><div class="eyebrow">' + L("talkEyebrow", { nights: nightsN(ks.length) }) + "</div>" +
    "<p>" + L("talkCardLine", { a: yes.length, b: ks.length, n: Ln("pl.talk", n) }) + "</p>" +
    '<p class="small">' + L("talkCardLast") + " " + yes.slice(-3).reverse().map(k =>
      '<button class="link" data-act="soundReport" data-key="' + k + '" type="button">' + short(k) + "</button>").join(", ") + "</p>" +
    '<p class="small muted">' + L("talkCardHint") + "</p></div>";
}
function snoreCard() {
  const rows = D.nights.filter(n => D.sounds[n.date] && !D.sounds[n.date].partial).map(n => Object.assign({ snore: D.sounds[n.date].snoreMin }, n));
  if (rows.length < 3) return "";
  const yes = rows.filter(n => n.snore >= SNORE_NIGHT), no = rows.filter(n => n.snore < SNORE_NIGHT);
  let h = '<div class="card"><div class="eyebrow">' + L("snoreEyebrow", { nights: nightsN(rows.length) }) + "</div>";
  if (yes.length >= 2 && no.length >= 2) {
    h += "<p>" + L("snoreCmp", { min: SNORE_NIGHT, a: dec(mean(yes.map(n => n.energy))), b: dec(mean(no.map(n => n.energy))) }) + "</p>" +
      '<p class="small muted">' + L("snoreCmpQ", { a: dec(mean(yes.map(n => n.quality))), b: dec(mean(no.map(n => n.quality))) }) + "</p>";
  } else if (!yes.length) {
    h += "<p>" + L("snoreNone") + "</p>";
  } else {
    h += '<p class="small muted">' + L("snoreNeed") + "</p>";
  }
  const recent = Object.keys(D.sounds).sort().slice(-7).map(k => D.sounds[k]);
  if (recent.filter(s => s.snoreMin >= 30).length >= 3) {
    const bi = bodyInfo();
    h += '<p class="small t-lamp">' + L("snoreRegular") + (bi && bi.heavy ? " " + L("snoreWeight", { bmi: dec(bi.bmi) }) : "") + "</p>";
  }
  return h + "</div>";
}

function viewExp() {
  let h = '<div class="head"><div class="eyebrow">' + L("expEyebrow") + "</div><h2>" + L("tabExp") + "</h2></div>";
  if (D.exp) {
    const F = FMAP[D.exp.k], en = expNights(), done = en.length;
    h += '<div class="card lamp"><div class="eyebrow">' + L("expRunningOf", { n: done, total: D.exp.length }) + "</div>" +
      "<h3>" + F.icon + " " + expText(F, D.exp.dir) + '</h3><div class="days" style="grid-template-columns:repeat(' + Math.min(D.exp.length, 7) + ',1fr)">';
    for (let i = 0; i < D.exp.length; i++) {
      const n = en[i];
      const broke = n && brokeRule(n, D.exp.k, D.exp.dir);
      const cls = n ? (broke ? " broke" : " done") : "";
      h += '<div class="day' + cls + '" title="' + (n ? short(n.date) + (broke ? " · " + L("ruleBroken") : "") : "") + '">' + (n ? short(n.date).replace(/\s/g, "") : i + 1) + "</div>";
    }
    h += "</div>";
    if (!done) h += '<p class="small">' + L("expStarts", { date: short(addDays(D.exp.start, -1)) }) + "</p>";
    else h += '<p class="small">' + L("expContinue") + "</p>";
    h += '<button class="btn ghost" data-act="cancelExp" type="button">' + L("btnEndExp") + "</button></div>";
  }

  if (UI.msg) h += '<p class="inline-msg">' + UI.msg + "</p>";

  const list = analyzable();
  const ranked = list.length >= MIN_NIGHTS ? analyze(list) : FACTORS.map(F => ({ F, status: null }));
  h += '<div class="card"><div class="eyebrow">' + L(D.exp ? "moreExp" : "pickExp") + "</div>";
  if (list.length < MIN_NIGHTS) h += '<p class="small muted">' + L("pickHint", { min: MIN_NIGHTS }) + "</p>";
  ranked.filter(r => !D.verdicts[r.F.k] && !(D.exp && D.exp.k === r.F.k)).forEach(r => {
    const st = r.status ? STATUS[r.status] : null;
    const dir = expDir(r.F, r);
    h += '<div class="exp-item"><span class="ico" aria-hidden="true">' + r.F.icon + "</span><div><div>" + expText(r.F, dir) + "</div>" +
      (st ? '<span class="small ' + st.cls + '">' + st.label + "</span>" : "") + "</div>" +
      '<button class="btn ghost" data-act="startExp" data-k="' + r.F.k + '" data-dir="' + dir + '" type="button">' + L("start") + "</button></div>";
  });
  h += "</div>";

  if (D.closed.length) {
    h += '<div class="card"><div class="eyebrow">' + L("closedCases") + "</div>";
    D.closed.map(closedView).forEach(c => {
      h += '<div class="exp-item"><span class="ico" aria-hidden="true">' + c.icon + "</span><div><div>" + c.name + ' <span class="small muted">· ' + c.when + '</span></div><span class="small muted">' + c.text + '</span></div><span class="pill ' + c.tone + '">' + c.label + "</span></div>";
    });
    h += "</div>";
  }
  return h;
}

// ---------- Vysúvacie obrazovky ----------
function sheetTop(label, closeIcon) {
  return '<div class="sheet-top"><button class="icon-btn" data-act="close" type="button" aria-label="' + L(closeIcon === "×" ? "close" : "back") + '">' + (closeIcon || "←") + '</button><span class="eyebrow">' + label + '</span><span style="width:38px"></span></div>';
}

function openDetail(k) {
  const list = analyzable();
  const r = analyze(list).find(x => x.F.k === k);
  const F = r.F, st = STATUS[r.status], dir = expDir(F, r);
  let h = sheetTop(L(r.ally ? "allyTitle" : "suspectTitle")) + '<div class="scroll">';
  h += '<div class="head"><span class="pill ' + st.cls + '" style="align-self:flex-start">' + st.label + "</span><h2>" + F.icon + " " + F.name + '</h2><p class="small muted">' + L("withWithout", { with: nightsN(r.nWith), without: nightsN(r.nWithout) }) + "</p></div>";
  h += '<div class="card"><h3>' + sentence(r) + "</h3>";
  if (r.status !== "few" && !D.verdicts[k]) {
    const B = r.best, diff = Math.abs(B.a - B.b);
    h += '<p class="small muted">' + L("diffLine", { metric: B.M.label, diff: B.M.fmt(diff), err: B.M.fmt(B.err) }) + " " + L(diff > B.err ? "diffReal" : "diffChance") + "</p>";
    const c = confLevel(r);
    if (c) h += '<p class="small"><span class="conf conf-' + c + '">' + L("conf." + c) + "</span> " + L("confHint") + "</p>";
  }
  METRICS.forEach(M => {
    const m = r.m[M.k];
    const scale = M.k === "quality" ? 5 : Math.max(m.a, m.b, 0.01) * 1.15;
    const enough = r.nWith >= 3 && r.nWithout >= 3, bad = enough && m.harm >= 1.1, good = enough && -m.harm >= ALLY_MIN;
    h += '<div class="cmp"><div class="eyebrow" style="margin-top:6px">' + M.label + (bad ? ' <span class="t-bad">· ' + L("worse") + "</span>" : good ? ' <span class="t-good">· ' + L("better") + "</span>" : "") + "</div>" +
      '<div class="cmp-row"><span>' + L("withFactor") + "</span>" + '<span class="track"><i style="width:' + (m.a / scale * 100) + '%;background:var(--lamp)"></i></span><b>' + (r.nWith ? M.fmt(m.a) : "–") + "</b></div>" +
      '<div class="cmp-row"><span class="muted">' + L("withoutIt") + "</span>" + '<span class="track"><i style="width:' + (m.b / scale * 100) + '%;background:var(--bar)"></i></span><b class="muted">' + (r.nWithout ? M.fmt(m.b) : "–") + "</b></div></div>";
  });
  h += "</div>";
  if (r.with.length) {
    h += '<div class="card"><div class="eyebrow">' + L(r.ally ? "accomplicesAlly" : "accomplices") + "</div>" +
      r.with.map(c => "<p>" + L("accompLine", { icon: c.G.icon, name: c.G.name, both: c.both, nights: nightsN(c.nF), factor: lc(F.name) }) + "</p>").join("") +
      '<p class="small muted">' + L(r.ally ? "accompHintAlly" : "accompHint") + "</p></div>";
  }
  h += '<div class="card"><div class="eyebrow">' + L("evidence", { metric: lc(r.best.M.label) }) + "</div>" + nightChart(F, r.best.M, list, { expMark: true }) +
    '<div class="legend"><span><i style="background:var(--lamp)"></i>' + L("legendWith") + '</span><span><i style="background:var(--bar)"></i>' + L("legendWithout") + "</span>" +
    (D.exp && D.exp.k === F.k ? '<span><i style="background:var(--good)"></i>' + L("legendDuring") + "</span>" : "") + "</div></div>";

  const v = verdictText(k);
  if (v) {
    h += '<div class="card"><div class="eyebrow">' + L("verdictEyebrow") + "</div><p>" + v.text + "</p>" + (v.advice ? '<p class="small muted">' + v.advice + "</p>" : "") + "</div>";
  } else if (D.exp && D.exp.k === k) {
    h += '<div class="card lamp"><div class="eyebrow">' + L("verifying") + "</div><p>" + L("verifyingLine", { exp: expText(F, D.exp.dir), n: expNights().length, total: D.exp.length }) + '</p><button class="btn dark" data-act="gotoExp" type="button">' + L("btnSeeExp") + "</button></div>";
  } else {
    h += '<div class="card"><div class="eyebrow">' + L("howVerify") + "</div><p>" + L("howVerifyLine", { exp: expText(F, dir), nights: nightsN(SET.expLength) }) + "</p>" +
      '<button class="btn" data-act="startExp" data-k="' + k + '" data-dir="' + dir + '" type="button">' + L("btnStartExp") + "</button></div>";
  }
  h += "</div>";
  showSheet(h);
}

// Detail jednej noci zo zoznamu „Posledné noci“: len na čítanie (opraviť sa dá dnešok a včerajšok v záložke Záznam).
// Podiel spánku z času v posteli (%): len pri zázname s časmi zo spánkového denníka (v: 2), inak null.
// Je to len číslo – appka ho nehodnotí ani k nemu nedáva hranice (MDR).
function nightEff(n) {
  const sp = n && n.v === 2 ? ciSpan(n) : null;
  return sp && !sp.bad && Number.isFinite(n.duration) ? Math.round(Math.min(100, n.duration * 60 / sp.tib * 100)) : null;
}
// Staršie záznamy mali dĺžku spánku a zaspávanie len v rozpätiach (stred rozpätia) a prebudenia najviac „3 a viac“.
const approx = n => n.v === 2 ? "" : "≈ ";
const wakesText = n => (n.v !== 2 && n.wakes >= 3 ? "≥ " : "") + n.wakes + "×";
function openNightDetail(d) {
  const n = nightsF().find(x => x.date === d);
  if (!n) return;
  const cap = s => s.replace(/^./, c => c.toUpperCase());
  const row = (label, val) => '<div class="kv"><span class="muted">' + label + "</span><b>" + val + "</b></div>";
  const opt = (key, v) => { const o = QMAP[key].opts.find(x => x[0] === v); return o ? o[1] : ""; };
  let h = sheetTop(L("nightTitle")) + '<div class="scroll"><div class="head"><h2>' + cap(L("ciMorningOf", { date: short(d) })) + "</h2></div>";
  h += '<div class="card"><div class="eyebrow">' + L("nightAnswers") + "</div>";
  const num = v => typeof v === "number" && isFinite(v);   // hodnota z úložiska alebo zálohy: inak len pomlčka
  h += row(L("dQuality"), num(n.quality) ? n.quality + (opt("quality", n.quality) ? " – " + opt("quality", n.quality) : "") : "–");
  TIME_KEYS.forEach(k => { if (n[k]) h += row(L("ci" + k.charAt(0).toUpperCase() + k.slice(1)), esc(n[k])); });
  const sp = n.bed && n.up ? ciSpan(n) : null;
  if (sp && !sp.bad) h += row(L("dTib"), hmShort(sp.tib / 60) + " h");
  h += row(L("dSleep"), num(n.duration) ? approx(n) + hmShort(n.duration) + " h" : "–");
  const eff = nightEff(n);
  if (eff !== null) h += row(L("dEff"), eff + " %");
  h += row(L("dLatency"), num(n.latency) ? approx(n) + L("unitMin", { n: n.latency }) : "–");
  h += row(L("dWakes"), num(n.wakes) ? wakesText(n) : "–");
  if (typeof n.waso === "number" && n.wakes) h += row(L("dWaso"), L("unitMin", { n: n.waso }));
  if (typeof n.early === "number") h += row(L("dEarly"), n.early ? L("earlyMin", { n: n.early }) : L("earlyNo"));
  h += row(L("dEnergy"), num(n.energy) ? n.energy + (opt("energy", n.energy) ? " – " + opt("energy", n.energy) : "") : "–");
  h += "</div>";
  h += '<div class="card"><div class="eyebrow">' + L("nightEveningBefore", { date: short(addDays(d, -1)) }) + "</div>";
  const fs = n.f ? FACTORS.filter(F => n.f[F.k]) : [];
  const chip = (icon, name) => '<span class="chip static"><span aria-hidden="true">' + icon + "</span>" + name + "</span>";
  const extra = n.aid ? [chip("💊", L("evAid"))] : [];
  // šlofík so zapísanou dĺžkou: „Šlofík 30 až 60 minút“ namiesto názvu faktora
  const fname = F => F.k === "nap" && n.napMin ? L("napLen", { len: lc(L("oNap")[NAP_VALS.indexOf(n.napMin)]) }) : F.name;
  if (!n.f) h += '<p class="small muted">' + L("noEvening") + "</p>";
  else if (!fs.length && !extra.length) h += '<p class="small muted">' + L("nothingSpecial") + "</p>";
  else h += '<div class="chips">' + fs.map(F => chip(F.icon, fname(F))).concat(extra).join("") + "</div>";
  h += "</div>";
  const s = D.sounds[d];
  // zvuková stopa a pohyb na posteli priamo v detaile (bez ďalšieho okna)
  if (s) h += soundSections(d);
  showSheet(h + "</div>");
  if (s) markMissingClips(nightFiles(s));
}

// Ranný check-in podľa štandardného spánkového denníka (Consensus Sleep Diary): časy noci, zaspávanie a bdenie
// v noci v minútach, počet prebudení a skoré prebudenie. Dĺžka spánku sa z časov vypočíta (čas od zhasnutia po
// posledné prebudenie bez zaspávania a bdenia); bez časov ju používateľ len odhadne z možností.
// Otázka: q<Key> v slovníku, popisy možností o<Key> (pole v rovnakom poradí ako vals); pri minútach (min) je popis číslo.
// skip: krok sa vynechá (bdenie v noci, keď sa nikto nezobudil).
const QUESTIONS = [
  { key: "quality",  vals: [1, 2, 3, 4, 5], num: true },
  { key: "duration", vals: [4.5, 5.5, 6.5, 7.5, 8.5] },   // krok s časmi noci; možnosti len vtedy, keď časy chýbajú
  { key: "latency",  vals: [5, 10, 15, 20, 30, 45, 60, 90], min: true },
  { key: "wakes",    vals: [0, 1, 2, 3, 4, 5] },
  { key: "waso",     vals: [5, 10, 15, 20, 30, 45, 60, 90, 120], min: true, skip: a => !a.wakes },
  { key: "early",    vals: [0, 15, 30, 60, 90] },
  { key: "energy",   vals: [1, 2, 3, 4, 5], num: true }
].map(q => {
  const K = q.key.charAt(0).toUpperCase() + q.key.slice(1);
  // texty sa čítajú až pri zobrazení (getter), aby platil aktuálny jazyk; Object.assign by getter zavolal
  // hneď pri načítaní a otázky by ostali v jazyku spustenia
  return Object.defineProperties(q, {
    title: { get() { return L("q" + K); } },
    opts: { get() {
      if (q.min) return q.vals.map(v => [v, L("unitMin", { n: v })]);
      const l = L("o" + K); return q.vals.map((v, i) => [v, Array.isArray(l) ? l[i] : String(v)]);
    } }
  });
});
const QMAP = Object.fromEntries(QUESTIONS.map(q => [q.key, q]));
const MAX_MIN = 720;   // zaspávanie a bdenie v noci zadané v minútach: najviac 12 h
const TIME_KEYS = ["bed", "off", "wake", "up"];   // do postele, zhasnuté, posledné prebudenie, vstávanie
let ci = null;
// date: ráno, ku ktorému check-in patrí (dnes, alebo včera pri doplnení). Oprava prepíše starý záznam.
function openCheckin(date) {
  const d = date || today(), y = addDays(d, -1);
  const old = D.nights.find(n => n.date === d);
  ci = { step: 0, a: {}, needF: !D.evenings[y], f: {}, e: {}, date: d, fix: !!old, sug: sleepGuess(d), t: ciTimes(d, old), times: null };
  renderCheckin();
}
// Časy noci: pri oprave z pôvodného záznamu, inak z nočného nahrávania (ak bežalo celú noc).
// Posledné prebudenie navrhne pohyb na posteli, ak vstávanie prišlo aspoň 10 minút po ňom.
function ciTimes(d, old) {
  const t = { bed: "", off: "", wake: "", up: "", src: "" };
  if (old && (old.bed || old.up)) { TIME_KEYS.forEach(k => { t[k] = old[k] || ""; }); t.src = "old"; return t; }
  const s = D.sounds[d];
  if (s && !s.partial && s.rec && s.end && s.end - s.rec >= 3 * 3600000 && s.end - s.rec <= 14 * 3600000) {
    const hm = ms => { const x = new Date(ms); return fmtHm(x.getHours() * 60 + x.getMinutes()); };
    const m = s.motion && !s.motion.still && Number.isFinite(s.motion.final) ? s.motion : null;
    Object.assign(t, { bed: hm(s.rec), up: hm(s.end), src: "rec" });
    if (m && m.final > s.rec && s.end - m.final >= 10 * 60000) t.wake = hm(m.final);
  }
  return t;
}
// Časy noci v minútach od uloženia: tib = čas v posteli, o = zhasnuté, w = posledné prebudenie.
// null, keď chýba čas uloženia alebo vstávania; { bad: true }, keď časy nejdú po sebe alebo noc nemá 2 až 16 h.
// Funguje aj pre uložený záznam noci (má rovnaké kľúče bed/off/wake/up).
function ciSpan(t) {
  const b = hmMin(t.bed), u = hmMin(t.up);
  if (b === null || u === null) return null;
  const rel = v => { const m = hmMin(v); return m === null ? null : (m - b + 1440) % 1440; };
  const tib = rel(t.up), o = t.off ? rel(t.off) : 0, w = t.wake ? rel(t.wake) : tib;
  if (o === null || w === null || tib < 120 || tib > 960 || o > w || w > tib) return { bad: true };
  return { tib, o, w };
}
// Návrh dĺžky spánku, keď časy chýbajú: z pohybu na posteli, inak z dĺžky nočného záznamu.
function ciGuess() {
  const mv = ciMotion();
  if (mv && mv.sleepMin >= 180 && mv.sleepMin <= 840) { const h = mv.sleepMin / 60; return { h, pick: nearestOf(QMAP.duration.vals, h), src: "move" }; }
  return ci.sug ? Object.assign({ src: "rec" }, ci.sug) : null;
}
// Súhrn pohybu z nočného záznamu (len Android, telefón na matraci); null, ak sa spánok z pohybu neodhadol.
function ciMotion() {
  const s = D.sounds[ci.date], m = s && !s.partial && s.motion;
  return m && !m.still && Number.isFinite(m.sleepMin) ? m : null;
}
const nearestOf = (vals, x) => vals.reduce((best, v) => Math.abs(v - x) < Math.abs(best - x) ? v : best, vals[0]);
// Návrh pre zaspávanie, prebudenia a bdenie v noci podľa pohybu.
function ciMoveGuess(key) {
  const m = ciMotion();
  if (!m) return null;
  if (key === "latency") return { pick: nearestOf(QMAP.latency.vals, m.latencyMin), src: "move", n: m.latencyMin };
  if (key === "wakes") return { pick: Math.min(5, m.wakes), src: "move", n: m.wakes };
  if (key === "waso" && m.wakeMin > 0) return { pick: nearestOf(QMAP.waso.vals, m.wakeMin), src: "move", n: m.wakeMin };
  return null;
}
const SUG_TAG = { move: "byMotion", rec: "byRecord" };
const nearestDuration = h => { const o = QMAP.duration.vals; return o.reduce((best, v) => Math.abs(v - (h - 0.25)) < Math.abs(best - (h - 0.25)) ? v : best, o[0]); };
// Výber dňa na doplnenie alebo opravu ranného záznamu: posledných BACKFILL_DAYS dní, chýbajúce zvýraznené.
function openDayPicker() {
  const t = today(), have = new Set(D.nights.map(n => n.date));
  let h = sheetTop(L("ciEyebrow"), "×") + '<div class="scroll"><div class="head"><h2>' + L("pickDayTitle") + '</h2><p class="small muted">' + L("pickDayHint") + '</p></div><div class="card"><div class="hist">';
  for (let i = 1; i <= BACKFILL_DAYS; i++) {
    const d = addDays(t, -i), done = have.has(d);
    h += '<button class="hist-row" type="button" data-act="checkinFor" data-date="' + d + '"><span class="muted">' + short(d) + "</span><span>" + long(d) + "</span>" +
      '<span class="small ' + (done ? "muted" : "t-lamp") + '">' + L(done ? "dayDone" : "dayMissing") + "</span></button>";
  }
  showSheet(h + "</div></div></div>");
}
// Odhad dĺžky spánku z nočného záznamu (čas záznamu bez zaspávania): navrhne najbližšiu možnosť.
function sleepGuess(d) {
  const s = D.sounds[d];
  if (!s || s.partial || !s.rec || !s.end) return null;
  const h = (s.end - s.rec) / 3600000;
  if (h < 3 || h > 14) return null;
  return { h, pick: nearestDuration(h) };
}
const ciSkipped = q => !!(q.skip && q.skip(ci.a));
function renderCheckin() {
  while (ci.step < QUESTIONS.length && ciSkipped(QUESTIONS[ci.step])) ci.step++;
  const qs = QUESTIONS.filter(q => !ciSkipped(q)), total = qs.length + (ci.needF ? 1 : 0);
  const pos = ci.step < QUESTIONS.length ? qs.indexOf(QUESTIONS[ci.step]) : qs.length;
  const top = '<div class="sheet-top"><button class="icon-btn" data-act="close" type="button" aria-label="' + L("close") + '">×</button><div class="progress">' +
    Array.from({ length: total }, (_, i) => '<i class="' + (i <= pos ? "on" : "") + '"></i>').join("") + '</div><span style="width:38px"></span></div>';
  if (ci.step < QUESTIONS.length) {
    const q = QUESTIONS[ci.step];
    const when = ci.date !== today() ? " · " + L("ciMorningOf", { date: short(ci.date) }) : "";
    let h = top + '<div class="q"><div class="eyebrow">' + L("qOf", { n: pos + 1, total }) + when + "</div><h2>" + q.title + "</h2>";
    if (q.key === "duration") h += ciTimesHtml();
    else h += '<div id="ci-sug">' + ciOpts(q) + "</div>" + (q.min ? ciNumHtml(q) : ciSugPick(q) !== null ? ciNextBtn(true) : "");
    showSheet(h + "</div>");
    if (q.key === "duration") ciTimesErr();
  } else if (ci.needF && ci.step === QUESTIONS.length) {
    let h = top + '<div class="q"><div class="eyebrow">' + L("qOf", { n: total, total }) + "</div><h2>" + (ci.date === today() ? L("ciFactorsQYesterday") : L("ciFactorsQOn", { date: short(addDays(ci.date, -1)) })) +
      '</h2><p class="small muted">' + L("ciFactorsHint") + "</p>" + factorChips("data-cichip", ci.f) + eveningExtras(true, Object.assign({ f: ci.f }, ci.e));
    h += '<button class="btn" data-act="ciFactorsDone" type="button">' + L("save") + "</button></div>";
    showSheet(h);
  } else {
    finishCheckin();
  }
}
// Krok s časmi noci: štyri časy; do postele a vstávanie stačia, zhasnuté a posledné prebudenie sú nepovinné.
function ciTimesHtml() {
  const inp = (k, ph) => '<label class="small" for="ci-' + k + '">' + L("ci" + k.charAt(0).toUpperCase() + k.slice(1)) +
    '<input id="ci-' + k + '" type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="' + ph + '" value="' + esc(ci.t[k]) + '"></label>';
  return '<div class="num-row">' + inp("bed", "22:30") + inp("off", "23:00") + "</div>" +
    '<div class="num-row">' + inp("wake", "06:30") + inp("up", "07:00") + "</div>" +
    '<p class="small num-err" id="err-ci" role="alert" hidden></p><p class="small muted">' + L("ciTimesHint") +
    (ci.t.src === "rec" ? " " + L("ciTimesFromRec") : "") + "</p>" +
    '<div id="ci-sug">' + ciTimesNext() + "</div>";
}
// Pod časmi: s platnými časmi čas v posteli a tlačidlo Ďalej, bez nich odhad dĺžky spánku z možností.
function ciTimesNext() {
  const sp = ciSpan(ci.t);
  if (sp && !sp.bad) return '<p class="small">' + L("ciInBed", { h: hmShort(sp.tib / 60) }) + "</p>" + ciNextBtn(true);
  return '<p class="small muted">' + L("ciNoTimes") + "</p>" + ciOpts(QMAP.duration) + (!sp && ciSugPick(QMAP.duration) !== null ? ciNextBtn(true) : "");
}
// Navrhnutá možnosť otázky (z nočného záznamu alebo z pohybu), ak je v ponuke; tlačidlo Ďalej ju zapíše.
function ciSugPick(q) {
  const g = q.key === "duration" ? ciGuess() : ciMoveGuess(q.key);
  return g && q.vals.includes(g.pick) ? g.pick : null;
}
// Tlačidlo Ďalej: vysvietené, keď je predvolená možnosť (zapíše ju), inak obrysové.
const ciNextBtn = on => '<button class="btn' + (on ? "" : " ghost") + '" data-act="ciNext" type="button">' + L("next") + "</button>";
function ciTimesErr() {
  const err = $("#err-ci");
  if (!err || !ci) return;
  const sp = ciSpan(ci.t);
  const msg = TIME_KEYS.some(k => ci.t[k + "Bad"]) ? L("errTime") : sp && sp.bad ? L("errTimesOrder") : "";
  err.textContent = msg; err.hidden = !msg;
}
// Presný počet minút pri zaspávaní a bdení v noci (namiesto možnosti).
function ciNumHtml(q) {
  return '<div class="num-row"><label class="small" for="ci-num">' + L("ciExactMin") +
    '<input id="ci-num" type="text" inputmode="numeric" autocomplete="off" maxlength="3" placeholder="25"></label></div>' +
    '<p class="small num-err" id="err-num" role="alert" hidden></p>' + ciNextBtn(ciSugPick(q) !== null);
}
// Možnosti otázky so zvýraznenou navrhnutou možnosťou (z nočného záznamu alebo z pohybu).
function ciOpts(q) {
  const g = q.key === "duration" ? ciGuess() : ciMoveGuess(q.key), sug = g ? g.pick : null;
  let h = "";
  if (g && q.key === "duration") h = '<p class="small muted">' + L({ move: "ciSuggestMove", rec: "ciSuggest" }[g.src], { h: hmShort(g.h) }) + "</p>";
  else if (g) h = '<p class="small muted">' + L({ latency: "ciMoveLatency", wakes: "ciMoveWakes", waso: "ciMoveWaso" }[q.key], { n: g.n }) + "</p>";
  h += '<div class="opts' + (q.min ? " mins" : "") + '">';
  q.opts.forEach(([v, l], i) => { h += '<button class="opt' + (v === sug ? " sug" : "") + '" type="button" data-ans="' + v + '"><span class="n">' + (q.num ? v : i + 1) + "</span>" + l + (v === sug ? ' <span class="small t-lamp">· ' + L(SUG_TAG[g.src]) + "</span>" : "") + "</button>"; });
  return h + "</div>";
}
// Písanie času v rannom zázname: platný čas sa hneď zapamätá a pod časmi sa prepočíta čas v posteli.
function ciTimeInput(input) {
  if (!ci) return;
  const k = input.id.slice(3);
  if (!TIME_KEYS.includes(k)) return;
  const v = String(input.value || "").trim(), m = hmMin(v), bad = v !== "" && m === null;
  input.setAttribute("aria-invalid", bad ? "true" : "false");
  if (!bad) { ci.t[k] = m === null ? "" : fmtHm(m); ci.t.src = "user"; delete ci.t[k + "Bad"]; }
  else ci.t[k + "Bad"] = true;
  ciTimesErr();
  const box = $("#ci-sug");
  if (box) box.innerHTML = ciTimesNext();
}
// Ťuknutie na možnosť: len hodnota z ponuky aktuálnej otázky. Odhad dĺžky spánku znamená noc bez časov.
function ciAnswer(v) {
  if (!ci || ci.step >= QUESTIONS.length) return;
  const q = QUESTIONS[ci.step];
  if (!q.vals.includes(v)) return;
  ci.a[q.key] = v;
  if (q.key === "duration") ci.times = null;
  ci.step++; renderCheckin();
}
// Tlačidlo Ďalej: pri časoch noci (musia byť platné), pri minútach presné číslo z poľa;
// bez časov či čísla zapíše predvolenú (navrhnutú) možnosť, ak nejaká je.
function ciNext() {
  if (!ci || ci.step >= QUESTIONS.length) return;
  const q = QUESTIONS[ci.step], pick = ciSugPick(q);
  if (q.key === "duration") {
    const sp = ciSpan(ci.t), bad = TIME_KEYS.some(k => ci.t[k + "Bad"]);
    if (!sp && !bad && pick !== null) { ciAnswer(pick); return; }
    if (!sp || sp.bad || bad) { ciTimesErr(); return; }
    ci.times = sp; delete ci.a.duration;
  } else if (q.min) {
    const inp = $("#ci-num"), v = String(inp && inp.value || "").trim();
    if (v === "" && pick !== null) { ciAnswer(pick); return; }
    if (!/^\d{1,3}$/.test(v) || Number(v) > MAX_MIN) {
      const err = $("#err-num");
      if (err) { err.textContent = L("errMinutes", { max: MAX_MIN }); err.hidden = false; }
      if (inp) inp.setAttribute("aria-invalid", "true");
      return;
    }
    ci.a[q.key] = Number(v);
  } else if (pick !== null) { ciAnswer(pick); return; }
  else return;
  ci.step++; renderCheckin();
}
function finishCheckin() {
  const t = ci.date, y = addDays(t, -1), a = ci.a, sp = ci.times;
  if (ci.needF) D.evenings[y] = Object.assign({ f: ci.f, saved: true }, ci.e);
  const night = { date: t, quality: a.quality, latency: a.latency, wakes: a.wakes, waso: a.wakes ? a.waso : 0, early: a.early, energy: a.energy, v: 2 };
  if (sp) {
    TIME_KEYS.forEach(k => { if (ci.t[k]) night[k] = ci.t[k]; });
    night.duration = Math.round(Math.max(0, sp.w - sp.o - night.latency - night.waso) / 60 * 1000) / 1000;   // hodiny, presnosť na minúty
  } else night.duration = a.duration;
  const prev = D.nights.filter(n => n.date !== t).slice(-7);
  D.nights = D.nights.filter(n => n.date !== t).concat(night).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  let extra = "";
  if (D.exp) {
    const k = D.exp.k, n = expNights().length;
    if (n >= D.exp.length) {
      extra = '<div class="card"><div class="eyebrow">' + L("expEnded") + "</div><p>" + concludeExp() + "</p></div>";
    } else {
      extra = '<div class="card"><div class="eyebrow">' + L("expWord") + "</div><p>" + L("expProgress", { n, total: D.exp.length, short: expShortText(FMAP[k], D.exp.dir), left: nightsN(D.exp.length - n) }) + "</p></div>";
    }
  }
  save();
  scheduleReminders();   // ranná pripomienka na už zapísaný deň odpadne
  if (D.sounds[t]) extra += '<div class="card"><div class="eyebrow">' + L("soundNight") + "</div><p>" + soundLine(D.sounds[t]).replace(/^./, c => c.toUpperCase()) + "</p></div>";
  const m = Math.round(mean(prev.map(n => n.latency)));
  const note = !prev.length ? L("noteFirst") : prev.length === 1 ? L("noteAvg1", { m }) : L("noteAvg", { records: Ln("pl.records", prev.length), m });
  const h = sheetTop(L("done"), "×") +
    '<div class="q"><div class="eyebrow">' + L(ci.fix ? "fixed" : "written") + " · " + short(t) + "</div><h2>" + L("thanks") + "</h2>" +
    '<div class="card"><div class="stats">' + stat(hmShort(night.duration), L("statSleep")) + stat(L("unitMin", { n: night.latency }), L("statLatency")) + stat(night.wakes + "×", L("statWakes")) + stat(night.energy + "/5", L("statEnergy")) + "</div>" +
    '<p class="small muted">' + note + "</p></div>" + extra + '<button class="btn" data-act="close" type="button">' + L("done") + "</button></div>";
  ci = null;
  showSheet(h);
}
// Pri večernom zázname navyše: liek alebo prípravok na spanie (len zápis pre lekára, nevyhodnocuje sa ako faktor
// a nikdy sa z neho nenavrhne experiment) a dĺžka šlofíka, keď je šlofík zaškrtnutý.
function eveningExtras(inCi, rec) {
  const p = inCi ? "data-ci" : "data-";
  let h = '<div class="eyebrow chip-group">' + L("evAlso") + '</div><div class="chips"><button type="button" class="chip" ' + p + 'aid="1" aria-pressed="' + !!rec.aid + '"><span aria-hidden="true">💊</span>' + L("evAid") + "</button></div>";
  if (rec.f && rec.f.nap) {
    const o = L("oNap");
    h += '<div class="eyebrow chip-group">' + L("evNapLen") + '</div><div class="chips">' +
      NAP_VALS.map((v, i) => '<button type="button" class="chip" ' + p + 'nap="' + v + '" aria-pressed="' + (rec.napMin === v) + '">' + (Array.isArray(o) ? o[i] : v) + "</button>").join("") + "</div>";
  }
  return h;
}

// Nastavenia
function openSettings() {
  const evCount = Object.keys(D.evenings).length;
  const seg = (attr, cur, items) => '<div class="seg" role="group" style="--n:' + items.length + '">' +
    items.map(([v, l]) => '<button type="button" ' + attr + '="' + v + '" aria-pressed="' + (String(cur) === String(v)) + '">' + l + "</button>").join("") + "</div>";
  const num = (id, label, val) => '<label class="small" for="' + id + '">' + label +
    '<input id="' + id + '" type="text" inputmode="numeric" autocomplete="off" maxlength="4" value="' + esc(String(val)) + '"></label>';
  const check = (id, on, label, hint) => '<label class="check" for="' + id + '"><input id="' + id + '" type="checkbox"' + (on ? " checked" : "") + "><span>" + label + "<small>" + hint + "</small></span></label>";
  const clipSet = (title, kind, n, sec) => '<span class="small">' + title + "</span>" +
    '<div class="num-row">' + num("set-clipn-" + kind, L("countPerNight"), n) + num("set-clips-" + kind, L("lengthSec"), sec) + "</div>" +
    '<p class="small num-err" id="err-' + kind + '" role="alert" hidden></p>';
  let h = sheetTop(L("settings")) + '<div class="scroll">';
  h += '<div class="head"><h2>' + L("settings") + "</h2></div>";
  // jazyk: názvy jazykov sú vždy v danom jazyku, aby sa dali nájsť aj v cudzom prostredí
  h += '<div class="card"><label class="set-label" for="set-lang">' + L("language") + (I18.lang() !== "en" ? " · Language" : "") + '</label><select id="set-lang">' +
    I18.languages().map(l => '<option value="' + l.code + '"' + (l.code === I18.lang() ? " selected" : "") + ">" + esc(l.flag + " " + l.name) + "</option>").join("") + "</select></div>";
  h += '<div class="card"><span class="set-label">' + L("appearance") + "</span>" + seg("data-theme-set", SET.theme, [["dark", L("themeDark")], ["light", L("themeLight")], ["system", L("themeSystem")]]) + "</div>";
  h += '<div class="card"><label class="set-label" for="set-font">' + L("fontSize") + '</label><select id="set-font">' +
    [["normal", "fontNormal"], ["large", "fontLarge"], ["xlarge", "fontLargest"]].map(([v, k]) => '<option value="' + v + '"' + (SET.fontSize === v ? " selected" : "") + ">" + L(k) + "</option>").join("") + "</select></div>";
  h += '<div class="card"><label class="set-label" for="set-name">' + L("nameLabel") + '</label><input id="set-name" type="text" maxlength="30" autocomplete="given-name" placeholder="' + esc(L("namePh")) + '" value="' + esc(SET.name) + '"><p class="small muted">' + L("nameHint") + "</p></div>";
  h += bodyCard();
  h += '<div class="card"><span class="set-label">' + L("expLen") + "</span>" + seg("data-explen", SET.expLength, [7, 10, 14].map(n => [n, nightsN(n)])) +
    '<p class="small muted">' + L("expLenHint") + "</p></div>";
  h += customCard();
  h += reminderCard();
  h += '<div class="card"><span class="set-label">' + L("soundTitle") + "</span>" +
    '<span class="small">' + L("sensitivity") + "</span>" + seg("data-sens", SET.soundSensitivity, [["low", L("sensLow")], ["medium", L("sensMed")], ["high", L("sensHigh")]]) +
    '<p class="small muted">' + L("sensHint") + "</p>" +
    check("set-auto", SET.autoOn, L("autoLabel"), L("autoHint")) +
    (SET.autoOn ? '<div class="num-row">' +
      '<label class="small" for="set-auto-from">' + L("autoFrom") + '<input id="set-auto-from" type="text" inputmode="numeric" autocomplete="off" maxlength="5" value="' + esc(SET.autoFrom) + '"></label>' +
      '<label class="small" for="set-auto-to">' + L("autoTo") + '<input id="set-auto-to" type="text" inputmode="numeric" autocomplete="off" maxlength="5" value="' + esc(SET.autoTo) + '"></label></div>' +
      '<p class="small num-err" id="err-auto" role="alert" hidden></p>' +
      '<p class="small muted">' + L("autoNote") + (bgPlugin() ? " " + L("autoNoteBg") : "") + "</p>" : "") +
    (powerApi() ? '<p class="small muted">' + L("powerSetHint") + '</p><button class="btn ghost" data-act="fixPower" type="button">' + L("powerFix") + "</button>" : "") +
    check("set-audio", SET.soundAudio, L("audioLabel"), L("audioHint"));
  if (SET.soundAudio) {
    const kb = SET.clipKbps || 128;
    h += check("set-full", SET.soundFull, L("fullLabel"), L("fullHint", { seg: SEG_MS / 60000, kb, mb: Math.round(kb * 3.6) })) +
      (SET.soundFull ? '<label class="small" for="set-keep">' + L("keepLabel", { max: KEEP_CLIP_DAYS }) +
        '<input id="set-keep" type="text" inputmode="numeric" autocomplete="off" maxlength="2" value="' + esc(String(SET.fullKeepDays)) + '"></label>' +
        '<p class="small num-err" id="err-keep" role="alert" hidden></p>' +
        '<p class="small muted">' + L("keepHint") + "</p>" : "") +
      clipSet(L("clipsSnore"), "snore", SET.clipSnoreN, SET.clipSnoreSec) +
      clipSet(L("clipsNoise"), "noise", SET.clipNoiseN, SET.clipNoiseSec) +
      clipSet(L("clipsTalk"), "talk", SET.clipTalkN, SET.clipTalkSec) +
      '<label class="small" for="set-kbps">' + L("recQuality") +
      '<select id="set-kbps">' + CLIP_KBPS.map(([v, l]) => '<option value="' + v + '"' + (v === SET.clipKbps ? " selected" : "") + ">" + L(v ? l : NATIVE ? "kbpsDefDevice" : "kbpsDefBrowser") +
        (v ? " · 10 s ≈ " + Math.round(v * 10 / 8) + " kB" : "") + "</option>").join("") + "</select></label>" +
      '<p class="small muted">' + L("clipsNote", { after: Ln("pl.afterDays", KEEP_CLIP_DAYS) }) + "</p>";
  }
  h += "</div>";
  h += '<div class="card"><span class="set-label">' + L("myData") + '</span><p class="small muted">' +
    L("dataSummary", { mornings: Ln("pl.mornings", D.nights.length), evenings: Ln("pl.evenings", evCount), sounds: nightsN(Object.keys(D.sounds).length), closed: Ln("pl.closed", D.closed.length) }) +
    '<span id="store-use"></span> ' + lastBackupText() + "</p>" +
    '<button class="btn ghost" data-act="export" type="button">' + L("btnExport") + "</button>" +
    '<button class="btn ghost" data-act="exportCsv" type="button">' + L("btnCsv") + "</button>" +
    '<button class="btn ghost" data-act="report" type="button">' + L("btnReport") + "</button>" +
    '<button class="btn ghost" data-act="import" type="button">' + L("btnImport") + "</button>" +
    '<input id="import-file" type="file" accept=".zip,.json,application/zip,application/json" hidden>' +
    '<p class="small muted">' + L("backupNote") + (plugin("Filesystem") ? " " + L("backupNoteDir", { dir: esc(backupPlace()) }) : "") + "</p>" +
    '<button class="btn danger" data-act="askReset" type="button">' + L("btnReset") + "</button>" +
    '<button class="link" data-act="privacy" type="button">' + L("privacyLicLink") + "</button></div>";
  h += '<p class="small muted" style="text-align:center">' + L("footer") + "</p>";
  h += "</div>";
  // pri prekreslení nastavení zostane posunutie; z inej obrazovky (Súkromie) začneme hore
  const sc = $("#sheet").innerHTML.includes('data-act="askReset"') ? $("#sheet").querySelector(".scroll") : null;
  const keep = sc ? sc.scrollTop : 0;
  showSheet(h, !!sc);
  if (SET.soundAudio && SET.soundFull) UI.pruneOnClose = true;   // zmena „Uchovávať nahrávky celej noci“ sa uplatní pri odchode
  const sc2 = $("#sheet").querySelector(".scroll");
  if (sc2) sc2.scrollTop = keep;
  // koľko miesta zaberá appka (hlavne nahrávky)
  try {
    if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(e => {
      const el = $("#store-use");
      if (el && e && e.usage != null) el.textContent = " " + L("storeUse", { mb: e.usage / 1e6 < 10 ? dec(e.usage / 1e6) : Math.round(e.usage / 1e6) });
    }).catch(() => {});
  } catch (e) { /* nič */ }
}

// ---------- Súkromie ----------
function openPrivacy() {
  const keep = Number.isInteger(SET.fullKeepDays) ? SET.fullKeepDays : KEEP_CLIP_DAYS;
  let h = '<div class="sheet-top"><button class="icon-btn" data-act="settings" type="button" aria-label="' + L("back") + '">←</button><span class="eyebrow">' + L("privacyEyebrow") + '</span><span style="width:38px"></span></div><div class="scroll">';
  h += '<div class="head"><h2>' + L("privacyTitle") + "</h2></div>";
  h += '<div class="card"><h3>' + L("pWhoTitle") + '</h3><p class="small">' + L("pWho") + "</p>" +
    (NATIVE ? '<p class="small">' + L("pBackups", { dir: esc(backupPlace()), others: isIOSApp() ? "" : L("pBackupsOthers") }) + "</p>" : "") +
    (NATIVE ? '<p class="small">' + L("pGoogle") + "</p>" : "") + "</div>";
  h += '<div class="card"><h3>' + L("pStoredTitle") + '</h3><ul class="small plain">' +
    ["pStored1", "pStored2", "pStored3", "pStored4", "pStored5", "pStored6"].map(k => "<li>" + L(k, { state: L(SET.soundAudio ? "pOn" : "pOff") }) + "</li>").join("") +
    (bgPlugin() ? "<li>" + L("pMotion") + "</li>" : "") +
    (notifPlugin() ? "<li>" + L("pReminders") + "</li>" : "") + "</ul></div>";
  h += '<div class="card"><h3>' + L("pHealthTitle") + '</h3><p class="small">' + L("pHealth") + "</p></div>";
  h += '<div class="card"><h3>' + L("pMicTitle") + '</h3><p class="small">' + L("pMic", { bg: bgPlugin() ? L("pMicBg") : "" }) + "</p></div>";
  h += '<div class="card"><h3>' + L("pHowLongTitle") + '</h3><ul class="small plain">' +
    "<li>" + L("pHowLong1", { after: Ln("pl.afterDays", KEEP_CLIP_DAYS) }) + "</li>" +
    "<li>" + L("pHowLong2", { after: Ln("pl.afterDays", keep) }) + "</li>" +
    "<li>" + L("pHowLong3") + "</li></ul></div>";
  h += '<div class="card"><h3>' + L("pOptionsTitle") + '</h3><p class="small">' + L("pOptions") + "</p></div>";
  h += '<div class="card"><h3>' + L("pLicTitle") + '</h3><p class="small">' + L("pLic") + '</p><p class="small">' + L("pLicLibs") + "</p>" +
    '<button class="link" data-act="notices" type="button">' + L("noticesBtn") + "</button></div>";
  h += '<p class="small muted" style="text-align:center">' + L("notMedical") + "</p></div>";
  showSheet(h);
}

// Licencie tretích strán: súbor THIRD-PARTY-NOTICES.txt (zoznam knižníc a plné texty licencií MIT a Apache 2.0)
// sa načíta z appky a vloží ako text (textContent), nie ako HTML.
function openNotices() {
  showSheet('<div class="sheet-top"><button class="icon-btn" data-act="privacy" type="button" aria-label="' + L("back") + '">←</button><span class="eyebrow">' + L("pLicTitle") + '</span><span style="width:38px"></span></div>' +
    '<div class="scroll"><div class="head"><h2>' + L("noticesTitle") + '</h2></div><pre class="notices" id="notices-text">…</pre></div>');
  const show = t => { const el = $("#notices-text"); if (el) el.textContent = t; };
  try {
    fetch("THIRD-PARTY-NOTICES.txt").then(r => r.ok ? r.text() : Promise.reject(r.status)).then(show, () => show(L("noticesFail")));
  } catch (e) { show(L("noticesFail")); }
}

// Popis aplikácie (tlačidlo „i“ v hlavičke): na čo appka je, ako sa používa, čo je na ktorej záložke.
function openAbout() {
  let h = sheetTop(L("aboutEyebrow"), "×") + '<div class="scroll">';
  h += '<div class="head"><h2>Spitalik Sleep</h2><p class="small muted">' + L("aboutIntro") + "</p></div>";
  h += '<div class="card"><div class="eyebrow">' + L("howEyebrow") + '</div><ol class="steps">' +
    "<li>" + L("how1") + "</li><li>" + L("how2") + "</li><li>" + L("how3", { min: MIN_NIGHTS, good: GOOD_NIGHTS }) + "</li><li>" + L("how4") + "</li></ol></div>";
  h += '<div class="card"><h3>' + L("aboutRecTitle") + '</h3><p class="small">' + L("aboutRec") + "</p></div>";
  h += '<div class="card"><h3>' + L("aboutTabsTitle") + '</h3><div>' +
    [["tabToday", "aboutToday"], ["tabLog", "aboutLog"], ["tabCase", "aboutCase"], ["tabExp", "aboutExp"]].map(([t, d]) =>
      '<div class="about-tab"><b>' + L(t) + '</b><span class="small muted">' + L(d) + "</span></div>").join("") + "</div></div>";
  h += '<div class="card"><h3>' + L("aboutPrivacyTitle") + '</h3><p class="small">' + L("localOnly") + '</p><button class="link" data-act="privacy" type="button">' + L("privacyLink") + "</button></div>";
  h += '<p class="small muted" style="text-align:center">' + L("notMedical") + "</p></div>";
  showSheet(h);
}

// ---------- Pripomienky (natívna appka) ----------
// Lokálne upozornenia v telefóne: ráno na check-in, večer na večerný záznam a nočný záznam.
// Naplánujú sa len na najbližších REMIND_DAYS dní a pri každom otvorení appky znova, takže deň,
// ktorý je už zapísaný, pripomienku nedostane. Nič neodchádza mimo telefón.
const notifPlugin = () => plugin("LocalNotifications");
const REMIND_BASE = { morning: 7100, evening: 7200 }, REMIND_DAYS = 7;
function reminderCard() {
  if (!notifPlugin()) return "";
  const time = (id, label, v) => '<label class="small" for="' + id + '">' + label + '<input id="' + id + '" type="text" inputmode="numeric" autocomplete="off" maxlength="5" value="' + esc(v) + '"></label>';
  return '<div class="card"><span class="set-label">' + L("remTitle") + "</span>" +
    '<label class="check" for="set-remind"><input id="set-remind" type="checkbox"' + (SET.remindOn ? " checked" : "") + "><span>" + L("remLabel") + "<small>" + L("remHint") + "</small></span></label>" +
    (SET.remindOn ? '<div class="num-row">' + time("set-rem-morning", L("remMorning"), SET.remindMorning) + time("set-rem-evening", L("remEvening"), SET.remindEvening) + "</div>" +
      '<p class="small num-err" id="err-rem" role="alert" hidden></p>' : "") + "</div>";
}
async function setReminders(on) {
  const LN = notifPlugin();
  if (!LN) return;
  if (on) {
    let ok = false;
    try { const p = await LN.requestPermissions(); ok = p && p.display === "granted"; } catch (e) { ok = false; }
    if (!ok) { SET.remindOn = false; saveSet(); openSettings(); infoModal(L("remDeniedTitle"), L("remDeniedText")); return; }
  }
  SET.remindOn = !!on; saveSet();
  await scheduleReminders();
  openSettings();
  if (on) toast(L("remOn"));
}
async function scheduleReminders() {
  const LN = notifPlugin();
  if (!LN) return;
  try {
    const old = [];
    for (let i = 0; i < REMIND_DAYS; i++) old.push({ id: REMIND_BASE.morning + i }, { id: REMIND_BASE.evening + i });
    await LN.cancel({ notifications: old });
    if (!SET.remindOn) return;
    const mm = hmMin(SET.remindMorning), em = hmMin(SET.remindEvening), now = Date.now(), t = today(), list = [];
    const note = (id, title, body, at) => ({ id, title, body, schedule: { at: new Date(at), allowWhileIdle: true }, smallIcon: "ic_stat_recording" });
    for (let i = 0; i < REMIND_DAYS; i++) {
      const d = addDays(t, i), x = toD(d);
      if (mm !== null && !D.nights.some(n => n.date === d)) {
        const at = atMin(x.getFullYear(), x.getMonth(), x.getDate(), mm);
        if (at > now) list.push(note(REMIND_BASE.morning + i, L("remMorningTitle"), L("remMorningText"), at));
      }
      if (em !== null && !(D.evenings[d] && D.evenings[d].saved) && !(i === 0 && rec)) {
        const at = atMin(x.getFullYear(), x.getMonth(), x.getDate(), em);
        if (at > now) list.push(note(REMIND_BASE.evening + i, L("remEveningTitle"), L("remEveningText"), at));
      }
    }
    if (list.length) await LN.schedule({ notifications: list });
  } catch (e) { /* bez povolenia alebo bez pluginu sa pripomienky len nenaplánujú */ }
}

// ---------- Hmotnosť ----------
// Telesné údaje (nepovinné): výška, história hmotnosti, rok narodenia a pohlavie.
// Optimálne rozmedzie: dospelí BMI 18,5–24,9 (WHO); od 65 rokov BMI 22–27, pri ktorom majú starší ľudia
// najlepšie výsledky. Do 18 rokov sa BMI dospelých nepoužíva (rastové grafy podľa veku a pohlavia).
// Pohlavie: orientačný cieľ v rámci rozmedzia (vzorec ideálnej hmotnosti podľa Devina pre mužov a ženy).
// Appka zámerne nehodnotí riziko spánkového apnoe ani inej choroby: to by z nej robilo zdravotnícku pomôcku (MDR).
const numIn = v => { const s = String(v).trim().replace(",", "."); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
const okHeight = v => v !== null && v >= 120 && v <= 230;
const okWeight = v => v !== null && v >= 30 && v <= 300;
const thisYear = () => new Date().getFullYear();
const okBirth = v => v !== null && Number.isInteger(v) && v >= 1900 && v <= thisYear();
const SEX_LABEL = { f: "sexF", m: "sexM" };   // kľúče v slovníku
function cleanBody(b) {
  b = b && typeof b === "object" ? b : {};
  const height = okHeight(Number(b.height)) ? Math.round(Number(b.height)) : null;
  const weights = (Array.isArray(b.weights) ? b.weights : [])
    .filter(w => w && /^\d{4}-\d\d-\d\d$/.test(w.date) && okWeight(Number(w.kg)))
    .map(w => ({ date: w.date, kg: Math.round(Number(w.kg) * 10) / 10 }))
    .sort((a, c) => a.date < c.date ? -1 : a.date > c.date ? 1 : 0)
    .filter((w, i, a) => i === a.length - 1 || a[i + 1].date !== w.date);
  const birthYear = okBirth(Number(b.birthYear)) ? Number(b.birthYear) : null;
  const sex = b.sex === "f" || b.sex === "m" ? b.sex : null;
  return { height, weights, birthYear, sex };
}
const bodyAge = () => D.body && D.body.birthYear ? thisYear() - D.body.birthYear : null;   // ±1 rok, stačí
function bodyInfo() {
  const b = D.body, w = b && b.weights[b.weights.length - 1];
  if (!b || !b.height || !w) return null;
  const age = bodyAge(), sex = b.sex;
  const m2 = (b.height / 100) * (b.height / 100);
  const bmi = w.kg / m2;
  const base = { height: b.height, kg: w.kg, date: w.date, bmi, age, sex };
  if (age !== null && age < 18) return Object.assign(base, { child: true });
  const senior = age !== null && age >= 65;
  const bLo = senior ? 22 : 18.5, bHi = senior ? 27 : 24.9;
  const lo = bLo * m2, hi = bHi * m2;
  // len čísla BMI a rozmedzie, bez kategórie (nadváha, obezita…): appka nezaraďuje človeka do diagnózy (MDR)
  // orientačný cieľ: ideálna hmotnosť pre pohlavie a výšku, ale vždy v optimálnom rozmedzí
  const ibw = sex && b.height > 152.4 ? (sex === "m" ? 50 : 45.5) + 0.906 * (b.height - 152.4) : null;
  const target = ibw === null ? null : clamp(ibw, lo, hi);
  return Object.assign(base, { senior, bLo, bHi, lo, hi, target,
    over: w.kg > hi ? w.kg - hi : 0, under: w.kg < lo ? lo - w.kg : 0, heavy: senior ? bmi > 27 : bmi >= 25 });
}
const kg = v => dec0(v) + " kg";
const bmiRange = i => "BMI " + dec0(i.bLo) + "–" + dec0(i.bHi);
function bodyLine() {
  const i = bodyInfo();
  if (!i) return L("bodyNone");
  if (i.child) return L("bodyChild");
  const who = (i.sex ? L(SEX_LABEL[i.sex]) : "") + (i.age !== null ? (i.sex ? ", " : "") + L("ageShort", { n: i.age }) : "");
  return L("bodyLineMain", { bmi: dec(i.bmi), h: i.height, who: who ? " (" + who + ")" : "", lo: Math.round(i.lo), hi: Math.round(i.hi) }) +
    (i.over ? L("bodyOver", { kg: kg(i.over) }) : i.under ? L("bodyUnder", { kg: kg(i.under) }) : fullStop()) +
    (i.target !== null ? " " + L("bodyTarget", { kg: Math.round(i.target) }) : "");
}
// koniec vety: v japončine a čínštine „。“
const fullStop = () => /^(ja|zh)$/.test(I18.lang()) ? "。" : ".";
function bodyNote(i) {
  const parts = [];
  if (i.senior) parts.push(L("bodyNoteSenior"));
  if (i.target !== null) parts.push(L(i.sex === "m" ? "bodyNoteTargetM" : "bodyNoteTargetF"));
  if (i.age === null || !i.sex) parts.push(L("bodyNoteMissing", { what: L(i.age === null && !i.sex ? "missBoth" : i.age === null ? "missYear" : "missSex") }));
  parts.push(L("bodyNoteBmi"));
  return parts.join(" ");
}
function bodyCard() {
  const b = D.body, w = b.weights[b.weights.length - 1];
  const field = (id, label, val, mode, max) => '<label class="small" for="' + id + '">' + label +
    '<input id="' + id + '" type="text" inputmode="' + mode + '" autocomplete="off" maxlength="' + max + '" value="' + esc(val == null ? "" : String(val).replace(".", decSep())) + '"></label>';
  const sexBtn = (v, l) => '<button type="button" data-sex="' + v + '" aria-pressed="' + ((b.sex || "") === v) + '">' + l + "</button>";
  return '<div class="card"><span class="set-label">' + L("bodyTitle") + "</span>" +
    '<p class="small muted">' + L("bodyIntro") + "</p>" +
    '<div class="num-row">' + field("set-height", L("heightLabel"), b.height, "decimal", 5) + field("set-weight", L("weightLabel"), w ? w.kg : null, "decimal", 5) + "</div>" +
    '<div class="num-row">' + field("set-birth", L("birthLabel"), b.birthYear, "numeric", 4) + "<span></span></div>" +
    '<span class="small">' + L("sexLabel") + '</span><div class="seg" role="group" aria-label="' + L("sexLabel") + '" style="--n:3">' + sexBtn("f", L("sexBtnF")) + sexBtn("m", L("sexBtnM")) + sexBtn("", L("sexBtnNone")) + "</div>" +
    '<p class="small num-err" id="err-body" role="alert" hidden></p>' +
    '<p class="small" id="body-sum">' + bodyLine() + "</p>" +
    (w ? '<p class="small muted">' + L(b.weights.length > 1 ? "weightWrittenN" : "weightWritten", { date: fullDate(w.date), n: b.weights.length }) + "</p>" : "") +
    (b.height || w || b.birthYear || b.sex ? '<button class="btn ghost" data-act="askDelBody" type="button">' + L("btnDelBody") + "</button>" : "") + "</div>";
}
const BODY_ERR = { "set-height": "errHeight", "set-weight": "errWeight", "set-birth": "errBirth" };
function setBody(input) {
  const v = numIn(input.value), id = input.id, empty = input.value.trim() === "";
  const ok = empty || (id === "set-height" ? okHeight(v) : id === "set-weight" ? okWeight(v) : okBirth(v));
  input.setAttribute("aria-invalid", ok ? "false" : "true");
  const err = $("#err-body");
  if (err) { err.textContent = ok ? "" : L(BODY_ERR[id]); err.hidden = ok; }
  if (!ok) return;
  if (id === "set-birth") D.body.birthYear = empty ? null : v;   // rok narodenia sa dá aj zmazať
  else if (empty) return;
  else if (id === "set-height") D.body.height = Math.round(v);
  else {
    const t = today();
    D.body.weights = D.body.weights.filter(w => w.date !== t).concat({ date: t, kg: Math.round(v * 10) / 10 });
  }
  D.body = cleanBody(D.body);
  save();
  const sum = $("#body-sum");
  if (sum) sum.textContent = bodyLine();
}

// Hodnotenie hmotnosti v spise: súvis s chrápaním a odporúčania.
function snoreStats(from, to) {
  const ks = Object.keys(D.sounds).filter(k => k >= from && (!to || k < to) && !D.sounds[k].partial);
  return { n: ks.length, avg: mean(ks.map(k => D.sounds[k].snoreMin || 0)), heavy: ks.filter(k => D.sounds[k].snoreMin >= 30).length };
}
function weightCard() {
  const i = bodyInfo();
  let h = '<div class="card"><div class="eyebrow">' + L("weightEyebrow") + "</div>";
  if (!i) {
    return h + '<p class="small muted">' + L("weightEmpty") + "</p>" +
      '<button class="link" data-act="settingsBody" type="button">' + L("enterBody") + "</button></div>";
  }
  h += "<p>" + bodyLine() + "</p>";
  if (i.child) return h + "</div>";
  const s = snoreStats(addDays(today(), -30));
  const regular = s.heavy >= 3;
  const tips = [];
  if (i.heavy) {
    const a = Math.max(1, Math.round(i.kg * 0.05)), b = Math.round(i.kg * 0.1);
    const loss = i.target !== null ? L("tipLossT", { a, b, kg: Math.round(i.target) }) : L("tipLoss", { a, b });
    if (regular) tips.push(L("tipRegular", { nights: nightsN(s.heavy), loss }));
    else if (s.n >= 3 && s.avg >= SNORE_NIGHT) tips.push(L("tipAvg", { m: Math.round(s.avg), loss }));
    else if (s.n >= 3) tips.push(L("tipLow", { m: Math.round(s.avg) }));
    else tips.push(L("tipNoData"));
    const list = analyzable(), ranked = list.length >= MIN_NIGHTS ? analyze(list) : [];
    const flagged = ["alcohol", "lateMeal"].filter(k => (D.verdicts[k] && D.verdicts[k].confirmed) ||
      ranked.some(r => r.F.k === k && (r.status === "prime" || r.status === "suspect")));
    tips.push(flagged.length
      ? L("tipFlagged", { list: FACTORS.filter(F => flagged.includes(F.k)).map(F => lc(F.name)).join(L("and")).replace(/^./, c => c.toUpperCase()) })
      : L("tipGeneric"));
  } else if (i.under) {
    tips.push(L(i.senior ? "tipUnderSenior" : "tipUnder"));
  } else {
    tips.push(L("tipOk"));
  }
  // ženy po 50: po menopauze sa chrápanie a apnoe objavujú častejšie aj pri bežnej hmotnosti
  if (i.sex === "f" && i.age !== null && i.age >= 50 && (regular || s.avg >= SNORE_NIGHT)) {
    tips.push(L("tipWomen50"));
  }
  h += '<ul class="small plain">' + tips.map(t => "<li>" + t + "</li>").join("") + "</ul>";
  // vývoj hmotnosti a chrápania: porovnanie nocí pred posledným zápisom hmotnosti a po ňom
  const W = D.body.weights;
  if (W.length >= 2) {
    const first = W[0], last = W[W.length - 1], ch = last.kg - first.kg;
    if (Math.abs(ch) >= 2) {
      const before = snoreStats(addDays(first.date, -30), last.date), after = snoreStats(last.date);
      h += '<p class="small">' + L(ch < 0 ? "weightLess" : "weightMore", { date: short(first.date), kg: kg(Math.abs(ch)) });
      if (before.n >= 3 && after.n >= 3) h += " " + L("weightSnore", { a: Math.round(before.avg), b: Math.round(after.avg) });
      h += "</p>";
    }
  }
  return h + '<p class="small muted">' + bodyNote(i) + "</p></div>";
}

// ---------- Vlastné faktory ----------
function customCard() {
  let h = '<div class="card"><span class="set-label">' + L("customTitle") + '</span><p class="small muted">' + L("customIntro") + "</p>";
  D.custom.forEach(c => {
    h += '<div class="exp-item"><span class="ico" aria-hidden="true">' + c.icon + "</span><div>" + c.name + "</div>" +
      '<button class="btn ghost" data-act="askDelFactor" data-k="' + c.k + '" type="button">' + L("remove") + "</button></div>";
  });
  if (D.custom.length < MAX_CUSTOM) {
    const icon = CUSTOM_ICONS.includes(UI.cfIcon) ? UI.cfIcon : CUSTOM_ICONS[0];
    h += '<label class="small" for="cf-name">' + L("cfNameLabel") + '<input id="cf-name" type="text" maxlength="30" autocomplete="off" placeholder="' + esc(L("cfPh")) + '" value="' + esc(UI.cfName || "") + '"></label>' +
      '<div class="chips" role="group" aria-label="' + L("iconAria") + '">' + CUSTOM_ICONS.map(i => '<button type="button" class="chip" data-cficon="' + i + '" aria-pressed="' + (i === icon) + '" aria-label="' + L("iconN", { i }) + '">' + i + "</button>").join("") + "</div>" +
      '<button class="btn ghost" data-act="addFactor" type="button">' + L("addFactor") + "</button>";
  } else {
    h += '<p class="small muted">' + L("customMax", { n: MAX_CUSTOM }) + "</p>";
  }
  return h + "</div>";
}
function addFactor() {
  const name = cleanName(UI.cfName);
  if (!name) { toast(L("toastNameMissing")); return; }
  if (FACTORS.some(F => F.name.toLowerCase() === name.toLowerCase())) { toast(L("toastFactorExists")); return; }
  if (D.custom.length >= MAX_CUSTOM) return;
  let k = "c" + Date.now().toString(36);
  while (FMAP[k]) k += "x";
  D.custom.push({ k, name, icon: CUSTOM_ICONS.includes(UI.cfIcon) ? UI.cfIcon : CUSTOM_ICONS[0] });
  refreshFactors(); save();
  UI.cfName = ""; UI.cfIcon = null;
  openSettings();
  toast(L("toastFactorAdded", { name }));
}
function delFactor(k) {
  D.custom = D.custom.filter(c => c.k !== k);
  Object.keys(D.evenings).forEach(d => { if (D.evenings[d].f) delete D.evenings[d].f[k]; });
  delete D.verdicts[k];
  if (D.exp && D.exp.k === k) D.exp = null;
  refreshFactors(); save();
}

function showSheet(h, keepFocus) {
  const el = $("#sheet");
  el.innerHTML = h; el.hidden = false;
  if (!keepFocus) { const f = el.querySelector("button"); if (f) f.focus({ preventScroll: true }); }
}
function closeSheet() { stopPlaying(); if (UI.pruneOnClose || $("#sheet").innerHTML.includes('id="set-keep"')) { UI.pruneOnClose = false; pruneFiles(); } $("#sheet").hidden = true; $("#sheet").innerHTML = ""; ci = null; render(); }

// Potvrdzovacie okno
let modalOk = null, modalCancel = null;
function confirmModal(o, onOk) {
  const m = $("#modal");
  m.innerHTML = '<div class="modal-card" role="alertdialog" aria-modal="true" aria-labelledby="modal-title" aria-describedby="modal-text">' +
    '<h3 id="modal-title">' + o.title + '</h3><p id="modal-text" class="small">' + o.text + "</p>" +
    '<div class="row"><button class="btn ghost" data-act="modalCancel" type="button">' + (o.cancel || L("cancel")) + "</button>" +
    '<button class="btn ' + (o.danger ? "danger-fill" : "") + '" data-act="modalOk" type="button">' + o.ok + "</button></div></div>";
  m.hidden = false;
  modalOk = onOk;
  modalCancel = o.onCancel || null;
  m.querySelector('[data-act="modalCancel"]').focus();
}
function closeModal() { $("#modal").hidden = true; $("#modal").innerHTML = ""; modalOk = null; modalCancel = null; }

let toastT;
function toast(t) { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 2800); }
