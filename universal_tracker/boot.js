/* Spitalik Universal Tracker – spúšťa sa v <head> ešte pred vykreslením stránky.
   Je v samostatnom súbore, lebo Content-Security-Policy v index.html nedovoľuje skripty vložené priamo do stránky.
   Nastaví tmavý/svetlý režim, aby stránka neblikla inými farbami; farebný profil doplní app.js. */
(function () {
  try {
    var p = JSON.parse(localStorage.getItem('universalTracker.pref') || '{}') || {};
    document.documentElement.setAttribute('data-theme', p.mode === 'light' ? 'light' : 'dark');
    if (/^(forest|ocean|mint|sunset|rose|graphite|lamp)$/.test(p.palette)) document.documentElement.setAttribute('data-palette', p.palette);
  } catch (e) { /* bez úložiska platí tmavý vzhľad */ }
})();
