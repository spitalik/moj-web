/* Spitalik Sleep – vykreslenie, udalosti (kliky, formuláre, tlačidlo Späť) a spustenie appky.
   Súbory appky (app.js, views.js, backup.js, record.js, main.js) sa načítajú v tomto poradí a zdieľajú
   jeden rozsah (klasické skripty, nie moduly). Spúšťací kód je až v main.js, keď sú načítané všetky funkcie.
   Content-Security-Policy v index.html nedovoľuje skripty vložené priamo do stránky. */
"use strict";

function resetAll() {
  abortRecording();
  stopPlaying();
  D = emptyData();
  refreshFactors();
  try { localStorage.removeItem(DATA_KEY); } catch (e) { /* nič */ }
  IDB.clear().catch(() => {});
  UI.tab = "today"; UI.msg = null;
  closeModal();
  closeSheet();
  toast(L("resetDone"));
}

function setLanguage(code) {
  if (!I18.has(code)) return;
  SET.lang = code; saveSet();
  applyLang();
  refreshFactors();
  scheduleReminders();   // texty pripomienok v novom jazyku
  if (rec || standby) { if (rec) showNight(); else showStandby(); }
  openSettings();
}

// ---------- Vykreslenie a udalosti ----------
function render() {
  const v = { today: viewToday, log: viewLog, case: viewCase, exp: viewExp }[UI.tab];
  $("#view").innerHTML = v();
  $("#view").scrollTop = 0;
  document.querySelectorAll(".tab").forEach(t => t.setAttribute("aria-current", t.dataset.tab === UI.tab ? "page" : "false"));
}

function eveningRecord() {
  const t = UI.evDate || today();
  if (!D.evenings[t]) D.evenings[t] = { f: {}, saved: false };
  return D.evenings[t];
}
function markEveningDirty() {
  const ev = eveningRecord(); ev.saved = false; save();
  const sv = document.querySelector('[data-act="saveEvening"]');
  if (sv) { sv.disabled = false; sv.textContent = L("evSave"); }
}

