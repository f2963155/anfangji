/* 安放记 · 本机版 v1.1
   数据全部存在本机浏览器（IndexedDB），支持覆盖/合并导入导出、离线使用，不上传任何服务器。 */
(function () {
  'use strict';
  const { esc, toast, openSheet, confirm, choice, picker, iconPicker, lightbox } = window.UI;
  const Store = window.Store;
  const LIB = window.ICON_LIB;

  const UNITS = ['件', '个', '只', '双', '套', '盒', '包', '袋', '瓶', '罐', '桶', '支', '卷', '片', '张', '台', '本', '米', '公斤', '克', '升', '毫升'];
  const TRASH_DAYS = 30;
  const HOME_TEMPLATE = [
    { name: '厨房', icon: 'chef-hat', points: [{ name: '冰箱冷藏', icon: 'refrigerator' }, { name: '冰箱冷冻', icon: 'snowflake' }, { name: '橱柜 · 调料干货', icon: 'cooking-pot' }] },
    { name: '客厅', icon: 'sofa', points: [{ name: '电视柜', icon: 'archive' }, { name: '茶几抽屉', icon: 'box' }, { name: '杂物收纳箱', icon: 'package' }] },
    { name: '主卧', icon: 'bed-double', points: [{ name: '衣柜', icon: 'shirt' }, { name: '床头柜', icon: 'layers' }] },
    { name: '卫生间', icon: 'bath', points: [{ name: '镜柜 · 洗漱台', icon: 'sparkles' }, { name: '浴室置物架', icon: 'spray-can' }] },
    { name: '玄关', icon: 'door-open', points: [{ name: '鞋柜', icon: 'footprints' }, { name: '玄关抽屉', icon: 'pin' }] }
  ];

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = window.navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

  /* ---------------- 工具 ---------------- */
  function uid() {
    const rnd = (crypto.getRandomValues ? Array.from(crypto.getRandomValues(new Uint8Array(8))).map(b => b.toString(16).padStart(2, '0')).join('') : Math.random().toString(36).slice(2, 12));
    return Date.now().toString(36) + rnd;
  }
  function todayStr(d) {
    const t = d || new Date();
    const y = t.getFullYear(), m = String(t.getMonth() + 1).padStart(2, '0'), day = String(t.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  function addDays(str, n) {
    const [y, m, d] = str.split('-').map(Number);
    const t = new Date(y, m - 1, d + n);
    return todayStr(t);
  }
  function addMonthsFromToday(months) {
    const d = new Date();
    const targetMonth = d.getMonth() + months;
    const t = new Date(d.getFullYear(), targetMonth, d.getDate());
    if (t.getMonth() !== ((targetMonth % 12) + 12) % 12) t.setDate(0);
    return todayStr(t);
  }
  function daysUntil(str) {
    if (!str) return null;
    const parts = str.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    const now = new Date();
    const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const t1 = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
    return Math.round((t1 - t0) / 86400000);
  }
  function fmtDate(ts) {
    if (!ts) return '';
    const d = new Date(ts); const now = new Date();
    const same = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (same) return `今天 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  /* ---------------- 状态 ---------------- */
  const S = {
    places: [], points: [], items: [], photos: {}, categories: [],
    kv: {}, route: { name: 'home' },
    filters: { q: '', placeQ: '', homeQ: '', categoryId: '', placeId: '', expiry: '', scope: 'normal', sort: 'updated' },
    batchMode: false, selected: new Set(), loading: true,
    dismissInstallBanner: false
  };

  let isComposing = false;

  function pointById(id) { return S.points.find(p => p.id === id); }
  function placeById(id) { return S.places.find(p => p.id === id); }
  function categoryById(id) { return S.categories.find(c => c.id === id); }
  function photoData(id) { const p = S.photos[id]; return p ? p.dataUrl : ''; }
  function pointPath(pt) { const pl = pt && placeById(pt.placeId); return pl ? `${pl.name} / ${pt.name}` : (pt ? pt.name : ''); }
  function warnDays() { return Number(S.kv.expiryWarnDays) || 30; }

  function expiryStatus(item) {
    if (!item.expiryDate) return 'unknown';
    const d = daysUntil(item.expiryDate);
    if (d === null) return 'unknown';
    if (d < 0) return 'expired';
    if (d === 0) return 'today';
    if (d <= 7) return 'soon';
    if (d <= warnDays()) return 'soon30';
    return 'normal';
  }
  function expiryLabel(item) {
    const st = expiryStatus(item);
    if (st === 'expired') {
      const d = Math.abs(daysUntil(item.expiryDate) || 0);
      return d > 0 ? `过期 ${d} 天` : '已过期';
    }
    if (st === 'today') return '今天到期';
    if (st === 'soon' || st === 'soon30') return `剩 ${daysUntil(item.expiryDate)} 天`;
    return '';
  }
  function isDueSoon(item) {
    return ['expired', 'today', 'soon', 'soon30'].includes(expiryStatus(item));
  }

  /* ---------------- 图标 ---------------- */
  function iconHtml(value, size, extraCls) {
    const cls = `icon-badge ${size || ''} ${extraCls || ''}`;
    const v = value || '';
    if (v.startsWith('emoji:')) return `<span class="${cls} emoji">${esc(v.slice(6))}</span>`;
    if (v.startsWith('img:')) {
      const d = photoData(v.slice(4));
      return d ? `<span class="${cls} photo"><img src="${d}" alt=""></span>` : `<span class="${cls}"><svg class="ic"><use href="#i-box"></use></svg></span>`;
    }
    return `<span class="${cls}"><svg class="ic"><use href="#i-${esc(v || 'box')}"></use></svg></span>`;
  }
  function categoryIcon(item) { return item.icon || (categoryById(item.categoryId) || {}).icon || 'box'; }
  function itemLeadingHtml(item, size) {
    const pid = item.photos && item.photos[0];
    const thumb = pid ? photoData(pid) : '';
    if (thumb) return `<span class="icon-badge ${size || ''} photo"><img src="${thumb}" alt=""></span>`;
    return iconHtml(categoryIcon(item), size);
  }

  /* ---------------- 数据读写 ---------------- */
  async function loadAll() {
    const [places, points, items, photos, kv] = await Promise.all([
      Store.all('places'), Store.all('points'), Store.all('items'), Store.all('photos'), Store.all('kv')
    ]);
    S.places = places; S.points = points; S.items = items;
    S.photos = {}; photos.forEach(p => { S.photos[p.id] = p; });
    S.kv = {}; kv.forEach(r => { S.kv[r.k] = r.v; });
    S.categories = buildCategories();
    await purgeExpiredTrash();
    S.loading = false;
  }
  function buildCategories() {
    const preset = LIB.category.map(c => ({ id: 'c-' + c.key, name: c.name, icon: c.key, preset: true }));
    const custom = Array.isArray(S.kv.customCategories) ? S.kv.customCategories : [];
    return preset.concat(custom);
  }
  async function saveKv(k, v) { S.kv[k] = v; await Store.put('kv', { k, v }); }
  async function markDirty(delta) {
    const next = (Number(S.kv.dirtyCount) || 0) + (delta || 1);
    await saveKv('dirtyCount', next);
  }
  async function putPlace(p, silentDirty) {
    p.updatedAt = Date.now();
    await Store.put('places', p);
    S.places = S.places.filter(x => x.id !== p.id).concat(p);
    if (!silentDirty) await markDirty(1);
  }
  async function putPoint(p, silentDirty) {
    p.updatedAt = Date.now();
    await Store.put('points', p);
    S.points = S.points.filter(x => x.id !== p.id).concat(p);
    if (!silentDirty) await markDirty(1);
  }
  async function putItem(it, silentDirty) {
    it.updatedAt = Date.now();
    await Store.put('items', it);
    S.items = S.items.filter(x => x.id !== it.id).concat(it);
    if (!silentDirty) await markDirty(1);
  }
  async function removeRow(store, id) { await Store.del(store, id); await markDirty(1); }
  function pointsOf(placeId) { return S.points.filter(p => p.placeId === placeId).sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.createdAt - b.createdAt); }
  function itemsOfPoint(pointId, includeDeleted) { return S.items.filter(i => i.pointId === pointId && (includeDeleted || !i.deletedAt)); }
  function activeItems() { return S.items.filter(i => !i.deletedAt); }
  function itemsOfPlace(placeId) {
    const pids = new Set(S.points.filter(p => p.placeId === placeId).map(p => p.id));
    return S.items.filter(i => pids.has(i.pointId) && !i.deletedAt);
  }

  function isPhotoUsedAnywhere(pid, ignoreItemId) {
    if (!pid) return false;
    const imgRef = 'img:' + pid;
    if (S.places.some(p => p.icon === imgRef || (p.photos || []).includes(pid))) return true;
    if (S.points.some(p => p.icon === imgRef || (p.photos || []).includes(pid))) return true;
    if (S.items.some(i => i.id !== ignoreItemId && (i.icon === imgRef || (i.photos || []).includes(pid)))) return true;
    if ((S.kv.customCategories || []).some(c => c.icon === imgRef)) return true;
    return false;
  }

  async function purgeItem(id) {
    const it = S.items.find(x => x.id === id);
    await Store.del('items', id);
    S.items = S.items.filter(x => x.id !== id);
    if (it && Array.isArray(it.photos)) {
      for (const pid of it.photos) {
        if (!isPhotoUsedAnywhere(pid, id)) await removePhoto(pid);
      }
    }
    await markDirty(1);
  }
  async function purgeExpiredTrash() {
    const cutoff = Date.now() - TRASH_DAYS * 86400000;
    const expired = S.items.filter(i => i.deletedAt && i.deletedAt < cutoff);
    for (const it of expired) {
      await Store.del('items', it.id);
      S.items = S.items.filter(x => x.id !== it.id);
      if (Array.isArray(it.photos)) {
        for (const pid of it.photos) {
          if (!isPhotoUsedAnywhere(pid, it.id)) await removePhoto(pid);
        }
      }
    }
  }

  /* ---------------- 备份提醒逻辑 ---------------- */
  function shouldRemindBackup() {
    const items = activeItems();
    if (!items.length) return false;
    if (Date.now() < (Number(S.kv.backupSnoozeUntil) || 0)) return false;
    const last = Number(S.kv.lastBackupAt) || 0;
    const dirty = Number(S.kv.dirtyCount) || 0;
    if (!last && items.length >= 3) return true;
    if (dirty >= 10) return true;
    if (dirty > 0 && last && (Date.now() - last) > 7 * 86400000) return true;
    return false;
  }
  function backupStatusText() {
    const last = Number(S.kv.lastBackupAt) || 0;
    const dirty = Number(S.kv.dirtyCount) || 0;
    if (!last) return dirty ? `尚未备份 · 已有 ${dirty} 项新改动` : '尚未备份 · 建议保存到「文件」/ iCloud';
    if (!dirty) return `上次备份：${fmtDate(last)}（已是最新）`;
    return `上次备份：${fmtDate(last)} · 有 ${dirty} 项新改动未备份`;
  }

  /* ---------------- 照片 ---------------- */
  function readFile(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('读取图片失败'));
      r.readAsDataURL(file);
    });
  }
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('图片解码失败'));
      img.src = src;
    });
  }
  async function resizeDataUrl(file, maxSide, quality) {
    const src = await readFile(file);
    const img = await loadImage(src);
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  }
  async function addPhotoFile(file, maxSide, quality) {
    const dataUrl = await resizeDataUrl(file, maxSide || 1080, quality || 0.76);
    const id = 'p_' + uid();
    await Store.put('photos', { id, dataUrl, createdAt: Date.now(), kind: 'photo' });
    S.photos[id] = { id, dataUrl, kind: 'photo' };
    return id;
  }
  async function removePhoto(id) {
    await Store.del('photos', id);
    delete S.photos[id];
  }

  /* ---------------- 业务操作 ---------------- */
  async function createPlace(data, silentDirty) {
    const p = { id: 'pl_' + uid(), name: data.name.trim(), type: data.type || '', icon: data.icon || 'map-pin', notes: data.notes || '', photos: [], sort: S.places.length, favorite: false, createdAt: Date.now(), updatedAt: Date.now() };
    await putPlace(p, silentDirty); return p;
  }
  async function updatePlace(id, data) {
    const p = placeById(id); if (!p) return;
    Object.assign(p, { name: data.name.trim(), type: data.type || '', icon: data.icon || p.icon, notes: data.notes || '' });
    await putPlace(p);
  }
  async function deletePlace(id) {
    const pts = pointsOf(id);
    if (pts.length) { toast('请先删除或移走该位置下的收纳点'); return false; }
    const items = itemsOfPlace(id);
    if (items.length) { toast('该位置下还有物品，请先移走'); return false; }
    await removeRow('places', id); S.places = S.places.filter(p => p.id !== id);
    return true;
  }
  async function createPoint(data, silentDirty) {
    const pt = { id: 'pt_' + uid(), placeId: data.placeId, name: data.name.trim(), type: data.type || '', icon: data.icon || 'package', notes: data.notes || '', photos: [], sort: pointsOf(data.placeId).length, favorite: false, createdAt: Date.now(), updatedAt: Date.now() };
    await putPoint(pt, silentDirty); return pt;
  }
  async function updatePoint(id, data) {
    const pt = pointById(id); if (!pt) return;
    Object.assign(pt, { name: data.name.trim(), type: data.type || '', icon: data.icon || pt.icon, notes: data.notes || '' });
    await putPoint(pt);
  }
  async function deletePoint(id) {
    const items = itemsOfPoint(id);
    if (items.length) { toast(`该收纳点还有 ${items.length} 件物品，请先移走`); return false; }
    await removeRow('points', id); S.points = S.points.filter(p => p.id !== id);
    return true;
  }
  async function saveItem(data) {
    const now = Date.now();
    if (data.id) {
      const it = S.items.find(x => x.id === data.id); if (!it) return null;
      Object.assign(it, data, { updatedAt: now });
      await putItem(it); return it;
    }
    const { id: _ignored, ...rest } = data;
    const it = { id: 'it_' + uid(), createdAt: now, updatedAt: now, version: 1, archived: false, deletedAt: 0, ...rest };
    await putItem(it); return it;
  }
  async function adjustQty(id, delta) {
    const it = S.items.find(x => x.id === id); if (!it) return;
    const prev = Number(it.quantity) || 0;
    const q = Math.max(0, Math.round(prev + delta));
    it.quantity = q;
    await putItem(it);
    if (prev > 0 && q === 0) toast('已用完（数量 0），可在「已用完」里查看待补货');
  }
  async function softDelete(id) {
    const it = S.items.find(x => x.id === id); if (!it) return;
    it.deletedAt = Date.now(); it.prevPointId = it.pointId; it.prevPlaceId = it.placeId;
    await putItem(it);
  }
  async function restoreItem(id) {
    const it = S.items.find(x => x.id === id); if (!it) return;
    const pt = pointById(it.pointId);
    if (!pt) { toast('原收纳点已不存在，无法恢复，请重新创建后再试'); return false; }
    it.deletedAt = 0; await putItem(it); return true;
  }
  async function applyHomeTemplate() {
    let placeCount = 0, pointCount = 0;
    for (const tpl of HOME_TEMPLATE) {
      let pl = S.places.find(p => p.name === tpl.name);
      if (!pl) { pl = await createPlace({ name: tpl.name, icon: tpl.icon }, true); placeCount++; }
      for (const ptTpl of tpl.points) {
        const exists = pointsOf(pl.id).some(pt => pt.name === ptTpl.name);
        if (!exists) { await createPoint({ placeId: pl.id, name: ptTpl.name, icon: ptTpl.icon }, true); pointCount++; }
      }
    }
    if (placeCount || pointCount) await markDirty(1);
    toast(`已创建 ${placeCount} 个房间、${pointCount} 个收纳点`);
    render();
  }

  /* ---------------- 路由 ---------------- */
  function go(hash) { location.hash = hash; }
  function parseRoute() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [path, query] = raw.split('?');
    const seg = path.split('/').filter(Boolean);
    const name = seg[0] || 'home';
    return { name, id: seg[1] || '', query: query || '' };
  }
  function back() {
    if (history.length > 1) history.back(); else go('#/home');
  }

  /* ---------------- 通用片段 ---------------- */
  function topbar(title, opts) {
    opts = opts || {};
    return `<div class="topbar">${opts.back ? '<button class="back" data-act="back" aria-label="返回"><svg class="ic-s"><use href="#i-chevron-left"></use></svg></button>' : ''}<div class="topbar-title">${esc(title)}</div><div class="topbar-actions">${opts.actions || ''}</div></div>`;
  }
  function tabbar(active) {
    const tabs = [
      { id: 'home', label: '首页', icon: 'house' },
      { id: 'places', label: '位置', icon: 'map-pin' },
      { id: 'items', label: '物品', icon: 'package-search' },
      { id: 'mine', label: '我的', icon: 'user-round' }
    ];
    return `<nav class="tabbar">${tabs.map(t => `<a href="#/${t.id}" class="${active === t.id ? 'on' : ''}"><svg class="ic"><use href="#i-${t.icon}"></use></svg><span>${t.label}</span></a>`).join('')}</nav>`;
  }
  function statusBadges(item) {
    const out = [];
    if (item.archived) out.push('<span class="badge archived">已归档</span>');
    else if (Number(item.quantity) === 0) out.push('<span class="badge empty-stock">已用完</span>');
    const st = expiryStatus(item);
    const lbl = expiryLabel(item);
    if (!item.archived && lbl) out.push(`<span class="badge ${st}">${esc(lbl)}</span>`);
    return out.join('');
  }
  function itemRow(item, opts) {
    opts = opts || {};
    const pt = pointById(item.pointId);
    const sel = S.batchMode && S.selected.has(item.id);
    const path = pt ? pointPath(pt) : '未指定位置';
    return `<div class="item-card" data-act="${opts.noOpen ? '' : 'open-item'}" data-id="${item.id}">
      ${S.batchMode ? `<span class="select-dot ${sel ? 'on' : ''}"><svg class="ic-s"><use href="#i-check"></use></svg></span>` : itemLeadingHtml(item)}
      <div class="item-main">
        <div class="item-name">${esc(item.name)}</div>
        <div class="item-path">${esc(path)}</div>
        <div class="item-meta"><span class="qty">${esc(String(item.quantity))} ${esc(item.unit || '')}</span>${statusBadges(item)}</div>
      </div>
      ${S.batchMode ? '' : `<span class="list-chev"><svg class="ic-s"><use href="#i-chevron-right"></use></svg></span>`}
    </div>`;
  }

  function itemMatchesQuery(item, q) {
    if (!q) return true;
    const pt = pointById(item.pointId);
    const pl = pt ? placeById(pt.placeId) : placeById(item.placeId);
    const cat = categoryById(item.categoryId);
    return [item.name, item.brand, item.spec, item.tags, item.notes, pt && pt.name, pl && pl.name, cat && cat.name]
      .some(v => String(v || '').toLowerCase().includes(q));
  }

  /* ---------------- 视图：首页 ---------------- */
  function homeBodyHtml() {
    const q = (S.filters.homeQ || '').trim().toLowerCase();
    const allActive = activeItems();
    if (q) {
      const hits = allActive.filter(i => itemMatchesQuery(i, q)).sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || b.updatedAt - a.updatedAt);
      return `<div class="section">
        <div class="section-head"><div class="section-title">搜索结果 · ${hits.length}</div><button class="section-more" data-act="clear-home-q">返回首页</button></div>
        ${hits.length ? hits.map(i => itemRow(i)).join('') : `<div class="card empty small"><div>没有找到「${esc(S.filters.homeQ)}」</div><div class="hint" style="margin-top:4px">试试搜物品名、房间、收纳点、品牌或备注</div><button class="btn primary small" data-act="new-item" data-name="${esc(S.filters.homeQ.trim())}">记一件「${esc(S.filters.homeQ.trim().slice(0, 12))}」</button></div>`}
      </div>`;
    }

    const items = allActive.filter(i => !i.archived);
    const due = items.filter(isDueSoon).sort((a, b) => (a.expiryDate || '').localeCompare(b.expiryDate || ''));
    const outOfStock = items.filter(i => Number(i.quantity) === 0);
    const recent = items.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);
    const showInstall = isIOS && !isStandalone && !S.dismissInstallBanner;
    const showBackup = shouldRemindBackup();

    return `
      ${showInstall ? `<div class="banner warn">
        <div class="banner-head"><span>建议先添加到主屏幕再用</span><button type="button" class="banner-close" data-act="dismiss-install" aria-label="暂时关闭"><svg class="ic-s"><use href="#i-x"></use></svg></button></div>
        <div>点 Safari 底部「分享」→「添加到主屏幕」，再从桌面图标打开。普通网页超过 7 天不打开可能被系统清空，且浏览器和桌面图标的数据不互通。</div>
      </div>` : ''}
      ${showBackup ? `<div class="banner info">
        <div class="banner-head"><span>记得备份一份到「文件 / iCloud」</span></div>
        <div>${esc(backupStatusText())}。10 秒导出保存，换手机也不丢数据。</div>
        <div class="banner-actions"><button class="btn primary small" data-act="export">立即备份</button><button class="btn ghost small" data-act="snooze-backup">3 天后再提醒</button></div>
      </div>` : ''}
      <div class="quick-row">
        <button class="quick" data-act="new-item">${iconHtml('plus', '', '')}<span>记录物品</span></button>
        <button class="quick" data-act="new-place">${iconHtml('house-plus', '', '')}<span>新建位置</span></button>
      </div>
      ${due.length ? `<div class="section"><div class="section-head"><div class="section-title">到期提醒 · ${due.length}</div><button class="section-more" data-act="go" data-href="#/items?expiry=due">查看全部</button></div>${due.slice(0, 5).map(i => itemRow(i)).join('')}</div>` : ''}
      ${outOfStock.length ? `<div class="section"><div class="section-head"><div class="section-title">已用完 · 待补货（${outOfStock.length}）</div><button class="section-more" data-act="go" data-href="#/items?expiry=empty">查看全部</button></div>${outOfStock.slice(0, 3).map(i => itemRow(i)).join('')}</div>` : ''}
      <div class="section"><div class="section-head"><div class="section-title">最近添加</div>${recent.length ? '<button class="section-more" data-act="go" data-href="#/items">全部物品</button>' : ''}</div>
        ${recent.length ? recent.map(i => itemRow(i)).join('') : `<div class="card empty"><div class="empty-ic"><svg class="ic"><use href="#i-package"></use></svg></div><div>还没有记录物品</div><div class="hint" style="margin-top:6px">${S.places.length ? '已经建好位置了，现在就可以记录第一件物品。' : '一键创建常见房间和收纳点，马上就能开始记录物品。'}</div><div class="empty-actions">${S.places.length ? '<button class="btn primary small" data-act="new-item">记录物品</button>' : '<button class="btn primary small" data-act="apply-template">一键创建常用房间</button><button class="btn ghost small" data-act="new-place">手动新建位置</button>'}</div></div>`}
      </div>
      ${!showBackup ? `<div class="notice green" style="margin-top:18px">数据仅保存在本机浏览器。${esc(backupStatusText())}。</div>` : ''}`;
  }

  function viewHome() {
    const items = activeItems().filter(i => !i.archived);
    const hour = new Date().getHours();
    const greet = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
    return `${topbar('安放记')}
    <div class="page">
      <div class="hero">
        <div class="eyebrow">${esc(greet)} · LITTLE THINGS, ALL FOUND</div>
        <h1>家里每样东西都有它的位置</h1>
        <p>位置 → 收纳点 → 物品，找东西不再翻箱倒柜。</p>
        <div class="stat-row">
          <div class="stat"><b>${S.places.length}</b><span>位置</span></div>
          <div class="stat"><b>${S.points.length}</b><span>收纳点</span></div>
          <div class="stat"><b>${items.length}</b><span>在库物品</span></div>
        </div>
      </div>
      <div class="search-box home-search"><span class="search-ic"><svg class="ic-s"><use href="#i-search"></use></svg></span><input id="home-q" type="search" placeholder="找东西：搜名称、房间、收纳点、备注…" value="${esc(S.filters.homeQ || '')}" autocomplete="off" enterkeyhint="search"><button class="search-clear" data-act="clear-home-q" style="${S.filters.homeQ ? 'display:block' : ''}"><svg class="ic-s"><use href="#i-x"></use></svg></button></div>
      <div id="home-body">${homeBodyHtml()}</div>
    </div>${tabbar('home')}`;
  }

  /* ---------------- 视图：位置 ---------------- */
  function placesListHtml() {
    const q = (S.filters.placeQ || '').trim().toLowerCase();
    const list = S.places.filter(p => !q || p.name.toLowerCase().includes(q) || (p.notes || '').toLowerCase().includes(q) || pointsOf(p.id).some(pt => pt.name.toLowerCase().includes(q)))
      .sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.createdAt - b.createdAt);
    if (!list.length) {
      return `<div class="empty"><div class="empty-ic"><svg class="ic"><use href="#i-house-plus"></use></svg></div><div>${q ? '没有匹配的位置' : '还没有位置'}</div><div class="hint" style="margin-top:6px">${q ? '换个关键词试试' : '可以一键创建厨房、客厅、主卧等常用房间，后续随时增删改。'}</div>${q ? '' : '<div class="empty-actions"><button class="btn primary small" data-act="apply-template">一键创建常用房间</button><button class="btn ghost small" data-act="new-place">手动新建</button></div>'}</div>`;
    }
    return `<div class="section" style="margin-top:12px">${list.map(p => {
      const pts = pointsOf(p.id);
      const cnt = itemsOfPlace(p.id).length;
      return `<button class="list-row card place-card" style="width:100%;margin-top:10px" data-act="open-place" data-id="${p.id}">
        ${iconHtml(p.icon, 'lg')}
        <div class="list-main"><div class="list-title">${esc(p.name)}</div><div class="list-sub">${pts.length} 个收纳点 · ${cnt} 件物品</div></div>
        <span class="list-chev"><svg class="ic-s"><use href="#i-chevron-right"></use></svg></span></button>`;
    }).join('')}</div>`;
  }

  function viewPlaces() {
    return `${topbar('收纳地图', { actions: `<button class="btn small primary" data-act="new-place"><svg class="ic-s"><use href="#i-plus"></use></svg> 新建</button>` })}
    <div class="page">
      <div class="page-head"><div><div class="eyebrow">MY PLACES</div><div class="page-sub">${S.places.length} 个位置 · ${S.points.length} 个收纳点</div></div></div>
      <div class="search-box"><span class="search-ic"><svg class="ic-s"><use href="#i-search"></use></svg></span><input id="place-q" type="search" placeholder="搜索位置或收纳点" value="${esc(S.filters.placeQ || '')}" autocomplete="off"><button class="search-clear" data-act="clear-place-q" style="${S.filters.placeQ ? 'display:block' : ''}"><svg class="ic-s"><use href="#i-x"></use></svg></button></div>
      <div id="places-list-wrap">${placesListHtml()}</div>
    </div>${tabbar('places')}`;
  }

  /* ---------------- 视图：位置详情 ---------------- */
  function viewPlaceDetail(id) {
    const p = placeById(id);
    if (!p) return `${topbar('位置', { back: true })}<div class="page"><div class="empty">位置不存在或已删除</div></div>`;
    const pts = pointsOf(id);
    return `${topbar(p.name, { back: true, actions: `<button class="icon-btn" data-act="edit-place" data-id="${p.id}" aria-label="编辑位置"><svg class="ic"><use href="#i-pencil"></use></svg></button>` })}
    <div class="page no-tab">
      <div class="detail-head">${iconHtml(p.icon, 'lg')}<div><div class="detail-title">${esc(p.name)}</div><div class="detail-path">${pts.length} 个收纳点 · ${itemsOfPlace(p.id).length} 件物品</div></div></div>
      ${p.notes ? `<div class="card" style="margin-top:14px"><div class="muted tiny">备注</div><div style="margin-top:4px">${esc(p.notes)}</div></div>` : ''}
      <div class="section"><div class="section-head"><div class="section-title">收纳点</div><span class="muted tiny">点击进入查看物品</span></div>
        ${pts.length ? pts.map(pt => {
          const its = itemsOfPoint(pt.id);
          const due = its.filter(i => !i.archived && isDueSoon(i)).length;
          return `<button class="list-row card" style="width:100%;margin-top:8px" data-act="open-point" data-id="${pt.id}">
            ${iconHtml(pt.icon)}
            <div class="list-main"><div class="list-title">${esc(pt.name)}</div><div class="list-sub">${its.length} 件物品${due ? ` · ${due} 件到期提醒` : ''}</div></div>
            <span class="list-chev"><svg class="ic-s"><use href="#i-chevron-right"></use></svg></span></button>`;
        }).join('') : `<div class="empty"><div class="empty-ic"><svg class="ic"><use href="#i-package"></use></svg></div><div>这个位置还没有收纳点</div><div class="hint" style="margin-top:6px">收纳点是可以放东西的具体位置，比如冰箱、抽屉、收纳箱。</div><button class="btn primary small" data-act="new-point" data-place="${p.id}">添加收纳点</button></div>`}
      </div>
    </div>
    <div class="bottom-bar"><button class="btn primary" data-act="new-point" data-place="${p.id}"><svg class="ic-s"><use href="#i-plus"></use></svg> 添加收纳点</button><button class="btn ghost slim" data-act="del-place" data-id="${p.id}">删除</button></div>`;
  }

  /* ---------------- 视图：收纳点详情 ---------------- */
  function viewPointDetail(id) {
    const pt = pointById(id);
    if (!pt) return `${topbar('收纳点', { back: true })}<div class="page"><div class="empty">收纳点不存在或已删除</div></div>`;
    const its = itemsOfPoint(id).sort((a, b) => b.updatedAt - a.updatedAt);
    return `${topbar(pt.name, { back: true, actions: `<button class="icon-btn" data-act="edit-point" data-id="${pt.id}" aria-label="编辑收纳点"><svg class="ic"><use href="#i-pencil"></use></svg></button>` })}
    <div class="page no-tab">
      <div class="detail-head">${iconHtml(pt.icon, 'lg')}<div><div class="detail-title">${esc(pt.name)}</div><div class="detail-path">${esc(pointPath(pt))}</div></div></div>
      ${pt.notes ? `<div class="card" style="margin-top:14px"><div class="muted tiny">备注</div><div style="margin-top:4px">${esc(pt.notes)}</div></div>` : ''}
      <div class="section"><div class="section-head"><div class="section-title">物品 · ${its.length}</div></div>
        ${its.length ? its.map(i => itemRow(i)).join('') : `<div class="empty"><div class="empty-ic"><svg class="ic"><use href="#i-package-plus"></use></svg></div><div>这里还没有物品</div><button class="btn primary small" data-act="new-item" data-point="${pt.id}">记录物品</button></div>`}
      </div>
    </div>
    <div class="bottom-bar"><button class="btn primary" data-act="new-item" data-point="${pt.id}"><svg class="ic-s"><use href="#i-plus"></use></svg> 记录物品</button><button class="btn ghost slim" data-act="del-point" data-id="${pt.id}">删除</button></div>`;
  }

  /* ---------------- 视图：物品列表 ---------------- */
  function filteredItems() {
    const f = S.filters;
    let list = S.items.filter(i => {
      if (f.scope === 'trash') return !!i.deletedAt;
      if (i.deletedAt) return false;
      if (f.scope === 'archive') return !!i.archived;
      return !i.archived;
    });
    if (f.scope !== 'trash') {
      const q = f.q.trim().toLowerCase();
      if (q) list = list.filter(i => itemMatchesQuery(i, q));
      if (f.categoryId) list = list.filter(i => i.categoryId === f.categoryId);
      if (f.placeId) list = list.filter(i => i.placeId === f.placeId);
      if (f.expiry === 'due') list = list.filter(isDueSoon);
      else if (f.expiry === 'expired') list = list.filter(i => expiryStatus(i) === 'expired');
      else if (f.expiry === 'empty') list = list.filter(i => Number(i.quantity) === 0);
    }
    if (f.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    else if (f.sort === 'expiry') list.sort((a, b) => (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999'));
    else list.sort((a, b) => b.updatedAt - a.updatedAt);
    return list;
  }

  function itemsListHtml() {
    const f = S.filters;
    const list = filteredItems();
    const hasFilter = !!(f.q || f.categoryId || f.expiry || f.placeId || f.scope === 'archive');
    if (!list.length) {
      return `<div class="empty"><div class="empty-ic"><svg class="ic"><use href="#i-package-search"></use></svg></div><div>${hasFilter ? '没有符合条件的物品' : '还没有记录物品'}</div>${hasFilter ? '<button class="btn ghost small" data-act="reset-filters">清除筛选</button>' : '<button class="btn primary small" data-act="new-item">记录物品</button>'}</div>`;
    }
    return list.map(i => itemRow(i)).join('');
  }

  function viewItems() {
    const f = S.filters;
    const list = filteredItems();
    const sortLabels = { updated: '最近更新', name: '按名称', expiry: '按到期' };
    const placeName = f.placeId ? (placeById(f.placeId) || {}).name || '位置' : '位置';
    const catName = f.categoryId ? (categoryById(f.categoryId) || {}).name || '分类' : '分类';
    const hasExtraFilter = !!(f.categoryId || f.placeId || f.expiry || f.scope === 'archive');

    return `${topbar('物品', { actions: `${S.batchMode ? '' : '<button class="btn small primary" data-act="new-item"><svg class="ic-s"><use href="#i-plus"></use></svg> 记一件</button>'}<button class="btn small ghost" data-act="toggle-batch">${S.batchMode ? '完成' : '批量'}</button>` })}
    <div class="page ${S.batchMode ? 'no-tab' : ''}">
      <div class="search-box"><span class="search-ic"><svg class="ic-s"><use href="#i-search"></use></svg></span><input id="item-q" type="search" placeholder="搜索名称、位置、品牌、标签或备注" value="${esc(f.q)}" autocomplete="off" enterkeyhint="search"><button class="search-clear" data-act="clear-item-q" style="${f.q ? 'display:block' : ''}"><svg class="ic-s"><use href="#i-x"></use></svg></button></div>
      <div class="chip-row">
        <button class="chip ${!f.expiry && f.scope === 'normal' ? 'on' : ''}" data-act="set-quick-filter" data-v="all">在库</button>
        <button class="chip ${f.expiry === 'due' ? 'on' : ''}" data-act="set-quick-filter" data-v="due">快到期</button>
        <button class="chip ${f.expiry === 'expired' ? 'on' : ''}" data-act="set-quick-filter" data-v="expired">已过期</button>
        <button class="chip ${f.expiry === 'empty' ? 'on' : ''}" data-act="set-quick-filter" data-v="empty">已用完</button>
        <button class="chip ${f.scope === 'archive' ? 'on' : ''}" data-act="set-quick-filter" data-v="archive">已归档</button>
      </div>
      <div class="chip-row" style="padding-top:4px">
        <button class="chip ${f.placeId ? 'on' : 'subtle'}" data-act="pick-place-filter">${esc(placeName)} <svg class="ic-s"><use href="#i-chevron-down"></use></svg></button>
        <button class="chip ${f.categoryId ? 'on' : 'subtle'}" data-act="pick-cat-filter">${esc(catName)} <svg class="ic-s"><use href="#i-chevron-down"></use></svg></button>
        <button class="chip subtle" data-act="pick-sort">${esc(sortLabels[f.sort] || '排序')} <svg class="ic-s"><use href="#i-chevron-down"></use></svg></button>
        ${hasExtraFilter ? '<button class="chip subtle" data-act="reset-filters">重置</button>' : ''}
      </div>
      <div class="section-head" style="margin:10px 2px 8px"><span class="muted tiny" id="items-count">共 ${list.length} 件${f.scope === 'archive' ? '（已归档）' : ''}</span></div>
      <div id="items-list-wrap">${itemsListHtml()}</div>
    </div>
    ${S.batchMode ? `<div class="bottom-bar"><span class="muted tiny" style="flex:0 0 auto;align-self:center">已选 ${S.selected.size}/20</span><button class="btn small ghost" data-act="batch-move" ${S.selected.size ? '' : 'disabled'}>移动</button><button class="btn small ghost" data-act="batch-archive" ${S.selected.size ? '' : 'disabled'}>归档</button><button class="btn small danger" data-act="batch-delete" ${S.selected.size ? '' : 'disabled'}>删除</button></div>` : tabbar('items')}`;
  }

  /* ---------------- 视图：物品详情 ---------------- */
  function viewItemDetail(id) {
    const it = S.items.find(x => x.id === id);
    if (!it) return `${topbar('物品', { back: true })}<div class="page"><div class="empty">物品不存在或已删除</div></div>`;
    const pt = pointById(it.pointId);
    const cat = categoryById(it.categoryId);
    const photos = (it.photos || []).map(pid => photoData(pid)).filter(Boolean);
    const expLbl = expiryLabel(it);
    const rows = [
      ['分类', cat ? cat.name : '未分类'],
      ['到期日', it.expiryDate ? `${it.expiryDate}${expLbl ? ' · ' + expLbl : ''}` : '未设置'],
      ['价格', it.price !== '' && it.price != null ? '¥' + Number(it.price).toFixed(2) : '未填写'],
      ['品牌', it.brand || '—'], ['规格', it.spec || '—'], ['标签', it.tags || '—'], ['备注', it.notes || '—']
    ].filter(r => r[1] && r[1] !== '—');
    return `${topbar(it.name, { back: true, actions: `<button class="icon-btn" data-act="edit-item" data-id="${it.id}" aria-label="编辑物品"><svg class="ic"><use href="#i-pencil"></use></svg></button>` })}
    <div class="page no-tab">
      <div class="detail-head">${itemLeadingHtml(it, 'lg')}<div style="min-width:0;flex:1"><div class="detail-title">${esc(it.name)}</div>${pt ? `<button type="button" class="detail-path" data-act="open-point" data-id="${pt.id}" style="color:var(--primary);text-align:left">${esc(pointPath(pt))} →</button>` : '<div class="detail-path">未指定位置</div>'}<div class="item-meta" style="margin-top:6px">${statusBadges(it)}</div></div></div>
      ${photos.length ? `<div class="photo-strip">${photos.map((d, idx) => `<img src="${d}" alt="物品照片" data-act="preview-item-photo" data-id="${it.id}" data-idx="${idx}">`).join('')}</div><div class="hint" style="margin-top:4px">点击照片可放大查看</div>` : ''}
      <div class="card" style="margin-top:14px">
        <div class="kv"><span class="k">数量</span><span class="v"><span class="stepper"><button data-act="qty-minus" data-id="${it.id}" aria-label="取用一件"><svg class="ic-s"><use href="#i-minus"></use></svg></button><input id="qty-input" data-id="${it.id}" type="number" inputmode="decimal" value="${esc(String(it.quantity))}" min="0" step="1"><button data-act="qty-plus" data-id="${it.id}" aria-label="补充一件"><svg class="ic-s"><use href="#i-plus"></use></svg></button></span> <span class="muted">${esc(it.unit || '')}</span></span></div>
        ${rows.map(r => `<div class="kv"><span class="k">${esc(r[0])}</span><span class="v">${esc(r[1])}</span></div>`).join('')}
      </div>
      <div class="hint" style="margin:12px 2px">记录于 ${fmtDate(it.createdAt)} · 最近更新 ${fmtDate(it.updatedAt)}</div>
    </div>
    <div class="bottom-bar"><button class="btn ghost slim" data-act="move-item" data-id="${it.id}">移动</button><button class="btn ghost slim" data-act="archive-item" data-id="${it.id}">${it.archived ? '取消归档' : '归档'}</button><button class="btn danger slim" data-act="del-item" data-id="${it.id}">删除</button></div>`;
  }

  /* ---------------- 视图：物品编辑 ---------------- */
  function viewItemEdit(id) {
    const it = id ? S.items.find(x => x.id === id) : null;
    const draft = it || { name: '', pointId: '', placeId: '', categoryId: '', quantity: 1, unit: '件', expiryDate: '', price: '', brand: '', spec: '', tags: '', notes: '', photos: [] };
    const editing = !!it;
    const curPointId = form.pointId || draft.pointId || '';
    const placeId = form.placeId || draft.placeId || (pointById(curPointId) || {}).placeId || '';
    const curCategoryId = form.categoryId || draft.categoryId || '';
    const curPhotos = form.photos || draft.photos || [];
    const pts = placeId ? pointsOf(placeId) : [];
    const photoCells = curPhotos.map((pid, idx) => `<div class="photo-cell"><img src="${photoData(pid)}" alt="" data-act="preview-form-photo" data-idx="${idx}"><button type="button" class="rm" data-act="rm-photo" data-pid="${pid}"><svg class="ic-s"><use href="#i-x"></use></svg></button></div>`).join('');
    return `${topbar(editing ? '编辑物品' : '记录物品', { back: true })}
    <div class="page no-tab">
      <div class="card">
        <div class="field"><label>物品名称 <span class="req">*</span></label><input class="input" id="f-name" value="${esc(editing ? draft.name : (form.prefillName || draft.name))}" placeholder="例如：全脂牛奶、布洛芬" maxlength="40"></div>
        <div class="field"><label>放在哪里 <span class="req">*</span></label>
          <div class="form-grid">
            <button type="button" class="picker-btn" data-act="pick-place"><span id="pick-place-label" class="${placeId ? '' : 'ph'}">${placeId ? esc((placeById(placeId) || {}).name || '') : '选择位置'}</span><span class="chev"><svg class="ic-s"><use href="#i-chevron-down"></use></svg></span></button>
            <button type="button" class="picker-btn" data-act="pick-point"><span id="pick-point-label" class="${curPointId ? '' : 'ph'}">${curPointId ? esc((pointById(curPointId) || {}).name || '') : '选择收纳点'}</span><span class="chev"><svg class="ic-s"><use href="#i-chevron-down"></use></svg></span></button>
          </div>
          <div class="hint" id="f-place-hint" style="margin-top:6px">${placeId && !pts.length ? '点右侧「选择收纳点」可直接新建一个收纳点' : '没有合适的房间或收纳点？点选择框里可直接新建'}</div>
        </div>
        <div class="field"><label>分类</label>
          <button type="button" class="picker-btn" data-act="pick-category"><span id="pick-category-label" class="${curCategoryId ? '' : 'ph'}">${curCategoryId ? esc((categoryById(curCategoryId) || {}).name || '') : '选择分类'}</span><span class="chev"><svg class="ic-s"><use href="#i-chevron-down"></use></svg></span></button>
        </div>
        <div class="field"><label>数量与单位</label>
          <div class="form-grid">
            <div class="stepper" style="justify-content:space-between"><button type="button" data-act="f-qty-minus"><svg class="ic-s"><use href="#i-minus"></use></svg></button><input id="f-qty" type="number" inputmode="decimal" value="${esc(String(draft.quantity))}" min="0" step="1"><button type="button" data-act="f-qty-plus"><svg class="ic-s"><use href="#i-plus"></use></svg></button></div>
            <select class="input" id="f-unit">${UNITS.map(u => `<option value="${u}" ${draft.unit === u ? 'selected' : ''}>${u}</option>`).join('')}<option value="__custom" ${UNITS.indexOf(draft.unit) < 0 ? 'selected' : ''}>自定义…</option></select>
          </div>
          <input class="input" id="f-unit-custom" style="margin-top:8px;${UNITS.indexOf(draft.unit) < 0 ? '' : 'display:none'}" placeholder="输入自定义单位，如 提" value="${esc(UNITS.indexOf(draft.unit) < 0 ? draft.unit : '')}" maxlength="6">
        </div>
      </div>
      <div class="card" style="margin-top:12px">
        <div class="field"><label>保质期 / 到期日</label>
          <input class="input" id="f-expiry" type="date" value="${esc(draft.expiryDate)}">
          <div class="date-shortcuts">
            <button type="button" data-act="quick-expiry" data-m="1">+1个月</button>
            <button type="button" data-act="quick-expiry" data-m="3">+3个月</button>
            <button type="button" data-act="quick-expiry" data-m="6">+6个月</button>
            <button type="button" data-act="quick-expiry" data-m="12">+1年</button>
            <button type="button" data-act="quick-expiry" data-m="0">清空</button>
          </div>
        </div>
        <div class="field"><label>照片（拍照或选图，列表会优先展示首张）</label>
          <div class="photo-grid" id="f-photos">${photoCells}<label class="photo-add"><span class="plus"><svg class="ic-s"><use href="#i-plus"></use></svg></span><span>拍照 / 选图</span><input type="file" accept="image/*" multiple hidden id="f-photo-input"></label></div>
        </div>
        <div class="field"><label>价格（元）</label><input class="input" id="f-price" type="number" inputmode="decimal" placeholder="选填" value="${esc(draft.price === '' || draft.price == null ? '' : String(draft.price))}"></div>
        <div class="field"><label>品牌</label><input class="input" id="f-brand" placeholder="选填" value="${esc(draft.brand)}" maxlength="30"></div>
        <div class="field"><label>规格</label><input class="input" id="f-spec" placeholder="例如：250ml×12" value="${esc(draft.spec)}" maxlength="40"></div>
        <div class="field"><label>标签</label><input class="input" id="f-tags" placeholder="用空格分隔，例如 早餐 常备" value="${esc(draft.tags)}" maxlength="60"></div>
        <div class="field"><label>备注</label><textarea class="textarea" id="f-notes" placeholder="选填">${esc(draft.notes)}</textarea></div>
      </div>
      ${editing ? `<button class="btn danger block" style="margin-top:16px" data-act="del-item" data-id="${it.id}">删除这件物品</button>` : ''}
    </div>
    <div class="bottom-bar">
      <button class="btn ghost slim" data-act="back">取消</button>
      ${editing ? '' : '<button class="btn ghost" data-act="save-item-next">保存并继续</button>'}
      <button class="btn primary" data-act="save-item" data-id="${id || ''}">${editing ? '保存修改' : '保存物品'}</button>
    </div>`;
  }

  /* ---------------- 视图：我的 ---------------- */
  function viewMine() {
    const trashCount = S.items.filter(i => i.deletedAt).length;
    return `${topbar('我的')}
    <div class="page">
      <div class="card" style="display:flex;align-items:center;gap:12px;margin-top:8px">
        <span class="icon-badge lg"><svg class="ic"><use href="#i-house"></use></svg></span>
        <div style="min-width:0;flex:1"><div class="list-title" style="font-size:18px">我的收纳</div><div class="list-sub">${isStandalone ? '已添加到主屏幕 · 独立本地存储' : '本机浏览器存储 · 不上传服务器'}</div></div>
      </div>
      <div class="stat-row" style="margin-top:12px">
        <div class="card stat" style="background:#fff"><b>${S.places.length}</b><span class="muted">位置</span></div>
        <div class="card stat" style="background:#fff"><b>${S.points.length}</b><span class="muted">收纳点</span></div>
        <div class="card stat" style="background:#fff"><b>${activeItems().length}</b><span class="muted">物品</span></div>
      </div>
      <div class="section"><div class="section-title" style="margin:0 2px 8px">数据与备份</div>
        <div class="list">
          <button class="list-row" data-act="export"><span class="icon-badge sm"><svg class="ic"><use href="#i-download"></use></svg></span><span class="list-main"><span class="list-title">导出备份文件</span><span class="list-sub">${esc(backupStatusText())}</span></span><span class="list-chev"><svg class="ic-s"><use href="#i-chevron-right"></use></svg></span></button>
          <button class="list-row" data-act="import"><span class="icon-badge sm"><svg class="ic"><use href="#i-upload"></use></svg></span><span class="list-main"><span class="list-title">从备份导入（支持合并）</span><span class="list-sub">可合并两台手机数据，或完整覆盖恢复</span></span><span class="list-chev"><svg class="ic-s"><use href="#i-chevron-right"></use></svg></span></button>
          <div class="list-row" style="pointer-events:none"><span class="icon-badge sm"><svg class="ic"><use href="#i-database"></use></svg></span><span class="list-main"><span class="list-title">本机占用</span><span class="list-sub" id="storage-usage">计算中…</span></span></div>
        </div>
        <div class="hint" style="margin:10px 4px">在 iPhone 上导出时选「存储到“文件” → iCloud 云盘」，换手机也不丢；也能通过微信发给家人合并导入。</div>
      </div>
      <div class="section"><div class="section-title" style="margin:0 2px 8px">管理与设置</div>
        <div class="list">
          <button class="list-row" data-act="pick-warn-days"><span class="icon-badge sm"><svg class="ic"><use href="#i-sparkles"></use></svg></span><span class="list-main"><span class="list-title">到期提前提醒</span><span class="list-sub">提前 ${warnDays()} 天在首页提醒</span></span><span class="list-chev"><svg class="ic-s"><use href="#i-chevron-right"></use></svg></span></button>
          <button class="list-row" data-act="go" data-href="#/trash"><span class="icon-badge sm"><svg class="ic"><use href="#i-trash-2"></use></svg></span><span class="list-main"><span class="list-title">回收站</span><span class="list-sub">${trashCount ? trashCount + ' 件物品，' : ''}删除后保留 ${TRASH_DAYS} 天</span></span><span class="list-chev"><svg class="ic-s"><use href="#i-chevron-right"></use></svg></span></button>
          <button class="list-row" data-act="go" data-href="#/categories"><span class="icon-badge sm"><svg class="ic"><use href="#i-shapes"></use></svg></span><span class="list-main"><span class="list-title">分类管理</span><span class="list-sub">查看内置分类，添加自定义分类</span></span><span class="list-chev"><svg class="ic-s"><use href="#i-chevron-right"></use></svg></span></button>
        </div>
      </div>
      <div class="section"><div class="section-title" style="margin:0 2px 8px">防丢小贴士</div>
        <div class="notice ${isStandalone ? 'green' : ''}">${isStandalone ? '当前已从主屏幕独立打开，离线也能正常使用。不要随意删除桌面图标，建议定期点上方「导出备份文件」存到 iCloud 云盘。' : '在 Safari 里点底部「分享 → 添加到主屏幕」，之后只从桌面图标打开！不仅全屏顺手、离线可用，还能避免 Safari 7 天自动清理网站数据。'}</div>
      </div>
      <div class="section"><button class="btn danger block" data-act="clear-all">清空所有数据</button></div>
      <div class="hint" style="text-align:center;margin-top:14px">安放记 · 本机版 v1.1</div>
    </div>${tabbar('mine')}`;
  }

  /* ---------------- 视图：回收站 ---------------- */
  function viewTrash() {
    const list = S.items.filter(i => i.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
    return `${topbar('回收站', { back: true })}
    <div class="page no-tab">
      <div class="hint" style="margin:8px 2px 4px">删除的物品保留 ${TRASH_DAYS} 天，之后自动清除。</div>
      ${list.length ? list.map(i => {
        const pt = pointById(i.pointId);
        return `<div class="item-card" style="margin-top:8px">${itemLeadingHtml(i)}<div class="item-main"><div class="item-name">${esc(i.name)}</div><div class="item-path">${esc(pt ? pointPath(pt) : '原位置已删除')}</div><div class="item-meta"><span class="qty">${esc(String(i.quantity))} ${esc(i.unit || '')}</span><span class="badge">删除于 ${fmtDate(i.deletedAt)}</span></div></div><div class="list-actions"><button class="btn small ghost" data-act="restore-item" data-id="${i.id}">恢复</button><button class="btn small danger" data-act="purge-item" data-id="${i.id}">彻底删除</button></div></div>`;
      }).join('') : `<div class="empty"><div class="empty-ic"><svg class="ic"><use href="#i-trash-2"></use></svg></div><div>回收站是空的</div></div>`}
    </div>`;
  }

  /* ---------------- 视图：分类管理 ---------------- */
  function viewCategories() {
    return `${topbar('分类管理', { back: true, actions: `<button class="btn small ghost" data-act="new-category"><svg class="ic-s"><use href="#i-plus"></use></svg> 新建</button>` })}
    <div class="page no-tab">
      <div class="hint" style="margin:8px 2px 4px">内置分类不可删除；自定义分类删除后，其中的物品会变成未分类。</div>
      <div class="list" style="margin-top:10px">
        ${S.categories.map(c => `<div class="list-row">${iconHtml(c.icon)}<div class="list-main"><div class="list-title">${esc(c.name)}</div><div class="list-sub">${c.preset ? '内置分类' : '自定义分类'}</div></div>${c.preset ? '' : `<button class="btn small danger" data-act="del-category" data-id="${c.id}">删除</button>`}</div>`).join('')}
      </div>
    </div>`;
  }

  /* ---------------- 渲染 ---------------- */
  function applyQuery(route) {
    if (!route.query) return;
    const params = new URLSearchParams(route.query);
    if (params.get('expiry')) { S.filters.expiry = params.get('expiry'); S.filters.scope = 'normal'; }
    if (params.get('category')) S.filters.categoryId = params.get('category');
  }
  function render() {
    if (window.UI && window.UI.closeAllSheets) window.UI.closeAllSheets();
    const route = parseRoute();
    S.route = route;
    let html = '';
    switch (route.name) {
      case 'home': html = viewHome(); break;
      case 'places': html = viewPlaces(); break;
      case 'place': html = viewPlaceDetail(route.id); break;
      case 'point': html = viewPointDetail(route.id); break;
      case 'items': html = viewItems(); break;
      case 'item': html = viewItemDetail(route.id); break;
      case 'item-edit': html = viewItemEdit(route.id); break;
      case 'mine': html = viewMine(); break;
      case 'trash': html = viewTrash(); break;
      case 'categories': html = viewCategories(); break;
      default: html = viewHome();
    }
    const app = document.getElementById('app');
    app.innerHTML = html;
    if (route.name === 'mine') updateUsage();
    window.scrollTo(0, 0);
  }
  function refreshItemsListOnly() {
    const wrap = document.getElementById('items-list-wrap');
    if (wrap) wrap.innerHTML = itemsListHtml();
    const cnt = document.getElementById('items-count');
    if (cnt) cnt.textContent = `共 ${filteredItems().length} 件${S.filters.scope === 'archive' ? '（已归档）' : ''}`;
  }
  function refreshPlacesListOnly() {
    const wrap = document.getElementById('places-list-wrap');
    if (wrap) wrap.innerHTML = placesListHtml();
  }
  function refreshHomeBodyOnly() {
    const wrap = document.getElementById('home-body');
    if (wrap) wrap.innerHTML = homeBodyHtml();
  }
  async function updateUsage() {
    const el = document.getElementById('storage-usage');
    if (!el) return;
    const est = await Store.estimate();
    const photoCnt = Object.values(S.photos).filter(p => p.kind !== 'icon').length;
    if (est && est.usage != null) el.textContent = `${est.usage < 102400 ? '不到 0.1' : (est.usage / 1048576).toFixed(1)} MB（照片 ${photoCnt} 张）`;
    else el.textContent = `照片 ${photoCnt} 张`;
  }

  /* ---------------- 事件 ---------------- */
  function onAction(act, el) {
    const id = el.dataset.id || '';
    switch (act) {
      case 'back': back(); break;
      case 'go': go(el.dataset.href); break;
      case 'open-item': if (S.batchMode) toggleSelect(id); else go('#/item/' + id); break;
      case 'open-place': go('#/place/' + id); break;
      case 'open-point': go('#/point/' + id); break;
      case 'new-place': openPlaceSheet(null); break;
      case 'edit-place': openPlaceSheet(placeById(id)); break;
      case 'del-place': deletePlaceFlow(id); break;
      case 'new-point': openPointSheet(null, el.dataset.place || ''); break;
      case 'edit-point': openPointSheet(pointById(id), ''); break;
      case 'del-point': deletePointFlow(id); break;
      case 'new-item': {
        const qp = [];
        if (el.dataset.point) qp.push('point=' + encodeURIComponent(el.dataset.point));
        if (el.dataset.name) qp.push('name=' + encodeURIComponent(el.dataset.name));
        go('#/item-edit' + (qp.length ? '?' + qp.join('&') : ''));
        break;
      }
      case 'edit-item': go('#/item-edit/' + id); break;
      case 'save-item': saveItemForm(el.dataset.id, false); break;
      case 'save-item-next': saveItemForm('', true); break;
      case 'qty-plus': adjustQty(id, 1).then(render); break;
      case 'qty-minus': adjustQty(id, -1).then(render); break;
      case 'move-item': moveItemFlow(id); break;
      case 'archive-item': archiveFlow(id); break;
      case 'del-item': deleteItemFlow(id); break;
      case 'restore-item': restoreItem(id).then(ok => { if (ok) { toast('已恢复'); render(); } }); break;
      case 'purge-item': confirm({ title: '彻底删除？', message: '删除后无法恢复，关联照片也会一并清理。', okText: '彻底删除', danger: true }).then(ok => { if (ok) purgeItem(id).then(render); }); break;
      case 'export': exportBackup(); break;
      case 'import': importBackupFlow(); break;
      case 'clear-all': clearAllFlow(); break;
      case 'new-category': openCategorySheet(); break;
      case 'del-category': deleteCategoryFlow(id); break;
      case 'toggle-batch': S.batchMode = !S.batchMode; S.selected.clear(); render(); break;
      case 'set-quick-filter': setQuickFilter(el.dataset.v); break;
      case 'reset-filters': S.filters = { ...S.filters, q: '', categoryId: '', placeId: '', expiry: '', scope: 'normal' }; render(); break;
      case 'clear-item-q': {
        S.filters.q = '';
        const inp = document.getElementById('item-q');
        if (inp) { inp.value = ''; const clr = inp.parentElement.querySelector('.search-clear'); if (clr) clr.style.display = 'none'; }
        refreshItemsListOnly();
        break;
      }
      case 'clear-place-q': {
        S.filters.placeQ = '';
        const inp = document.getElementById('place-q');
        if (inp) { inp.value = ''; const clr = inp.parentElement.querySelector('.search-clear'); if (clr) clr.style.display = 'none'; }
        refreshPlacesListOnly();
        break;
      }
      case 'clear-home-q': {
        S.filters.homeQ = '';
        const inp = document.getElementById('home-q');
        if (inp) { inp.value = ''; const clr = inp.parentElement.querySelector('.search-clear'); if (clr) clr.style.display = 'none'; }
        refreshHomeBodyOnly();
        break;
      }
      case 'pick-place-filter': pickPlaceFilter(); break;
      case 'pick-cat-filter': pickCategoryFilter(); break;
      case 'pick-sort': pickSortFilter(); break;
      case 'pick-warn-days': pickWarnDays(); break;
      case 'batch-move': batchMove(); break;
      case 'batch-archive': batchArchive(); break;
      case 'batch-delete': batchDelete(); break;
      case 'pick-place': pickPlaceForForm(); break;
      case 'pick-point': pickPointForForm(); break;
      case 'pick-category': pickCategoryForForm(); break;
      case 'f-qty-minus': stepFormQty(-1); break;
      case 'f-qty-plus': stepFormQty(1); break;
      case 'rm-photo': removeFormPhoto(el.dataset.pid, el); break;
      case 'quick-expiry': setQuickExpiry(Number(el.dataset.m || 0)); break;
      case 'preview-item-photo': previewItemPhotos(id, Number(el.dataset.idx || 0)); break;
      case 'preview-form-photo': previewFormPhotos(Number(el.dataset.idx || 0)); break;
      case 'apply-template': applyHomeTemplate(); break;
      case 'dismiss-install': S.dismissInstallBanner = true; refreshHomeBodyOnly(); break;
      case 'snooze-backup': saveKv('backupSnoozeUntil', Date.now() + 3 * 86400000).then(() => { toast('3 天后再提醒你备份'); refreshHomeBodyOnly(); }); break;
    }
  }

  function setQuickFilter(v) {
    if (v === 'archive') { S.filters.scope = 'archive'; S.filters.expiry = ''; }
    else if (v === 'all') { S.filters.scope = 'normal'; S.filters.expiry = ''; }
    else { S.filters.scope = 'normal'; S.filters.expiry = v; }
    render();
  }

  function previewItemPhotos(id, idx) {
    const it = S.items.find(x => x.id === id);
    if (!it) return;
    const imgs = (it.photos || []).map(pid => photoData(pid)).filter(Boolean);
    if (imgs.length) lightbox(imgs, idx);
  }
  function previewFormPhotos(idx) {
    const imgs = (form.photos || []).map(pid => photoData(pid)).filter(Boolean);
    if (imgs.length) lightbox(imgs, idx);
  }
  function setQuickExpiry(months) {
    const el = document.getElementById('f-expiry');
    if (!el) return;
    el.value = months > 0 ? addMonthsFromToday(months) : '';
  }

  /* ---------------- 表单状态（物品编辑） ---------------- */
  const form = { placeId: '', pointId: '', categoryId: '', prefillName: '', photos: [], pendingAddPhotos: [], pendingRemovePhotos: [] };

  async function cleanupUnsavedFormPhotos() {
    if (form.pendingAddPhotos.length) {
      const ids = form.pendingAddPhotos.slice();
      form.pendingAddPhotos = [];
      for (const pid of ids) {
        if (!isPhotoUsedAnywhere(pid)) await removePhoto(pid).catch(() => {});
      }
    }
    form.pendingRemovePhotos = [];
  }

  function initItemForm(id) {
    const route = parseRoute();
    const it = id ? S.items.find(x => x.id === id) : null;
    form.photos = it ? (it.photos || []).slice() : [];
    form.pendingAddPhotos = [];
    form.pendingRemovePhotos = [];
    form.placeId = it ? it.placeId : '';
    form.pointId = it ? it.pointId : '';
    form.categoryId = it ? it.categoryId : '';
    form.prefillName = '';
    if (!it && route.query) {
      const params = new URLSearchParams(route.query);
      const pid = params.get('point');
      if (pid) { const pt = pointById(pid); if (pt) { form.pointId = pt.id; form.placeId = pt.placeId; } }
      const nm = params.get('name');
      if (nm) form.prefillName = nm;
    }
  }

  function updateFormPlaceUI() {
    const pl = placeById(form.placeId);
    const pt = pointById(form.pointId);
    const lbl = document.getElementById('pick-place-label');
    if (lbl) { lbl.textContent = pl ? pl.name : '选择位置'; lbl.className = pl ? '' : 'ph'; }
    const plbl = document.getElementById('pick-point-label');
    if (plbl) { plbl.textContent = pt ? pt.name : '选择收纳点'; plbl.className = pt ? '' : 'ph'; }
  }

  function pickPlaceForForm() {
    const items = S.places.map(p => ({ value: p.id, label: p.name, sub: `${pointsOf(p.id).length} 个收纳点`, icon: iconHtml(p.icon, 'sm') }));
    picker({
      title: '选择位置', items, value: form.placeId,
      emptyText: '还没有位置，点下方按钮直接新建',
      action: {
        label: '新建位置',
        onClick: () => openPlaceSheet(null, {
          skipRender: true,
          onDone: pl => {
            form.placeId = pl.id;
            form.pointId = '';
            updateFormPlaceUI();
          }
        })
      }
    }).then(v => {
      if (!v) return;
      form.placeId = v;
      const pt = pointById(form.pointId);
      if (pt && pt.placeId !== v) form.pointId = '';
      updateFormPlaceUI();
    });
  }
  function pickPointForForm() {
    if (!form.placeId) { toast('请先选择位置'); pickPlaceForForm(); return; }
    const pts = pointsOf(form.placeId);
    picker({
      title: '选择收纳点',
      items: pts.map(p => ({ value: p.id, label: p.name, sub: `${itemsOfPoint(p.id).length} 件物品`, icon: iconHtml(p.icon, 'sm') })),
      value: form.pointId,
      emptyText: '这个位置还没有收纳点，点下方直接添加',
      action: {
        label: '添加收纳点',
        onClick: () => openPointSheet(null, form.placeId, {
          skipRender: true,
          onDone: pt => {
            form.pointId = pt.id;
            updateFormPlaceUI();
          }
        })
      }
    }).then(v => {
      if (!v) return;
      form.pointId = v;
      updateFormPlaceUI();
    });
  }
  function pickCategoryForForm() {
    picker({
      title: '选择分类',
      items: [{ value: '', label: '不选分类' }].concat(S.categories.map(c => ({ value: c.id, label: c.name, icon: iconHtml(c.icon, 'sm') }))),
      value: form.categoryId
    }).then(v => {
      if (v === undefined) return;
      form.categoryId = v;
      const c = categoryById(v), lbl = document.getElementById('pick-category-label');
      if (lbl) { lbl.textContent = c ? c.name : '选择分类'; lbl.className = c ? '' : 'ph'; }
    });
  }
  function stepFormQty(d) {
    const el = document.getElementById('f-qty'); if (!el) return;
    el.value = Math.max(0, Math.round((Number(el.value) || 0) + d));
  }
  async function removeFormPhoto(pid, el) {
    form.photos = form.photos.filter(x => x !== pid);
    const cell = el && el.closest('.photo-cell');
    if (cell) cell.remove();
    if (form.pendingAddPhotos.includes(pid)) {
      form.pendingAddPhotos = form.pendingAddPhotos.filter(x => x !== pid);
      await removePhoto(pid);
    } else {
      form.pendingRemovePhotos.push(pid);
    }
    const grid = document.getElementById('f-photos');
    if (grid) {
      grid.querySelectorAll('.photo-cell img').forEach((img, i) => { img.dataset.idx = String(i); });
    }
  }
  async function saveItemForm(id, keepAdding) {
    const name = (document.getElementById('f-name') || {}).value || '';
    if (!name.trim()) { toast('请填写物品名称'); return; }
    if (!form.pointId) { toast('请选择收纳点'); return; }
    let unit = (document.getElementById('f-unit') || {}).value || '件';
    if (unit === '__custom') unit = ((document.getElementById('f-unit-custom') || {}).value || '').trim() || '件';
    const qty = Number((document.getElementById('f-qty') || {}).value || 0);
    if (!(qty >= 0)) { toast('数量格式不正确'); return; }
    const priceRaw = ((document.getElementById('f-price') || {}).value || '').trim();
    const price = priceRaw === '' ? null : Number(priceRaw);
    if (price != null && !(price >= 0)) { toast('价格格式不正确'); return; }
    const pt = pointById(form.pointId);
    const data = {
      name: name.trim(), pointId: form.pointId, placeId: pt ? pt.placeId : '', categoryId: form.categoryId || '',
      quantity: qty, unit, expiryDate: (document.getElementById('f-expiry') || {}).value || '',
      price, brand: ((document.getElementById('f-brand') || {}).value || '').trim(), spec: ((document.getElementById('f-spec') || {}).value || '').trim(),
      tags: ((document.getElementById('f-tags') || {}).value || '').trim(), notes: ((document.getElementById('f-notes') || {}).value || '').trim(),
      photos: form.photos.slice()
    };
    if (id) {
      const it = S.items.find(x => x.id === id);
      if (it) { data.archived = it.archived; data.deletedAt = it.deletedAt; data.createdAt = it.createdAt; }
    }
    try {
      await saveItem(id ? { ...data, id } : data);
      const toRemove = form.pendingRemovePhotos.slice();
      form.pendingAddPhotos = [];
      form.pendingRemovePhotos = [];
      for (const pid of toRemove) {
        if (!isPhotoUsedAnywhere(pid)) await removePhoto(pid).catch(() => {});
      }
    } catch (err) {
      toast('保存失败：' + (err.message || '未知错误'));
      return;
    }

    if (keepAdding) {
      const keepPlace = form.placeId;
      const keepPoint = form.pointId;
      form.photos = [];
      form.categoryId = '';
      form.prefillName = '';
      form.placeId = keepPlace;
      form.pointId = keepPoint;
      toast('已记录，继续下一件');
      render();
      const nameEl = document.getElementById('f-name');
      if (nameEl) nameEl.focus();
      return;
    }

    toast(id ? '已保存' : '已记录');
    const goPoint = form.pointId;
    go(id ? '#/item/' + id : '#/point/' + goPoint);
  }

  /* ---------------- 位置 / 收纳点 / 分类 弹层 ---------------- */
  function openPlaceSheet(place, opts) {
    opts = opts || {};
    const editing = !!place;
    const draft = place || { name: '', notes: '', icon: 'map-pin' };
    let icon = draft.icon;
    const body = document.createElement('div');
    body.innerHTML = `
      <div class="field"><label>位置名称 <span class="req">*</span></label><input class="input" id="pl-name" maxlength="20" placeholder="例如：厨房、主卧" value="${esc(draft.name)}"></div>
      <div class="field"><label>图标</label><button type="button" class="picker-btn" id="pl-icon"><span class="icon-badge sm" id="pl-icon-preview"></span><span>选择图标</span><span class="chev"><svg class="ic-s"><use href="#i-chevron-down"></use></svg></span></button></div>
      <div class="field"><label>备注</label><textarea class="textarea" id="pl-notes" placeholder="选填，例如：一楼东侧" maxlength="120">${esc(draft.notes || '')}</textarea></div>
      <div class="btn-row" style="margin-top:16px"><button class="btn ghost" id="pl-cancel">取消</button><button class="btn primary" id="pl-save">${editing ? '保存' : '创建位置'}</button></div>`;
    const sheet = openSheet({ title: editing ? '编辑位置' : '新建位置', body });
    let previewEl = body.querySelector('#pl-icon-preview');
    const setPreview = () => { const tmp = document.createElement('div'); tmp.innerHTML = iconHtml(icon, 'sm'); const el = tmp.firstElementChild; el.id = 'pl-icon-preview'; previewEl.replaceWith(el); previewEl = el; };
    setPreview();
    body.querySelector('#pl-icon').onclick = () => iconPicker({ group: 'place', value: icon, onPick: v => { icon = v; setPreview(); } });
    body.querySelector('#pl-cancel').onclick = () => sheet.close();
    body.querySelector('#pl-save').onclick = async () => {
      const name = body.querySelector('#pl-name').value.trim();
      if (!name) { toast('请填写位置名称'); return; }
      const notes = body.querySelector('#pl-notes').value.trim();
      let res = place;
      if (editing) { await updatePlace(place.id, { name, icon, notes }); toast('已保存'); }
      else { res = await createPlace({ name, icon, notes }); toast('已创建'); }
      sheet.close();
      if (opts.onDone) opts.onDone(res);
      if (!opts.skipRender) render();
    };
  }
  async function deletePlaceFlow(id) {
    const p = placeById(id); if (!p) return;
    const pts = pointsOf(id);
    if (pts.length) { toast(`请先删除或移走 ${pts.length} 个收纳点`); return; }
    if (!(await confirm({ title: '删除位置？', message: `「${p.name}」下没有物品，删除后不可恢复。`, okText: '删除', danger: true }))) return;
    if (await deletePlace(id)) { toast('已删除'); go('#/places'); }
  }
  function openPointSheet(point, placeId, opts) {
    opts = opts || {};
    const editing = !!point;
    const draft = point || { name: '', notes: '', icon: 'package', placeId: placeId || '' };
    let icon = draft.icon;
    const body = document.createElement('div');
    body.innerHTML = `
      <div class="field"><label>收纳点名称 <span class="req">*</span></label><input class="input" id="pt-name" maxlength="30" placeholder="例如：冰箱 · 冷藏室、橱柜 · 上层" value="${esc(draft.name)}"></div>
      <div class="field"><label>图标</label><button type="button" class="picker-btn" id="pt-icon"><span class="icon-badge sm" id="pt-icon-preview"></span><span>选择图标</span><span class="chev"><svg class="ic-s"><use href="#i-chevron-down"></use></svg></span></button></div>
      <div class="field"><label>备注</label><textarea class="textarea" id="pt-notes" placeholder="选填，例如：只放调味料" maxlength="120">${esc(draft.notes || '')}</textarea></div>
      <div class="btn-row" style="margin-top:16px"><button class="btn ghost" id="pt-cancel">取消</button><button class="btn primary" id="pt-save">${editing ? '保存' : '添加收纳点'}</button></div>`;
    const sheet = openSheet({ title: editing ? '编辑收纳点' : '添加收纳点', body });
    let previewEl = body.querySelector('#pt-icon-preview');
    const setPreview = () => { const tmp = document.createElement('div'); tmp.innerHTML = iconHtml(icon, 'sm'); const el = tmp.firstElementChild; el.id = 'pt-icon-preview'; previewEl.replaceWith(el); previewEl = el; };
    setPreview();
    body.querySelector('#pt-icon').onclick = () => iconPicker({ group: 'point', value: icon, onPick: v => { icon = v; setPreview(); } });
    body.querySelector('#pt-cancel').onclick = () => sheet.close();
    body.querySelector('#pt-save').onclick = async () => {
      const name = body.querySelector('#pt-name').value.trim();
      if (!name) { toast('请填写收纳点名称'); return; }
      const notes = body.querySelector('#pt-notes').value.trim();
      let res = point;
      if (editing) { await updatePoint(point.id, { name, icon, notes }); toast('已保存'); }
      else { res = await createPoint({ name, icon, notes, placeId: draft.placeId }); toast('已添加'); }
      sheet.close();
      if (opts.onDone) opts.onDone(res);
      if (!opts.skipRender) render();
    };
  }
  async function deletePointFlow(id) {
    const pt = pointById(id); if (!pt) return;
    const its = itemsOfPoint(id);
    if (its.length) { toast(`该收纳点还有 ${its.length} 件物品，请先移走`); return; }
    if (!(await confirm({ title: '删除收纳点？', message: `「${pt.name}」下没有物品，删除后不可恢复。`, okText: '删除', danger: true }))) return;
    const placeId = pt.placeId;
    if (await deletePoint(id)) { toast('已删除'); go('#/place/' + placeId); }
  }
  function openCategorySheet() {
    let icon = 'box';
    const body = document.createElement('div');
    body.innerHTML = `
      <div class="field"><label>分类名称 <span class="req">*</span></label><input class="input" id="cg-name" maxlength="12" placeholder="例如：露营装备"></div>
      <div class="field"><label>图标</label><button type="button" class="picker-btn" id="cg-icon"><span class="icon-badge sm" id="cg-icon-preview"></span><span>选择图标</span><span class="chev"><svg class="ic-s"><use href="#i-chevron-down"></use></svg></span></button></div>
      <div class="btn-row" style="margin-top:16px"><button class="btn ghost" id="cg-cancel">取消</button><button class="btn primary" id="cg-save">添加分类</button></div>`;
    const sheet = openSheet({ title: '新建分类', body });
    let previewEl = body.querySelector('#cg-icon-preview');
    const setPreview = () => { const tmp = document.createElement('div'); tmp.innerHTML = iconHtml(icon, 'sm'); const el = tmp.firstElementChild; el.id = 'cg-icon-preview'; previewEl.replaceWith(el); previewEl = el; };
    setPreview();
    body.querySelector('#cg-icon').onclick = () => iconPicker({ group: 'category', value: icon, onPick: v => { icon = v; setPreview(); } });
    body.querySelector('#cg-cancel').onclick = () => sheet.close();
    body.querySelector('#cg-save').onclick = async () => {
      const name = body.querySelector('#cg-name').value.trim();
      if (!name) { toast('请填写分类名称'); return; }
      if (S.categories.some(c => c.name === name)) { toast('已有同名分类'); return; }
      const custom = (S.kv.customCategories || []).concat([{ id: 'c_' + uid(), name, icon, preset: false }]);
      await saveKv('customCategories', custom);
      await markDirty(1);
      S.categories = buildCategories();
      sheet.close(); toast('已添加'); render();
    };
  }
  async function deleteCategoryFlow(id) {
    const c = categoryById(id); if (!c || c.preset) return;
    if (!(await confirm({ title: '删除分类？', message: `「${c.name}」中的物品会变成未分类。`, okText: '删除', danger: true }))) return;
    const custom = (S.kv.customCategories || []).filter(x => x.id !== id);
    await saveKv('customCategories', custom);
    await markDirty(1);
    S.categories = buildCategories();
    const affected = S.items.filter(i => i.categoryId === id);
    for (const it of affected) { it.categoryId = ''; await putItem(it, true); }
    toast('已删除'); render();
  }

  /* ---------------- 物品操作 & 筛选器 ---------------- */
  async function moveItemFlow(id) {
    const it = S.items.find(x => x.id === id); if (!it) return;
    const placeVal = await picker({ title: '移动到哪个位置', items: S.places.map(p => ({ value: p.id, label: p.name, sub: `${pointsOf(p.id).length} 个收纳点`, icon: iconHtml(p.icon, 'sm') })), value: it.placeId, emptyText: '还没有位置' });
    if (!placeVal) return;
    const pts = pointsOf(placeVal);
    const pointVal = await picker({ title: '选择收纳点', items: pts.map(p => ({ value: p.id, label: p.name, sub: `${itemsOfPoint(p.id).length} 件物品`, icon: iconHtml(p.icon, 'sm') })), value: it.pointId, emptyText: '这个位置还没有收纳点' });
    if (!pointVal) return;
    it.pointId = pointVal; it.placeId = placeVal; await putItem(it);
    toast('已移动'); render();
  }
  async function archiveFlow(id) {
    const it = S.items.find(x => x.id === id); if (!it) return;
    it.archived = !it.archived; await putItem(it);
    toast(it.archived ? '已归档' : '已取消归档'); render();
  }
  async function deleteItemFlow(id) {
    const it = S.items.find(x => x.id === id); if (!it) return;
    if (!(await confirm({ title: '删除物品？', message: `「${it.name}」会进入回收站，保留 ${TRASH_DAYS} 天。`, okText: '删除', danger: true }))) return;
    await softDelete(id); toast('已移入回收站'); go('#/items');
  }
  function toggleSelect(id) {
    if (S.selected.has(id)) S.selected.delete(id);
    else if (S.selected.size >= 20) { toast('一次最多选择 20 件'); return; }
    else S.selected.add(id);
    render();
  }
  async function batchMove() {
    const ids = Array.from(S.selected);
    const placeVal = await picker({ title: '批量移动到位置', items: S.places.map(p => ({ value: p.id, label: p.name, icon: iconHtml(p.icon, 'sm') })), emptyText: '还没有位置' });
    if (!placeVal) return;
    const pointVal = await picker({ title: '选择收纳点', items: pointsOf(placeVal).map(p => ({ value: p.id, label: p.name, icon: iconHtml(p.icon, 'sm') })), emptyText: '这个位置还没有收纳点' });
    if (!pointVal) return;
    for (const id of ids) { const it = S.items.find(x => x.id === id); if (it) { it.pointId = pointVal; it.placeId = placeVal; await putItem(it, true); } }
    await markDirty(1);
    S.selected.clear(); S.batchMode = false; toast('已移动'); render();
  }
  async function batchArchive() {
    const ids = Array.from(S.selected);
    if (!(await confirm({ title: '批量归档？', message: `将归档 ${ids.length} 件物品，归档后从在库列表隐藏。`, okText: '归档' }))) return;
    for (const id of ids) { const it = S.items.find(x => x.id === id); if (it) { it.archived = true; await putItem(it, true); } }
    await markDirty(1);
    S.selected.clear(); S.batchMode = false; toast('已归档'); render();
  }
  async function batchDelete() {
    const ids = Array.from(S.selected);
    if (!(await confirm({ title: '批量删除？', message: `${ids.length} 件物品会进入回收站。`, okText: '删除', danger: true }))) return;
    for (const id of ids) await softDelete(id);
    S.selected.clear(); S.batchMode = false; toast('已移入回收站'); render();
  }
  function pickPlaceFilter() {
    picker({
      title: '按位置筛选',
      items: [{ value: '', label: '全部位置' }].concat(S.places.map(p => ({ value: p.id, label: p.name, sub: `${itemsOfPlace(p.id).length} 件物品`, icon: iconHtml(p.icon, 'sm') }))),
      value: S.filters.placeId
    }).then(v => { if (v !== undefined) { S.filters.placeId = v || ''; render(); } });
  }
  function pickCategoryFilter() {
    picker({
      title: '按分类筛选',
      items: [{ value: '', label: '全部分类' }].concat(S.categories.map(c => ({ value: c.id, label: c.name, icon: iconHtml(c.icon, 'sm') }))),
      value: S.filters.categoryId
    }).then(v => { if (v !== undefined) { S.filters.categoryId = v || ''; render(); } });
  }
  function pickSortFilter() {
    picker({
      title: '排序方式',
      items: [
        { value: 'updated', label: '最近更新' },
        { value: 'expiry', label: '按到期日从近到远' },
        { value: 'name', label: '按物品名称' }
      ],
      value: S.filters.sort
    }).then(v => { if (v) { S.filters.sort = v; render(); } });
  }
  function pickWarnDays() {
    picker({
      title: '到期提前提醒天数',
      items: [
        { value: '7', label: '提前 7 天', sub: '适合生鲜蔬果' },
        { value: '15', label: '提前 15 天' },
        { value: '30', label: '提前 30 天（推荐）', sub: '兼顾食品、药品与护肤品' },
        { value: '60', label: '提前 60 天' }
      ],
      value: String(warnDays())
    }).then(v => {
      if (!v) return;
      saveKv('expiryWarnDays', Number(v)).then(() => { toast(`已设为提前 ${v} 天提醒`); render(); });
    });
  }

  /* ---------------- 备份 ---------------- */
  async function markBackedUp() {
    await saveKv('lastBackupAt', Date.now());
    await saveKv('dirtyCount', 0);
    await saveKv('backupSnoozeUntil', 0);
    render();
  }
  async function exportBackup() {
    try {
      const data = await Store.exportBackup();
      const name = `安放记-备份-${todayStr()}.json`;
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: name });
          await markBackedUp();
          toast('备份已分享/保存');
          return;
        } catch (e) {
          if (e && e.name === 'AbortError') return;
        }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      await markBackedUp();
      toast('备份文件已导出');
    } catch (e) { toast('导出失败：' + (e.message || '未知错误')); }
  }
  function importBackupFlow() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files && input.files[0]; if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data || data.app !== 'homeorg' || !Array.isArray(data.items)) { toast('不是有效的备份文件'); return; }
        const pCnt = Array.isArray(data.places) ? data.places.length : 0;
        const iCnt = data.items.length;
        const mode = await choice({
          title: '选择导入方式',
          message: `备份包含 ${pCnt} 个位置、${iCnt} 件物品。请选择如何导入到本机：`,
          actions: [
            { label: '合并导入（推荐）', sub: '保留本机数据，两边记录合并并取最新修改', value: 'merge', cls: 'primary' },
            { label: '完全覆盖导入', sub: '清空本机当前全部数据，恢复为备份状态', value: 'replace', cls: 'danger' },
            { label: '取消', value: null, cls: 'ghost' }
          ]
        });
        if (!mode) return;
        const res = await Store.importBackup(data, { mode });
        await loadAll();
        await saveKv('lastBackupAt', Date.now());
        await saveKv('dirtyCount', 0);
        if (res.mode === 'merge') {
          toast(`合并完成：新增 ${res.addedItems} 件、更新 ${res.updatedItems} 件`);
        } else {
          toast('覆盖导入完成');
        }
        go('#/home'); render();
      } catch (e) { toast('导入失败：' + (e.message || '文件格式不正确')); }
    };
    input.click();
  }
  async function clearAllFlow() {
    if (!(await confirm({ title: '清空所有数据？', message: '所有位置、物品和照片都会被删除，且无法恢复。建议先导出备份。', okText: '继续', danger: true }))) return;
    if (!(await confirm({ title: '再次确认', message: '真的要清空吗？此操作不可撤销。', okText: '清空', danger: true }))) return;
    await Store.clearAll();
    await loadAll();
    S.filters = { q: '', placeQ: '', homeQ: '', categoryId: '', placeId: '', expiry: '', scope: 'normal', sort: 'updated' };
    toast('已清空'); go('#/home'); render();
  }

  /* ---------------- 全局事件 ---------------- */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (!act || el.disabled) return;
    onAction(act, el);
  });

  document.addEventListener('compositionstart', () => { isComposing = true; });
  document.addEventListener('compositionend', e => {
    isComposing = false;
    handleSearchInput(e.target);
  });

  function handleSearchInput(t) {
    if (!t) return;
    if (t.id === 'item-q') {
      S.filters.q = t.value;
      const btn = t.parentElement && t.parentElement.querySelector('.search-clear');
      if (btn) btn.style.display = t.value ? 'block' : 'none';
      clearTimeout(t._timer);
      t._timer = setTimeout(refreshItemsListOnly, 120);
    } else if (t.id === 'place-q') {
      S.filters.placeQ = t.value;
      const btn = t.parentElement && t.parentElement.querySelector('.search-clear');
      if (btn) btn.style.display = t.value ? 'block' : 'none';
      clearTimeout(t._timer);
      t._timer = setTimeout(refreshPlacesListOnly, 120);
    } else if (t.id === 'home-q') {
      S.filters.homeQ = t.value;
      const btn = t.parentElement && t.parentElement.querySelector('.search-clear');
      if (btn) btn.style.display = t.value ? 'block' : 'none';
      clearTimeout(t._timer);
      t._timer = setTimeout(refreshHomeBodyOnly, 120);
    }
  }

  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'item-q' || t.id === 'place-q' || t.id === 'home-q') {
      if (!isComposing) handleSearchInput(t);
    } else if (t.id === 'f-unit') {
      const c = document.getElementById('f-unit-custom');
      if (c) c.style.display = t.value === '__custom' ? '' : 'none';
    }
  });

  document.addEventListener('change', async e => {
    const t = e.target;
    if (t.id === 'qty-input') {
      const id = t.dataset.id; const it = S.items.find(x => x.id === id);
      if (it) {
        const prev = Number(it.quantity) || 0;
        const v = Math.max(0, Number(t.value) || 0);
        it.quantity = v;
        await putItem(it);
        if (prev > 0 && v === 0) toast('已用完（数量 0），可在「已用完」里查看待补货');
        render();
      }
    } else if (t.id === 'f-photo-input') {
      const files = Array.from(t.files || []);
      const grid = document.getElementById('f-photos');
      const addBtn = grid && grid.querySelector('.photo-add');
      for (const f of files.slice(0, 6)) {
        if (!f.type.startsWith('image/')) continue;
        try {
          const pid = await addPhotoFile(f, 1080, 0.76);
          form.photos.push(pid);
          form.pendingAddPhotos.push(pid);
          if (grid && addBtn) {
            const idx = form.photos.length - 1;
            const cell = document.createElement('div');
            cell.className = 'photo-cell';
            cell.innerHTML = `<img src="${photoData(pid)}" alt="" data-act="preview-form-photo" data-idx="${idx}"><button type="button" class="rm" data-act="rm-photo" data-pid="${pid}"><svg class="ic-s"><use href="#i-x"></use></svg></button>`;
            grid.insertBefore(cell, addBtn);
          }
        } catch (err) { toast(err.message || '照片处理失败'); }
      }
      t.value = '';
    }
  });

  window.addEventListener('hashchange', async () => {
    const prevRoute = S.route && S.route.name;
    const route = parseRoute();
    if (prevRoute === 'item-edit' && route.name !== 'item-edit') {
      await cleanupUnsavedFormPhotos();
    }
    applyQuery(route);
    if (route.name === 'item-edit') initItemForm(route.id);
    if (route.name !== 'items') { S.batchMode = false; S.selected.clear(); }
    render();
  });
  window.addEventListener('scroll', () => {}, { passive: true });

  /* ---------------- 暴露给 UI ---------------- */
  window.App = {
    uid,
    cachePhoto(id, dataUrl, kind) { S.photos[id] = { id, dataUrl, kind: kind || 'photo' }; },
    async makeIconImage(file) {
      if (!file.type.startsWith('image/')) throw new Error('请选择图片');
      return resizeDataUrl(file, 160, 0.9);
    }
  };

  /* ---------------- 启动 ---------------- */
  async function boot() {
    if (window.ICON_SPRITE) document.body.insertAdjacentHTML('afterbegin', window.ICON_SPRITE);
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    try {
      await loadAll();
    } catch (e) {
      document.getElementById('app').innerHTML = `<div class="page"><div class="empty">本地存储不可用：${esc(e.message || '')}<div class="hint" style="margin-top:8px">请使用 Safari 或系统浏览器打开，并避免无痕模式。</div></div></div>`;
      return;
    }
    Store.persist().catch(() => {});
    const route = parseRoute();
    applyQuery(route);
    if (route.name === 'item-edit') initItemForm(route.id);
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
