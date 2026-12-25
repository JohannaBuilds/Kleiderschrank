// Speichert Kleidung, Outfits, Profil und Fotos nur in diesem Browser (IndexedDB).
{
  const open = new Promise((ok, no) => {
    const r = indexedDB.open('kleiderschrank', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('daten'); r.result.createObjectStore('fotos'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const run = async (store, mode, fn) => {
    const d = await open;
    return new Promise((ok, no) => {
      const t = d.transaction(store, mode), q = fn(t.objectStore(store));
      t.oncomplete = () => ok(q?.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  };
  const alles = async store => {
    const [k, v] = await Promise.all([run(store, 'readonly', s => s.getAllKeys()), run(store, 'readonly', s => s.getAll())]);
    return k.map((id, n) => [id, v[n]]);
  };
  // Fotos liegen als ArrayBuffer in der Datenbank, weil ältere Safari-Versionen Blobs dort schlecht vertragen.
  const urls = {};
  const merke = (id, buf) => urls[id] = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }));
  const bereit = alles('fotos').then(L => L.forEach(([id, b]) => merke(id, b)));
  window.fotoUrl = id => urls[id] || '';

  const snap = (id, v) => ({ id, exists: v !== undefined, data: () => v });
  const db = {
    doc: p => ({
      set: v => run('daten', 'readwrite', s => s.put(JSON.parse(JSON.stringify(v)), p)),
      delete: () => run('daten', 'readwrite', s => s.delete(p)),
      onSnapshot: (ok, no) => { run('daten', 'readonly', s => s.get(p)).then(v => ok(snap(p, v))).catch(no); }
    }),
    collection: c => ({
      onSnapshot: (ok, no) => {
        bereit.then(() => alles('daten')).then(L => ok({
          docs: L.filter(x => x[0].startsWith(c + '/')).map(x => snap(x[0].slice(c.length + 1), x[1]))
        })).catch(no);
      }
    })
  };
  const assets = {
    upload: async blob => {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8), buf = await blob.arrayBuffer();
      await run('fotos', 'readwrite', s => s.put(buf, id));
      navigator.storage?.persist?.();
      return { id, url: merke(id, buf) };
    },
    delete: id => run('fotos', 'readwrite', s => s.delete(id))
  };
  window.claude = { use: async n => n === 'db' ? open.then(() => db, () => null) : n === 'assets' ? open.then(() => assets, () => null) : null };

  // Sicherung als Datei
  const b64 = buf => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(new Blob([buf])); });
  window.sicherung = {
    async speichern() {
      const fotos = [];
      for (const [id, b] of await alles('fotos')) fotos.push([id, await b64(b)]);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ art: 'kleiderschrank', daten: await alles('daten'), fotos })], { type: 'application/json' }));
      a.download = 'kleiderschrank-sicherung.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    },
    async laden(file) {
      const v = JSON.parse(await file.text());
      if (v.art !== 'kleiderschrank' || !Array.isArray(v.daten) || !Array.isArray(v.fotos)) throw Error('Format');
      const fotos = v.fotos.map(([id, s]) => [String(id), Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer]);
      const daten = v.daten.filter(([k, d]) => /^(teile|outfits|profil)\/[\w-]+$/.test(k) && d && typeof d === 'object');
      const d = await open;
      await new Promise((ok, no) => {
        const t = d.transaction(['daten', 'fotos'], 'readwrite');
        fotos.forEach(([id, b]) => t.objectStore('fotos').put(b, id));
        daten.forEach(([k, x]) => t.objectStore('daten').put(x, k));
        t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error);
      });
    }
  };
}
