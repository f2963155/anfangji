/* 通用 UI 组件：toast、底部弹层、确认框、多选弹窗、选择器、图标选择器、全屏看图 */
(function () {
  'use strict';
  const $ = sel => document.querySelector(sel);

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  let toastTimer = null;
  function toast(msg) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  let sheetStack = [];
  function openSheet({ title, body, className = '', onClose }) {
    const mask = document.createElement('div');
    mask.className = 'sheet-mask';
    const sheet = document.createElement('div');
    sheet.className = 'sheet ' + className;
    sheet.innerHTML = `<div class="sheet-head"><div class="sheet-title">${esc(title || '')}</div><button class="sheet-close" type="button" aria-label="关闭"><svg class="ic-s"><use href="#i-x"></use></svg></button></div><div class="sheet-body"></div>`;
    const bodyEl = sheet.querySelector('.sheet-body');
    if (typeof body === 'string') bodyEl.innerHTML = body; else bodyEl.appendChild(body);
    mask.appendChild(sheet);
    document.body.appendChild(mask);
    requestAnimationFrame(() => mask.classList.add('show'));
    document.body.classList.add('no-scroll');
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      mask.classList.remove('show');
      setTimeout(() => mask.remove(), 220);
      sheetStack = sheetStack.filter(s => s !== close);
      if (!sheetStack.length) document.body.classList.remove('no-scroll');
      if (onClose) onClose();
    };
    sheet.querySelector('.sheet-close').onclick = close;
    mask.addEventListener('click', e => { if (e.target === mask) close(); });
    sheetStack.push(close);
    return { el: sheet, body: bodyEl, close };
  }
  function closeAllSheets() { sheetStack.slice().forEach(fn => fn()); }

  function confirm({ title, message, okText = '确定', cancelText = '取消', danger = false }) {
    return new Promise(resolve => {
      const wrap = document.createElement('div');
      wrap.className = 'dialog-mask';
      wrap.innerHTML = `<div class="dialog"><div class="dialog-title">${esc(title)}</div>${message ? `<div class="dialog-msg">${esc(message)}</div>` : ''}<div class="dialog-actions"><button class="btn ghost" data-act="cancel">${esc(cancelText)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-act="ok">${esc(okText)}</button></div></div>`;
      document.body.appendChild(wrap);
      const done = v => { wrap.remove(); resolve(v); };
      wrap.querySelector('[data-act=cancel]').onclick = () => done(false);
      wrap.querySelector('[data-act=ok]').onclick = () => done(true);
      wrap.addEventListener('click', e => { if (e.target === wrap) done(false); });
    });
  }

  /* 多选项弹窗：actions=[{ label, sub, value, cls }] */
  function choice({ title, message, actions }) {
    return new Promise(resolve => {
      const wrap = document.createElement('div');
      wrap.className = 'dialog-mask';
      const btns = (actions || []).map((a, idx) =>
        `<button type="button" class="btn block ${a.cls || 'ghost'}" data-idx="${idx}">${esc(a.label)}${a.sub ? `<span class="btn-sub">${esc(a.sub)}</span>` : ''}</button>`
      ).join('');
      wrap.innerHTML = `<div class="dialog"><div class="dialog-title">${esc(title)}</div>${message ? `<div class="dialog-msg">${esc(message)}</div>` : ''}<div class="dialog-stack">${btns}</div></div>`;
      document.body.appendChild(wrap);
      const done = v => { wrap.remove(); resolve(v); };
      wrap.querySelectorAll('button[data-idx]').forEach(b => {
        b.onclick = () => {
          const act = actions[Number(b.dataset.idx)];
          done(act ? act.value : null);
        };
      });
      wrap.addEventListener('click', e => { if (e.target === wrap) done(null); });
    });
  }

  /* 通用底部选择器：items=[{value,label,sub,icon}], action={label, onClick} */
  function picker({ title, items, value, emptyText = '暂无可选项', action }) {
    return new Promise(resolve => {
      let settled = false;
      const done = v => { if (settled) return; settled = true; resolve(v); };
      const body = document.createElement('div');
      body.className = 'picker-list';
      if (!items.length) body.innerHTML = `<div class="empty small">${esc(emptyText)}</div>`;
      items.forEach(it => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'picker-item' + (it.value === value ? ' active' : '');
        btn.innerHTML = `${it.icon ? `<span class="icon-badge sm">${it.icon}</span>` : ''}<span class="picker-text"><span class="picker-label">${esc(it.label)}</span>${it.sub ? `<span class="picker-sub">${esc(it.sub)}</span>` : ''}</span>${it.value === value ? '<span class="check"><svg class="ic-s"><use href="#i-check"></use></svg></span>' : ''}`;
        btn.onclick = () => { done(it.value); sheet.close(); };
        body.appendChild(btn);
      });
      if (action && action.label && typeof action.onClick === 'function') {
        const actBtn = document.createElement('button');
        actBtn.type = 'button';
        actBtn.className = 'picker-action';
        actBtn.innerHTML = `<svg class="ic-s"><use href="#i-plus"></use></svg><span>${esc(action.label)}</span>`;
        actBtn.onclick = () => {
          done(undefined);
          sheet.close();
          action.onClick();
        };
        body.appendChild(actBtn);
      }
      const sheet = openSheet({ title, body, className: 'tall', onClose: () => done(undefined) });
    });
  }

  /* 全屏看大图（支持左右切换与滑动） */
  function lightbox(images, startIndex = 0) {
    if (!Array.isArray(images) || !images.length) return;
    let idx = Math.max(0, Math.min(startIndex, images.length - 1));
    const wrap = document.createElement('div');
    wrap.className = 'lightbox';
    wrap.innerHTML = `
      <div class="lightbox-top">
        <span class="lightbox-counter" id="lb-counter"></span>
        <button type="button" class="lightbox-close" aria-label="关闭"><svg class="ic-s"><use href="#i-x"></use></svg></button>
      </div>
      <div class="lightbox-stage"><img class="lightbox-img" id="lb-img" alt="照片预览"></div>
      ${images.length > 1 ? '<button type="button" class="lightbox-nav prev" aria-label="上一张"><svg class="ic-s"><use href="#i-chevron-left"></use></svg></button><button type="button" class="lightbox-nav next" aria-label="下一张"><svg class="ic-s"><use href="#i-chevron-right"></use></svg></button>' : ''}`;
    document.body.appendChild(wrap);
    document.body.classList.add('no-scroll');
    requestAnimationFrame(() => wrap.classList.add('show'));

    const imgEl = wrap.querySelector('#lb-img');
    const counterEl = wrap.querySelector('#lb-counter');
    const update = () => {
      imgEl.src = images[idx];
      counterEl.textContent = images.length > 1 ? `${idx + 1} / ${images.length}` : '照片预览';
    };
    const close = () => {
      wrap.classList.remove('show');
      setTimeout(() => wrap.remove(), 180);
      if (!sheetStack.length) document.body.classList.remove('no-scroll');
    };
    wrap.querySelector('.lightbox-close').onclick = close;
    wrap.querySelector('.lightbox-stage').onclick = e => { if (e.target.classList.contains('lightbox-stage')) close(); };
    const prevBtn = wrap.querySelector('.lightbox-nav.prev');
    const nextBtn = wrap.querySelector('.lightbox-nav.next');
    if (prevBtn) prevBtn.onclick = e => { e.stopPropagation(); idx = (idx - 1 + images.length) % images.length; update(); };
    if (nextBtn) nextBtn.onclick = e => { e.stopPropagation(); idx = (idx + 1) % images.length; update(); };

    let touchX = 0;
    wrap.addEventListener('touchstart', e => { if (e.touches.length === 1) touchX = e.touches[0].clientX; }, { passive: true });
    wrap.addEventListener('touchend', e => {
      if (images.length <= 1 || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchX;
      if (Math.abs(dx) > 48) {
        idx = dx < 0 ? (idx + 1) % images.length : (idx - 1 + images.length) % images.length;
        update();
      }
    }, { passive: true });

    update();
  }

  /* 图标选择器：group = 'place' | 'point' | 'category' */
  function iconPicker({ group, value, onPick }) {
    const all = window.ICON_LIB;
    const tabs = [{ id: 'place', label: '位置' }, { id: 'point', label: '收纳点' }, { id: 'category', label: '物品分类' }];
    const body = document.createElement('div');
    body.className = 'icon-picker';
    body.innerHTML = `
      <div class="search-box"><span class="search-ic"><svg class="ic-s"><use href="#i-search"></use></svg></span><input id="ip-search" type="search" placeholder="搜索图标：冰箱、衣服、宠物…" autocomplete="off" enterkeyhint="search"><button class="search-clear" id="ip-clear" type="button"><svg class="ic-s"><use href="#i-x"></use></svg></button></div>
      <div class="seg" id="ip-tabs">${tabs.map(t => `<button type="button" data-tab="${t.id}" class="${t.id === group ? 'on' : ''}">${t.label}</button>`).join('')}</div>
      <div class="icon-grid" id="ip-grid"></div>
      <div class="icon-custom">
        <div class="icon-custom-title">自定义图标</div>
        <div class="icon-custom-row">
          <input id="ip-emoji" type="text" maxlength="4" placeholder="输入 emoji，如 🧺" autocomplete="off">
          <button class="btn small" id="ip-emoji-btn" type="button">使用 emoji</button>
          <label class="btn small ghost upload-label">上传图片<input id="ip-upload" type="file" accept="image/*" hidden></label>
        </div>
        <div class="hint">没有合适的图标？输入一个 emoji 或上传一张图片作为图标。</div>
      </div>`;
    let activeTab = group;
    let keyword = '';
    const grid = body.querySelector('#ip-grid');
    const searchInput = body.querySelector('#ip-search');
    const clearBtn = body.querySelector('#ip-clear');

    function currentValue() { return value || ''; }
    function render() {
      const kw = keyword.trim().toLowerCase();
      let list = [];
      if (kw) {
        Object.keys(all).forEach(g => all[g].forEach(ic => {
          const hay = (ic.name + ' ' + ic.aliases + ' ' + ic.py + ' ' + ic.key).toLowerCase();
          if (hay.includes(kw)) list.push({ ...ic, group: g });
        }));
      } else {
        list = all[activeTab].map(ic => ({ ...ic, group: activeTab }));
      }
      if (!list.length) {
        grid.innerHTML = '<div class="empty small">没有找到图标，试试输入 emoji 或上传图片</div>';
        return;
      }
      grid.innerHTML = list.map(ic => {
        const val = ic.key;
        const on = currentValue() === val ? ' on' : '';
        return `<button type="button" class="icon-cell${on}" data-key="${esc(val)}" title="${esc(ic.name)}"><span class="icon-badge"><svg class="ic"><use href="#i-${esc(val)}"></use></svg></span><span class="icon-name">${esc(ic.name)}</span></button>`;
      }).join('');
    }
    grid.addEventListener('click', e => {
      const cell = e.target.closest('.icon-cell');
      if (!cell) return;
      value = cell.dataset.key;
      render();
      onPick(value);
      sheet.close();
    });
    body.querySelector('#ip-tabs').addEventListener('click', e => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn) return;
      activeTab = btn.dataset.tab; keyword = ''; searchInput.value = ''; clearBtn.style.display = 'none';
      body.querySelectorAll('#ip-tabs button').forEach(b => b.classList.toggle('on', b === btn));
      render();
    });
    searchInput.addEventListener('input', () => {
      keyword = searchInput.value;
      clearBtn.style.display = keyword ? 'block' : 'none';
      render();
    });
    clearBtn.onclick = () => { keyword = ''; searchInput.value = ''; clearBtn.style.display = 'none'; render(); };
    body.querySelector('#ip-emoji-btn').onclick = () => {
      const v = body.querySelector('#ip-emoji').value.trim();
      if (!v) { toast('请输入一个 emoji'); return; }
      onPick('emoji:' + v);
      sheet.close();
    };
    body.querySelector('#ip-upload').addEventListener('change', async e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await window.App.makeIconImage(file);
        const id = 'ic_' + window.App.uid();
        await window.Store.put('photos', { id, dataUrl, createdAt: Date.now(), kind: 'icon' });
        if (window.App.cachePhoto) window.App.cachePhoto(id, dataUrl, 'icon');
        onPick('img:' + id);
        sheet.close();
      } catch (err) { toast(err.message || '图片处理失败'); }
    });
    render();
    const sheet = openSheet({ title: '选择图标', body, className: 'icon-sheet' });
  }

  window.UI = { esc, toast, openSheet, closeAllSheets, confirm, choice, picker, iconPicker, lightbox };
})();