document.addEventListener("click", e => {
  // prehliadač mohol pri automatickom spustení zvuk pozastaviť – dotyk ho spustí
  if (rec && rec.ctx && rec.ctx.state === "suspended") rec.ctx.resume().then(updateNight).catch(() => {});
  // ťuknutie na 5-minútový úsek grafu noci (SVG, nie tlačidlo)
  const pk = e.target.closest("[data-pick]");
  if (pk && pk.dataset && pk.dataset.pick !== undefined) { chartPick(pk); return; }
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tab) { UI.tab = b.dataset.tab; UI.msg = null; UI.evDate = null; render(); return; }
  if (b.dataset.goto) { UI.tab = b.dataset.goto; render(); return; }
  if (b.dataset.mode) { UI.logMode = b.dataset.mode; UI.evDate = null; render(); return; }
  if (b.dataset.chip) {
    const ev = eveningRecord(), k = b.dataset.chip;
    ev.f[k] = !ev.f[k]; if (!ev.f[k]) delete ev.f[k];
    b.setAttribute("aria-pressed", String(!!ev.f[k]));
    if (k === "nap") { if (!ev.f.nap) delete ev.napMin; markEveningDirty(); render(); return; }   // dĺžka šlofíka
    markEveningDirty(); return;
  }
  if (b.dataset.aid) {
    const ev = eveningRecord();
    if (ev.aid) delete ev.aid; else ev.aid = true;
    b.setAttribute("aria-pressed", String(!!ev.aid));
    markEveningDirty(); return;
  }
  if (b.dataset.nap) {
    const ev = eveningRecord(), v = Number(b.dataset.nap);
    if (!NAP_VALS.includes(v)) return;
    if (ev.napMin === v) delete ev.napMin; else ev.napMin = v;
    markEveningDirty(); render(); return;
  }
  if (b.dataset.cichip && ci) {
    const k = b.dataset.cichip; ci.f[k] = !ci.f[k]; if (!ci.f[k]) delete ci.f[k]; b.setAttribute("aria-pressed", String(!!ci.f[k]));
    if (k === "nap") { if (!ci.f.nap) delete ci.e.napMin; renderCheckin(); }
    return;
  }
  if (b.dataset.ciaid && ci) { if (ci.e.aid) delete ci.e.aid; else ci.e.aid = true; b.setAttribute("aria-pressed", String(!!ci.e.aid)); return; }
  if (b.dataset.cinap && ci) {
    const v = Number(b.dataset.cinap);
    if (NAP_VALS.includes(v)) { if (ci.e.napMin === v) delete ci.e.napMin; else ci.e.napMin = v; renderCheckin(); }
    return;
  }
  if (b.dataset.ans !== undefined && ci) { ciAnswer(Number(b.dataset.ans)); return; }
  if (b.dataset.themeSet) { SET.theme = b.dataset.themeSet; saveSet(); applyTheme(); openSettings(); return; }
  if (b.dataset.explen) { SET.expLength = Number(b.dataset.explen); saveSet(); openSettings(); return; }
  if (b.dataset.sens) { SET.soundSensitivity = b.dataset.sens; saveSet(); openSettings(); return; }
  if (b.dataset.sex !== undefined) { D.body.sex = b.dataset.sex || null; D.body = cleanBody(D.body); save(); openSettings(); return; }
  if (b.dataset.cficon) { UI.cfIcon = b.dataset.cficon; document.querySelectorAll("[data-cficon]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); return; }
  if (b.dataset.trend) { UI.trendDays = Number(b.dataset.trend); render(); return; }
  if (b.dataset.repdays) { UI.repDays = Number(b.dataset.repdays); openReport(); return; }
  switch (b.dataset.act) {
    case "settings": openSettings(); break;
    case "about": openAbout(); break;
    case "startNight": withRecNotice(() => withPower(() => startRecording())); break;
    case "fixPower": fixPower(); break;
    case "standby": withRecNotice(() => withPower(showStandby)); break;
    case "cancelStandby": cancelStandby(); break;
    case "askStopNight":
      confirmModal({ title: L("stopQ"), text: L("stopText"), ok: L("btnStopRec") }, () => { closeModal(); stopRecording(); });
      break;
    case "soundReport": openSoundReport(b.dataset.key); break;
    case "nightDetail": if (okDate(b.dataset.date)) openNightDetail(b.dataset.date); break;
    case "playClip": playClip(b); break;
    case "dlFile": downloadFile(b); break;
    case "askDelSound": {
      const key = b.dataset.key;
      confirmModal({ title: L("delSoundQ"), text: L("delSoundText", { date: short(key) }), ok: L("delete"), danger: true }, () => {
        stopPlaying();
        if (D.sounds[key]) { dropClips(nightFiles(D.sounds[key])); delete D.sounds[key]; save(); }
        closeModal(); closeSheet(); toast(L("soundDeleted"));
      });
      break;
    }
    case "checkin": if (!D.nights.some(n => n.date === today())) openCheckin(); break;
    case "checkinFor": {
      // dnešok alebo niektorý z posledných BACKFILL_DAYS dní (nie budúcnosť, nie starší dátum)
      const d = b.dataset.date, t = today();
      if (okDate(d) && d <= t && d >= addDays(t, -BACKFILL_DAYS)) openCheckin(d);
      break;
    }
    case "pickDay": openDayPicker(); break;
    case "moreNights": UI.logLimit = (UI.logLimit || 7) + 14; render(); break;
    case "evDay": {
      const d = b.dataset.date;
      UI.evDate = d === addDays(today(), -1) ? d : null;
      render(); break;
    }
    case "ciFactorsDone": if (ci) { ci.step++; renderCheckin(); } break;
    case "ciNext": ciNext(); break;
    case "gotoEvening": UI.tab = "log"; UI.logMode = "evening"; UI.evDate = null; render(); break;
    case "detail": openDetail(b.dataset.k); break;
    case "close": closeSheet(); break;
    case "gotoExp": UI.tab = "exp"; closeSheet(); break;
    case "startExp": startExp(b.dataset.k, b.dataset.dir); break;
    case "cancelExp":
      confirmModal({ title: L("cancelExpQ"), text: L("cancelExpText", { exp: expText(FMAP[D.exp.k], D.exp.dir) }), ok: L("end"), danger: true }, () => {
        D.exp = null; save(); closeModal(); render(); toast(L("expCancelled"));
      });
      break;
    case "export": exportData(); break;
    case "exportCsv": exportCsv(); break;
    case "backupLater": SET.backupSnooze = today(); saveSet(); render(); break;
    case "privacy": openPrivacy(); break;
    case "notices": openNotices(); break;
    case "settingsBody": {
      openSettings();
      const f = $("#set-height");
      if (f && f.scrollIntoView) f.scrollIntoView({ block: "center" });
      break;
    }
    case "askDelBody":
      confirmModal({ title: L("delBodyQ"), text: L("delBodyText"), ok: L("delete"), danger: true }, () => {
        D.body = cleanBody(null); save(); closeModal(); openSettings(); toast(L("bodyDeleted"));
      });
      break;
    case "report": openReport(); break;
    case "printReport": printReport(); break;
    case "addFactor": addFactor(); break;
    case "askDelFactor": {
      const k = b.dataset.k, F = FMAP[k];
      if (!F || !F.custom) break;
      confirmModal({ title: L("delFactorQ", { name: F.name }), text: L("delFactorText", { exp: D.exp && D.exp.k === k ? L("delFactorExp") : "" }), ok: L("remove"), danger: true }, () => {
        delFactor(k); closeModal(); openSettings(); toast(L("factorRemoved"));
      });
      break;
    }
    case "import":
      if (plugin("Filesystem")) { openBackups(); break; }
      // falls through
    case "importPick": { const f = $("#import-file"); if (f) { f.value = ""; f.click(); } break; }
    case "importNative": importNative(b.dataset.name, b.dataset.dir); break;
    case "delBackup": delBackup(b.dataset.name, b.dataset.dir); break;
    case "askReset":
      confirmModal({
        title: L("resetQ"),
        text: L("resetText", { last: lastBackupText() }),
        ok: L("resetOk"), danger: true
      }, resetAll);
      break;
    case "modalOk": if (modalOk) modalOk(); break;
    case "modalCancel": { const c = modalCancel; closeModal(); if (c) c(); break; }
    case "install":
      if (installPrompt) {
        installPrompt.prompt();
        installPrompt.userChoice.finally(() => { installPrompt = null; render(); });
      }
      break;
    case "installLater": SET.installDismissed = true; saveSet(); render(); break;
    case "saveEvening": {
      const ev = eveningRecord(); ev.saved = true; save(); scheduleReminders();
      const n = Object.keys(ev.f).length;
      if (UI.evDate) { UI.evDate = null; toast(L("eveningYesterdayDone")); render(); break; }
      toast(n ? L("eveningSavedN", { clues: Ln("pl.clues", n) }) : L("eveningSaved0"));
      render(); break;
    }
  }
});
// klik na tmavé pozadie okna = Zrušiť
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
// Počet a dĺžka ukážok z textových polí: uloží sa len celé číslo (počet od 0, dĺžka od 1 s).
const CLIP_FIELDS = {
  "set-clipn-snore": ["clipSnoreN", 0], "set-clips-snore": ["clipSnoreSec", 1],
  "set-clipn-noise": ["clipNoiseN", 0], "set-clips-noise": ["clipNoiseSec", 1],
  "set-clipn-talk": ["clipTalkN", 0], "set-clips-talk": ["clipTalkSec", 1]
};
function setClipNum(input) {
  const [key, min] = CLIP_FIELDS[input.id];
  const v = input.value.trim();
  const ok = /^\d+$/.test(v) && +v >= min;
  input.setAttribute("aria-invalid", ok ? "false" : "true");
  if (ok) { SET[key] = +v; saveSet(); }
  const kind = input.id.replace(/^set-clip[ns]-/, ""), err = $("#err-" + kind);
  const bad = ["n", "s"].filter(x => $("#set-clip" + x + "-" + kind).getAttribute("aria-invalid") === "true");
  err.textContent = [bad.includes("n") ? L("errCount") : "", bad.includes("s") ? L("errLen") : ""].filter(Boolean).join(" ");
  err.hidden = !bad.length;
}
document.addEventListener("change", e => {
  if (e.target.id === "set-audio") { SET.soundAudio = e.target.checked; saveSet(); openSettings(); }
  if (e.target.id === "set-lang") { setLanguage(e.target.value); return; }
  if (e.target.id === "set-font") { SET.fontSize = FONT_SIZES.includes(e.target.value) ? e.target.value : "normal"; saveSet(); applyFont(); return; }
  if (e.target.id === "set-height" || e.target.id === "set-weight" || e.target.id === "set-birth") { setBody(e.target); return; }
  if (e.target.id === "import-file") { importFile(e.target.files && e.target.files[0]); return; }
  if (e.target.id === "set-full") { SET.soundFull = e.target.checked; saveSet(); openSettings(); }
  if (e.target.id === "set-remind") { setReminders(e.target.checked); return; }
  if (e.target.id === "set-auto") {
    SET.autoOn = e.target.checked; saveSet(); openSettings(); render();
    if (SET.autoOn && !SET.recNotice) { SET.recNotice = true; saveSet(); infoModal(REC_NOTICE.title, REC_NOTICE.text); }
  }
});
document.addEventListener("input", e => {
  if (e.target.id === "set-name") { SET.name = e.target.value.trim(); saveSet(); }
  if (e.target.id === "cf-name") UI.cfName = e.target.value;
  if (/^ci-(bed|off|wake|up)$/.test(e.target.id)) ciTimeInput(e.target);
  if (e.target.id === "ci-num") { e.target.setAttribute("aria-invalid", "false"); const er = $("#err-num"); if (er) er.hidden = true; }
  if (/^set-clip[ns]-(snore|noise|talk)$/.test(e.target.id)) setClipNum(e.target);
  if (e.target.id === "set-kbps") { SET.clipKbps = Number(e.target.value); saveSet(); }
  if (e.target.id === "set-auto-from" || e.target.id === "set-auto-to") {
    const from = $("#set-auto-from"), to = $("#set-auto-to");
    const f = hmMin(from.value), t = hmMin(to.value);
    from.setAttribute("aria-invalid", f === null ? "true" : "false");
    to.setAttribute("aria-invalid", t === null ? "true" : "false");
    const same = f !== null && f === t;
    if (f !== null && !same) SET.autoFrom = fmtHm(f);
    if (t !== null && !same) SET.autoTo = fmtHm(t);
    saveSet();
    const err = $("#err-auto");
    err.textContent = f === null || t === null ? L("errTime") : same ? L("errSame") : "";
    err.hidden = !err.textContent;
  }
  if (e.target.id === "set-rem-morning" || e.target.id === "set-rem-evening") {
    const m = hmMin(e.target.value);
    e.target.setAttribute("aria-invalid", m === null ? "true" : "false");
    if (m !== null) { SET[e.target.id === "set-rem-morning" ? "remindMorning" : "remindEvening"] = fmtHm(m); saveSet(); scheduleReminders(); }
    const err = $("#err-rem"), bad = ["morning", "evening"].some(x => $("#set-rem-" + x).getAttribute("aria-invalid") === "true");
    err.textContent = bad ? L("errTime") : ""; err.hidden = !bad;
  }
  if (e.target.id === "set-keep") {
    const v = e.target.value.trim(), ok = /^\d+$/.test(v) && +v >= 1 && +v <= KEEP_CLIP_DAYS;
    e.target.setAttribute("aria-invalid", ok ? "false" : "true");
    if (ok) { SET.fullKeepDays = +v; saveSet(); }
    const err = $("#err-keep");
    err.textContent = ok ? "" : L("errKeep", { max: KEEP_CLIP_DAYS });
    err.hidden = ok;
  }
});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (!$("#modal").hidden) closeModal();
  else if (!$("#night").hidden) return;
  else if (!$("#sheet").hidden) closeSheet();
});

