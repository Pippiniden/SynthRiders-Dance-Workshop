/*
 * Keeps the editor's project in the browser (IndexedDB), so the main tool can hand a map to
 * the editor (another tab) and the editor keeps its work over a reload. Nothing leaves the
 * browser. One record per key; the editor uses 'current'.
 */
(function (root) {
  'use strict';
  const DB = 'synthriders-dance-workshop', STORE = 'projects';
  let opening = null;
  function db() {
    if (!opening) {
      opening = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return opening;
  }
  async function run(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  }
  root.ProjectStore = {
    save: (key, value) => run('readwrite', (s) => s.put(value, key)),
    load: (key) => run('readonly', (s) => s.get(key)),
    remove: (key) => run('readwrite', (s) => s.delete(key)),
  };
})(typeof self !== 'undefined' ? self : this);
