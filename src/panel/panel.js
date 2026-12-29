(function () {
  'use strict';

  function getMainWindow() {
    try {
      if (window.parent && window.parent !== window && window.parent.document) {
        return window.parent;
      }
    } catch (e) {}
    return window;
  }

  var mainWin = getMainWindow();
  var doc = mainWin.document;

  var DB_NAME = 'SimpleBubbleDialogue';
  // v2（1.1.4）：新增 fonts 仓库，用来存用户上传的本地字体文件
  var DB_VERSION = 2;
  var ST_AV = 'avatars';
  var ST_CF = 'config';
  var ST_FT = 'fonts';

  var dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains(ST_AV)) {
          db.createObjectStore(ST_AV, { keyPath: 'alias' });
        }
        if (!db.objectStoreNames.contains(ST_CF)) {
          db.createObjectStore(ST_CF, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(ST_FT)) {
          db.createObjectStore(ST_FT, { keyPath: 'id' });
        }
      };
      req.onsuccess = function (e) {
        var db = e.target.result;
        // 连接被浏览器强制关闭（如另一个标签页升级数据库）时，下次调用重新打开
        db.onclose = function () { dbPromise = null; };
        db.onversionchange = function () { try { db.close(); } catch (err) {} dbPromise = null; };
        resolve(db);
      };
      req.onerror = function (e) { dbPromise = null; reject(e.target.error); };
      // 别的连接还开着旧版本时会走到这里。**不要**把 dbPromise 置空 ——
      // 那样这次请求就永远没人接手，之后所有头像/配置读写都会挂起（"整个头像系统失效"）。
      // 保持挂起即可：对方收到 onversionchange 主动关闭后，升级会自动继续。
      req.onblocked = function () {
        console.warn('[气泡系统] IndexedDB 升级被其它连接占用，等待其关闭…');
      };
    });
    return dbPromise;
  }

  function syncMetaCache() {
    getAllAvatars().then(function (avatars) {
      var metaMap = {};
      (avatars || []).forEach(function (it) {
        metaMap[it.alias] = {
          alias: it.alias,
          displayName: it.displayName || it.alias,
          isUser: !!it.isUser,
          color: it.color || '#60a5fa'
        };
      });
      try {
        localStorage.setItem('dc_avatars_meta', JSON.stringify(metaMap));
        if (mainWin && mainWin.localStorage) {
          mainWin.localStorage.setItem('dc_avatars_meta', JSON.stringify(metaMap));
        }
      } catch (e) {}
    });
  }

  function syncConfigCache(key, value) {
    try {
      var curr = {};
      try { curr = JSON.parse(localStorage.getItem('dc_config_meta') || '{}'); } catch (e) {}
      curr[key] = value;
      localStorage.setItem('dc_config_meta', JSON.stringify(curr));
      if (mainWin && mainWin.localStorage) {
        mainWin.localStorage.setItem('dc_config_meta', JSON.stringify(curr));
      }
    } catch (e) {}
  }

  var currentThemeMode = 'dark';
  var THEME_MOON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  var THEME_SUN_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';

  function updateThemeBtnUI(mode) {
    currentThemeMode = (mode === 'light' ? 'light' : 'dark');
    var wrap = doc.getElementById('dc-panel-root-wrap');
    if (wrap) {
      if (currentThemeMode === 'light') wrap.classList.add('dc-theme-light');
      else wrap.classList.remove('dc-theme-light');
    }
    var btn = doc.getElementById('dc-theme-btn');
    if (btn) {
      if (currentThemeMode === 'light') {
        btn.innerHTML = THEME_SUN_SVG;
        btn.title = '当前：浅色主题（点击切换为深色）';
      } else {
        btn.innerHTML = THEME_MOON_SVG;
        btn.title = '当前：深色主题（点击切换为浅色）';
      }
    }
  }

  function getAllAvatars() {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction([ST_AV], 'readonly');
        var store = tx.objectStore(ST_AV);
        var req = store.getAll();
        req.onsuccess = function () {
          var res = req.result || [];
          resolve(res);
        };
        req.onerror = function () { resolve([]); };
      });
    });
  }

  function saveAvatarData(data) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction([ST_AV], 'readwrite');
        var store = tx.objectStore(ST_AV);
        var record = {
          alias: data.alias.trim().toLowerCase(),
          displayName: data.displayName || data.alias,
          isUser: !!data.isUser,
          color: data.color || '#60a5fa',
          hsl: data.hsl || { h: 210, s: 80, l: 60 },
          imageBlob: data.imageBlob || null,
          expressions: data.expressions || {},
          fileSize: data.imageBlob ? data.imageBlob.size : 0,
          updatedAt: Date.now()
        };
        var req = store.put(record);
        req.onsuccess = function () {
          syncMetaCache();
          resolve();
        };
        req.onerror = function (e) { reject(e); };
      });
    });
  }

  function deleteAvatar(alias) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction([ST_AV], 'readwrite');
        var store = tx.objectStore(ST_AV);
        var req = store.delete(alias.trim().toLowerCase());
        req.onsuccess = function () {
          syncMetaCache();
          resolve();
        };
        req.onerror = function (e) { reject(e); };
      });
    });
  }

  function getConfigVal(key, fallback) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction([ST_CF], 'readonly');
        var store = tx.objectStore(ST_CF);
        var req = store.get(key);
        req.onsuccess = function () {
          var val = (req.result && req.result.value !== undefined ? req.result.value : fallback);
          resolve(val);
        };
        req.onerror = function () { resolve(fallback); };
      });
    });
  }

  /**
   * 视觉默认值迁移（按版本号递进，只迁「还停在旧默认值上」的量；**用户自己调过的一律不动**，
   * 迁完写回标记位，之后不再重复）。
   *   v1（1.1.0 统一视觉语言）：圆角百分比→px、四组明度、旁白/音效字号、浓度 0.05→0.11
   *   v2（1.1.1 气泡颜色回归）：气泡颜色改回 HEX 鲜艳色系，浓度也跟着回到 0.11→0.05
   */
  function migrateVisualDefaults() {
    var MIG_KEY = 'style_designRev';
    var REV_V1 = 'unified-v1';
    var REV_V2 = 'unified-v2';

    // ---- v1：统一视觉语言的默认值 ----
    var V1_FROM = {
      style_avatarRadius: '50%',
      style_bubbleOpacity: '0.05',
      style_dialogueLightness: '100',
      style_narrationLightness: '80',
      style_fxLightness: '90',
      style_narrationFontSize: '14.5',
      style_fxFontSize: '16'
    };
    var V1_TO = {
      style_avatarRadius: '10px',
      style_bubbleOpacity: '0.11',
      style_dialogueLightness: '93',
      style_narrationLightness: '68',
      style_fxLightness: '68',
      style_narrationFontSize: '14',
      style_fxFontSize: '15'
    };
    // ---- v2：浓度回到原来的 5%（只动"被 v1 自动改成 0.11、用户没再碰"的那一个值）----
    var V2_FROM = { style_bubbleOpacity: '0.11' };
    var V2_TO = { style_bubbleOpacity: '0.05' };

    var runStep = function (from, to) {
      var changed = false;
      var chain = Promise.resolve();
      Object.keys(from).forEach(function (k) {
        chain = chain.then(function () {
          return getConfigVal(k, null).then(function (cur) {
            // 只在"等于该步的旧默认值"时迁移；null/其它值说明用户改过或没配过，交给新默认值兜底
            if (cur !== null && String(cur) === from[k]) {
              changed = true;
              return setConfigVal(k, to[k]);
            }
            return null;
          });
        });
      });
      return chain.then(function () { return changed; });
    };

    return getConfigVal(MIG_KEY, '').then(function (rev) {
      if (rev === REV_V2) return false;   // 已经迁到最新：不改任何东西
      var changed = false;
      var chain = Promise.resolve();
      if (rev !== REV_V1) {
        chain = chain.then(function () { return runStep(V1_FROM, V1_TO); }).then(function (c) { changed = changed || c; });
      }
      chain = chain.then(function () { return runStep(V2_FROM, V2_TO); }).then(function (c) { changed = changed || c; });
      return chain.then(function () {
        return setConfigVal(MIG_KEY, REV_V2).then(function () { return changed; });
      });
    }).catch(function (e) {
      console.warn('[气泡系统] 视觉默认值迁移失败（不影响使用，可手动在面板里调）:', e);
      return false;
    });
  }

  function setConfigVal(key, value) {
    syncConfigCache(key, value);
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction([ST_CF], 'readwrite');
        var store = tx.objectStore(ST_CF);
        var req = store.put({ key: key, value: value, updatedAt: Date.now() });
        req.onsuccess = function () { resolve(); };
        req.onerror = function (e) { reject(e); };
      });
    }).catch(function (e) {
      // 本地 localStorage 缓存已经写好，写库失败只记录日志，不让异常冒泡
      console.warn('[气泡系统] 配置写入 IndexedDB 失败（本地缓存已生效）:', e);
    });
  }

  /* ============================================================================
     全局字体（1.1.4）
     只做一件事：往聊天文档注入一段 @font-face + 一条 .cb-root 的 font-family 规则。
       · 在线 = 字体文件直链（http/https）
       · 本地 = 用户上传的文件（Blob 存 IndexedDB，运行时转 blob: URL）
     撤销时把注入的 <style> 整个移除，回到 style.css 的默认字体栈。
     ⚠️ 面板脚本在加载时就会跑一次 bootstrap，所以**不打开面板也能生效**。
     ============================================================================ */
  var FONT_STYLE_ID = 'dc-user-font-style';
  var FONT_FAMILY = 'CBUserFont';
  var FONT_DEFAULT_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  var localFontBlobUrl = null;

  function removeUserFontStyle() {
    try {
      var el = doc.getElementById(FONT_STYLE_ID);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (e) {}
  }

  function applyUserFontSrc(src) {
    removeUserFontStyle();
    if (!src) return;
    // 只接受 http(s) / blob / data，并把引号括号空白挡掉，避免把注入点撑破
    var safe = String(src).trim().replace(/["'()\s]/g, '');
    if (!/^(https?:\/\/|blob:|data:)/i.test(safe)) {
      console.warn('[气泡系统] 字体地址不被接受（需以 http(s):// 、blob: 或 data: 开头）:', src);
      return;
    }
    var st = doc.createElement('style');
    st.id = FONT_STYLE_ID;
    // body .cb-root 的特异性高于 style.css 里的 .cb-root，且都是 !important，确保覆盖默认字体栈
    st.textContent =
      '@font-face{font-family:"' + FONT_FAMILY + '";src:url("' + safe + '");font-display:swap;}' +
      'body .cb-root{font-family:"' + FONT_FAMILY + '",' + FONT_DEFAULT_STACK + ' !important;}';
    (doc.head || doc.documentElement).appendChild(st);
  }

  function readConfigMeta() {
    try {
      var raw = localStorage.getItem('dc_config_meta');
      if (!raw && mainWin && mainWin.localStorage) raw = mainWin.localStorage.getItem('dc_config_meta');
      return JSON.parse(raw || '{}');
    } catch (e) { return {}; }
  }

  function saveFontBlob(blob, name) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction([ST_FT], 'readwrite');
        tx.objectStore(ST_FT).put({ id: 'user-font', blob: blob, name: name || '', updatedAt: Date.now() });
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function (e) { reject(e); };
      });
    });
  }

  function loadFontBlob() {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction([ST_FT], 'readonly');
        var req = tx.objectStore(ST_FT).get('user-font');
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { resolve(null); };
      });
    }).catch(function () { return null; });
  }

  /**
   * 一行布局的显隐切换：在线 → 显示 URL 框；本地 → 显示「选择文件」+ 文件名 + 清除。
   * 「跟随默认」不再是选项 —— 在线留空 / 本地没选文件，都等于回到默认字体。
   */
  var currentFontFileName = '';

  function syncFontRow() {
    var modeSel = doc.getElementById('dc-font-mode');
    var urlInput = doc.getElementById('dc-font-url');
    var chooseBtn = doc.getElementById('dc-font-choose-btn');
    var clearBtn = doc.getElementById('dc-font-clear-btn');
    var online = !modeSel || modeSel.value !== 'local';

    // 中间那一格：两个控件**互斥**，永远只显示一个
    if (urlInput) urlInput.style.display = online ? '' : 'none';
    if (chooseBtn) {
      chooseBtn.style.display = online ? 'none' : '';
      chooseBtn.textContent = currentFontFileName ? currentFontFileName : '选择字体文件';
    }

    var hasSource = online ? !!(urlInput && urlInput.value.trim()) : !!currentFontFileName;
    if (clearBtn) clearBtn.style.display = hasSource ? '' : 'none';
  }

  function deleteFontBlob() {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction([ST_FT], 'readwrite');
        tx.objectStore(ST_FT).delete('user-font');
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { resolve(); };
      });
    }).catch(function () {});
  }

  function applyFontByMode(mode) {
    if (mode === 'online') {
      var url = readConfigMeta().font_url || '';
      if (!url) { removeUserFontStyle(); return Promise.resolve(); }
      applyUserFontSrc(url);
      return Promise.resolve();
    }
    if (mode === 'local') {
      return loadFontBlob().then(function (rec) {
        if (!rec || !rec.blob) { removeUserFontStyle(); return; }
        try {
          if (localFontBlobUrl) URL.revokeObjectURL(localFontBlobUrl);
          localFontBlobUrl = URL.createObjectURL(rec.blob);
        } catch (e) { return; }
        applyUserFontSrc(localFontBlobUrl);
      }).catch(function () {});
    }
    removeUserFontStyle();
    return Promise.resolve();
  }

  var dcToastTimer = null;
  function showToast(msg) {
    try {
      // 不直接走酒馆原生 toastr：其 #toast-container 的 z-index 低于管理面板（9999999），
      // 移动端/桌面端都会被面板挡住。面板通知一律使用自带顶层 Toast（10000002）。
      var existing = doc.getElementById('dc-panel-toast');
      if (!existing) {
        existing = doc.createElement('div');
        existing.id = 'dc-panel-toast';
        doc.body.appendChild(existing);
      }
      var isLight = (currentThemeMode === 'light');
      existing.textContent = msg;
      existing.style.cssText = [
        'position:fixed !important',
        'bottom:calc(24px + env(safe-area-inset-bottom, 0px)) !important',
        'left:50% !important',
        'transform:translateX(-50%) translateY(0) !important',
        'z-index:10000002 !important',
        'max-width:calc(100vw - 32px) !important',
        'text-align:center !important',
        'word-break:break-word !important',
        'background:' + (isLight ? 'rgba(248,250,254,0.96)' : 'rgba(11,15,23,0.95)') + ' !important',
        'color:' + (isLight ? '#060D1A' : '#F0F3F8') + ' !important',
        'padding:8px 16px !important',
        'border-radius:8px !important',
        'border:1px solid ' + (isLight ? '#5B3DF5' : '#7B61FF') + ' !important',
        'font-size:13px !important',
        'font-weight:600 !important',
        'line-height:1.4 !important',
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif !important',
        'box-shadow:' + (isLight ? '0 8px 24px rgba(6,13,26,0.16)' : '0 8px 24px rgba(0,0,0,0.45)') + ' !important',
        'backdrop-filter:blur(6px) !important',
        '-webkit-backdrop-filter:blur(6px) !important',
        'pointer-events:none !important',
        'opacity:1 !important',
        'transition:opacity 0.18s ease, transform 0.18s cubic-bezier(0.22, 1, 0.36, 1) !important'
      ].join(';');
      if (dcToastTimer) clearTimeout(dcToastTimer);
      dcToastTimer = setTimeout(function () {
        if (!existing) return;
        existing.style.opacity = '0';
        existing.style.transform = 'translateX(-50%) translateY(6px)';
        setTimeout(function () {
          if (existing && existing.parentNode && existing.style.opacity === '0') {
            existing.remove();
          }
        }, 200);
      }, 2200);
    } catch (e) {}
  }

  function syncToggleBtn(chk) {
    if (!chk) return;
    var label = chk.closest ? chk.closest('.dc-toggle-btn') : chk.parentNode;
    if (!label) return;
    var on = !!chk.checked;
    if (on) label.classList.add('is-on');
    else label.classList.remove('is-on');
    var txtEl = label.querySelector('.dc-toggle-text');
    if (txtEl) {
      var onText = label.getAttribute('data-on') || '开启';
      var offText = label.getAttribute('data-off') || '关闭';
      txtEl.textContent = on ? onText : offText;
    }
  }

  function parseTagChips(str) {
    var seen = {};
    return String(str === undefined || str === null ? '' : str)
      .split(/[,，、\s]+/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) {
        if (!s) return false;
        var k = s.toLowerCase();
        if (seen[k]) return false;
        seen[k] = true;
        return true;
      });
  }

  var tagModalState = {
    hiddenId: '',
    boxId: '',
    configKey: ''
  };

  function renderTagChips(hiddenId, boxId, configKey) {
    var hidden = doc.getElementById(hiddenId);
    var box = doc.getElementById(boxId);
    if (!hidden || !box) return;
    box.innerHTML = '';
    var tags = parseTagChips(hidden.value);
    hidden.value = tags.join(', ');
    if (!tags.length) {
      var emptySpan = doc.createElement('span');
      emptySpan.className = 'dc-tag-empty';
      emptySpan.textContent = (configKey === 'setting_bubbleTags') ? '默认 content' : '留空 = 不忽略';
      box.appendChild(emptySpan);
      return;
    }
    tags.forEach(function (tag) {
      var chip = doc.createElement('span');
      chip.className = 'dc-tag-chip';
      var textSpan = doc.createElement('span');
      textSpan.textContent = tag;
      var delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'dc-tag-chip-del';
      delBtn.setAttribute('aria-label', '删除 ' + tag);
      delBtn.textContent = '×';
      delBtn.onclick = function (e) {
        e.stopPropagation();
        var next = parseTagChips(hidden.value).filter(function (t) { return t.toLowerCase() !== tag.toLowerCase(); });
        hidden.value = next.join(', ');
        renderTagChips(hiddenId, boxId, configKey);
        setConfigVal(configKey, hidden.value);
        pulseRefreshBtn();
      };
      chip.appendChild(textSpan);
      chip.appendChild(delBtn);
      box.appendChild(chip);
    });
  }

  function openTagAddModal(hiddenId, boxId, configKey, titleText) {
    tagModalState.hiddenId = hiddenId;
    tagModalState.boxId = boxId;
    tagModalState.configKey = configKey;
    var modal = doc.getElementById('dc-tag-modal');
    var titleEl = doc.getElementById('dc-tag-modal-title');
    var inputEl = doc.getElementById('dc-tag-modal-input');
    if (!modal || !inputEl) return;
    if (titleEl) titleEl.textContent = titleText || '添加标签';
    inputEl.value = '';
    modal.style.display = 'flex';
    syncModalDepth();
    setTimeout(function () {
      try { inputEl.focus(); } catch (e) {}
    }, 30);
  }

  function setupTagInput(hiddenId, boxId, addBtnId, configKey, modalTitle) {
    var addBtn = doc.getElementById(addBtnId);
    if (addBtn) {
      addBtn.onclick = function () {
        openTagAddModal(hiddenId, boxId, configKey, modalTitle);
      };
    }
    renderTagChips(hiddenId, boxId, configKey);
  }

  function setupTagModalEvents() {
    var modal = doc.getElementById('dc-tag-modal');
    var inputEl = doc.getElementById('dc-tag-modal-input');
    var cancelBtn = doc.getElementById('dc-tag-modal-cancel');
    var confirmBtn = doc.getElementById('dc-tag-modal-confirm');
    if (!modal || !inputEl || !cancelBtn || !confirmBtn) return;

    function closeModal() {
      modal.style.display = 'none';
      syncModalDepth();
    }

    function submitModal() {
      var raw = inputEl.value.trim();
      var toAdd = parseTagChips(raw);
      if (!toAdd.length) {
        shakeError(inputEl);
        inputEl.focus();
        showToast('请输入标签名称');
        return;
      }
      var hidden = doc.getElementById(tagModalState.hiddenId);
      if (hidden) {
        var prev = hidden.value;
        var merged = parseTagChips(prev + ', ' + toAdd.join(', '));
        hidden.value = merged.join(', ');
        renderTagChips(tagModalState.hiddenId, tagModalState.boxId, tagModalState.configKey);
        if (hidden.value !== prev) {
          setConfigVal(tagModalState.configKey, hidden.value);
          pulseRefreshBtn();
          showToast('已添加标签');
        } else {
          showToast('标签已存在');
        }
      }
      closeModal();
    }

    cancelBtn.onclick = closeModal;
    confirmBtn.onclick = submitModal;
    modal.onclick = function (e) {
      if (e.target === modal) closeModal();
    };
    inputEl.onkeydown = function (e) {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        submitModal();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
      }
    };
  }

  function pulseRefreshBtn() {
    var btn = doc.getElementById('dc-refresh-btn');
    if (!btn) return;
    btn.classList.remove('dc-pulse');
    void btn.offsetWidth;
    btn.classList.add('dc-pulse');
  }

  function shakeError(el) {
    if (!el) return;
    el.classList.remove('dc-error-shake');
    void el.offsetWidth;
    el.classList.add('dc-error-shake');
    setTimeout(function () {
      if (el) el.classList.remove('dc-error-shake');
    }, 380);
  }

  function syncModalDepth() {
    var panelBox = doc.getElementById('dc-panel-box');
    var subModal = doc.getElementById('dc-sub-modal');
    var subBox = doc.getElementById('dc-sub-box');
    var cropModal = doc.getElementById('dc-crop-modal');
    var gridModal = doc.getElementById('dc-grid-crop-modal');
    var tagModal = doc.getElementById('dc-tag-modal');
    var subOpen = !!(subModal && subModal.style.display === 'flex');
    var cropOpen = !!((cropModal && cropModal.style.display === 'flex') || (gridModal && gridModal.style.display === 'flex'));
    var tagOpen = !!(tagModal && tagModal.style.display === 'flex');
    if (panelBox) {
      if (subOpen || cropOpen || tagOpen) panelBox.classList.add('dc-bg-recessed');
      else panelBox.classList.remove('dc-bg-recessed');
    }
    if (subBox) {
      if (cropOpen) subBox.classList.add('dc-bg-recessed');
      else subBox.classList.remove('dc-bg-recessed');
    }
  }

  function syncTabIndicator(immediate) {
    var tabsWrap = doc.getElementById('dc-p-tabs');
    var ind = doc.getElementById('dc-tab-indicator');
    if (!tabsWrap || !ind) return;
    var active = tabsWrap.querySelector('.dc-p-tab-btn.active');
    if (!active) return;
    if (immediate) {
      var prev = ind.style.transition;
      ind.style.transition = 'none';
      ind.style.width = active.offsetWidth + 'px';
      ind.style.transform = 'translateX(' + active.offsetLeft + 'px)';
      void ind.offsetWidth;
      ind.style.transition = prev;
    } else {
      ind.style.width = active.offsetWidth + 'px';
      ind.style.transform = 'translateX(' + active.offsetLeft + 'px)';
    }
  }

  function flushPendingFontUrl() {
    try {
      var fontUrlInput = doc.getElementById('dc-font-url');
      if (fontUrlInput) {
        setConfigVal('font_url', fontUrlInput.value.trim());
      }
    } catch (e) {}
  }

  function triggerRestyle(showTip) {
    // 刷新时顺便把尚未落盘的字体 URL 同步写入，并统一应用当前全局字体
    flushPendingFontUrl();
    try {
      var metaMode = readConfigMeta().font_mode || 'default';
      applyFontByMode(metaMode);
    } catch (e) {}
    try { window.dispatchEvent(new CustomEvent('dc:restyle')); } catch (e) {}
    try {
      if (mainWin && mainWin !== window) mainWin.dispatchEvent(new CustomEvent('dc:restyle'));
    } catch (e) {}
    try {
      var iframes = doc.querySelectorAll('iframe');
      iframes.forEach(function (f) {
        try {
          if (f.contentWindow) f.contentWindow.dispatchEvent(new CustomEvent('dc:restyle'));
        } catch (e) {}
      });
    } catch (e) {}
    try {
      localStorage.setItem('dc_restyle_trigger', String(Date.now()));
    } catch (e) {}
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        var bc = new BroadcastChannel('dc_bubble_channel');
        bc.postMessage('restyle');
      }
    } catch (e) {}

    if (showTip) {
      showToast('气泡消息与样式已应用刷新');
    }
  }

  function hslToHex(h, s, l) {
    l /= 100;
    var a = s * Math.min(l, 1 - l) / 100;
    var f = function (n) {
      var k = (n + h / 30) % 12;
      var color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return '#' + f(0) + f(8) + f(4);
  }

  function hexToHsl(hex) {
    var clean = hex.replace('#', '').trim();
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    if (clean.length !== 6) return null;
    var r = parseInt(clean.slice(0, 2), 16) / 255;
    var g = parseInt(clean.slice(2, 4), 16) / 255;
    var b = parseInt(clean.slice(4, 6), 16) / 255;
    if (isNaN(r) || isNaN(g) || isNaN(b)) return null;

    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h, s, l = (max + min) / 2;

    if (max === min) {
      h = s = 0;
    } else {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return {
      h: Math.round(h * 360),
      s: Math.round(s * 100),
      l: Math.round(l * 100)
    };
  }

  // 面板内 HTML 拼接统一转义，防止角色名中的特殊字符（如 " < > &）破坏列表结构
  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // 头像临时链接缓存（key = alias|updatedAt）：同一头像只创建一次链接，避免反复刷新列表时堆积内存
  var gridBlobUrlCache = {};

  // 拖拽裁剪的全局监听器只绑一次（绑在 document 上，不会随面板重建而消失）
  var cropperEventsBound = false;
  var gridCropperEventsBound = false;

  // 九宫格 3×3 默认顺序（1:1 正方形）：「静」在第一格，从左到右、从上到下
  var GRID_CROP_SIZE = 270;
  var GRID_CROP_SLOTS = [
    { id: 'calm', name: '静' },
    { id: 'joy', name: '喜' },
    { id: 'anger', name: '怒' },
    { id: 'shy', name: '羞' },
    { id: 'worry', name: '忧' },
    { id: 'thought', name: '思' },
    { id: 'sadness', name: '悲' },
    { id: 'fear', name: '恐' },
    { id: 'surprise', name: '惊' }
  ];

  var gridCropState = {
    img: null,
    scale: 1,
    minScale: 1,
    insetPct: 0,
    offsetX: 0,
    offsetY: 0,
    isDragging: false,
    startX: 0,
    startY: 0
  };

  var cropState = {
    img: null,
    scale: 1,
    minScale: 1,
    offsetX: 0,
    offsetY: 0,
    isDragging: false,
    startX: 0,
    startY: 0,
    callback: null
  };

  // 除默认表情「静」(calm，直接使用 imageBlob) 外的 8 个差分表情（面板抽屉栏 2 行 × 4 列）
  var EXPR_DIFF_LIST = [
    { id: 'joy', name: '喜' },
    { id: 'anger', name: '怒' },
    { id: 'shy', name: '羞' },
    { id: 'worry', name: '忧' },
    { id: 'thought', name: '思' },
    { id: 'sadness', name: '悲' },
    { id: 'fear', name: '恐' },
    { id: 'surprise', name: '惊' }
  ];

  // 二级弹窗内头像与差分预览的临时 Blob URL 缓存，切换或关闭时释放
  var subModalPreviewUrls = {};

  var LIST_TITLE_NPC = '已配置角色列表（点击可修改）';
  var LIST_TITLE_USER = '已配置用户列表（点击可修改）';

  var editCharState = {
    isUserMode: false,
    originalAlias: '',
    imageBlob: null,
    expressions: {},
    pendingCropTarget: 'calm',
    hsl: { h: 210, s: 80, l: 60 }
  };

  function injectUI() {
    var existingWrap = doc.getElementById('dc-panel-root-wrap');
    if (existingWrap) existingWrap.remove();
    var existingStyle = doc.getElementById('dc-panel-styles');
    if (existingStyle) existingStyle.remove();

    var style = doc.createElement('style');
    style.id = 'dc-panel-styles';
    style.innerHTML = [
      /* Relay 设计规范 · 单一强调色 iris + Base-4 间距圆角（8/10/14）+ 4 档字号（16/14/13/12）
         字体采用系统默认无衬线栈，零额外下载。默认为深色主题，挂 .dc-theme-light 切换至浅色。 */
      '#dc-panel-root-wrap { --p-overlay: rgba(6, 13, 26, 0.72); --p-bg: #0B0F17; --p-card: #141A26; --p-inset: #0F141F; --p-chip-bg: #1E2636; --p-line: rgba(240, 243, 248, 0.09); --p-line-strong: rgba(240, 243, 248, 0.16); --p-ink: #F0F3F8; --p-muted: #8A94A6; --p-accent: #7B61FF; --p-accent-hover: #6B4FF5; --p-accent-active: #5B3DF5; --p-accent-fg: #FFFFFF; --p-accent-soft: rgba(123, 97, 255, 0.16); --p-btn-bg: #1B2333; --p-btn-hover: #242E42; --p-track: #263042; --p-scroll-track: rgba(240, 243, 248, 0.06); --p-danger: #F2555A; --p-shadow: 0 24px 56px rgba(0, 0, 0, 0.60); --p-r-btn: 8px; --p-r-card: 10px; --p-r-panel: 14px; --p-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important; width: 100vw !important; height: 100vh !important; height: 100dvh !important; background: var(--p-overlay) !important; backdrop-filter: blur(6px) !important; -webkit-backdrop-filter: blur(6px) !important; z-index: 9999999 !important; display: none; justify-content: center !important; align-items: center !important; padding: 16px !important; box-sizing: border-box !important; margin: 0 !important; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif !important; }',
      '#dc-panel-root-wrap.dc-theme-light { --p-overlay: rgba(6, 13, 26, 0.36); --p-bg: #F8FAFE; --p-card: #ECEFF3; --p-inset: #FFFFFF; --p-chip-bg: #E5E9F0; --p-line: rgba(6, 13, 26, 0.10); --p-line-strong: rgba(6, 13, 26, 0.18); --p-ink: #060D1A; --p-muted: #515B6C; --p-accent: #5B3DF5; --p-accent-hover: #4A2EE0; --p-accent-active: #3C22C2; --p-accent-fg: #FFFFFF; --p-accent-soft: rgba(91, 61, 245, 0.10); --p-btn-bg: #FFFFFF; --p-btn-hover: #E2E6EC; --p-track: #D4DAE3; --p-scroll-track: rgba(6, 13, 26, 0.06); --p-danger: #DC2626; --p-shadow: 0 20px 48px rgba(6, 13, 26, 0.16); }',
      '#dc-panel-box { position: relative !important; margin: auto !important; width: 100% !important; max-width: 560px !important; height: 640px !important; max-height: 88vh !important; max-height: 88dvh !important; min-height: 0 !important; background: var(--p-bg) !important; border: 1px solid var(--p-line) !important; border-radius: var(--p-r-panel) !important; box-shadow: var(--p-shadow) !important; color: var(--p-ink) !important; display: flex !important; flex-direction: column !important; overflow: hidden !important; box-sizing: border-box !important; transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), filter 0.22s ease !important; transform-origin: center center !important; }',
      '.dc-bg-recessed { transform: scale(0.97) !important; filter: blur(2px) !important; pointer-events: none !important; }',
      '.dc-p-header { padding: 16px !important; background: var(--p-bg) !important; display: flex !important; align-items: center !important; justify-content: space-between !important; border-bottom: 1px solid var(--p-line) !important; flex-shrink: 0 !important; }',
      '.dc-p-title { font-weight: 700 !important; font-size: 16px !important; letter-spacing: -0.01em !important; color: var(--p-ink) !important; }',
      '.dc-p-actions { display: flex !important; align-items: center !important; gap: 8px !important; }',
      '.dc-p-btn-refresh { position: relative !important; width: 32px !important; height: 32px !important; border-radius: var(--p-r-btn) !important; background: transparent !important; border: 1px solid transparent !important; color: var(--p-muted) !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; transition: all 0.15s ease !important; padding: 0 !important; }',
      '.dc-p-btn-refresh:hover { background: var(--p-accent-soft) !important; color: var(--p-accent) !important; border-color: var(--p-accent) !important; }',
      '.dc-p-btn-refresh:active { transform: scale(0.97) !important; }',
      '@keyframes dc-refresh-pulse { 0% { box-shadow: 0 0 0 0 var(--p-accent); transform: scale(1); } 45% { box-shadow: 0 0 0 6px transparent; transform: scale(1.08); } 100% { box-shadow: 0 0 0 0 transparent; transform: scale(1); } }',
      '.dc-p-btn-refresh.dc-pulse { animation: dc-refresh-pulse 0.45s cubic-bezier(0.22, 1, 0.36, 1) !important; color: var(--p-accent) !important; border-color: var(--p-accent) !important; }',
      '.dc-p-btn-close { width: 32px !important; height: 32px !important; border-radius: var(--p-r-btn) !important; background: transparent !important; border: 1px solid transparent !important; color: var(--p-muted) !important; font-size: 20px !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; transition: all 0.15s ease !important; line-height: 1 !important; padding: 0 !important; }',
      '.dc-p-btn-close:hover { background: var(--p-danger) !important; color: #FFFFFF !important; }',
      '.dc-p-btn-close:active { transform: scale(0.97) !important; }',
      '.dc-p-tabs { position: relative !important; display: flex !important; background: var(--p-bg) !important; border-bottom: 1px solid var(--p-line) !important; padding: 0 12px !important; gap: 4px !important; flex-shrink: 0 !important; overflow-x: auto !important; scrollbar-width: none !important; }',
      '.dc-p-tabs::-webkit-scrollbar { display: none !important; }',
      '.dc-p-tab-btn { position: relative !important; flex: 1 1 0 !important; padding: 12px 8px !important; text-align: center !important; background: none !important; border: none !important; color: var(--p-muted) !important; font-size: 13px !important; font-weight: 600 !important; cursor: pointer !important; border-bottom: 2px solid transparent !important; white-space: nowrap !important; transition: color 0.15s ease !important; }',
      '.dc-p-tab-btn:hover { color: var(--p-ink) !important; }',
      '.dc-p-tab-btn.active { color: var(--p-accent) !important; font-weight: 700 !important; }',
      '.dc-p-tab-indicator { position: absolute !important; bottom: 0 !important; left: 0 !important; height: 2px !important; background: var(--p-accent) !important; border-radius: 2px 2px 0 0 !important; pointer-events: none !important; transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), width 0.24s cubic-bezier(0.22, 1, 0.36, 1) !important; will-change: transform, width !important; }',
      '.dc-p-content { padding: 16px 8px 24px 16px !important; overflow-y: scroll !important; scrollbar-gutter: stable !important; overflow-x: hidden !important; -webkit-overflow-scrolling: touch !important; display: flex !important; flex-direction: column !important; gap: 12px !important; font-size: 13px !important; color: var(--p-ink) !important; flex: 1 1 auto !important; min-height: 0 !important; max-height: calc(85vh - 90px) !important; max-height: calc(85dvh - 90px) !important; box-sizing: border-box !important; scrollbar-width: thin !important; scrollbar-color: var(--p-accent) var(--p-scroll-track) !important; }',
      '.dc-p-content > * { flex-shrink: 0 !important; min-height: min-content !important; }',
      '#dc-panel-root-wrap .dc-p-content::-webkit-scrollbar, #dc-panel-box .dc-p-content::-webkit-scrollbar, .dc-p-content::-webkit-scrollbar { width: 8px !important; }',
      '#dc-panel-root-wrap .dc-p-content::-webkit-scrollbar-track, #dc-panel-box .dc-p-content::-webkit-scrollbar-track, .dc-p-content::-webkit-scrollbar-track { background: var(--p-scroll-track) !important; border-radius: 4px !important; margin: 4px 0 !important; }',
      '#dc-panel-root-wrap .dc-p-content::-webkit-scrollbar-thumb, #dc-panel-box .dc-p-content::-webkit-scrollbar-thumb, #dc-panel-root-wrap .dc-p-content::-webkit-scrollbar-thumb:vertical, #dc-panel-box .dc-p-content::-webkit-scrollbar-thumb:vertical, .dc-p-content::-webkit-scrollbar-thumb, .dc-p-content::-webkit-scrollbar-thumb:vertical { background: var(--p-accent) !important; background-color: var(--p-accent) !important; border-radius: 4px !important; border: none !important; box-shadow: none !important; min-height: 40px !important; }',
      '#dc-panel-root-wrap .dc-p-content::-webkit-scrollbar-thumb:hover, #dc-panel-box .dc-p-content::-webkit-scrollbar-thumb:hover, #dc-panel-root-wrap .dc-p-content::-webkit-scrollbar-thumb:vertical:hover, #dc-panel-box .dc-p-content::-webkit-scrollbar-thumb:vertical:hover, .dc-p-content::-webkit-scrollbar-thumb:hover, .dc-p-content::-webkit-scrollbar-thumb:vertical:hover { background: var(--p-accent-hover) !important; background-color: var(--p-accent-hover) !important; }',
      '.dc-p-content.dc-hidden { display: none !important; }',
      '.dc-card { background: var(--p-card) !important; border-radius: var(--p-r-card) !important; padding: 12px 16px !important; display: flex !important; flex-direction: column !important; gap: 12px !important; border: 1px solid var(--p-line) !important; flex-shrink: 0 !important; min-height: min-content !important; }',
      '.dc-name-row { background: var(--p-card) !important; border-radius: var(--p-r-card) !important; padding: 8px 12px !important; display: flex !important; flex-direction: row !important; align-items: center !important; gap: 8px !important; border: 1px solid var(--p-line) !important; flex-shrink: 0 !important; }',
      '#dc-char-name-input { flex: 1 1 auto !important; min-width: 0 !important; height: 32px !important; padding: 4px 12px !important; }',
      '.dc-sub-card { background: var(--p-inset) !important; border-radius: var(--p-r-card) !important; padding: 12px !important; display: flex !important; flex-direction: column !important; gap: 8px !important; border: 1px solid var(--p-line) !important; }',
      '.dc-label { font-weight: 600 !important; color: var(--p-ink) !important; font-size: 13px !important; }',
      '.dc-muted { color: var(--p-muted) !important; font-size: 12px !important; }',
      '.dc-val-label { font-family: var(--p-mono) !important; font-variant-numeric: tabular-nums !important; font-size: 12px !important; font-weight: 600 !important; color: var(--p-ink) !important; min-width: 44px !important; text-align: right !important; }',
      '.dc-input-row { display: flex !important; gap: 8px !important; align-items: center !important; flex-wrap: wrap !important; }',
      '.dc-input { flex: 1 1 180px !important; min-width: 0 !important; margin: 0 !important; background: var(--p-inset) !important; border: 1px solid var(--p-line-strong) !important; border-radius: var(--p-r-btn) !important; padding: 8px 12px !important; color: var(--p-ink) !important; font-size: 13px !important; box-sizing: border-box !important; outline: none !important; transition: border-color 0.15s ease, box-shadow 0.15s ease !important; }',
      '.dc-input:focus, .dc-select:focus { border-color: var(--p-accent) !important; box-shadow: 0 0 0 2px var(--p-accent-soft) !important; }',
  /* 全局字体那一行：三格固定布局。
     · 全部强制 height: 36px + margin: 0，防止宿主全局 CSS 给 input/select 加不同外边距导致不在同一水平线；
     · 下拉自带单色 SVG 箭头并固定 72px 宽，消除移动端原生箭头消失留下的空白；
     · 中间那格（输入框 / 选择按钮）在两种模式下都吃满剩余宽度。 */
  '#dc-font-mode { flex: 0 0 72px !important; width: 72px !important; height: 36px !important; margin: 0 !important; padding: 0 24px 0 12px !important; line-height: 34px !important; -webkit-appearance: none !important; appearance: none !important; background-color: var(--p-inset) !important; background-image: url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%238A94A6\' stroke-width=\'2.5\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpolyline points=\'6 9 12 15 18 9\'/%3E%3C/svg%3E") !important; background-repeat: no-repeat !important; background-position: right 8px center !important; background-size: 12px 12px !important; cursor: pointer !important; }',
  '#dc-panel-root-wrap.dc-theme-light #dc-font-mode { background-image: url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%23515B6C\' stroke-width=\'2.5\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpolyline points=\'6 9 12 15 18 9\'/%3E%3C/svg%3E") !important; }',
  '#dc-font-url { flex: 1 1 auto !important; min-width: 0 !important; height: 36px !important; margin: 0 !important; padding: 0 12px !important; line-height: 34px !important; }',
  '#dc-font-choose-btn { flex: 1 1 auto !important; min-width: 0 !important; height: 36px !important; margin: 0 !important; padding: 0 12px !important; font-size: 13px !important; line-height: 34px !important; text-align: center !important; }',
  '#dc-font-clear-btn { height: 36px !important; margin: 0 !important; }',
      '.dc-select { flex: 1 1 180px !important; min-width: 0 !important; margin: 0 !important; padding: 8px 32px 8px 12px !important; color: var(--p-ink) !important; font-size: 13px !important; box-sizing: border-box !important; outline: none !important; border: 1px solid var(--p-line-strong) !important; border-radius: var(--p-r-btn) !important; -webkit-appearance: none !important; appearance: none !important; background-color: var(--p-inset) !important; background-image: url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%238A94A6\' stroke-width=\'2.5\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpolyline points=\'6 9 12 15 18 9\'/%3E%3C/svg%3E") !important; background-repeat: no-repeat !important; background-position: right 12px center !important; background-size: 12px 12px !important; cursor: pointer !important; transition: border-color 0.15s ease, box-shadow 0.15s ease !important; }',
      '#dc-panel-root-wrap.dc-theme-light .dc-select { background-image: url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%23515B6C\' stroke-width=\'2.5\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpolyline points=\'6 9 12 15 18 9\'/%3E%3C/svg%3E") !important; }',
      '.dc-btn-add-primary { width: 100% !important; max-width: 320px !important; margin: 0 auto !important; background: var(--p-accent) !important; color: var(--p-accent-fg) !important; border: none !important; border-radius: var(--p-r-btn) !important; padding: 12px 16px !important; font-weight: 700 !important; font-size: 14px !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; gap: 8px !important; transition: background-color 0.15s ease, transform 0.1s ease !important; }',
      '.dc-btn-add-primary:hover { background: var(--p-accent-hover) !important; }',
      '.dc-btn-add-primary:active { background: var(--p-accent-active) !important; transform: scale(0.97) !important; }',
      '.dc-btn-primary { background: var(--p-accent) !important; color: var(--p-accent-fg) !important; border: none !important; border-radius: var(--p-r-btn) !important; padding: 10px 16px !important; font-weight: 700 !important; font-size: 14px !important; cursor: pointer !important; white-space: nowrap !important; transition: background-color 0.15s ease, transform 0.1s ease !important; }',
      '.dc-btn-primary:hover { background: var(--p-accent-hover) !important; }',
      '.dc-btn-primary:active { background: var(--p-accent-active) !important; transform: scale(0.97) !important; }',
      '.dc-btn-secondary { background: var(--p-btn-bg) !important; color: var(--p-ink) !important; border: 1px solid var(--p-line-strong) !important; border-radius: var(--p-r-btn) !important; padding: 6px 12px !important; font-size: 12px !important; font-weight: 600 !important; cursor: pointer !important; white-space: nowrap !important; transition: background-color 0.15s ease, transform 0.1s ease !important; }',
      '.dc-btn-secondary:hover { background: var(--p-btn-hover) !important; }',
      '.dc-btn-secondary:active { transform: scale(0.97) !important; }',
      '.dc-avatar-grid { display: grid !important; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)) !important; gap: 8px !important; }',
      '.dc-avatar-card { background: var(--p-card) !important; border-radius: var(--p-r-card) !important; padding: 12px !important; display: flex !important; flex-direction: column !important; align-items: center !important; gap: 8px !important; border: 1px solid var(--p-line) !important; cursor: pointer !important; transition: border-color 0.15s ease !important; position: relative !important; }',
      '.dc-avatar-card:hover { border-color: var(--p-accent) !important; }',
      '.dc-avatar-img { width: 48px !important; height: 48px !important; object-fit: cover !important; background: var(--p-inset) !important; border-radius: var(--p-r-card) !important; }',
      '.dc-avatar-placeholder-card { width: 48px !important; height: 48px !important; border-radius: var(--p-r-card) !important; display: flex !important; align-items: center !important; justify-content: center !important; font-weight: 700 !important; font-size: 16px !important; color: #FFFFFF !important; }',
      '.dc-avatar-name { font-weight: 600 !important; font-size: 12px !important; color: var(--p-ink) !important; text-align: center !important; word-break: break-all !important; }',
      '.dc-color-dot { width: 8px !important; height: 8px !important; border-radius: 50% !important; display: inline-block !important; margin-left: 4px !important; }',
      '.dc-btn-del { position: absolute !important; top: 4px !important; right: 4px !important; width: 18px !important; height: 18px !important; border-radius: 50% !important; background: var(--p-inset) !important; border: 1px solid var(--p-line) !important; color: var(--p-muted) !important; font-size: 13px !important; line-height: 1 !important; display: flex !important; align-items: center !important; justify-content: center !important; cursor: pointer !important; padding: 0 !important; transition: all 0.15s ease !important; }',
      '.dc-btn-del:hover { background: var(--p-danger) !important; border-color: var(--p-danger) !important; color: #FFFFFF !important; }',
      '.dc-slider-row { display: flex !important; align-items: center !important; justify-content: space-between !important; gap: 12px !important; flex-wrap: wrap !important; }',
      '.dc-slider-preview { width: 40px !important; height: 40px !important; border-radius: 25%; background: var(--p-accent) !important; display: flex !important; align-items: center !important; justify-content: center !important; color: var(--p-accent-fg) !important; font-weight: 700 !important; flex-shrink: 0 !important; font-size: 12px !important; }',
      '#dc-panel-root-wrap input[type="range"] { -webkit-appearance: none !important; appearance: none !important; background: var(--p-track) !important; height: 6px !important; border-radius: 4px !important; outline: none !important; }',
      '#dc-panel-root-wrap input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none !important; width: 16px !important; height: 16px !important; border-radius: 50% !important; background: var(--p-accent) !important; border: 2px solid var(--p-bg) !important; cursor: pointer !important; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25) !important; transition: background-color 0.1s ease !important; }',
      '#dc-panel-root-wrap input[type="range"]::-webkit-slider-thumb:hover { background: var(--p-accent-hover) !important; }',
      '#dc-panel-root-wrap input[type="range"]::-moz-range-thumb { width: 16px !important; height: 16px !important; border-radius: 50% !important; background: var(--p-accent) !important; border: 2px solid var(--p-bg) !important; cursor: pointer !important; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25) !important; }',
      '#dc-panel-root-wrap input[type="range"]::-moz-range-thumb:hover { background: var(--p-accent-hover) !important; }',
      '#dc-panel-root-wrap input[type="checkbox"] { accent-color: var(--p-accent) !important; }',
      '.dc-toggle-btn { position: relative !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; min-width: 56px !important; height: 28px !important; padding: 0 12px !important; margin: 0 !important; border-radius: var(--p-r-btn) !important; background: var(--p-btn-bg) !important; border: 1px solid var(--p-line-strong) !important; color: var(--p-muted) !important; font-size: 12px !important; font-weight: 600 !important; line-height: 1 !important; cursor: pointer !important; user-select: none !important; box-sizing: border-box !important; transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.1s ease !important; }',
      '.dc-toggle-btn:hover { background: var(--p-btn-hover) !important; color: var(--p-ink) !important; }',
      '.dc-toggle-btn:active { transform: scale(0.96) !important; }',
      '.dc-toggle-btn.is-on { background: var(--p-accent) !important; border-color: var(--p-accent) !important; color: var(--p-accent-fg) !important; }',
      '.dc-toggle-btn.is-on:hover { background: var(--p-accent-hover) !important; border-color: var(--p-accent-hover) !important; color: var(--p-accent-fg) !important; }',
      '.dc-toggle-btn:focus-within { box-shadow: 0 0 0 2px var(--p-accent-soft) !important; border-color: var(--p-accent) !important; }',
      '.dc-toggle-native { position: absolute !important; opacity: 0 !important; width: 0 !important; height: 0 !important; margin: 0 !important; pointer-events: none !important; }',
      '.dc-field-group { display: flex !important; flex-direction: column !important; gap: 8px !important; }',
      '.dc-tag-head { display: flex !important; align-items: center !important; justify-content: space-between !important; gap: 8px !important; }',
      '.dc-tag-add-btn { min-width: 56px !important; height: 28px !important; padding: 0 12px !important; font-size: 12px !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; box-sizing: border-box !important; }',
      '.dc-tag-input-box { width: 100% !important; min-height: 38px !important; padding: 6px 8px !important; margin: 0 !important; background: var(--p-inset) !important; border: 1px solid var(--p-line-strong) !important; border-radius: var(--p-r-btn) !important; display: flex !important; flex-wrap: wrap !important; align-items: center !important; gap: 6px !important; box-sizing: border-box !important; }',
      '.dc-tag-empty { font-size: 12px !important; color: var(--p-muted) !important; opacity: 0.72 !important; line-height: 24px !important; padding: 0 4px !important; }',
      '.dc-tag-chip { display: inline-flex !important; align-items: center !important; gap: 4px !important; height: 26px !important; padding: 0 5px 0 10px !important; border-radius: var(--p-r-card) !important; background: var(--p-chip-bg) !important; border: 1px solid var(--p-line) !important; color: var(--p-ink) !important; font-size: 12px !important; font-weight: 500 !important; line-height: 1 !important; white-space: nowrap !important; box-sizing: border-box !important; }',
      '.dc-tag-chip-del { display: inline-flex !important; align-items: center !important; justify-content: center !important; width: 16px !important; height: 16px !important; padding: 0 !important; margin: 0 !important; border: none !important; border-radius: 50% !important; background: transparent !important; color: var(--p-muted) !important; font-size: 13px !important; line-height: 1 !important; cursor: pointer !important; transition: background-color 0.12s ease, color 0.12s ease !important; }',
      '.dc-tag-chip-del:hover { background: var(--p-danger) !important; color: #FFFFFF !important; }',
      '#dc-tag-modal { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important; width: 100vw !important; height: 100vh !important; height: 100dvh !important; background: var(--p-overlay) !important; backdrop-filter: blur(4px) !important; -webkit-backdrop-filter: blur(4px) !important; z-index: 10000001 !important; display: none; align-items: center !important; justify-content: center !important; padding: 16px !important; box-sizing: border-box !important; }',
      '#dc-tag-modal-box { position: relative !important; margin: auto !important; width: 100% !important; max-width: 320px !important; background: var(--p-bg) !important; border-radius: var(--p-r-panel) !important; padding: 16px !important; display: flex !important; flex-direction: column !important; gap: 12px !important; border: 1px solid var(--p-line) !important; box-shadow: var(--p-shadow) !important; box-sizing: border-box !important; color: var(--p-ink) !important; }',
      '#dc-tag-modal-input { flex: none !important; width: 100% !important; height: 36px !important; }',
      '#dc-tag-modal-cancel, #dc-tag-modal-confirm { height: 34px !important; padding: 0 16px !important; font-size: 13px !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; box-sizing: border-box !important; }',
      '.dc-hsl-wrap { display: flex !important; flex-direction: column !important; gap: 8px !important; background: var(--p-inset) !important; padding: 12px !important; border-radius: var(--p-r-card) !important; border: 1px solid var(--p-line) !important; }',
      '.dc-hsl-row { display: flex !important; align-items: center !important; gap: 8px !important; font-size: 12px !important; color: var(--p-muted) !important; }',
      '.dc-hsl-row span { min-width: 40px !important; }',
      '#dc-panel-root-wrap .dc-hsl-wrap input[type="range"] { background: var(--p-track) !important; }',
      '.dc-slider-hue { height: 6px !important; border-radius: 4px !important; outline: none !important; }',
      '.dc-fold-header { display: flex !important; align-items: center !important; justify-content: space-between !important; cursor: pointer !important; user-select: none !important; color: var(--p-ink) !important; padding: 12px 16px !important; border-radius: var(--p-r-card) !important; }',
      '.dc-fold-header:hover { opacity: 0.88 !important; }',
      '.dc-fold-body { display: flex !important; flex-direction: column !important; gap: 12px !important; padding: 0 16px 16px !important; flex-shrink: 0 !important; min-height: min-content !important; }',
      '.dc-fold-body.dc-hidden { display: none !important; }',
      '#dc-sub-modal { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important; width: 100vw !important; height: 100vh !important; height: 100dvh !important; background: var(--p-overlay) !important; backdrop-filter: blur(4px) !important; -webkit-backdrop-filter: blur(4px) !important; z-index: 10000000 !important; display: none; align-items: center !important; justify-content: center !important; padding: 16px !important; box-sizing: border-box !important; }',
      '#dc-sub-box { position: relative !important; margin: auto !important; width: 100% !important; max-width: 420px !important; max-height: 90vh !important; max-height: 90dvh !important; min-height: 0 !important; background: var(--p-bg) !important; border-radius: var(--p-r-panel) !important; border: 1px solid var(--p-line) !important; box-shadow: var(--p-shadow) !important; display: flex !important; flex-direction: column !important; overflow: hidden !important; box-sizing: border-box !important; color: var(--p-ink) !important; transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), filter 0.22s ease !important; transform-origin: center center !important; }',
      '.dc-sub-header { padding: 12px 16px !important; background: var(--p-bg) !important; display: flex !important; align-items: center !important; justify-content: space-between !important; border-bottom: 1px solid var(--p-line) !important; flex-shrink: 0 !important; }',
      '.dc-sub-title { font-weight: 700 !important; font-size: 14px !important; color: var(--p-ink) !important; }',
      '.dc-sub-content { padding: 16px 8px 16px 16px !important; overflow-y: scroll !important; scrollbar-gutter: stable !important; overflow-x: hidden !important; -webkit-overflow-scrolling: touch !important; display: flex !important; flex-direction: column !important; gap: 12px !important; flex: 1 1 auto !important; min-height: 0 !important; max-height: calc(90vh - 56px) !important; max-height: calc(90dvh - 56px) !important; box-sizing: border-box !important; scrollbar-width: thin !important; scrollbar-color: var(--p-accent) var(--p-scroll-track) !important; }',
      '.dc-sub-content::-webkit-scrollbar { width: 8px !important; display: block !important; }',
      '.dc-sub-content::-webkit-scrollbar-track { background: var(--p-scroll-track) !important; border-radius: 4px !important; margin: 4px 0 !important; }',
      '.dc-sub-content::-webkit-scrollbar-thumb { background: var(--p-accent) !important; border-radius: 4px !important; }',
      '.dc-sub-content::-webkit-scrollbar-thumb:hover { background: var(--p-accent-hover) !important; }',
      '#dc-crop-modal { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important; width: 100vw !important; height: 100vh !important; height: 100dvh !important; background: var(--p-overlay) !important; backdrop-filter: blur(4px) !important; -webkit-backdrop-filter: blur(4px) !important; z-index: 10000001 !important; display: none; align-items: center !important; justify-content: center !important; padding: 16px !important; box-sizing: border-box !important; }',
      '#dc-crop-box { position: relative !important; margin: auto !important; width: 100% !important; max-width: 320px !important; background: var(--p-bg) !important; border-radius: var(--p-r-panel) !important; padding: 16px !important; display: flex !important; flex-direction: column !important; gap: 12px !important; border: 1px solid var(--p-line) !important; box-shadow: var(--p-shadow) !important; box-sizing: border-box !important; color: var(--p-ink) !important; }',
      '#dc-crop-canvas-wrap { width: 240px !important; height: 240px !important; margin: 0 auto !important; background: var(--p-card) !important; border-radius: var(--p-r-card) !important; overflow: hidden !important; position: relative !important; cursor: grab !important; border: 1px dashed var(--p-line-strong) !important; touch-action: none !important; }',
      '#dc-crop-canvas { width: 100% !important; height: 100% !important; display: block !important; }',
      '#dc-grid-crop-modal { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important; width: 100vw !important; height: 100vh !important; height: 100dvh !important; background: var(--p-overlay) !important; backdrop-filter: blur(4px) !important; -webkit-backdrop-filter: blur(4px) !important; z-index: 10000001 !important; display: none; align-items: center !important; justify-content: center !important; padding: 16px !important; box-sizing: border-box !important; }',
      '#dc-grid-crop-box { position: relative !important; margin: auto !important; width: 100% !important; max-width: 340px !important; background: var(--p-bg) !important; border-radius: var(--p-r-panel) !important; padding: 16px !important; display: flex !important; flex-direction: column !important; gap: 12px !important; border: 1px solid var(--p-line) !important; box-shadow: var(--p-shadow) !important; box-sizing: border-box !important; color: var(--p-ink) !important; }',
      '#dc-grid-crop-canvas-wrap { width: 270px !important; height: 270px !important; margin: 0 auto !important; background: var(--p-card) !important; border-radius: var(--p-r-card) !important; overflow: hidden !important; position: relative !important; cursor: grab !important; border: 1px solid var(--p-line-strong) !important; touch-action: none !important; }',
      '#dc-grid-crop-canvas-wrap:active { cursor: grabbing !important; }',
      '#dc-grid-crop-canvas { width: 100% !important; height: 100% !important; display: block !important; }',
      '.dc-expr-drawer { width: 100% !important; background: var(--p-inset) !important; border: 1px solid var(--p-line) !important; border-radius: var(--p-r-card) !important; flex-shrink: 0 !important; box-sizing: border-box !important; }',
      '.dc-expr-drawer-head { display: flex !important; align-items: center !important; justify-content: space-between !important; padding: 8px 12px !important; cursor: pointer !important; user-select: none !important; font-size: 12px !important; color: var(--p-ink) !important; }',
      '.dc-expr-drawer-head:hover { background: var(--p-accent-soft) !important; border-radius: var(--p-r-card) !important; }',
      '.dc-expr-drawer-body { display: grid !important; grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease !important; flex-shrink: 0 !important; }',
      '.dc-expr-drawer-body.dc-hidden { display: grid !important; grid-template-rows: 0fr; opacity: 0; pointer-events: none !important; }',
      '.dc-expr-drawer-inner { overflow: hidden !important; min-height: 0 !important; padding: 8px 12px 12px !important; transition: padding 0.24s cubic-bezier(0.22, 1, 0.36, 1) !important; }',
      '.dc-expr-drawer-body.dc-hidden .dc-expr-drawer-inner { padding-top: 0 !important; padding-bottom: 0 !important; }',
      '.dc-avatar-action-row { display: flex !important; align-items: center !important; justify-content: center !important; gap: 8px !important; flex-wrap: wrap !important; }',
      '.dc-expr-grid { display: grid !important; grid-template-columns: repeat(4, minmax(0, 1fr)) !important; gap: 8px !important; }',
      '.dc-expr-slot { display: flex !important; flex-direction: column !important; align-items: center !important; gap: 4px !important; cursor: pointer !important; position: relative !important; min-width: 0 !important; }',
      '.dc-expr-thumb { width: 100% !important; aspect-ratio: 1 / 1 !important; max-width: 56px !important; border-radius: var(--p-r-btn) !important; background: var(--p-card) !important; border: 1px dashed var(--p-line-strong) !important; display: flex !important; align-items: center !important; justify-content: center !important; overflow: hidden !important; color: var(--p-muted) !important; font-size: 18px !important; box-sizing: border-box !important; transition: border-color 0.15s ease, color 0.15s ease !important; }',
      '.dc-expr-slot.has-img .dc-expr-thumb { border-style: solid !important; border-color: var(--p-accent) !important; }',
      '.dc-expr-slot:hover .dc-expr-thumb { border-color: var(--p-accent) !important; color: var(--p-accent) !important; }',
      '.dc-expr-thumb img { width: 100% !important; height: 100% !important; object-fit: cover !important; display: block !important; }',
      '.dc-expr-label { font-size: 12px !important; font-weight: 600 !important; color: var(--p-muted) !important; line-height: 1.2 !important; }',
      '.dc-expr-slot.has-img .dc-expr-label { color: var(--p-ink) !important; }',
      '.dc-expr-del { position: absolute !important; top: -4px !important; right: 2px !important; width: 16px !important; height: 16px !important; border-radius: 50% !important; background: var(--p-inset) !important; color: var(--p-muted) !important; border: 1px solid var(--p-line-strong) !important; font-size: 11px !important; line-height: 1 !important; display: none; align-items: center !important; justify-content: center !important; cursor: pointer !important; padding: 0 !important; }',
      '.dc-expr-slot.has-img .dc-expr-del { display: flex !important; }',
      '.dc-expr-del:hover { background: var(--p-danger) !important; color: #FFFFFF !important; border-color: var(--p-danger) !important; }',
      '.dc-default-expr-badge { position: absolute !important; bottom: 0 !important; right: 0 !important; background: rgba(6, 13, 26, 0.80) !important; color: #FFFFFF !important; font-size: 10px !important; font-weight: 700 !important; padding: 1px 4px !important; border-top-left-radius: 4px !important; line-height: 1.2 !important; }',
      '.dc-rule-drawer-card { padding: 0 !important; gap: 0 !important; flex-shrink: 0 !important; }',
      '.dc-rule-drawer-inner { overflow: hidden !important; min-height: 0 !important; padding: 0 16px 16px !important; display: flex !important; flex-direction: column !important; gap: 12px !important; transition: padding 0.24s cubic-bezier(0.22, 1, 0.36, 1) !important; }',
      '.dc-expr-drawer-body.dc-hidden .dc-rule-drawer-inner { padding-top: 0 !important; padding-bottom: 0 !important; }',
      '.dc-rule-textarea { width: 100% !important; height: 240px !important; min-height: 200px !important; resize: none !important; line-height: 1.6 !important; font-size: 13px !important; padding: 12px !important; margin: 0 !important; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif !important; overflow-y: auto !important; scrollbar-gutter: stable !important; box-sizing: border-box !important; scrollbar-width: thin !important; scrollbar-color: var(--p-accent) var(--p-scroll-track) !important; }',
      '.dc-rule-actions { display: flex !important; align-items: center !important; justify-content: flex-end !important; gap: 8px !important; flex-shrink: 0 !important; }',
      '#dc-rule-reset-btn, #dc-rule-import-btn, #dc-expr-prompt-reset-btn, #dc-expr-prompt-copy-btn { height: 34px !important; padding: 0 16px !important; font-size: 13px !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 6px !important; box-sizing: border-box !important; }',
      '@keyframes dc-error-shake { 0%, 100% { transform: translateX(0); } 20% { transform: translateX(-6px); } 40% { transform: translateX(6px); } 60% { transform: translateX(-4px); } 80% { transform: translateX(4px); } }',
      '.dc-error-shake { animation: dc-error-shake 0.34s cubic-bezier(0.22, 1, 0.36, 1) !important; border-color: var(--p-danger) !important; box-shadow: 0 0 0 2px rgba(242, 85, 90, 0.22) !important; }',
      '@keyframes dc-check-draw { to { stroke-dashoffset: 0; } }',
      '@keyframes dc-copy-swap { 0% { opacity: 0; transform: scale(0.84); filter: blur(3px); } 100% { opacity: 1; transform: scale(1); filter: blur(0); } }',
      '.dc-copy-ok-wrap { display: inline-flex !important; align-items: center !important; gap: 5px !important; animation: dc-copy-swap 0.2s cubic-bezier(0.22, 1, 0.36, 1) !important; }',
      '.dc-copy-check path { stroke-dasharray: 24; stroke-dashoffset: 24; animation: dc-check-draw 0.28s cubic-bezier(0.22, 1, 0.36, 1) forwards !important; }',
      '#dc-expr-fold-status { font-variant-numeric: tabular-nums !important; }',
      '@media (prefers-reduced-motion: reduce) { #dc-panel-root-wrap *, #dc-panel-root-wrap *::before, #dc-panel-root-wrap *::after, #dc-sub-modal *, #dc-crop-modal *, #dc-grid-crop-modal *, #dc-tag-modal * { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; } }',
    ].join('\n');
    doc.head.appendChild(style);

    var wrap = doc.createElement('div');
    wrap.id = 'dc-panel-root-wrap';
    if (readConfigMeta().style_themeMode === 'light') wrap.classList.add('dc-theme-light');
    wrap.innerHTML = [
      '<div id="dc-panel-box">',
      '  <div class="dc-p-header">',
      '    <span class="dc-p-title">气泡对话管理面板</span>',
      '    <div class="dc-p-actions">',
      '      <button class="dc-p-btn-refresh" id="dc-theme-btn" title="当前：深色主题（点击切换为浅色）">',
      '        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:block;">',
      '          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
      '        </svg>',
      '      </button>',
      '      <button class="dc-p-btn-refresh" id="dc-refresh-btn" title="点击应用配置并重绘聊天消息">',
      '        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:block;">',
      '          <path d="M3 12a9 9 0 0 1 15-6.7L21 8"/>',
      '          <path d="M21 3v5h-5"/>',
      '          <path d="M21 12a9 9 0 0 1-15 6.7L3 16"/>',
      '          <path d="M3 21v-5h5"/>',
      '        </svg>',
      '      </button>',
      '      <button class="dc-p-btn-close" id="dc-close-btn" title="关闭面板">&times;</button>',
      '    </div>',
      '  </div>',
      '  <div class="dc-p-tabs" id="dc-p-tabs">',
      '    <button class="dc-p-tab-btn active" id="dc-tab-btn-npc">角色配置</button>',
      '    <button class="dc-p-tab-btn" id="dc-tab-btn-user">用户配置</button>',
      '    <button class="dc-p-tab-btn" id="dc-tab-btn-global">全局配置</button>',
      '    <button class="dc-p-tab-btn" id="dc-tab-btn-rules">规则配置</button>',
      '    <span class="dc-p-tab-indicator" id="dc-tab-indicator"></span>',
      '  </div>',
      '  <!-- Tab 1 & 2: 角色 / 用户配置（一级界面） -->',
      '  <div class="dc-p-content" id="dc-content-chars">',
      '    <div style="display:flex;justify-content:center;margin-bottom:4px;">',
      '      <button class="dc-btn-add-primary" id="dc-btn-open-create">',
      '        <span>+</span> <span id="dc-btn-open-create-text">添加角色配置</span>',
      '      </button>',
      '    </div>',
      '    <strong id="dc-list-title" style="margin-top:4px;">' + LIST_TITLE_NPC + '</strong>',
      '    <div class="dc-avatar-grid" id="dc-avatar-grid-list"></div>',
      '  </div>',
      '  <!-- Tab 3: 全局配置 -->',
      '  <div class="dc-p-content dc-hidden" id="dc-content-global">',
      '    <!-- 抽屉 1：布局样式 -->',
      '    <div class="dc-card dc-rule-drawer-card">',
      '      <div class="dc-fold-header" id="dc-fold-layout-btn">',
      '        <strong>布局样式</strong>',
      '        <span id="dc-fold-layout-icon" class="dc-muted">▼ 展开</span>',
      '      </div>',
      '      <div class="dc-expr-drawer-body dc-hidden" id="dc-fold-layout-body">',
      '        <div class="dc-rule-drawer-inner">',
      '        <div>',
      '          <span class="dc-label">气泡对齐</span>',
      '          <div class="dc-input-row" style="margin-top:8px;">',
      '            <select id="dc-layout-align-select" class="dc-select">',
      '              <option value="auto">左右分栏</option>',
      '              <option value="left">全部靠左</option>',
      '              <option value="right">全部靠右</option>',
      '            </select>',
      '          </div>',
      '        </div>',
      '        <div>',
      '          <span class="dc-label">旁白对齐</span>',
      '          <div class="dc-input-row" style="margin-top:8px;">',
      '            <select id="dc-narration-align-select" class="dc-select">',
      '              <option value="left">左对齐</option>',
      '              <option value="center">居中对齐</option>',
      '              <option value="indent">首行缩进</option>',
      '              <option value="justify">两端对齐</option>',
      '            </select>',
      '          </div>',
      '        </div>',
      '        <div>',
      '          <span class="dc-label">音效信息对齐</span>',
      '          <div class="dc-input-row" style="margin-top:8px;">',
      '            <select id="dc-fx-align-select" class="dc-select">',
      '              <option value="center">居中对齐</option>',
      '              <option value="left">靠左对齐</option>',
      '              <option value="right">靠右对齐</option>',
      '            </select>',
      '          </div>',
      '        </div>',
      '        <div>',
      '          <span class="dc-label">头像缩放</span>',
      '          <div class="dc-slider-row" style="margin-top:8px;">',
      '            <input type="range" id="dc-avatar-scale-slider" min="100" max="150" value="100" style="flex:1;min-width:120px;">',
      '            <span id="dc-avatar-scale-val-label" class="dc-val-label">100%</span>',
      '          </div>',
      '        </div>',
      '        <div>',
      '          <span class="dc-label">头像圆角</span>',
      '          <div class="dc-slider-row" style="margin-top:8px;">',
      '            <input type="range" id="dc-radius-slider" min="0" max="50" value="25" style="flex:1;min-width:120px;">',
      '            <span id="dc-radius-val-label" class="dc-val-label">25%</span>',
      '            <div class="dc-slider-preview" id="dc-slider-preview-box">头像</div>',
      '          </div>',
      '        </div>',
      '        <div>',
      '          <span class="dc-label">气泡浓度</span>',
      '          <div class="dc-slider-row" style="margin-top:8px;">',
      '            <input type="range" id="dc-opacity-slider" min="0" max="30" value="5" style="flex:1;min-width:120px;">',
      '            <span id="dc-opacity-val-label" class="dc-val-label">5%</span>',
      '          </div>',
      '        </div>',
      '        </div>',
      '      </div>',
      '    </div>',
      '    <!-- 抽屉 2：字体配置 -->',
      '    <div class="dc-card dc-rule-drawer-card">',
      '      <div class="dc-fold-header" id="dc-fold-font-btn">',
      '        <strong>字体配置</strong>',
      '        <span id="dc-fold-font-icon" class="dc-muted">▼ 展开</span>',
      '      </div>',
      '      <div class="dc-expr-drawer-body dc-hidden" id="dc-fold-font-body">',
      '        <div class="dc-rule-drawer-inner">',
      '        <!-- 全局字体（1.1.4）：一行搞定 —— 左边选在线/本地，右边是对应的来源 -->',
      '        <div class="dc-sub-card">',
      '          <span class="dc-label">全局字体</span>',
      '          <div style="display:flex;align-items:center;gap:8px;">',
      '            <select id="dc-font-mode" class="dc-input">',
      '              <option value="online">在线</option>',
      '              <option value="local">本地</option>',
      '            </select>',
      '            <input type="text" id="dc-font-url" class="dc-input" style="flex:1 1 auto;min-width:0;" placeholder="字体直链 https://.../font.woff2">',
      '            <button class="dc-btn-secondary" id="dc-font-choose-btn" style="display:none;flex:0 0 auto;white-space:nowrap;">选择字体文件</button>',
      '            <button id="dc-font-clear-btn" title="清除字体（回到默认）" style="display:none;flex:0 0 auto;background:transparent;border:0;color:var(--p-muted);cursor:pointer;font-size:14px;line-height:1;padding:4px;">✕</button>',
      '            <input type="file" id="dc-font-file-input" accept=".woff2,.woff,.ttf,.otf" style="display:none;">',
      '          </div>',
      '        </div>',
      '        <!-- 旁白字体 -->',
      '        <div class="dc-sub-card">',
      '          <div style="display:flex;justify-content:space-between;align-items:center;">',
      '            <span class="dc-label">旁白字体</span>',
      '            <label class="dc-toggle-btn" data-on="加粗" data-off="加粗">',
      '              <input type="checkbox" id="dc-font-narr-bold" class="dc-toggle-native"><span class="dc-toggle-text">加粗</span>',
      '            </label>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span class="dc-muted" style="min-width:44px;">字号:</span>',
      '            <input type="range" id="dc-font-narr-size" min="12" max="24" step="0.5" value="14" style="flex:1;">',
      '            <span id="dc-font-narr-size-label" class="dc-val-label">14px</span>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span class="dc-muted" style="min-width:44px;">明度:</span>',
      '            <input type="range" id="dc-font-narr-light" min="0" max="100" step="1" value="68" style="flex:1;">',
      '            <span id="dc-font-narr-light-label" class="dc-val-label">68%</span>',
      '          </div>',
      '        </div>',
      '        <!-- 气泡字体 -->',
      '        <div class="dc-sub-card">',
      '          <div style="display:flex;justify-content:space-between;align-items:center;">',
      '            <span class="dc-label">气泡字体</span>',
      '            <label class="dc-toggle-btn" data-on="加粗" data-off="加粗">',
      '              <input type="checkbox" id="dc-font-dial-bold" class="dc-toggle-native"><span class="dc-toggle-text">加粗</span>',
      '            </label>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span class="dc-muted" style="min-width:44px;">字号:</span>',
      '            <input type="range" id="dc-font-dial-size" min="12" max="24" step="0.5" value="16" style="flex:1;">',
      '            <span id="dc-font-dial-size-label" class="dc-val-label">16px</span>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span class="dc-muted" style="min-width:44px;">明度:</span>',
      '            <input type="range" id="dc-font-dial-light" min="0" max="100" step="1" value="93" style="flex:1;">',
      '            <span id="dc-font-dial-light-label" class="dc-val-label">93%</span>',
      '          </div>',
      '        </div>',
      '        <!-- 音效与信息字体 -->',
      '        <div class="dc-sub-card">',
      '          <div style="display:flex;justify-content:space-between;align-items:center;">',
      '            <span class="dc-label">音效信息</span>',
      '            <label class="dc-toggle-btn is-on" data-on="加粗" data-off="加粗">',
      '              <input type="checkbox" id="dc-font-fx-bold" class="dc-toggle-native" checked><span class="dc-toggle-text">加粗</span>',
      '            </label>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span class="dc-muted" style="min-width:44px;">字号:</span>',
      '            <input type="range" id="dc-font-fx-size" min="12" max="24" step="0.5" value="15" style="flex:1;">',
      '            <span id="dc-font-fx-size-label" class="dc-val-label">15px</span>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span class="dc-muted" style="min-width:44px;">明度:</span>',
      '            <input type="range" id="dc-font-fx-light" min="0" max="100" step="1" value="68" style="flex:1;">',
      '            <span id="dc-font-fx-light-label" class="dc-val-label">68%</span>',
      '          </div>',
      '        </div>',
      '        </div>',
      '      </div>',
      '    </div>',
      '    <!-- 抽屉 3：其它功能 -->',
      '    <div class="dc-card dc-rule-drawer-card">',
      '      <div class="dc-fold-header" id="dc-fold-other-btn">',
      '        <strong>其它功能</strong>',
      '        <span id="dc-fold-other-icon" class="dc-muted">▼ 展开</span>',
      '      </div>',
      '      <div class="dc-expr-drawer-body dc-hidden" id="dc-fold-other-body">',
      '        <div class="dc-rule-drawer-inner">',
      '        <div>',
      '          <div style="display:flex;justify-content:space-between;align-items:center;">',
      '            <span class="dc-label">三击编辑</span>',
      '            <label class="dc-toggle-btn" data-on="开启" data-off="关闭">',
      '              <input type="checkbox" id="dc-triple-click-edit" class="dc-toggle-native"><span class="dc-toggle-text">关闭</span>',
      '            </label>',
      '          </div>',
      '        </div>',
      '        <div>',
      '          <div style="display:flex;justify-content:space-between;align-items:center;">',
      '            <span class="dc-label">启用渲染</span>',
      '            <label class="dc-toggle-btn is-on" data-on="开启" data-off="关闭">',
      '              <input type="checkbox" id="dc-render-enabled" class="dc-toggle-native" checked><span class="dc-toggle-text">开启</span>',
      '            </label>',
      '          </div>',
      '        </div>',
      '        <div class="dc-field-group">',
      '          <div class="dc-tag-head">',
      '            <span class="dc-label">渲染标签</span>',
      '            <button type="button" class="dc-btn-secondary dc-tag-add-btn" id="dc-bubble-tags-add-btn">添加</button>',
      '          </div>',
      '          <input type="hidden" id="dc-bubble-tags" value="content">',
      '          <div class="dc-tag-input-box" id="dc-bubble-tags-box"></div>',
      '        </div>',
      '        <div class="dc-field-group">',
      '          <div class="dc-tag-head">',
      '            <span class="dc-label">忽略标签</span>',
      '            <button type="button" class="dc-btn-secondary dc-tag-add-btn" id="dc-ignore-tags-add-btn">添加</button>',
      '          </div>',
      '          <input type="hidden" id="dc-ignore-tags" value="">',
      '          <div class="dc-tag-input-box" id="dc-ignore-tags-box"></div>',
      '        </div>',
      '        </div>',
      '      </div>',
      '    </div>',
      '  </div>',
      '  <!-- Tab 4: 规则配置（世界书规则 + 差分提示词，双抽屉默认收起） -->',
      '  <div class="dc-p-content dc-hidden" id="dc-content-rules">',
      '    <!-- 抽屉 1：世界书规则 -->',
      '    <div class="dc-card dc-rule-drawer-card">',
      '      <div class="dc-fold-header" id="dc-fold-rule-btn">',
      '        <strong>世界书规则</strong>',
      '        <span id="dc-fold-rule-icon" class="dc-muted">▼ 展开</span>',
      '      </div>',
      '      <div class="dc-expr-drawer-body dc-hidden" id="dc-fold-rule-body">',
      '        <div class="dc-rule-drawer-inner">',
      '          <textarea id="dc-rule-prompt-textarea" class="dc-input dc-rule-textarea" spellcheck="false" placeholder="正在加载内置世界书规则…"></textarea>',
      '          <div class="dc-rule-actions">',
      '            <button type="button" class="dc-btn-secondary" id="dc-rule-reset-btn">恢复默认</button>',
      '            <button type="button" class="dc-btn-primary" id="dc-rule-import-btn">一键导入</button>',
      '          </div>',
      '        </div>',
      '      </div>',
      '    </div>',
      '    <!-- 抽屉 2：差分提示词 -->',
      '    <div class="dc-card dc-rule-drawer-card">',
      '      <div class="dc-fold-header" id="dc-fold-expr-prompt-btn">',
      '        <strong>差分提示词</strong>',
      '        <span id="dc-fold-expr-prompt-icon" class="dc-muted">▼ 展开</span>',
      '      </div>',
      '      <div class="dc-expr-drawer-body dc-hidden" id="dc-fold-expr-prompt-body">',
      '        <div class="dc-rule-drawer-inner">',
      '          <textarea id="dc-expr-prompt-textarea" class="dc-input dc-rule-textarea" spellcheck="false" placeholder="正在加载内置差分提示词…"></textarea>',
      '          <div class="dc-rule-actions">',
      '            <button type="button" class="dc-btn-secondary" id="dc-expr-prompt-reset-btn">恢复默认</button>',
      '            <button type="button" class="dc-btn-primary" id="dc-expr-prompt-copy-btn">一键复制</button>',
      '          </div>',
      '        </div>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</div>',
      '<!-- 二级配置界面（紧凑优雅整合） -->',
      '<div id="dc-sub-modal">',
      '  <div id="dc-sub-box">',
      '    <div class="dc-sub-header">',
      '      <span class="dc-sub-title" id="dc-sub-modal-title">添加角色配置</span>',
      '      <button class="dc-p-btn-close" id="dc-sub-close-btn">&times;</button>',
      '    </div>',
      '    <div class="dc-sub-content">',
      '      <!-- 1. 顶部添加/裁剪头像（默认分类：静） + 表情差分抽屉栏（2行×4列） -->',
      '      <div class="dc-card" style="align-items:center;padding:16px 12px;gap:12px;">',
      '        <div id="dc-sub-avatar-circle" style="width:56px;height:56px;border-radius:10px;background:var(--p-accent);display:flex;align-items:center;justify-content:center;overflow:hidden;border:2px solid var(--p-line-strong);cursor:pointer;position:relative;">',
      '          <span id="dc-sub-avatar-ph" style="font-size:20px;color:#fff;font-weight:bold;">?</span>',
      '          <span class="dc-default-expr-badge">静</span>',
      '        </div>',
      '        <input type="file" id="dc-file-input" accept="image/*" style="display:none;">',
      '        <input type="file" id="dc-expr-grid-input" accept="image/*" style="display:none;">',
      '        <div class="dc-avatar-action-row">',
      '          <button type="button" class="dc-btn-secondary" id="dc-choose-img-btn">裁剪头像</button>',
      '          <button type="button" class="dc-btn-secondary" id="dc-expr-grid-btn" title="1:1 九宫格顺序：静/喜/怒 | 羞/忧/思 | 悲/恐/惊">一键导入</button>',
      '        </div>',
      '        <!-- 表情差分抽屉栏：2 行 × 4 列（喜/怒/羞/忧 | 思/悲/恐/惊） -->',
      '        <div class="dc-expr-drawer">',
      '          <div class="dc-expr-drawer-head" id="dc-expr-fold-btn">',
      '            <strong>表情差分</strong>',
      '            <span id="dc-expr-fold-status" class="dc-muted" style="font-family:var(--p-mono);">0/8 · ▼ 展开</span>',
      '          </div>',
      '          <div class="dc-expr-drawer-body dc-hidden" id="dc-expr-fold-body">',
      '            <div class="dc-expr-drawer-inner">',
      '              <div class="dc-expr-grid" id="dc-expr-grid">',
      EXPR_DIFF_LIST.map(function (ex) {
        return '                <div class="dc-expr-slot" data-expr-id="' + ex.id + '" title="点击上传「' + ex.name + '」差分头像">' +
          '<button type="button" class="dc-expr-del" data-expr-del="' + ex.id + '" title="清除「' + ex.name + '」差分">&times;</button>' +
          '<div class="dc-expr-thumb" id="dc-expr-thumb-' + ex.id + '">+</div>' +
          '<span class="dc-expr-label">' + ex.name + '</span>' +
          '</div>';
      }).join('\n'),
      '              </div>',
      '            </div>',
      '          </div>',
      '        </div>',
      '      </div>',
      '      <!-- 2. 角色名称（紧凑单行高） -->',
      '      <div class="dc-name-row">',
      '        <span class="dc-label" style="white-space:nowrap;">角色名称:</span>',
      '        <input type="text" id="dc-char-name-input" class="dc-input" placeholder="输入角色名（如：月野绫）">',
      '      </div>',
      '      <!-- 3. 角色主题色选择（含 HEX 输入框） -->',
      '      <div class="dc-card" style="padding:12px;">',
      '        <div style="display:flex;align-items:center;justify-content:space-between;">',
      '          <strong class="dc-label">专属主题色</strong>',
      '          <div style="display:flex;align-items:center;gap:8px;">',
      '            <input type="text" id="dc-color-hex-input" class="dc-input" style="width:80px;height:28px;flex:none;padding:4px 8px;font-family:var(--p-mono);font-size:12px;text-align:center;" value="#60a5fa" maxlength="7">',
      '            <div id="dc-color-preview-block" style="width:24px;height:24px;border-radius:8px;background:#60a5fa;border:1px solid var(--p-line-strong);flex-shrink:0;"></div>',
      '          </div>',
      '        </div>',
      '        <div class="dc-hsl-wrap">',
      '          <div class="dc-hsl-row">',
      '            <span>色相</span>',
      '            <input type="range" id="dc-hsl-h" class="dc-slider-hue" min="0" max="360" value="210" style="flex:1;">',
      '          </div>',
      '          <div class="dc-hsl-row">',
      '            <span>饱和度</span>',
      '            <input type="range" id="dc-hsl-s" min="0" max="100" value="80" style="flex:1;">',
      '          </div>',
      '          <div class="dc-hsl-row">',
      '            <span>明度</span>',
      '            <input type="range" id="dc-hsl-l" min="20" max="80" value="60" style="flex:1;">',
      '          </div>',
      '        </div>',
      '      </div>',
      '      <!-- 4. 底部保存配置按钮（统一 iris 强调色） -->',
      '      <button class="dc-btn-primary" id="dc-btn-save-char" style="width:100%;">保存配置</button>',
      '    </div>',
      '  </div>',
      '</div>',
      '<!-- 正方形裁剪弹窗 -->',
      '<div id="dc-crop-modal">',
      '  <div id="dc-crop-box">',
      '    <div class="dc-label">裁剪头像（拖拽移动 / 缩放）</div>',
      '    <div id="dc-crop-canvas-wrap">',
      '      <canvas id="dc-crop-canvas" width="240" height="240"></canvas>',
      '    </div>',
      '    <div style="display:flex;align-items:center;gap:12px;">',
      '      <span class="dc-muted">缩放:</span>',
      '      <input type="range" id="dc-crop-scale" min="100" max="400" value="100" style="flex:1;">',
      '    </div>',
      '    <div style="display:flex;justify-content:flex-end;gap:8px;">',
      '      <button type="button" class="dc-btn-secondary" id="dc-crop-cancel">取消</button>',
      '      <button class="dc-btn-primary" id="dc-crop-confirm" style="font-size:12px;padding:6px 16px;">确认裁剪</button>',
      '    </div>',
      '  </div>',
      '</div>',
      '<!-- 1:1 九宫格表情差分裁切弹窗 -->',
      '<div id="dc-grid-crop-modal">',
      '  <div id="dc-grid-crop-box">',
      '    <div class="dc-label">九宫格裁切（1:1 · 静/喜/怒 | 羞/忧/思 | 悲/恐/惊）</div>',
      '    <div id="dc-grid-crop-canvas-wrap">',
      '      <canvas id="dc-grid-crop-canvas" width="270" height="270"></canvas>',
      '    </div>',
      '    <div style="display:flex;flex-direction:column;gap:8px;">',
      '      <div class="dc-hsl-row">',
      '        <span>缩放</span>',
      '        <input type="range" id="dc-grid-crop-scale" min="100" max="300" value="100" style="flex:1;">',
      '        <span id="dc-grid-crop-scale-label" class="dc-val-label" style="min-width:40px;">100%</span>',
      '      </div>',
      '      <div class="dc-hsl-row">',
      '        <span>内缩</span>',
      '        <input type="range" id="dc-grid-crop-inset" min="0" max="15" step="0.5" value="0" style="flex:1;">',
      '        <span id="dc-grid-crop-inset-label" class="dc-val-label" style="min-width:40px;">0%</span>',
      '      </div>',
      '    </div>',
      '    <div style="display:flex;justify-content:flex-end;gap:8px;">',
      '      <button type="button" class="dc-btn-secondary" id="dc-grid-crop-cancel">取消</button>',
      '      <button type="button" class="dc-btn-primary" id="dc-grid-crop-confirm" style="font-size:12px;padding:6px 16px;">确认裁切</button>',
      '    </div>',
      '  </div>',
      '</div>',
      '<!-- 添加标签弹窗 -->',
      '<div id="dc-tag-modal">',
      '  <div id="dc-tag-modal-box">',
      '    <div class="dc-label" id="dc-tag-modal-title">添加标签</div>',
      '    <input type="text" id="dc-tag-modal-input" class="dc-input" placeholder="输入标签名（多个可用逗号分隔）" spellcheck="false" autocomplete="off">',
      '    <div style="display:flex;justify-content:flex-end;gap:8px;">',
      '      <button type="button" class="dc-btn-secondary" id="dc-tag-modal-cancel">取消</button>',
      '      <button type="button" class="dc-btn-primary" id="dc-tag-modal-confirm">确定</button>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('\n');
    doc.body.appendChild(wrap);

    bindEvents();
  }

  function bindEvents() {
    var wrap = doc.getElementById('dc-panel-root-wrap');
    doc.getElementById('dc-close-btn').onclick = function () {
      wrap.style.display = 'none';
      triggerRestyle(false);
    };

    var themeBtn = doc.getElementById('dc-theme-btn');
    if (themeBtn) {
      themeBtn.onclick = function () {
        var newMode = (currentThemeMode === 'light' ? 'dark' : 'light');
        updateThemeBtnUI(newMode);
        setConfigVal('style_themeMode', newMode).then(function () {
          showToast(newMode === 'light' ? '已设为浅色主题，点刷新或关闭面板应用' : '已设为深色主题，点刷新或关闭面板应用');
          pulseRefreshBtn();
        });
      };
    }

    var refreshBtn = doc.getElementById('dc-refresh-btn');
    refreshBtn.onclick = function () {
      triggerRestyle(true);
      var svg = this.querySelector('svg');
      if (svg) {
        svg.style.transition = 'transform 0.4s ease';
        svg.style.transform = 'rotate(360deg)';
        setTimeout(function () {
          svg.style.transition = 'none';
          svg.style.transform = 'none';
        }, 400);
      }
    };

    var tabNpc = doc.getElementById('dc-tab-btn-npc');
    var tabUser = doc.getElementById('dc-tab-btn-user');
    var tabGlobal = doc.getElementById('dc-tab-btn-global');
    var tabRules = doc.getElementById('dc-tab-btn-rules');
    var contentChars = doc.getElementById('dc-content-chars');
    var contentGlobal = doc.getElementById('dc-content-global');
    var contentRules = doc.getElementById('dc-content-rules');
    var openCreateBtnText = doc.getElementById('dc-btn-open-create-text');

    function setActiveTab(activeBtn, activeContent) {
      [tabNpc, tabUser, tabGlobal, tabRules].forEach(function (b) {
        if (b) b.classList.remove('active');
      });
      [contentChars, contentGlobal, contentRules].forEach(function (c) {
        if (c) c.classList.add('dc-hidden');
      });
      if (activeBtn) activeBtn.classList.add('active');
      if (activeContent) activeContent.classList.remove('dc-hidden');
      syncTabIndicator(false);
    }

    if (mainWin && !mainWin.__cb_tabResizeBound) {
      mainWin.__cb_tabResizeBound = true;
      mainWin.addEventListener('resize', function () {
        syncTabIndicator(true);
      });
    }

    tabNpc.onclick = function () {
      setActiveTab(tabNpc, contentChars);
      editCharState.isUserMode = false;
      openCreateBtnText.innerText = '添加角色配置';
      doc.getElementById('dc-list-title').innerText = LIST_TITLE_NPC;
      renderAvatarGridList();
    };

    tabUser.onclick = function () {
      setActiveTab(tabUser, contentChars);
      editCharState.isUserMode = true;
      openCreateBtnText.innerText = '添加用户角色';
      doc.getElementById('dc-list-title').innerText = LIST_TITLE_USER;
      renderAvatarGridList();
    };

    tabGlobal.onclick = function () {
      setActiveTab(tabGlobal, contentGlobal);
      loadPanelConfig();
    };

    if (tabRules) {
      tabRules.onclick = function () {
        setActiveTab(tabRules, contentRules);
        loadRulePromptUI();
        loadExprPromptUI();
      };
    }

    var foldRuleBtn = doc.getElementById('dc-fold-rule-btn');
    var foldRuleBody = doc.getElementById('dc-fold-rule-body');
    var foldRuleIcon = doc.getElementById('dc-fold-rule-icon');
    if (foldRuleBtn && foldRuleBody && foldRuleIcon) {
      foldRuleBtn.onclick = function () {
        if (foldRuleBody.classList.contains('dc-hidden')) {
          foldRuleBody.classList.remove('dc-hidden');
          foldRuleIcon.innerText = '▲ 收起';
        } else {
          foldRuleBody.classList.add('dc-hidden');
          foldRuleIcon.innerText = '▼ 展开';
        }
      };
    }

    var foldExprPromptBtn = doc.getElementById('dc-fold-expr-prompt-btn');
    var foldExprPromptBody = doc.getElementById('dc-fold-expr-prompt-body');
    var foldExprPromptIcon = doc.getElementById('dc-fold-expr-prompt-icon');
    if (foldExprPromptBtn && foldExprPromptBody && foldExprPromptIcon) {
      foldExprPromptBtn.onclick = function () {
        if (foldExprPromptBody.classList.contains('dc-hidden')) {
          foldExprPromptBody.classList.remove('dc-hidden');
          foldExprPromptIcon.innerText = '▲ 收起';
        } else {
          foldExprPromptBody.classList.add('dc-hidden');
          foldExprPromptIcon.innerText = '▼ 展开';
        }
      };
    }

    var ruleTextarea = doc.getElementById('dc-rule-prompt-textarea');
    var ruleResetBtn = doc.getElementById('dc-rule-reset-btn');
    var ruleImportBtn = doc.getElementById('dc-rule-import-btn');
    var ruleSaveTimer = null;

    if (ruleTextarea) {
      ruleTextarea.oninput = function () {
        if (ruleSaveTimer) clearTimeout(ruleSaveTimer);
        ruleSaveTimer = setTimeout(function () {
          var def = getDefaultRulePrompt();
          var cur = ruleTextarea.value;
          setConfigVal('wi_custom_prompt', cur === def ? '' : cur);
        }, 300);
      };
    }

    if (ruleResetBtn && ruleTextarea) {
      ruleResetBtn.onclick = function () {
        var def = getDefaultRulePrompt();
        ruleTextarea.value = def;
        setConfigVal('wi_custom_prompt', '');
        showToast('已恢复默认规则');
      };
    }

    if (ruleImportBtn && ruleTextarea) {
      ruleImportBtn.onclick = function () {
        var text = ruleTextarea.value.trim();
        if (!text) {
          shakeError(ruleTextarea);
          ruleTextarea.focus();
          showToast('规则内容为空，无法导入');
          return;
        }
        var def = getDefaultRulePrompt();
        setConfigVal('wi_custom_prompt', ruleTextarea.value === def ? '' : ruleTextarea.value);
        if (typeof window.__cb_importWorldInfo !== 'function') {
          showToast('请在酒馆插件环境中使用一键导入');
          return;
        }
        ruleImportBtn.disabled = true;
        var origText = ruleImportBtn.innerText;
        ruleImportBtn.innerText = '正在导入…';
        window.__cb_importWorldInfo(text, '气泡对话格式').then(function (res) {
          ruleImportBtn.disabled = false;
          ruleImportBtn.innerText = origText;
          if (!res || !res.ok) {
            showToast('导入失败：' + ((res && res.error) || '未知错误'));
            return;
          }
          var msg = (res.created ? '已创建并导入' : '已更新') + '世界书「' + res.name + '」';
          if (res.enabledGlobal) msg += '，已全局启用';
          showToast(msg);
        }).catch(function (err) {
          ruleImportBtn.disabled = false;
          ruleImportBtn.innerText = origText;
          showToast('导入失败：' + ((err && err.message) || '未知错误'));
        });
      };
    }

    var exprPromptTextarea = doc.getElementById('dc-expr-prompt-textarea');
    var exprPromptResetBtn = doc.getElementById('dc-expr-prompt-reset-btn');
    var exprPromptCopyBtn = doc.getElementById('dc-expr-prompt-copy-btn');
    var exprPromptSaveTimer = null;

    if (exprPromptTextarea) {
      exprPromptTextarea.oninput = function () {
        if (exprPromptSaveTimer) clearTimeout(exprPromptSaveTimer);
        exprPromptSaveTimer = setTimeout(function () {
          var def = getDefaultExprPrompt();
          var cur = exprPromptTextarea.value;
          setConfigVal('expr_custom_prompt', cur === def ? '' : cur);
        }, 300);
      };
    }

    if (exprPromptResetBtn && exprPromptTextarea) {
      exprPromptResetBtn.onclick = function () {
        var def = getDefaultExprPrompt();
        exprPromptTextarea.value = def;
        setConfigVal('expr_custom_prompt', '');
        showToast('已恢复默认提示词');
      };
    }

    if (exprPromptCopyBtn && exprPromptTextarea) {
      var copyResetTimer = null;
      var origCopyHtml = exprPromptCopyBtn.innerHTML;
      var COPY_OK_HTML = '<span class="dc-copy-ok-wrap"><svg class="dc-copy-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5.2 5.2L20 7"/></svg><span>已复制</span></span>';

      function markCopySuccess() {
        exprPromptCopyBtn.innerHTML = COPY_OK_HTML;
        if (copyResetTimer) clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(function () {
          exprPromptCopyBtn.innerHTML = origCopyHtml;
        }, 1600);
        showToast('已复制差分提示词');
      }

      exprPromptCopyBtn.onclick = function () {
        var text = exprPromptTextarea.value.trim();
        if (!text) {
          shakeError(exprPromptTextarea);
          exprPromptTextarea.focus();
          showToast('提示词为空，无法复制');
          return;
        }
        function fallbackCopy() {
          try {
            exprPromptTextarea.focus();
            exprPromptTextarea.select();
            var ok = doc.execCommand('copy');
            if (window.getSelection) {
              try { window.getSelection().removeAllRanges(); } catch (e) {}
            }
            if (ok) markCopySuccess();
            else showToast('复制失败，请手动复制');
          } catch (e) {
            showToast('复制失败，请手动复制');
          }
        }
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(function () {
            markCopySuccess();
          }).catch(function () {
            fallbackCopy();
          });
        } else {
          fallbackCopy();
        }
      };
    }

    var subModal = doc.getElementById('dc-sub-modal');
    doc.getElementById('dc-btn-open-create').onclick = function () {
      openSubModalForCreate();
    };
    doc.getElementById('dc-sub-close-btn').onclick = function () {
      subModal.style.display = 'none';
      syncModalDepth();
    };
    subModal.onclick = function (e) {
      if (e.target === subModal) {
        subModal.style.display = 'none';
        syncModalDepth();
      }
    };

    var hSlider = doc.getElementById('dc-hsl-h');
    var sSlider = doc.getElementById('dc-hsl-s');
    var lSlider = doc.getElementById('dc-hsl-l');
    var hexInput = doc.getElementById('dc-color-hex-input');
    var previewBlock = doc.getElementById('dc-color-preview-block');
    var circleBox = doc.getElementById('dc-sub-avatar-circle');

    function updateHslColor(fromHex) {
      if (!fromHex) {
        var h = parseInt(hSlider.value, 10);
        var s = parseInt(sSlider.value, 10);
        var l = parseInt(lSlider.value, 10);
        editCharState.hsl = { h: h, s: s, l: l };
        var hex = hslToHex(h, s, l);
        hexInput.value = hex;
        previewBlock.style.background = hex;
        if (!editCharState.imageBlob) circleBox.style.background = hex;
      } else {
        var hexVal = hexInput.value.trim();
        if (hexVal.charAt(0) !== '#') hexVal = '#' + hexVal;
        var hslRes = hexToHsl(hexVal);
        if (hslRes) {
          editCharState.hsl = hslRes;
          hSlider.value = hslRes.h;
          sSlider.value = hslRes.s;
          lSlider.value = hslRes.l;
          previewBlock.style.background = hexVal;
          if (!editCharState.imageBlob) circleBox.style.background = hexVal;
        }
      }
    }

    hSlider.oninput = function () { updateHslColor(false); };
    sSlider.oninput = function () { updateHslColor(false); };
    lSlider.oninput = function () { updateHslColor(false); };

    hexInput.oninput = function () { updateHslColor(true); };
    hexInput.onchange = function () { updateHslColor(true); };

    var fileInput = doc.getElementById('dc-file-input');
    doc.getElementById('dc-choose-img-btn').onclick = function () {
      editCharState.pendingCropTarget = 'calm';
      fileInput.click();
    };
    circleBox.onclick = function () {
      editCharState.pendingCropTarget = 'calm';
      fileInput.click();
    };

    var exprFoldBtn = doc.getElementById('dc-expr-fold-btn');
    var exprFoldBody = doc.getElementById('dc-expr-fold-body');
    if (exprFoldBtn && exprFoldBody) {
      exprFoldBtn.onclick = function () {
        exprFoldBody.classList.toggle('dc-hidden');
        updateExprDrawerStatus();
      };
    }

    var exprGridBtn = doc.getElementById('dc-expr-grid-btn');
    var exprGridInput = doc.getElementById('dc-expr-grid-input');
    if (exprGridBtn && exprGridInput) {
      exprGridBtn.onclick = function () {
        exprGridInput.click();
      };
      exprGridInput.onchange = function () {
        var file = exprGridInput.files && exprGridInput.files[0];
        exprGridInput.value = '';
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function (e) {
          openGridCropper(e.target.result);
        };
        reader.readAsDataURL(file);
      };
    }

    var exprGrid = doc.getElementById('dc-expr-grid');
    if (exprGrid) {
      exprGrid.querySelectorAll('.dc-expr-slot').forEach(function (slotEl) {
        var exprId = slotEl.getAttribute('data-expr-id');
        slotEl.onclick = function (e) {
          if (e.target && e.target.closest('.dc-expr-del')) return;
          editCharState.pendingCropTarget = exprId;
          fileInput.click();
        };
      });
      exprGrid.querySelectorAll('.dc-expr-del').forEach(function (delBtn) {
        delBtn.onclick = function (e) {
          e.stopPropagation();
          var exprId = delBtn.getAttribute('data-expr-del');
          if (exprId && editCharState.expressions) {
            delete editCharState.expressions[exprId];
            updateExprDiffGridUI();
          }
        };
      });
    }

    fileInput.onchange = function () {
      var file = fileInput.files[0];
      if (file) {
        var targetSlot = editCharState.pendingCropTarget || 'calm';
        var reader = new FileReader();
        reader.onload = function (e) {
          openCropper(e.target.result, function (blob) {
            if (targetSlot === 'calm') {
              editCharState.imageBlob = blob;
              updateSubModalAvatarPreview(blob);
            } else {
              if (!editCharState.expressions) editCharState.expressions = {};
              editCharState.expressions[targetSlot] = blob;
              updateExprDiffGridUI();
            }
          });
          fileInput.value = '';
        };
        reader.readAsDataURL(file);
      }
    };

    doc.getElementById('dc-btn-save-char').onclick = function () {
      var nameInput = doc.getElementById('dc-char-name-input');
      var name = nameInput.value.trim();
      if (!name) {
        shakeError(nameInput);
        nameInput.focus();
        showToast('请输入角色名称');
        return;
      }
      var hexRaw = (hexInput.value.trim() || hslToHex(editCharState.hsl.h, editCharState.hsl.s, editCharState.hsl.l))
        .replace(/[^#0-9a-fA-F]/g, '');
      if (hexRaw.charAt(0) !== '#') hexRaw = '#' + hexRaw;
      if (!/^#[0-9a-fA-F]{6}$/.test(hexRaw)) {
        hexRaw = hslToHex(editCharState.hsl.h, editCharState.hsl.s, editCharState.hsl.l);
      }
      var newAlias = name.toLowerCase();
      var oldAlias = editCharState.originalAlias;
      var exprPayload = {};
      if (editCharState.expressions) {
        EXPR_DIFF_LIST.forEach(function (ex) {
          if (editCharState.expressions[ex.id]) {
            exprPayload[ex.id] = editCharState.expressions[ex.id];
          }
        });
      }
      saveAvatarData({
        alias: name,
        displayName: name,
        isUser: editCharState.isUserMode,
        color: hexRaw,
        hsl: editCharState.hsl,
        imageBlob: editCharState.imageBlob,
        expressions: exprPayload
      }).then(function () {
        // 改名时删除旧名字下的旧记录，避免列表残留双份配置
        var cleanup = (oldAlias && oldAlias !== newAlias) ? deleteAvatar(oldAlias) : Promise.resolve();
        return cleanup.then(function () {
          subModal.style.display = 'none';
          syncModalDepth();
          showToast('已保存角色【' + name + '】，点刷新或关闭面板应用');
          pulseRefreshBtn();
          renderAvatarGridList();
        });
      });
    };

    var alignSelect = doc.getElementById('dc-layout-align-select');
    alignSelect.onchange = function () {
      setConfigVal('style_layoutAlign', alignSelect.value);
      pulseRefreshBtn();
    };

    var narrAlignSelect = doc.getElementById('dc-narration-align-select');
    narrAlignSelect.onchange = function () {
      setConfigVal('style_narrationAlign', narrAlignSelect.value);
      pulseRefreshBtn();
    };

    var fxAlignSelect = doc.getElementById('dc-fx-align-select');
    if (fxAlignSelect) {
      fxAlignSelect.onchange = function () {
        setConfigVal('style_fxAlign', fxAlignSelect.value);
        setConfigVal('style_infoAlign', fxAlignSelect.value);
        pulseRefreshBtn();
      };
    }

    var avatarScaleSlider = doc.getElementById('dc-avatar-scale-slider');
    if (avatarScaleSlider) {
      avatarScaleSlider.oninput = function () {
        var scale = parseInt(avatarScaleSlider.value, 10);
        if (isNaN(scale)) scale = 100;
        if (scale < 100) scale = 100;
        if (scale > 150) scale = 150;
        doc.getElementById('dc-avatar-scale-val-label').innerText = scale + '%';
        setConfigVal('style_avatarScale', String(scale));
      };
      avatarScaleSlider.onchange = pulseRefreshBtn;
    }

    var radiusSlider = doc.getElementById('dc-radius-slider');
    radiusSlider.oninput = function () {
      // 头像圆角独立控制头像（0% ~ 50%，50% = 正圆），气泡与便签保持默认 10px
      var pct = parseInt(radiusSlider.value, 10);
      if (isNaN(pct)) pct = 25;
      if (pct < 0) pct = 0;
      if (pct > 50) pct = 50;
      var val = pct + '%';
      doc.getElementById('dc-radius-val-label').innerText = val;
      doc.getElementById('dc-slider-preview-box').style.borderRadius = val;
      setConfigVal('style_avatarRadius', val);
    };
    radiusSlider.onchange = pulseRefreshBtn;

    var opacitySlider = doc.getElementById('dc-opacity-slider');
    opacitySlider.oninput = function () {
      var percent = parseInt(opacitySlider.value, 10);
      var opacityVal = (percent / 100).toFixed(2);
      doc.getElementById('dc-opacity-val-label').innerText = percent + '%';
      setConfigVal('style_bubbleOpacity', opacityVal);
    };
    opacitySlider.onchange = pulseRefreshBtn;

    var tripleClickChk = doc.getElementById('dc-triple-click-edit');
    if (tripleClickChk) {
      syncToggleBtn(tripleClickChk);
      tripleClickChk.onchange = function () {
        syncToggleBtn(tripleClickChk);
        setConfigVal('setting_tripleClickEdit', tripleClickChk.checked ? 'true' : 'false');
        pulseRefreshBtn();
      };
    }

    // 渲染标签 / 忽略标签：右上角「添加」按钮弹窗添加，彻底避免移动端中文输入法误拆分
    setupTagInput('dc-bubble-tags', 'dc-bubble-tags-box', 'dc-bubble-tags-add-btn', 'setting_bubbleTags', '添加渲染标签');
    setupTagInput('dc-ignore-tags', 'dc-ignore-tags-box', 'dc-ignore-tags-add-btn', 'setting_ignoreTags', '添加忽略标签');
    setupTagModalEvents();

    var foldLayoutBtn = doc.getElementById('dc-fold-layout-btn');
    var foldLayoutBody = doc.getElementById('dc-fold-layout-body');
    var foldLayoutIcon = doc.getElementById('dc-fold-layout-icon');
    if (foldLayoutBtn) {
      foldLayoutBtn.onclick = function () {
        if (foldLayoutBody.classList.contains('dc-hidden')) {
          foldLayoutBody.classList.remove('dc-hidden');
          foldLayoutIcon.innerText = '▲ 收起';
        } else {
          foldLayoutBody.classList.add('dc-hidden');
          foldLayoutIcon.innerText = '▼ 展开';
        }
      };
    }

    var foldFontBtn = doc.getElementById('dc-fold-font-btn');
    var foldFontBody = doc.getElementById('dc-fold-font-body');
    var foldFontIcon = doc.getElementById('dc-fold-font-icon');
    if (foldFontBtn) {
      foldFontBtn.onclick = function () {
        if (foldFontBody.classList.contains('dc-hidden')) {
          foldFontBody.classList.remove('dc-hidden');
          foldFontIcon.innerText = '▲ 收起';
        } else {
          foldFontBody.classList.add('dc-hidden');
          foldFontIcon.innerText = '▼ 展开';
        }
      };
    }

    var foldOtherBtn = doc.getElementById('dc-fold-other-btn');
    var foldOtherBody = doc.getElementById('dc-fold-other-body');
    var foldOtherIcon = doc.getElementById('dc-fold-other-icon');
    if (foldOtherBtn) {
      foldOtherBtn.onclick = function () {
        if (foldOtherBody.classList.contains('dc-hidden')) {
          foldOtherBody.classList.remove('dc-hidden');
          foldOtherIcon.innerText = '▲ 收起';
        } else {
          foldOtherBody.classList.add('dc-hidden');
          foldOtherIcon.innerText = '▼ 展开';
        }
      };
    }

    var narrBoldChk = doc.getElementById('dc-font-narr-bold');
    if (narrBoldChk) {
      syncToggleBtn(narrBoldChk);
      narrBoldChk.onchange = function () {
        syncToggleBtn(narrBoldChk);
        setConfigVal('style_narrationBold', narrBoldChk.checked ? 'true' : 'false');
        pulseRefreshBtn();
      };
    }

    var dialBoldChk = doc.getElementById('dc-font-dial-bold');
    if (dialBoldChk) {
      syncToggleBtn(dialBoldChk);
      dialBoldChk.onchange = function () {
        syncToggleBtn(dialBoldChk);
        setConfigVal('style_dialogueBold', dialBoldChk.checked ? 'true' : 'false');
        pulseRefreshBtn();
      };
    }

    var narrSizeSlider = doc.getElementById('dc-font-narr-size');
    narrSizeSlider.oninput = function () {
      doc.getElementById('dc-font-narr-size-label').innerText = narrSizeSlider.value + 'px';
      setConfigVal('style_narrationFontSize', narrSizeSlider.value);
    };
    narrSizeSlider.onchange = pulseRefreshBtn;

    var narrLightSlider = doc.getElementById('dc-font-narr-light');
    narrLightSlider.oninput = function () {
      doc.getElementById('dc-font-narr-light-label').innerText = narrLightSlider.value + '%';
      setConfigVal('style_narrationLightness', narrLightSlider.value);
    };
    narrLightSlider.onchange = pulseRefreshBtn;

    var dialSizeSlider = doc.getElementById('dc-font-dial-size');
    dialSizeSlider.oninput = function () {
      doc.getElementById('dc-font-dial-size-label').innerText = dialSizeSlider.value + 'px';
      setConfigVal('style_dialogueFontSize', dialSizeSlider.value);
    };
    dialSizeSlider.onchange = pulseRefreshBtn;

    var dialLightSlider = doc.getElementById('dc-font-dial-light');
    dialLightSlider.oninput = function () {
      doc.getElementById('dc-font-dial-light-label').innerText = dialLightSlider.value + '%';
      setConfigVal('style_dialogueLightness', dialLightSlider.value);
    };
    dialLightSlider.onchange = pulseRefreshBtn;

    var fxBoldChk = doc.getElementById('dc-font-fx-bold');
    if (fxBoldChk) {
      syncToggleBtn(fxBoldChk);
      fxBoldChk.onchange = function () {
        syncToggleBtn(fxBoldChk);
        var isB = fxBoldChk.checked ? 'true' : 'false';
        setConfigVal('style_fxBold', isB);
        setConfigVal('style_infoBold', isB);
        pulseRefreshBtn();
      };
    }

    var fxSizeSlider = doc.getElementById('dc-font-fx-size');
    if (fxSizeSlider) {
      fxSizeSlider.oninput = function () {
        doc.getElementById('dc-font-fx-size-label').innerText = fxSizeSlider.value + 'px';
        setConfigVal('style_fxFontSize', fxSizeSlider.value);
        setConfigVal('style_infoFontSize', fxSizeSlider.value);
      };
      fxSizeSlider.onchange = pulseRefreshBtn;
    }

    var fxLightSlider = doc.getElementById('dc-font-fx-light');
    if (fxLightSlider) {
      fxLightSlider.oninput = function () {
        doc.getElementById('dc-font-fx-light-label').innerText = fxLightSlider.value + '%';
        setConfigVal('style_fxLightness', fxLightSlider.value);
        setConfigVal('style_infoLightness', fxLightSlider.value);
      };
      fxLightSlider.onchange = pulseRefreshBtn;
    }

    /* ---------------- 全局字体（1.1.4） ----------------
       一行布局：左选来源（在线 / 本地），右给对应控件。
       没有「跟随默认」选项 —— 在线留空、或本地没选文件，就等于用默认字体。 */
    var fontModeSel = doc.getElementById('dc-font-mode');
    var fontUrlInput = doc.getElementById('dc-font-url');
    var fontFileInput = doc.getElementById('dc-font-file-input');
    var fontChooseBtn = doc.getElementById('dc-font-choose-btn');
    var fontClearBtn = doc.getElementById('dc-font-clear-btn');

    if (fontModeSel) {
      fontModeSel.onchange = function () {
        syncFontRow();
        setConfigVal('font_mode', fontModeSel.value);
      };
    }

    if (fontUrlInput) {
      fontUrlInput.oninput = function () {
        syncFontRow();
        setConfigVal('font_url', fontUrlInput.value.trim());
      };
      fontUrlInput.onchange = function () {
        syncFontRow();
        setConfigVal('font_url', fontUrlInput.value.trim());
        pulseRefreshBtn();
      };
    }

    if (fontChooseBtn && fontFileInput) {
      fontChooseBtn.onclick = function () { fontFileInput.click(); };
      fontFileInput.onchange = function () {
        var f = fontFileInput.files && fontFileInput.files[0];
        fontFileInput.value = '';
        if (!f) return;
        if (!/\.(woff2?|ttf|otf)$/i.test(f.name)) {
          showToast('请选择 .woff2 / .woff / .ttf / .otf 字体文件');
          return;
        }
        saveFontBlob(f, f.name)
          .then(function () { return setConfigVal('font_file_name', f.name); })
          .then(function () { return setConfigVal('font_mode', 'local'); })
          .then(function () {
            currentFontFileName = f.name;
            if (fontModeSel) fontModeSel.value = 'local';
            syncFontRow();
            showToast('已选择字体：' + f.name + '，点刷新或关闭面板应用');
            pulseRefreshBtn();
          })
          .catch(function (e) {
            console.warn('[气泡系统] 字体文件保存失败:', e);
            showToast('字体文件保存失败，换一个文件试试');
          });
      };
    }

    if (fontClearBtn) {
      fontClearBtn.onclick = function () {
        var online = !fontModeSel || fontModeSel.value !== 'local';
        if (online) {
          if (fontUrlInput) fontUrlInput.value = '';
          setConfigVal('font_url', '');
        } else {
          currentFontFileName = '';
          setConfigVal('font_file_name', '');
          deleteFontBlob();
        }
        syncFontRow();
        pulseRefreshBtn();
      };
    }

    syncFontRow();

    /* ---------------- 启用渲染（1.1.4） ---------------- */
    var renderEnabledChk = doc.getElementById('dc-render-enabled');
    if (renderEnabledChk) {
      syncToggleBtn(renderEnabledChk);
      renderEnabledChk.onchange = function () {
        syncToggleBtn(renderEnabledChk);
        setConfigVal('setting_renderEnabled', renderEnabledChk.checked ? 'true' : 'false');
        pulseRefreshBtn();
      };
    }

    setupCropperEvents();
    setupGridCropperEvents();
  }

  /* ---------------- 1:1 九宫格表情差分裁切（静在第一格，纯原生 Canvas） ---------------- */
  function clampGridOffsets() {
    if (!gridCropState.img) return;
    var S = GRID_CROP_SIZE;
    var eff = gridCropState.minScale * gridCropState.scale;
    var drawW = gridCropState.img.width * eff;
    var drawH = gridCropState.img.height * eff;
    var minX = Math.min(0, S - drawW);
    var minY = Math.min(0, S - drawH);
    if (gridCropState.offsetX > 0) gridCropState.offsetX = 0;
    if (gridCropState.offsetX < minX) gridCropState.offsetX = minX;
    if (gridCropState.offsetY > 0) gridCropState.offsetY = 0;
    if (gridCropState.offsetY < minY) gridCropState.offsetY = minY;
  }

  // 适配高分屏 DPR：让裁剪画布的预览图、参考线与汉字角标在 2x/3x 手机屏上同样清晰锐利
  function syncCanvasDpr(canvas, ctx, logicalSize) {
    var rawDpr = (mainWin && mainWin.devicePixelRatio) || (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    var dpr = Math.min(Math.max(rawDpr, 1), 4);
    var backing = Math.round(logicalSize * dpr);
    if (canvas.width !== backing || canvas.height !== backing) {
      canvas.width = backing;
      canvas.height = backing;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawGridCropCanvas() {
    var canvas = doc.getElementById('dc-grid-crop-canvas');
    if (!canvas || !gridCropState.img) return;
    var ctx = canvas.getContext('2d');
    var S = GRID_CROP_SIZE;
    var cell = S / 3;
    var pad = cell * (gridCropState.insetPct / 100);
    var boxSize = Math.max(4, cell - pad * 2);

    syncCanvasDpr(canvas, ctx, S);
    clampGridOffsets();
    ctx.clearRect(0, 0, S, S);

    // 1. 绘制底图
    var eff = gridCropState.minScale * gridCropState.scale;
    ctx.drawImage(
      gridCropState.img,
      gridCropState.offsetX,
      gridCropState.offsetY,
      gridCropState.img.width * eff,
      gridCropState.img.height * eff
    );

    // 2. 用 even-odd 遮罩压暗会被切掉的缝隙/边框
    if (pad > 0.2) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, S, S);
      for (var r = 0; r < 3; r++) {
        for (var c = 0; c < 3; c++) {
          ctx.rect(c * cell + pad, r * cell + pad, boxSize, boxSize);
        }
      }
      ctx.fillStyle = 'rgba(6, 13, 26, 0.56)';
      ctx.fill('evenodd');
      ctx.restore();
    }

    // 3. 绘制 9 个实际取样框与左上角表情单字角标
    var accent = currentThemeMode === 'light' ? '#5B3DF5' : '#7B61FF';
    ctx.save();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = accent;
    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (var i = 0; i < 9; i++) {
      var row = Math.floor(i / 3);
      var col = i % 3;
      var x = col * cell + pad;
      var y = row * cell + pad;
      ctx.strokeRect(x + 0.5, y + 0.5, boxSize - 1, boxSize - 1);

      var badgeW = 16;
      var badgeH = 16;
      ctx.fillStyle = 'rgba(6, 13, 26, 0.78)';
      ctx.fillRect(x + 2, y + 2, badgeW, badgeH);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(GRID_CROP_SLOTS[i].name, x + 2 + badgeW / 2, y + 2 + badgeH / 2 + 0.5);
    }
    ctx.restore();
  }

  function openGridCropper(dataUrl) {
    var img = new Image();
    img.onload = function () {
      var S = GRID_CROP_SIZE;
      gridCropState.img = img;
      gridCropState.minScale = Math.max(S / img.width, S / img.height);
      gridCropState.scale = 1;
      gridCropState.insetPct = 0;
      gridCropState.offsetX = (S - img.width * gridCropState.minScale) / 2;
      gridCropState.offsetY = (S - img.height * gridCropState.minScale) / 2;

      var scaleSlider = doc.getElementById('dc-grid-crop-scale');
      var scaleLabel = doc.getElementById('dc-grid-crop-scale-label');
      var insetSlider = doc.getElementById('dc-grid-crop-inset');
      var insetLabel = doc.getElementById('dc-grid-crop-inset-label');
      if (scaleSlider) scaleSlider.value = 100;
      if (scaleLabel) scaleLabel.innerText = '100%';
      if (insetSlider) insetSlider.value = 0;
      if (insetLabel) insetLabel.innerText = '0%';

      doc.getElementById('dc-grid-crop-modal').style.display = 'flex';
      syncModalDepth();
      drawGridCropCanvas();
    };
    img.onerror = function () {
      showToast('图片读取失败，请换一张图片重试');
    };
    img.src = dataUrl;
  }

  function setupGridCropperEvents() {
    var wrap = doc.getElementById('dc-grid-crop-canvas-wrap');
    var scaleSlider = doc.getElementById('dc-grid-crop-scale');
    var scaleLabel = doc.getElementById('dc-grid-crop-scale-label');
    var insetSlider = doc.getElementById('dc-grid-crop-inset');
    var insetLabel = doc.getElementById('dc-grid-crop-inset-label');
    if (!wrap || !scaleSlider || !insetSlider) return;

    var onStart = function (e) {
      if (!gridCropState.img) return;
      gridCropState.isDragging = true;
      var pt = e.touches ? e.touches[0] : e;
      gridCropState.startX = pt.clientX - gridCropState.offsetX;
      gridCropState.startY = pt.clientY - gridCropState.offsetY;
    };
    var onMove = function (e) {
      if (!gridCropState.isDragging || !gridCropState.img) return;
      var pt = e.touches ? e.touches[0] : e;
      gridCropState.offsetX = pt.clientX - gridCropState.startX;
      gridCropState.offsetY = pt.clientY - gridCropState.startY;
      drawGridCropCanvas();
    };
    var onEnd = function () {
      gridCropState.isDragging = false;
    };

    wrap.onmousedown = onStart;
    wrap.ontouchstart = onStart;
    if (!gridCropperEventsBound) {
      gridCropperEventsBound = true;
      doc.addEventListener('mousemove', onMove);
      doc.addEventListener('mouseup', onEnd);
      doc.addEventListener('touchmove', onMove, { passive: true });
      doc.addEventListener('touchend', onEnd);
    }

    scaleSlider.oninput = function () {
      if (!gridCropState.img) return;
      var oldScale = gridCropState.scale;
      var newScale = parseInt(scaleSlider.value, 10) / 100;
      if (isNaN(newScale) || newScale < 1) newScale = 1;
      var half = GRID_CROP_SIZE / 2;
      var ratio = newScale / oldScale;
      gridCropState.offsetX = half - (half - gridCropState.offsetX) * ratio;
      gridCropState.offsetY = half - (half - gridCropState.offsetY) * ratio;
      gridCropState.scale = newScale;
      if (scaleLabel) scaleLabel.innerText = Math.round(newScale * 100) + '%';
      drawGridCropCanvas();
    };

    insetSlider.oninput = function () {
      var pct = parseFloat(insetSlider.value);
      if (isNaN(pct) || pct < 0) pct = 0;
      if (pct > 15) pct = 15;
      gridCropState.insetPct = pct;
      if (insetLabel) insetLabel.innerText = pct + '%';
      drawGridCropCanvas();
    };

    doc.getElementById('dc-grid-crop-cancel').onclick = function () {
      doc.getElementById('dc-grid-crop-modal').style.display = 'none';
      syncModalDepth();
      gridCropState.img = null;
    };

    doc.getElementById('dc-grid-crop-confirm').onclick = function () {
      var img = gridCropState.img;
      if (!img) return;
      var S = GRID_CROP_SIZE;
      var cell = S / 3;
      var pad = cell * (gridCropState.insetPct / 100);
      var boxSize = Math.max(4, cell - pad * 2);
      var eff = gridCropState.minScale * gridCropState.scale;

      var confirmBtn = doc.getElementById('dc-grid-crop-confirm');
      if (confirmBtn) confirmBtn.disabled = true;

      // 直接从原图高分辨率取样 9 个正方形，导出 256×256 PNG（无遮罩、无参考线）
      var tasks = GRID_CROP_SLOTS.map(function (slot, i) {
        return new Promise(function (resolve) {
          var row = Math.floor(i / 3);
          var col = i % 3;
          var gx = col * cell + pad;
          var gy = row * cell + pad;
          var sx = (gx - gridCropState.offsetX) / eff;
          var sy = (gy - gridCropState.offsetY) / eff;
          var sSize = boxSize / eff;

          var outCanvas = doc.createElement('canvas');
          outCanvas.width = 256;
          outCanvas.height = 256;
          var outCtx = outCanvas.getContext('2d');
          outCtx.drawImage(img, sx, sy, sSize, sSize, 0, 0, 256, 256);
          outCanvas.toBlob(function (blob) {
            resolve({ slot: slot, blob: blob });
          }, 'image/png');
        });
      });

      Promise.all(tasks).then(function (results) {
        if (!editCharState.expressions) editCharState.expressions = {};
        var count = 0;
        results.forEach(function (res) {
          if (!res.blob) return;
          count++;
          if (res.slot.id === 'calm') {
            editCharState.imageBlob = res.blob;
          } else {
            editCharState.expressions[res.slot.id] = res.blob;
          }
        });
        var nameVal = (doc.getElementById('dc-char-name-input') && doc.getElementById('dc-char-name-input').value) || '';
        var colorVal = (doc.getElementById('dc-color-hex-input') && doc.getElementById('dc-color-hex-input').value) || '#60a5fa';
        updateSubModalAvatarPreview(editCharState.imageBlob, nameVal, colorVal);
        var foldBody = doc.getElementById('dc-expr-fold-body');
        if (foldBody) foldBody.classList.remove('dc-hidden');
        updateExprDiffGridUI();
        doc.getElementById('dc-grid-crop-modal').style.display = 'none';
        syncModalDepth();
        gridCropState.img = null;
        if (confirmBtn) confirmBtn.disabled = false;
        showToast('已裁切导入 ' + count + ' 张表情，请点保存');
      }).catch(function () {
        if (confirmBtn) confirmBtn.disabled = false;
        showToast('九宫格裁切失败，请重试');
      });
    };
  }

  function setPreviewUrl(slotKey, blob) {
    if (subModalPreviewUrls[slotKey]) {
      try { URL.revokeObjectURL(subModalPreviewUrls[slotKey]); } catch (e) {}
      delete subModalPreviewUrls[slotKey];
    }
    if (!blob) return '';
    var url = URL.createObjectURL(blob);
    subModalPreviewUrls[slotKey] = url;
    return url;
  }

  function updateExprDrawerStatus() {
    var statusEl = doc.getElementById('dc-expr-fold-status');
    var bodyEl = doc.getElementById('dc-expr-fold-body');
    if (!statusEl) return;
    var count = 0;
    var map = editCharState.expressions || {};
    EXPR_DIFF_LIST.forEach(function (ex) {
      if (map[ex.id]) count++;
    });
    var isHidden = !bodyEl || bodyEl.classList.contains('dc-hidden');
    statusEl.innerText = count + '/' + EXPR_DIFF_LIST.length + ' · ' + (isHidden ? '▼ 展开' : '▲ 收起');
  }

  function updateExprDiffGridUI() {
    var map = editCharState.expressions || {};
    EXPR_DIFF_LIST.forEach(function (ex) {
      var thumb = doc.getElementById('dc-expr-thumb-' + ex.id);
      if (!thumb) return;
      var slot = thumb.closest('.dc-expr-slot');
      var blob = map[ex.id] || null;
      if (blob) {
        var url = setPreviewUrl(ex.id, blob);
        thumb.innerHTML = '<img src="' + url + '" alt="' + ex.name + '">';
        if (slot) slot.classList.add('has-img');
      } else {
        setPreviewUrl(ex.id, null);
        thumb.innerHTML = '+';
        if (slot) slot.classList.remove('has-img');
      }
    });
    updateExprDrawerStatus();
  }

  function updateSubModalAvatarPreview(blob, displayName, color) {
    var circleBox = doc.getElementById('dc-sub-avatar-circle');
    var badge = '<span class="dc-default-expr-badge">静</span>';
    if (blob) {
      var url = setPreviewUrl('calm', blob);
      circleBox.innerHTML = '<img src="' + url + '" style="width:100%;height:100%;object-fit:cover;">' + badge;
    } else {
      setPreviewUrl('calm', null);
      var initial = displayName ? escHtml(displayName.charAt(0)) : '?';
      circleBox.innerHTML = '<span style="font-size:20px;color:#fff;font-weight:bold;">' + initial + '</span>' + badge;
      circleBox.style.background = color || '#60a5fa';
    }
  }

  function openSubModalForCreate() {
    editCharState.originalAlias = '';
    editCharState.imageBlob = null;
    editCharState.expressions = {};
    editCharState.pendingCropTarget = 'calm';
    editCharState.hsl = { h: 210, s: 80, l: 60 };
    doc.getElementById('dc-char-name-input').value = '';
    doc.getElementById('dc-sub-modal-title').innerText = editCharState.isUserMode ? '添加用户角色' : '添加角色配置';
    doc.getElementById('dc-btn-save-char').innerText = '保存角色配置';
    
    doc.getElementById('dc-hsl-h').value = 210;
    doc.getElementById('dc-hsl-s').value = 80;
    doc.getElementById('dc-hsl-l').value = 60;
    doc.getElementById('dc-color-hex-input').value = '#60a5fa';
    doc.getElementById('dc-color-preview-block').style.background = '#60a5fa';
    updateSubModalAvatarPreview(null, '?', '#60a5fa');
    var foldBody = doc.getElementById('dc-expr-fold-body');
    if (foldBody) foldBody.classList.add('dc-hidden');
    updateExprDiffGridUI();

    doc.getElementById('dc-sub-modal').style.display = 'flex';
    syncModalDepth();
  }

  function openSubModalForEdit(item) {
    editCharState.originalAlias = item.alias;
    editCharState.imageBlob = item.imageBlob;
    editCharState.expressions = Object.assign({}, item.expressions || {});
    editCharState.pendingCropTarget = 'calm';
    editCharState.isUserMode = !!item.isUser;
    
    doc.getElementById('dc-char-name-input').value = item.displayName || item.alias;
    doc.getElementById('dc-sub-modal-title').innerText = '修改角色配置：' + (item.displayName || item.alias);
    doc.getElementById('dc-btn-save-char').innerText = '保存修改';

    var colorHex = item.color || '#60a5fa';
    var hsl = item.hsl || hexToHsl(colorHex) || { h: 210, s: 80, l: 60 };
    editCharState.hsl = hsl;

    doc.getElementById('dc-hsl-h').value = hsl.h;
    doc.getElementById('dc-hsl-s').value = hsl.s;
    doc.getElementById('dc-hsl-l').value = hsl.l;
    doc.getElementById('dc-color-hex-input').value = colorHex;
    doc.getElementById('dc-color-preview-block').style.background = colorHex;
    
    updateSubModalAvatarPreview(item.imageBlob, item.displayName || item.alias, colorHex);
    var foldBody = doc.getElementById('dc-expr-fold-body');
    if (foldBody) foldBody.classList.add('dc-hidden');
    updateExprDiffGridUI();
    doc.getElementById('dc-sub-modal').style.display = 'flex';
    syncModalDepth();
  }

  function renderAvatarGridList() {
    var grid = doc.getElementById('dc-avatar-grid-list');
    if (!grid) return;

    getAllAvatars().then(function (avatars) {
      var filtered = avatars.filter(function (it) {
        return editCharState.isUserMode ? !!it.isUser : !it.isUser;
      });

      if (!filtered || filtered.length === 0) {
        grid.innerHTML = '<div style="color:var(--p-muted);grid-column:1/-1;text-align:center;padding:24px 12px;background:var(--p-card);border:1px solid var(--p-line);border-radius:var(--p-r-card);">暂无已配置角色，点击上方「添加角色配置」开始添加</div>';
        return;
      }

      var html = '';
      filtered.forEach(function (item) {
        var color = item.color || '#60a5fa';
        var firstChar = escHtml(item.displayName ? item.displayName.charAt(0) : '?');
        var avatarHtml = '';
        if (item.imageBlob) {
          var cacheKey = item.alias + '|' + (item.updatedAt || 0);
          var url = gridBlobUrlCache[cacheKey];
          if (!url) {
            url = URL.createObjectURL(item.imageBlob);
            gridBlobUrlCache[cacheKey] = url;
          }
          avatarHtml = '<img class="dc-avatar-img" src="' + url + '">';
        } else {
          avatarHtml = '<div class="dc-avatar-placeholder-card" style="background:' + escHtml(color) + ';">' + firstChar + '</div>';
        }

        html += [
          '<div class="dc-avatar-card" data-alias="' + escHtml(item.alias) + '">',
          '  <button class="dc-btn-del" data-del="' + escHtml(item.alias) + '" title="删除此角色配置">&times;</button>',
          '  ' + avatarHtml,
          '  <div style="display:flex;align-items:center;">',
          '    <span class="dc-avatar-name">' + escHtml(item.displayName) + '</span>',
          '    <span class="dc-color-dot" style="background:' + escHtml(color) + ';"></span>',
          '  </div>',
          '</div>'
        ].join('\n');
      });
      grid.innerHTML = html;

      grid.querySelectorAll('.dc-avatar-card').forEach(function (card) {
        card.onclick = function (e) {
          if (e.target.classList.contains('dc-btn-del')) return;
          var alias = this.getAttribute('data-alias');
          var targetItem = filtered.find(function (it) { return it.alias === alias; });
          if (targetItem) openSubModalForEdit(targetItem);
        };
      });

      grid.querySelectorAll('[data-del]').forEach(function (btn) {
        btn.onclick = function (e) {
          e.stopPropagation();
          var alias = this.getAttribute('data-del');
          if (confirm('确定要删除【' + alias + '】的角色配置吗？')) {
            deleteAvatar(alias).then(function () {
              renderAvatarGridList();
            });
          }
        };
      });
    });
  }

  function loadGlobalConfigUI() {
    getConfigVal('style_themeMode', 'dark').then(function (mode) {
      updateThemeBtnUI(mode);
    });

    getConfigVal('style_layoutAlign', 'auto').then(function (val) {
      var el = doc.getElementById('dc-layout-align-select');
      if (el) el.value = val;
    });

    getConfigVal('style_narrationAlign', 'left').then(function (val) {
      var el = doc.getElementById('dc-narration-align-select');
      if (el) el.value = val;
    });

    getConfigVal('style_fxAlign', 'center').then(function (val) {
      var el = doc.getElementById('dc-fx-align-select');
      if (el) el.value = val;
    });

    // 头像缩放：100%~150%（100% = 44px，150% = 66px）
    getConfigVal('style_avatarScale', '100').then(function (scaleVal) {
      var scale = parseInt(scaleVal, 10);
      if (isNaN(scale)) scale = 100;
      if (scale < 100) scale = 100;
      if (scale > 150) scale = 150;
      var slider = doc.getElementById('dc-avatar-scale-slider');
      var label = doc.getElementById('dc-avatar-scale-val-label');
      if (slider) slider.value = scale;
      if (label) label.innerText = scale + '%';
    });

    // 头像圆角：0% ~ 50%（兼容旧版 px 值，按 44px 基准自动换算为百分比）
    getConfigVal('style_avatarRadius', '').then(function (rad) {
      var s = String(rad == null ? '' : rad).trim();
      var num = parseFloat(s);
      if (!s || isNaN(num)) {
        num = 25;
      } else if (s.indexOf('px') !== -1) {
        num = Math.round((num / 44) * 100);
      }
      if (num < 0) num = 0;
      if (num > 50) num = 50;
      var slider = doc.getElementById('dc-radius-slider');
      var label = doc.getElementById('dc-radius-val-label');
      var preview = doc.getElementById('dc-slider-preview-box');
      if (slider) slider.value = num;
      if (label) label.innerText = num + '%';
      if (preview) preview.style.borderRadius = num + '%';
    });

    // 浓度：1.1.1 起回到原来的 5%（气泡颜色改回 HEX 鲜艳色系，浓度也随之回归）
    getConfigVal('style_bubbleOpacity', '0.05').then(function (op) {
      var percent = Math.round(parseFloat(op) * 100);
      if (isNaN(percent)) percent = 5;
      var slider = doc.getElementById('dc-opacity-slider');
      var label = doc.getElementById('dc-opacity-val-label');
      if (slider) slider.value = percent;
      if (label) label.innerText = percent + '%';
    });

    getConfigVal('setting_tripleClickEdit', 'true').then(function (val) {
      var chk = doc.getElementById('dc-triple-click-edit');
      if (chk) {
        chk.checked = (val === true || val === 'true');
        syncToggleBtn(chk);
      }
    });

    // 全局字体（1.1.4）：一次性读完三件事再应用，避免三次重注入。
    // 老配置里的 'default' 一律显示成 'online'（在线留空 = 默认字体）。
    Promise.all([
      getConfigVal('font_mode', 'online'),
      getConfigVal('font_url', ''),
      getConfigVal('font_file_name', '')
    ]).then(function (vals) {
      var mode = (vals[0] === 'local') ? 'local' : 'online';
      var sel = doc.getElementById('dc-font-mode');
      var urlEl = doc.getElementById('dc-font-url');
      if (sel) sel.value = mode;
      if (urlEl) urlEl.value = vals[1] || '';
      currentFontFileName = vals[2] || '';
      try { syncFontRow(); } catch (e) {}
      try { applyFontByMode(mode); } catch (e) {}
    }).catch(function () {});

    // 启用渲染（1.1.4）
    getConfigVal('setting_renderEnabled', 'true').then(function (val) {
      var chk = doc.getElementById('dc-render-enabled');
      if (chk) {
        chk.checked = (val === true || val === 'true');
        syncToggleBtn(chk);
      }
    });

    getConfigVal('setting_bubbleTags', '').then(function (val) {
      var el = doc.getElementById('dc-bubble-tags');
      if (el) {
        el.value = val || '';
        renderTagChips('dc-bubble-tags', 'dc-bubble-tags-box', 'setting_bubbleTags');
      }
    });

    getConfigVal('setting_ignoreTags', '').then(function (val) {
      var el = doc.getElementById('dc-ignore-tags');
      if (el) {
        el.value = val || '';
        renderTagChips('dc-ignore-tags', 'dc-ignore-tags-box', 'setting_ignoreTags');
      }
    });

    getConfigVal('style_narrationFontSize', '14').then(function (val) {
      var slider = doc.getElementById('dc-font-narr-size');
      var label = doc.getElementById('dc-font-narr-size-label');
      if (slider) slider.value = val;
      if (label) label.innerText = val + 'px';
    });

    getConfigVal('style_narrationLightness', '68').then(function (val) {
      var slider = doc.getElementById('dc-font-narr-light');
      var label = doc.getElementById('dc-font-narr-light-label');
      if (slider) slider.value = val;
      if (label) label.innerText = val + '%';
    });

    getConfigVal('style_dialogueFontSize', '16').then(function (val) {
      var slider = doc.getElementById('dc-font-dial-size');
      var label = doc.getElementById('dc-font-dial-size-label');
      if (slider) slider.value = val;
      if (label) label.innerText = val + 'px';
    });

    getConfigVal('style_dialogueLightness', '93').then(function (val) {
      var slider = doc.getElementById('dc-font-dial-light');
      var label = doc.getElementById('dc-font-dial-light-label');
      if (slider) slider.value = val;
      if (label) label.innerText = val + '%';
    });

    getConfigVal('style_fxFontSize', '15').then(function (val) {
      var slider = doc.getElementById('dc-font-fx-size');
      var label = doc.getElementById('dc-font-fx-size-label');
      if (slider) slider.value = val;
      if (label) label.innerText = val + 'px';
    });

    getConfigVal('style_fxLightness', '68').then(function (val) {
      var slider = doc.getElementById('dc-font-fx-light');
      var label = doc.getElementById('dc-font-fx-light-label');
      if (slider) slider.value = val;
      if (label) label.innerText = val + '%';
    });

    getConfigVal('style_narrationBold', 'false').then(function (val) {
      var chk = doc.getElementById('dc-font-narr-bold');
      if (chk) {
        chk.checked = (val === 'true' || val === true);
        syncToggleBtn(chk);
      }
    });

    getConfigVal('style_dialogueBold', 'false').then(function (val) {
      var chk = doc.getElementById('dc-font-dial-bold');
      if (chk) {
        chk.checked = (val === 'true' || val === true);
        syncToggleBtn(chk);
      }
    });

    getConfigVal('style_fxBold', 'true').then(function (val) {
      var chk = doc.getElementById('dc-font-fx-bold');
      if (chk) {
        chk.checked = (val === 'true' || val === true);
        syncToggleBtn(chk);
      }
    });
  }

  function openCropper(dataUrl, callback) {
    cropState.callback = callback;
    var img = new Image();
    img.onload = function () {
      cropState.img = img;
      var minSide = Math.min(img.width, img.height);
      cropState.minScale = 240 / minSide;
      cropState.scale = cropState.minScale;
      cropState.offsetX = (240 - img.width * cropState.scale) / 2;
      cropState.offsetY = (240 - img.height * cropState.scale) / 2;

      var modal = doc.getElementById('dc-crop-modal');
      modal.style.display = 'flex';
      syncModalDepth();
      doc.getElementById('dc-crop-scale').value = 100;
      drawCropCanvas();
    };
    img.src = dataUrl;
  }

  function drawCropCanvas() {
    var canvas = doc.getElementById('dc-crop-canvas');
    if (!canvas || !cropState.img) return;
    var ctx = canvas.getContext('2d');
    syncCanvasDpr(canvas, ctx, 240);
    ctx.clearRect(0, 0, 240, 240);

    var w = cropState.img.width * cropState.scale;
    var h = cropState.img.height * cropState.scale;

    if (cropState.offsetX > 0) cropState.offsetX = 0;
    if (cropState.offsetY > 0) cropState.offsetY = 0;
    if (cropState.offsetX + w < 240) cropState.offsetX = 240 - w;
    if (cropState.offsetY + h < 240) cropState.offsetY = 240 - h;

    ctx.drawImage(cropState.img, cropState.offsetX, cropState.offsetY, w, h);
  }

  function setupCropperEvents() {
    var canvas = doc.getElementById('dc-crop-canvas');
    var scaleInput = doc.getElementById('dc-crop-scale');

    function getPos(e) {
      if (e.touches && e.touches.length > 0) {
        return { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
      return { x: e.clientX, y: e.clientY };
    }

    function onStart(e) {
      cropState.isDragging = true;
      var p = getPos(e);
      cropState.startX = p.x - cropState.offsetX;
      cropState.startY = p.y - cropState.offsetY;
    }

    function onMove(e) {
      if (cropState.isDragging) {
        var p = getPos(e);
        cropState.offsetX = p.x - cropState.startX;
        cropState.offsetY = p.y - cropState.startY;
        drawCropCanvas();
      }
    }

    function onEnd() {
      cropState.isDragging = false;
    }

    canvas.addEventListener('mousedown', onStart);
    canvas.addEventListener('touchstart', onStart, { passive: true });

    // canvas 是每次重建的新元素，必须重新绑定；document 级监听器只绑一次，避免反复开面板越积越多
    if (!cropperEventsBound) {
      cropperEventsBound = true;

      doc.addEventListener('mousemove', onMove);
      doc.addEventListener('touchmove', onMove, { passive: true });

      doc.addEventListener('mouseup', onEnd);
      doc.addEventListener('touchend', onEnd);
    }

    scaleInput.oninput = function () {
      var factor = parseInt(scaleInput.value, 10) / 100;
      var oldScale = cropState.scale;
      cropState.scale = cropState.minScale * factor;

      var cx = 120;
      var cy = 120;
      cropState.offsetX = cx - (cx - cropState.offsetX) * (cropState.scale / oldScale);
      cropState.offsetY = cy - (cy - cropState.offsetY) * (cropState.scale / oldScale);

      drawCropCanvas();
    };

    doc.getElementById('dc-crop-cancel').onclick = function () {
      doc.getElementById('dc-crop-modal').style.display = 'none';
      syncModalDepth();
      cropState.img = null;
    };

    doc.getElementById('dc-crop-confirm').onclick = function () {
      var img = cropState.img;
      if (!img) return;
      var outCanvas = doc.createElement('canvas');
      outCanvas.width = 256;
      outCanvas.height = 256;
      var outCtx = outCanvas.getContext('2d');
      // 直接从原图按逻辑坐标高清取样，避免 DPR 缩放后从预览画布误裁一角
      var sx = -cropState.offsetX / cropState.scale;
      var sy = -cropState.offsetY / cropState.scale;
      var sSize = 240 / cropState.scale;
      outCtx.drawImage(img, sx, sy, sSize, sSize, 0, 0, 256, 256);

      outCanvas.toBlob(function (blob) {
        if (blob && cropState.callback) {
          cropState.callback(blob);
        }
        doc.getElementById('dc-crop-modal').style.display = 'none';
        syncModalDepth();
        cropState.img = null;
      }, 'image/png');
    };
  }

  function openPanel() {
    // 每次打开面板会重建 DOM 并默认选中「角色配置」Tab，必须同步重置内存状态，
    // 避免上次在「用户配置」关闭后再次打开时 Tab 高亮与列表内容错位。
    editCharState.isUserMode = false;
    injectUI();
    renderAvatarGridList();
    loadPanelConfig();
    var wrap = doc.getElementById('dc-panel-root-wrap');
    if (wrap) {
      wrap.style.display = 'flex';
      wrap.scrollTop = 0;
      syncModalDepth();
      requestAnimationFrame(function () {
        syncTabIndicator(true);
      });
    }
  }

  /**
   * 装载面板里的各项配置值。
   * ⚠️ 这条路径**绝不能依赖任何前置异步步骤**：一旦被挂住，面板就会一直显示 HTML 里的默认值
   * （表现就是"面板里没打勾 / 滑条都在默认位"，但引擎按已存的值照常工作）—— 踩过这个坑。
   * 视觉迁移**不在这里**：它在脚本加载时已经跑过了（见文件末尾），绝不能放在这条交互路径上，
   * 否则用户刚改的值会被迁移的写入盖掉（手机端最容易撞上）。
   */
  function getDefaultRulePrompt() {
    if (typeof window !== 'undefined' && typeof window.__CB_DEFAULT_WORLDINFO_PROMPT__ === 'string') {
      return window.__CB_DEFAULT_WORLDINFO_PROMPT__;
    }
    return '';
  }

  function loadRulePromptUI() {
    var el = doc.getElementById('dc-rule-prompt-textarea');
    if (!el) return;
    // 先同步填上内置默认规则，避免异步读库期间空白闪烁
    var def = getDefaultRulePrompt();
    if (!el.value && def) el.value = def;
    getConfigVal('wi_custom_prompt', '').then(function (val) {
      el.value = (val && String(val).trim()) ? String(val) : def;
    }).catch(function () {
      el.value = def;
    });
  }

  function getDefaultExprPrompt() {
    if (typeof window !== 'undefined' && typeof window.__CB_DEFAULT_EXPR_PROMPT__ === 'string') {
      return window.__CB_DEFAULT_EXPR_PROMPT__;
    }
    return '';
  }

  function loadExprPromptUI() {
    var el = doc.getElementById('dc-expr-prompt-textarea');
    if (!el) return;
    var def = getDefaultExprPrompt();
    if (!el.value && def) el.value = def;
    getConfigVal('expr_custom_prompt', '').then(function (val) {
      el.value = (val && String(val).trim()) ? String(val) : def;
    }).catch(function () {
      el.value = def;
    });
  }

  function loadPanelConfig() {
    try {
      loadGlobalConfigUI();
      loadRulePromptUI();
      loadExprPromptUI();
    } catch (e) {
      console.warn('[气泡系统] 面板配置装载异常（已忽略，不影响其它功能）:', e);
    }
  }

  function findActiveEditor(mesEl) {
    if (!mesEl) return null;
    var el = mesEl.querySelector('#curEditTextarea, .mes_edit_textarea, textarea:not(#dcSource):not(.dc-source)');
    if (el) return el;
    el = mesEl.querySelector('[contenteditable="true"]');
    if (el && !el.closest('#dc-panel-root-wrap, #dc-sub-modal, #dc-crop-modal')) return el;
    return null;
  }

  function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function findTargetIndices(text, query) {
    if (!text || !query) return null;
    var q = query.trim();
    if (!q) return null;

    // 1. 精确匹配或空格容错匹配
    var safeQ = escapeRegex(q).replace(/\s+/g, '\\s+');
    var reg1 = new RegExp(safeQ, 'i');
    var match1 = text.match(reg1);
    if (match1 && match1.index !== undefined) {
      return { start: match1.index, end: match1.index + match1[0].length };
    }

    // 2. 剥离 Markdown 强调与特殊标点（* _ ~ ` 📃）后匹配
    var cleanQ = q.replace(/[*_~`📃]/g, '').trim();
    if (cleanQ && cleanQ !== q) {
      var cleanSafe = escapeRegex(cleanQ).replace(/\s+/g, '\\s+');
      var reg2 = new RegExp(cleanSafe, 'i');
      var match2 = text.match(reg2);
      if (match2 && match2.index !== undefined) {
        return { start: match2.index, end: match2.index + match2[0].length };
      }
    }

    // 3. 逐字穿透容错匹配（针对文本中夹杂 Markdown、括号或气泡格式符号）
    var chars = Array.from(cleanQ || q);
    if (chars.length > 0 && chars.length <= 100) {
      var flexPattern = '[*_~`]*' + chars.map(function (ch) {
        return /\s/.test(ch) ? '\\s+' : escapeRegex(ch);
      }).join('[:：\\s*_~`]*') + '[*_~`]*';
      try {
        var reg3 = new RegExp(flexPattern, 'i');
        var match3 = text.match(reg3);
        if (match3 && match3.index !== undefined) {
          return { start: match3.index, end: match3.index + match3[0].length };
        }
      } catch (e) {}
    }

    // 4. 长文本前缀/核心片段匹配（取前 15-20 字）
    var sample = (cleanQ || q).replace(/^[^\w\u4e00-\u9fa5]+/, '');
    if (sample.length > 15) {
      var prefix = sample.substring(0, 15).trim();
      if (prefix) {
        var preSafe = escapeRegex(prefix).replace(/\s+/g, '\\s+');
        var reg4 = new RegExp(preSafe, 'i');
        var match4 = text.match(reg4);
        if (match4 && match4.index !== undefined) {
          return { start: match4.index, end: match4.index + match4[0].length };
        }
      }
    }

    return null;
  }

  function locateAndScrollTextarea(editorEl, targetText) {
    if (!editorEl) return;

    try {
      if (typeof editorEl.scrollIntoView === 'function') {
        editorEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    } catch (e) {}

    var isTextarea = (editorEl.tagName === 'TEXTAREA' || editorEl.tagName === 'INPUT');
    var fullText = isTextarea ? (editorEl.value || '') : (editorEl.textContent || '');
    var matchRes = findTargetIndices(fullText, targetText);

    if (isTextarea) {
      editorEl.focus();
      if (matchRes) {
        editorEl.setSelectionRange(matchRes.start, matchRes.end);

        // 利用镜像 div 计算纵向像素偏移，对齐最佳视野（约 30% 视口）
        try {
          var computed = mainWin.getComputedStyle(editorEl);
          var mirror = mainWin.document.getElementById('__dc_textarea_mirror');
          if (!mirror) {
            mirror = mainWin.document.createElement('div');
            mirror.id = '__dc_textarea_mirror';
            mirror.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;box-sizing:border-box;left:-9999px;top:-9999px;white-space:pre-wrap;word-wrap:break-word;word-break:break-word;overflow-wrap:break-word;';
            mainWin.document.body.appendChild(mirror);
          }
          mirror.style.width = (editorEl.clientWidth || 300) + 'px';
          mirror.style.padding = computed.paddingTop + ' ' + computed.paddingRight + ' ' + computed.paddingBottom + ' ' + computed.paddingLeft;
          mirror.style.font = computed.font;
          mirror.style.fontSize = computed.fontSize;
          mirror.style.fontFamily = computed.fontFamily;
          mirror.style.fontWeight = computed.fontWeight;
          mirror.style.lineHeight = computed.lineHeight;

          var beforeSel = editorEl.value.substring(0, matchRes.start);
          mirror.textContent = beforeSel;

          var offsetTop = mirror.offsetHeight;
          var lineH = parseFloat(computed.lineHeight) || 20;
          var targetScroll = offsetTop + lineH / 2 - editorEl.clientHeight * 0.3;
          targetScroll = Math.max(0, targetScroll);
          var maxScroll = editorEl.scrollHeight - editorEl.clientHeight;
          if (maxScroll > 0) {
            targetScroll = Math.min(maxScroll, targetScroll);
          }

          if (typeof editorEl.scrollTo === 'function') {
            editorEl.scrollTo({ top: targetScroll, behavior: 'smooth' });
          } else {
            editorEl.scrollTop = targetScroll;
          }
        } catch (err) {
          console.warn('[气泡系统] 文本域定位滚动计算异常:', err);
        }
      }
    } else {
      editorEl.focus();
    }
  }

  function triggerMessageEdit(mesEl, targetText) {
    if (!mesEl) return false;

    // 若当前消息已处于编辑中，直接对现有编辑器进行定位与高亮
    var activeEditor = findActiveEditor(mesEl);
    if (activeEditor) {
      locateAndScrollTextarea(activeEditor, targetText);
      return true;
    }

    var editSelectors = [
      '.mes_edit',
      '.fa-pencil',
      '.fa-edit',
      '[title*="编辑"]',
      '[title*="Edit"]',
      '[aria-label*="编辑"]',
      '[data-action="edit"]'
    ];

    for (var i = 0; i < editSelectors.length; i++) {
      var el = mesEl.querySelector(editSelectors[i]);
      if (el) {
        var btn = el.closest('button, .mes_button, a') || el;
        try {
          var obs = null;
          var timer = null;
          var cleanup = function () {
            if (obs) { obs.disconnect(); obs = null; }
            if (timer) { clearTimeout(timer); timer = null; }
          };

          obs = new MutationObserver(function (mutations) {
            for (var m = 0; m < mutations.length; m++) {
              if (mutations[m].type === 'childList' && mutations[m].addedNodes.length > 0) {
                var ed = findActiveEditor(mesEl);
                if (ed) {
                  cleanup();
                  setTimeout(function () {
                    locateAndScrollTextarea(ed, targetText);
                  }, 16);
                  return;
                }
              }
            }
          });

          timer = setTimeout(function () {
            cleanup();
            var ed = findActiveEditor(mesEl);
            if (ed) {
              locateAndScrollTextarea(ed, targetText);
            }
          }, 3000);

          obs.observe(mesEl, { childList: true, subtree: true });

          btn.click();

          var immediateEd = findActiveEditor(mesEl);
          if (immediateEd) {
            cleanup();
            setTimeout(function () {
              locateAndScrollTextarea(immediateEd, targetText);
            }, 16);
          }

          return true;
        } catch (e) {}
      }
    }
    return false;
  }

  function initTripleClickGlobalListener() {
    if (mainWin.__dc_triple_click_initialized) return;
    mainWin.__dc_triple_click_initialized = true;

    mainWin.__dc_triggerMessageEdit = triggerMessageEdit;

    mainWin.document.addEventListener('click', function (e) {
      if (e.detail !== 3) return;

      var cfg = {};
      try {
        cfg = JSON.parse(mainWin.localStorage.getItem('dc_config_meta') || '{}');
      } catch (err) {}
      // 默认开启，仅显式为 false / 'false' 时关闭
      if (cfg.setting_tripleClickEdit === false || cfg.setting_tripleClickEdit === 'false') {
        return;
      }

      // 忽略输入框、文本域、下拉框、按钮或面板内的点击
      if (e.target.closest('textarea, input, select, button, .dc-p-modal, #dc-panel-root-wrap, #dc-main-modal, #dc-sub-modal, #dc-crop-modal, #dc-grid-crop-modal, #dc-tag-modal')) {
        return;
      }

      var mesEl = e.target.closest('.mes');
      if (mesEl) {
        var targetText = '';
        try {
          var sel = mainWin.getSelection ? mainWin.getSelection().toString() : '';
          if (sel && sel.trim()) {
            targetText = sel.trim();
          }
        } catch (selErr) {}
        if (!targetText && e.target) {
          var contentEl = e.target.closest('.mes_text, p, blockquote, span, div');
          if (contentEl) {
            targetText = (contentEl.innerText || contentEl.textContent || '').trim();
          }
        }

        var handled = triggerMessageEdit(mesEl, targetText);
        if (handled) {
          try {
            var mainSel = mainWin.getSelection ? mainWin.getSelection() : null;
            if (mainSel) mainSel.removeAllRanges();
          } catch (err) {}
        }
      }
    }, true);
  }

  if (typeof eventOn === 'function' && typeof getButtonEvent === 'function') {
    eventOn(getButtonEvent('气泡管理'), openPanel);
  }

  if (typeof window !== 'undefined') {
    window.openBubbleDialogueAdmin = openPanel;
  }

  initTripleClickGlobalListener();

  // 全局字体：脚本加载时就应用一次，**不打开面板也生效**。
  // 只读 localStorage 镜像（同步、便宜）；本地字体要异步取 Blob，所以走 promise 链。
  try {
    var bootFontMode = 'default';
    try { bootFontMode = readConfigMeta().font_mode || 'default'; } catch (e) {}
    applyFontByMode(bootFontMode);
  } catch (e) {}

  // 一次性视觉迁移：**在脚本加载时跑一次**，不要放在面板打开/切 Tab 的路径上。
  // 教训：曾经在面板打开时跑，它是 8 次连续的读写；用户在迁移进行中改的任何一项，
  // 都会被迁移随后的写入盖掉（手机端尤其容易撞上，表现为"改了不生效 / 保存不了"）。
  // 放在这里跑，用户还没机会碰面板，不存在竞争；迁完若有改动就广播重绘一次。
  migrateVisualDefaults().then(function (changed) {
    if (!changed) return;
    try { triggerRestyle(false); } catch (e) {}
  }).catch(function () {});
})();