// ---------- Inštalácia ----------
// Chrome a Edge (desktop aj Android) pošlú beforeinstallprompt, keď sa appka dá nainštalovať.
// Safari na iPhone takú udalosť nemá, tam sa dá appka pridať len ručne cez Zdieľať → Pridať na plochu.
let installPrompt = null;
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function installCard() {
  if (NATIVE || isStandalone() || SET.installDismissed) return "";
  if (installPrompt) {
    return '<div class="card"><h3>' + L("installTitle") + '</h3><p class="small muted">' + L("installText") + "</p>" +
      '<div class="row"><button class="btn" data-act="install" type="button" style="flex:1">' + L("install") + '</button><button class="btn ghost" data-act="installLater" type="button">' + L("later") + "</button></div></div>";
  }
  if (isIOS) {
    return '<div class="card"><h3>' + L("iosTitle") + '</h3><p class="small muted">' + L("iosText") + "</p>" +
      '<button class="btn ghost" data-act="installLater" type="button">' + L("understood") + "</button></div>";
  }
  return "";
}
window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  installPrompt = e;
  if (UI.tab === "today" && $("#sheet").hidden) render();
});
window.addEventListener("appinstalled", () => { installPrompt = null; toast(L("installed")); render(); });

// keď sa appka otvorí na druhý deň, obrazovka sa obnoví na aktuálny dátum
let shownDay = today();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if ((rec || standby) && !wake) requestWake();   // zámok obrazovky sa po prepnutí appky stratí
  autoCheck();
  if (today() !== shownDay) scheduleReminders();   // posunie okno pripomienok na ďalšie dni
  if (today() !== shownDay && $("#sheet").hidden && !rec) { shownDay = today(); render(); }
});
// pri zatváraní appky počas záznamu uložíme aspoň rozpracovaný súhrn
window.addEventListener("pagehide", () => { if (rec) storeNight(rec, Date.now(), true); });

