/* Spitalik Universal Tracker – úložisko v IndexedDB (len v tomto zariadení).
   Stores: data (jeden záznam 'main' so stavom appky), photos (fotky nálezov ako Blob) tracks (nahrané trasy) a areas (stiahnuté výrezy mapového podkladu).
   Všetky funkcie vracajú Promise. Používa sa len v prehliadači. */
var UTStore = (function () {
  'use strict';

  var DB_NAME = 'universal-tracker';
  var DB_VERSION = 3;
  var dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no-indexeddb')); return; }
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('data')) db.createObjectStore('data', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('areas')) db.createObjectStore('areas', { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
      req.onblocked = function () { reject(new Error('blocked')); };
    });
    dbPromise.catch(function () { dbPromise = null; });
    return dbPromise;
  }

  // Jedna transakcia; fn dostane objectStore a vracia IDBRequest.
  function run(storeName, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, mode);
        var req = fn(tx.objectStore(storeName));
        tx.oncomplete = function () { resolve(req ? req.result : undefined); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('aborted')); };
      });
    });
  }

  function loadState() {
    return run('data', 'readonly', function (s) { return s.get('main'); }).then(function (r) { return r ? r.state : null; });
  }
  function saveState(state) {
    return run('data', 'readwrite', function (s) { return s.put({ id: 'main', state: state }); });
  }
  function getPhoto(id) { return run('photos', 'readonly', function (s) { return s.get(id); }); }
  function putPhoto(rec) { return run('photos', 'readwrite', function (s) { return s.put(rec); }); }
  function deletePhoto(id) { return run('photos', 'readwrite', function (s) { return s.delete(id); }); }
  function photoKeys() { return run('photos', 'readonly', function (s) { return s.getAllKeys(); }); }
  // Počet a veľkosť fotiek (bez načítania ich obsahu).
  function photoStats() {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var out = { n: 0, bytes: 0 }, tx = db.transaction('photos', 'readonly'), req = tx.objectStore('photos').openCursor();
        req.onsuccess = function () {
          var c = req.result;
          if (!c) return;
          var b = c.value && c.value.blob;
          out.n++; out.bytes += b && typeof b.size === 'number' ? b.size : 0;
          c.continue();
        };
        tx.oncomplete = function () { resolve(out); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function listTracks() { return run('tracks', 'readonly', function (s) { return s.getAll(); }); }
  function putTrack(rec) { return run('tracks', 'readwrite', function (s) { return s.put(rec); }); }
  function deleteTrack(id) { return run('tracks', 'readwrite', function (s) { return s.delete(id); }); }
  function clearTracks() { return run('tracks', 'readwrite', function (s) { return s.clear(); }); }
  function listAreas() { return run('areas', 'readonly', function (s) { return s.getAll(); }); }
  function putArea(rec) { return run('areas', 'readwrite', function (s) { return s.put(rec); }); }
  function deleteArea(id) { return run('areas', 'readwrite', function (s) { return s.delete(id); }); }
  function clearAreas() { return run('areas', 'readwrite', function (s) { return s.clear(); }); }
  function clearAll() {
    return run('photos', 'readwrite', function (s) { return s.clear(); }).then(clearTracks).then(clearAreas).then(function () {
      return run('data', 'readwrite', function (s) { return s.clear(); });
    });
  }

  return { open: open, loadState: loadState, saveState: saveState, getPhoto: getPhoto, putPhoto: putPhoto, deletePhoto: deletePhoto, photoKeys: photoKeys, photoStats: photoStats, clearAll: clearAll,
    listTracks: listTracks, putTrack: putTrack, deleteTrack: deleteTrack, clearTracks: clearTracks,
    listAreas: listAreas, putArea: putArea, deleteArea: deleteArea, clearAreas: clearAreas };
})();
