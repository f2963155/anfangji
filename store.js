/* 本机存储：IndexedDB（数据 + 照片），支持整库导出、覆盖/合并导入、孤儿照片清理。
   所有数据只保存在当前设备浏览器，不上传任何服务器。 */
(function () {
  'use strict';
  const DB_NAME = 'homeorg';
  const DB_VER = 1;
  const STORES = ['places', 'points', 'items', 'photos', 'kv'];
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('当前浏览器不支持本地存储')); return; }
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        STORES.forEach(name => {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: name === 'kv' ? 'k' : 'id' });
        });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('本地数据库打开失败'));
    });
    return dbPromise;
  }

  function tx(store, mode, fn) {
    return open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      try { result = fn(s); } catch (e) { reject(e); return; }
      t.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('写入被中断'));
    }));
  }

  function collectUsedPhotoIds(places, points, items, kvRows) {
    const used = new Set();
    const addIcon = ic => { if (typeof ic === 'string' && ic.startsWith('img:')) used.add(ic.slice(4)); };
    const addArr = arr => { if (Array.isArray(arr)) arr.forEach(id => { if (id) used.add(id); }); };
    (places || []).forEach(p => { addIcon(p.icon); addArr(p.photos); });
    (points || []).forEach(p => { addIcon(p.icon); addArr(p.photos); });
    (items || []).forEach(i => { addIcon(i.icon); addArr(i.photos); });
    const catRow = (kvRows || []).find(r => r.k === 'customCategories');
    if (catRow && Array.isArray(catRow.v)) catRow.v.forEach(c => addIcon(c.icon));
    return used;
  }

  const Store = {
    async all(store) {
      return tx(store, 'readonly', s => { const r = s.getAll(); return { __req: r }; });
    },
    async get(store, id) {
      return tx(store, 'readonly', s => { const r = s.get(id); return { __req: r }; });
    },
    async put(store, obj) { return tx(store, 'readwrite', s => { s.put(obj); return obj; }); },
    async del(store, id) { return tx(store, 'readwrite', s => { s.delete(id); return true; }); },
    async clear(store) { return tx(store, 'readwrite', s => { s.clear(); return true; }); },
    async bulkPut(store, list) {
      return tx(store, 'readwrite', s => { (list || []).forEach(o => s.put(o)); return list; });
    },
    async cleanupOrphanPhotos() {
      const [places, points, items, photos, kv] = await Promise.all([
        Store.all('places'), Store.all('points'), Store.all('items'), Store.all('photos'), Store.all('kv')
      ]);
      const used = collectUsedPhotoIds(places, points, items, kv);
      let removed = 0;
      for (const p of photos) {
        if (!used.has(p.id)) {
          await Store.del('photos', p.id);
          removed++;
        }
      }
      return removed;
    },
    async exportBackup() {
      await Store.cleanupOrphanPhotos().catch(() => {});
      const out = { app: 'homeorg', schema: 1, exportedAt: new Date().toISOString(), places: [], points: [], items: [], photos: [], kv: [] };
      for (const name of STORES) out[name] = await Store.all(name);
      return out;
    },
    async importBackup(data, options) {
      const mode = (options && options.mode) || 'replace';
      if (!data || data.app !== 'homeorg' || !Array.isArray(data.items)) throw new Error('不是有效的备份文件');

      if (mode === 'merge') {
        const [curPlaces, curPoints, curItems, curPhotos, curKv] = await Promise.all([
          Store.all('places'), Store.all('points'), Store.all('items'), Store.all('photos'), Store.all('kv')
        ]);

        const mergeById = (curList, inList) => {
          const map = new Map(curList.map(r => [r.id, r]));
          const toPut = [];
          let added = 0, updated = 0;
          (Array.isArray(inList) ? inList : []).forEach(row => {
            if (!row || !row.id) return;
            const prev = map.get(row.id);
            if (!prev) {
              map.set(row.id, row);
              toPut.push(row);
              added++;
            } else if ((row.updatedAt || 0) > (prev.updatedAt || 0)) {
              map.set(row.id, row);
              toPut.push(row);
              updated++;
            }
          });
          return { toPut, added, updated };
        };

        const mPlaces = mergeById(curPlaces, data.places);
        const mPoints = mergeById(curPoints, data.points);
        const mItems = mergeById(curItems, data.items);

        if (mPlaces.toPut.length) await Store.bulkPut('places', mPlaces.toPut);
        if (mPoints.toPut.length) await Store.bulkPut('points', mPoints.toPut);
        if (mItems.toPut.length) await Store.bulkPut('items', mItems.toPut);

        const photoIds = new Set(curPhotos.map(p => p.id));
        const newPhotos = (Array.isArray(data.photos) ? data.photos : []).filter(p => p && p.id && !photoIds.has(p.id));
        if (newPhotos.length) await Store.bulkPut('photos', newPhotos);

        const inKv = Array.isArray(data.kv) ? data.kv : [];
        const inCatsRow = inKv.find(r => r && r.k === 'customCategories');
        if (inCatsRow && Array.isArray(inCatsRow.v) && inCatsRow.v.length) {
          const curCatsRow = curKv.find(r => r && r.k === 'customCategories');
          const curCats = (curCatsRow && Array.isArray(curCatsRow.v)) ? curCatsRow.v.slice() : [];
          const seenId = new Set(curCats.map(c => c.id));
          const seenName = new Set(curCats.map(c => c.name));
          inCatsRow.v.forEach(c => {
            if (c && c.id && c.name && !seenId.has(c.id) && !seenName.has(c.name)) {
              curCats.push(c);
              seenId.add(c.id);
              seenName.add(c.name);
            }
          });
          await Store.put('kv', { k: 'customCategories', v: curCats });
        }

        return {
          mode: 'merge',
          addedPlaces: mPlaces.added,
          addedPoints: mPoints.added,
          addedItems: mItems.added,
          updatedItems: mItems.updated
        };
      }

      for (const name of STORES) {
        await Store.clear(name);
        const rows = Array.isArray(data[name]) ? data[name] : [];
        if (rows.length) await Store.bulkPut(name, rows);
      }
      return {
        mode: 'replace',
        places: Array.isArray(data.places) ? data.places.length : 0,
        items: Array.isArray(data.items) ? data.items.length : 0
      };
    },
    async clearAll() { for (const name of STORES) await Store.clear(name); },
    async estimate() {
      if (!navigator.storage || !navigator.storage.estimate) return null;
      try { return await navigator.storage.estimate(); } catch (e) { return null; }
    },
    async persist() {
      if (navigator.storage && navigator.storage.persist) {
        try { return await navigator.storage.persist(); } catch (e) { return false; }
      }
      return false;
    }
  };
  window.Store = Store;
})();