// Appka môže byť otvorená dvakrát (nainštalovaná + karta v Chrome). Keď druhá kópia zmení dáta,
// načítame ich znova, aby sme neukazovali staré ukážky ani neprepísali novšie dáta starými.
window.addEventListener("storage", e => {
  if (e.key !== DATA_KEY && e.key !== SET_KEY && e.key !== null) return;
  if (e.key !== SET_KEY) D = emptyData();   // druhá kópia mohla dáta vymazať
  load();
  applyTheme();
  applyLang();
  if ($("#sheet").hidden) render();
});

load();
resumeNative();   // pred tidySounds: rozpracovaný záznam, ktorý služba ešte počúva, nie je prerušený
tidySounds();
applyTheme();
applyLang();
render();
setInterval(autoCheck, 10000);
autoCheck();

// Tlačidlo Späť v Androide: zavrie okno alebo obrazovku; počas nočného záznamu appku nezavrie,
// inak by sa záznam zastavil. Na úvodnej obrazovke appku len odloží do pozadia.
const BGR = bgPlugin();
if (BGR) BGR.addListener("stop", () => { if (rec) stopRecording(); });
const APP = plugin("App");
if (APP) APP.addListener("backButton", () => {
  if (!$("#modal").hidden) closeModal();
  else if (!$("#night").hidden) { if (standby && !rec) cancelStandby(); else toast(L("backStopHint")); }
  else if (!$("#sheet").hidden) closeSheet();
  else if (UI.tab !== "today") { UI.tab = "today"; UI.msg = null; render(); }
  else if (APP.minimizeApp) APP.minimizeApp().catch(() => {});
});
clearExports();
scheduleReminders();

if (!NATIVE && "serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").catch(() => { /* offline režim nie je dostupný */ });
}
