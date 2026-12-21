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
    var hint = doc.getElementById('dc-font-hint');
    var online = !modeSel || modeSel.value !== 'local';

    // 中间那一格：两个控件**互斥**，永远只显示一个
    if (urlInput) urlInput.style.display = online ? '' : 'none';
    if (chooseBtn) chooseBtn.style.display = online ? 'none' : '';

    var hasSource = online ? !!(urlInput && urlInput.value.trim()) : !!currentFontFileName;
    if (clearBtn) clearBtn.style.display = hasSource ? '' : 'none';

    if (hint) {
      // 文案尽量短（手机上窄）：三种状态各一句
      if (online) hint.textContent = '留空即使用默认字体。在线需填写字体文件直链。';
      else if (currentFontFileName) hint.textContent = '当前字体 ' + currentFontFileName + '，点 ✕ 清除。';
      else hint.textContent = '未选择字体。';
    }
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

  function showToast(msg) {
    try {
      var t = (mainWin.toastr || (mainWin.SillyTavern && mainWin.SillyTavern.toastr));
      if (t && typeof t.info === 'function') { t.info(msg); return; }
    } catch (e) {}
    try {
      var box = doc.createElement('div');
      box.textContent = msg;
      box.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:10000002;background:rgba(30,31,34,0.95);color:#5865f2;padding:8px 18px;border-radius:20px;border:1px solid rgba(255,255,255,0.15);font-size:13px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,0.6);backdrop-filter:blur(4px);pointer-events:none;';
      doc.body.appendChild(box);
      setTimeout(function () { box.remove(); }, 2000);
    } catch (e) {}
  }

  function triggerRestyle(showTip) {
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
      showToast('✨ 气泡消息与样式已应用刷新');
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
      /* 面板 token 与气泡同一套语言：圆角 10 · 发丝线 1px · 2px 强调条 · 字阶 20/17/16/14/12 */
      '#dc-panel-root-wrap { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important; width: 100vw !important; height: 100vh !important; height: 100dvh !important; background: rgba(0,0,0,0.78) !important; backdrop-filter: blur(5px) !important; -webkit-backdrop-filter: blur(5px) !important; z-index: 9999999 !important; display: none; justify-content: center !important; align-items: center !important; padding: 14px !important; box-sizing: border-box !important; margin: 0 !important; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important; }',
      '#dc-panel-box { position: relative !important; margin: auto !important; width: 100% !important; max-width: 560px !important; max-height: 88vh !important; max-height: 88dvh !important; min-height: 0 !important; background: #1a1c1f !important; border: 1px solid rgba(255,255,255,0.09) !important; border-radius: 12px !important; box-shadow: 0 24px 56px rgba(0,0,0,0.72) !important; color: #eceef1 !important; display: flex !important; flex-direction: column !important; overflow: hidden !important; box-sizing: border-box !important; }',
      '.dc-p-header { padding: 14px 16px !important; background: #1a1c1f !important; display: flex !important; align-items: center !important; justify-content: space-between !important; border-bottom: 1px solid rgba(255,255,255,0.07) !important; flex-shrink: 0 !important; }',
      '.dc-p-title { font-weight: 700 !important; font-size: 16px !important; letter-spacing: 0.3px !important; color: #eceef1 !important; }',
      '.dc-p-actions { display: flex !important; align-items: center !important; gap: 6px !important; }',
      '.dc-p-btn-refresh { width: 30px !important; height: 30px !important; border-radius: 10px !important; background: none !important; border: none !important; color: #a7adb6 !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; transition: all 0.15s !important; padding: 0 !important; }',
      '.dc-p-btn-refresh:hover { background: #6ea8fe !important; color: #12141a !important; }',
      '.dc-p-btn-close { width: 30px !important; height: 30px !important; border-radius: 10px !important; background: none !important; border: none !important; color: #a7adb6 !important; font-size: 20px !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; transition: all 0.15s !important; line-height: 1 !important; padding: 0 !important; }',
      '.dc-p-btn-close:hover { background: #f2555a !important; color: #ffffff !important; }',
      '.dc-p-tabs { display: flex !important; background: #15161a !important; border-bottom: 1px solid rgba(255,255,255,0.07) !important; padding: 0 8px !important; flex-shrink: 0 !important; overflow-x: auto !important; scrollbar-width: none !important; }',
      '.dc-p-tabs::-webkit-scrollbar { display: none !important; }',
      '.dc-p-tab-btn { padding: 11px 14px !important; background: none !important; border: none !important; color: #6f7680 !important; font-size: 13px !important; font-weight: 600 !important; cursor: pointer !important; border-bottom: 2px solid transparent !important; white-space: nowrap !important; }',
      '.dc-p-tab-btn.active { color: #eceef1 !important; border-bottom-color: #6ea8fe !important; font-weight: 700 !important; }',
      '.dc-p-content { padding: 16px 12px 30px 16px !important; overflow-y: auto !important; overflow-x: hidden !important; -webkit-overflow-scrolling: touch !important; display: flex !important; flex-direction: column !important; gap: 12px !important; font-size: 13px !important; flex: 1 1 auto !important; min-height: 0 !important; max-height: calc(85vh - 90px) !important; max-height: calc(85dvh - 90px) !important; box-sizing: border-box !important; scrollbar-width: thin !important; scrollbar-color: #6ea8fe rgba(0,0,0,0.25) !important; }',
      '.dc-p-content > * { flex-shrink: 0 !important; min-height: min-content !important; }',
      '#dc-panel-root-wrap .dc-p-content::-webkit-scrollbar, #dc-panel-box .dc-p-content::-webkit-scrollbar, .dc-p-content::-webkit-scrollbar { width: 8px !important; }',
      '#dc-panel-root-wrap .dc-p-content::-webkit-scrollbar-track, #dc-panel-box .dc-p-content::-webkit-scrollbar-track, .dc-p-content::-webkit-scrollbar-track { background: rgba(0,0,0,0.25) !important; border-radius: 4px !important; margin: 4px 0 !important; }',
      '#dc-panel-root-wrap .dc-p-content::-webkit-scrollbar-thumb, #dc-panel-box .dc-p-content::-webkit-scrollbar-thumb, #dc-panel-root-wrap .dc-p-content::-webkit-scrollbar-thumb:vertical, #dc-panel-box .dc-p-content::-webkit-scrollbar-thumb:vertical, .dc-p-content::-webkit-scrollbar-thumb, .dc-p-content::-webkit-scrollbar-thumb:vertical { background: #6ea8fe !important; background-color: #6ea8fe !important; border-radius: 4px !important; border: none !important; box-shadow: none !important; min-height: 40px !important; }',
      '#dc-panel-root-wrap .dc-p-content::-webkit-scrollbar-thumb:hover, #dc-panel-box .dc-p-content::-webkit-scrollbar-thumb:hover, #dc-panel-root-wrap .dc-p-content::-webkit-scrollbar-thumb:vertical:hover, #dc-panel-box .dc-p-content::-webkit-scrollbar-thumb:vertical:hover, .dc-p-content::-webkit-scrollbar-thumb:hover, .dc-p-content::-webkit-scrollbar-thumb:vertical:hover { background: #4f8fe8 !important; background-color: #4f8fe8 !important; }',
      '.dc-p-content.dc-hidden { display: none !important; }',
      '.dc-card { background: #202226 !important; border-radius: 10px !important; padding: 12px 14px !important; display: flex !important; flex-direction: column !important; gap: 10px !important; border: 1px solid rgba(255,255,255,0.07) !important; flex-shrink: 0 !important; min-height: min-content !important; }',
      '.dc-input-row { display: flex !important; gap: 8px !important; align-items: center !important; flex-wrap: wrap !important; }',
      '.dc-hint { color: #6f7680 !important; font-size: 11.5px !important; line-height: 1.5 !important; margin-top: 5px !important; }',
      '.dc-input { flex: 1 1 180px !important; min-width: 0 !important; background: #15161a !important; border: 1px solid rgba(255,255,255,0.09) !important; border-radius: 10px !important; padding: 7px 10px !important; color: #eceef1 !important; font-size: 13px !important; box-sizing: border-box !important; }',
  /* 全局字体那一行：三格固定布局。
     · 下拉固定宽度；
     · 中间那格（输入框 / 选择按钮）在两种模式下都吃满剩余宽度，这样切换时不会"往左挤"；
     · 按钮的内边距对齐 .dc-input 的 7px，否则两者高度差 2px（.dc-btn-secondary 是 6px）。
     .dc-input 自带 flex: 1 1 180px !important，必须用 id 选择器（特异性更高）才改得动。 */
  '#dc-font-mode { flex: 0 0 auto !important; width: 80px !important; }',
  '#dc-font-url { flex: 1 1 auto !important; min-width: 0 !important; }',
  '#dc-font-choose-btn { flex: 1 1 auto !important; min-width: 0 !important; padding: 7px 10px !important; font-size: 13px !important; text-align: center !important; }',
      '.dc-select { flex: 1 1 180px !important; min-width: 0 !important; background: #15161a !important; border: 1px solid rgba(255,255,255,0.09) !important; border-radius: 10px !important; padding: 8px 12px !important; color: #eceef1 !important; font-size: 13px !important; box-sizing: border-box !important; }',
      '.dc-btn-add-primary { width: 100% !important; max-width: 320px !important; margin: 0 auto !important; background: #6ea8fe !important; color: #12141a !important; border: none !important; border-radius: 10px !important; padding: 10px 18px !important; font-weight: 700 !important; font-size: 14px !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; gap: 6px !important; transition: all 0.15s ease !important; }',
      '.dc-btn-add-primary:hover { background: #4f8fe8 !important; }',
      '.dc-btn-primary { background: #6ea8fe !important; color: #12141a !important; border: none !important; border-radius: 10px !important; padding: 9px 16px !important; font-weight: 700 !important; font-size: 13.5px !important; cursor: pointer !important; white-space: nowrap !important; transition: all 0.15s !important; }',
      '.dc-btn-primary:hover { background: #4f8fe8 !important; }',
      '.dc-btn-secondary { background: rgba(255,255,255,0.08) !important; color: #eceef1 !important; border: 1px solid rgba(255,255,255,0.09) !important; border-radius: 10px !important; padding: 6px 12px !important; font-weight: 600 !important; cursor: pointer !important; white-space: nowrap !important; }',
      '.dc-btn-secondary:hover { background: rgba(255,255,255,0.14) !important; }',
      '.dc-avatar-grid { display: grid !important; grid-template-columns: repeat(auto-fill, minmax(115px, 1fr)) !important; gap: 10px !important; }',
      '.dc-avatar-card { background: #15161a !important; border-radius: 10px !important; padding: 10px !important; display: flex !important; flex-direction: column !important; align-items: center !important; gap: 6px !important; border: 1px solid rgba(255,255,255,0.07) !important; cursor: pointer !important; transition: border-color 0.15s !important; position: relative !important; }',
      '.dc-avatar-card:hover { border-color: #6ea8fe !important; }',
      '.dc-avatar-img { width: 48px !important; height: 48px !important; object-fit: cover !important; background: #202226 !important; border-radius: 10px !important; }',
      '.dc-avatar-placeholder-card { width: 48px !important; height: 48px !important; border-radius: 10px !important; display: flex !important; align-items: center !important; justify-content: center !important; font-weight: 700 !important; font-size: 16px !important; color: #12141a !important; }',
      '.dc-avatar-name { font-weight: 600 !important; font-size: 12px !important; color: #eceef1 !important; text-align: center !important; word-break: break-all !important; }',
      '.dc-color-dot { width: 10px !important; height: 10px !important; border-radius: 50% !important; display: inline-block !important; margin-left: 4px !important; }',
      '.dc-btn-del { position: absolute !important; top: 4px !important; right: 4px !important; width: 18px !important; height: 18px !important; border-radius: 50% !important; background: rgba(0,0,0,0.5) !important; color: #a7adb6 !important; font-size: 13px !important; line-height: 1 !important; display: flex !important; align-items: center !important; justify-content: center !important; border: none !important; cursor: pointer !important; padding: 0 !important; transition: all 0.15s !important; }',
      '.dc-btn-del:hover { background: #f2555a !important; color: #ffffff !important; }',
      '.dc-slider-row { display: flex !important; align-items: center !important; justify-content: space-between !important; gap: 12px !important; flex-wrap: wrap !important; }',
      '.dc-slider-preview { width: 40px !important; height: 40px !important; background: #6ea8fe !important; display: flex !important; align-items: center !important; justify-content: center !important; color: #12141a !important; font-weight: 700 !important; flex-shrink: 0 !important; font-size: 12px !important; }',
      '#dc-panel-root-wrap input[type="range"] { -webkit-appearance: none !important; appearance: none !important; background: #15161a !important; height: 6px !important; border-radius: 3px !important; outline: none !important; }',
      '#dc-panel-root-wrap input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none !important; width: 15px !important; height: 15px !important; border-radius: 50% !important; background: #6ea8fe !important; border: 2px solid #1a1c1f !important; cursor: pointer !important; box-shadow: 0 1px 4px rgba(0,0,0,0.45) !important; transition: background-color 0.1s ease !important; }',
      '#dc-panel-root-wrap input[type="range"]::-webkit-slider-thumb:hover { background: #4f8fe8 !important; }',
      '#dc-panel-root-wrap input[type="range"]::-moz-range-thumb { width: 15px !important; height: 15px !important; border-radius: 50% !important; background: #6ea8fe !important; border: 2px solid #1a1c1f !important; cursor: pointer !important; box-shadow: 0 1px 4px rgba(0,0,0,0.45) !important; }',
      '#dc-panel-root-wrap input[type="range"]::-moz-range-thumb:hover { background: #4f8fe8 !important; }',
      '.dc-hsl-wrap { display: flex !important; flex-direction: column !important; gap: 8px !important; background: #15161a !important; padding: 10px !important; border-radius: 10px !important; border: 1px solid rgba(255,255,255,0.07) !important; }',
      '.dc-hsl-row { display: flex !important; align-items: center !important; gap: 8px !important; font-size: 12px !important; color: #a7adb6 !important; }',
      '.dc-hsl-row span { min-width: 42px !important; }',
      '#dc-panel-root-wrap .dc-hsl-wrap input[type="range"] { background: #2c2f36 !important; }',
      '.dc-slider-hue { height: 6px !important; border-radius: 3px !important; outline: none !important; }',
      '.dc-fold-header { display: flex !important; align-items: center !important; justify-content: space-between !important; cursor: pointer !important; user-select: none !important; }',
      '.dc-fold-header:hover { opacity: 0.92 !important; }',
      '.dc-fold-body { display: flex !important; flex-direction: column !important; gap: 12px !important; margin-top: 10px !important; flex-shrink: 0 !important; min-height: min-content !important; }',
      '.dc-fold-body.dc-hidden { display: none !important; }',
      '#dc-sub-modal { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important; width: 100vw !important; height: 100vh !important; height: 100dvh !important; background: rgba(0,0,0,0.82) !important; z-index: 10000000 !important; display: none; align-items: center !important; justify-content: center !important; padding: 14px !important; box-sizing: border-box !important; }',
      '#dc-sub-box { position: relative !important; margin: auto !important; width: 100% !important; max-width: 420px !important; max-height: 90vh !important; max-height: 90dvh !important; min-height: 0 !important; background: #1a1c1f !important; border-radius: 12px !important; border: 1px solid rgba(255,255,255,0.09) !important; box-shadow: 0 20px 48px rgba(0,0,0,0.72) !important; display: flex !important; flex-direction: column !important; overflow: hidden !important; box-sizing: border-box !important; }',
      '.dc-sub-header { padding: 13px 16px !important; background: #1a1c1f !important; display: flex !important; align-items: center !important; justify-content: space-between !important; border-bottom: 1px solid rgba(255,255,255,0.07) !important; flex-shrink: 0 !important; }',
      '.dc-sub-title { font-weight: 700 !important; font-size: 14px !important; color: #eceef1 !important; }',
      '.dc-sub-content { padding: 14px 12px 18px 16px !important; overflow-y: auto !important; overflow-x: hidden !important; -webkit-overflow-scrolling: touch !important; display: flex !important; flex-direction: column !important; gap: 10px !important; flex: 1 1 auto !important; min-height: 0 !important; max-height: calc(90vh - 55px) !important; max-height: calc(90dvh - 55px) !important; box-sizing: border-box !important; scrollbar-width: thin !important; scrollbar-color: rgba(255,255,255,0.3) rgba(0,0,0,0.18) !important; }',
      '.dc-sub-content::-webkit-scrollbar { width: 7px !important; display: block !important; }',
      '.dc-sub-content::-webkit-scrollbar-track { background: rgba(0,0,0,0.18) !important; border-radius: 4px !important; margin: 4px 0 !important; }',
      '.dc-sub-content::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.3) !important; border-radius: 4px !important; }',
      '.dc-sub-content::-webkit-scrollbar-thumb:hover { background: #6ea8fe !important; }',
      '#dc-crop-modal { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important; width: 100vw !important; height: 100vh !important; height: 100dvh !important; background: rgba(0,0,0,0.88) !important; z-index: 10000001 !important; display: none; align-items: center !important; justify-content: center !important; padding: 16px !important; box-sizing: border-box !important; }',
      '#dc-crop-box { position: relative !important; margin: auto !important; width: 100% !important; max-width: 320px !important; background: #1a1c1f !important; border-radius: 12px !important; padding: 16px !important; display: flex !important; flex-direction: column !important; gap: 12px !important; border: 1px solid rgba(255,255,255,0.09) !important; box-shadow: 0 20px 44px rgba(0,0,0,0.72) !important; box-sizing: border-box !important; }',
      '#dc-crop-canvas-wrap { width: 240px !important; height: 240px !important; margin: 0 auto !important; background: #15161a !important; border-radius: 10px !important; overflow: hidden !important; position: relative !important; cursor: grab !important; border: 1px dashed rgba(255,255,255,0.22) !important; touch-action: none !important; }',
      '#dc-crop-canvas { width: 100% !important; height: 100% !important; display: block !important; }',
      '.dc-expr-drawer { width: 100% !important; background: #1a1c1f !important; border: 1px solid rgba(255,255,255,0.07) !important; border-radius: 8px !important; flex-shrink: 0 !important; box-sizing: border-box !important; }',
      '.dc-expr-drawer-head { display: flex !important; align-items: center !important; justify-content: space-between !important; padding: 8px 10px !important; cursor: pointer !important; user-select: none !important; font-size: 12px !important; color: #eceef1 !important; }',
      '.dc-expr-drawer-head:hover { background: rgba(255,255,255,0.04) !important; border-radius: 8px !important; }',
      '.dc-expr-drawer-body { padding: 4px 10px 10px !important; flex-shrink: 0 !important; }',
      '.dc-expr-drawer-body.dc-hidden { display: none !important; }',
      '.dc-expr-import-bar { display: flex !important; flex-direction: column !important; gap: 4px !important; margin-bottom: 8px !important; }',
      '.dc-expr-import-btn { width: 100% !important; font-size: 12px !important; padding: 5px 10px !important; text-align: center !important; }',
      '.dc-expr-grid { display: grid !important; grid-template-columns: repeat(4, minmax(0, 1fr)) !important; gap: 8px !important; }',
      '.dc-expr-slot { display: flex !important; flex-direction: column !important; align-items: center !important; gap: 4px !important; cursor: pointer !important; position: relative !important; min-width: 0 !important; }',
      '.dc-expr-thumb { width: 100% !important; aspect-ratio: 1 / 1 !important; max-width: 58px !important; border-radius: 8px !important; background: #15161a !important; border: 1px dashed rgba(255,255,255,0.18) !important; display: flex !important; align-items: center !important; justify-content: center !important; overflow: hidden !important; color: #6f7680 !important; font-size: 18px !important; box-sizing: border-box !important; transition: border-color 0.15s !important; }',
      '.dc-expr-slot.has-img .dc-expr-thumb { border-style: solid !important; border-color: rgba(110,168,254,0.45) !important; }',
      '.dc-expr-slot:hover .dc-expr-thumb { border-color: #6ea8fe !important; color: #eceef1 !important; }',
      '.dc-expr-thumb img { width: 100% !important; height: 100% !important; object-fit: cover !important; display: block !important; }',
      '.dc-expr-label { font-size: 11.5px !important; font-weight: 600 !important; color: #a7adb6 !important; line-height: 1.2 !important; }',
      '.dc-expr-slot.has-img .dc-expr-label { color: #eceef1 !important; }',
      '.dc-expr-del { position: absolute !important; top: -4px !important; right: 2px !important; width: 16px !important; height: 16px !important; border-radius: 50% !important; background: rgba(20,22,25,0.92) !important; color: #a7adb6 !important; border: 1px solid rgba(255,255,255,0.16) !important; font-size: 11px !important; line-height: 1 !important; display: none; align-items: center !important; justify-content: center !important; cursor: pointer !important; padding: 0 !important; }',
      '.dc-expr-slot.has-img .dc-expr-del { display: flex !important; }',
      '.dc-expr-del:hover { background: #f2555a !important; color: #fff !important; border-color: #f2555a !important; }',
      '.dc-default-expr-badge { position: absolute !important; bottom: 0 !important; right: 0 !important; background: rgba(20,22,25,0.88) !important; color: #eceef1 !important; font-size: 10px !important; font-weight: 700 !important; padding: 1px 4px !important; border-top-left-radius: 5px !important; line-height: 1.2 !important; }'
    ].join('\n');
    doc.head.appendChild(style);

    var wrap = doc.createElement('div');
    wrap.id = 'dc-panel-root-wrap';
    wrap.innerHTML = [
      '<div id="dc-panel-box">',
      '  <div class="dc-p-header">',
      '    <span class="dc-p-title">💬 气泡对话管理面板</span>',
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
      '  <div class="dc-p-tabs">',
      '    <button class="dc-p-tab-btn active" id="dc-tab-btn-npc">👤 角色头像配置</button>',
      '    <button class="dc-p-tab-btn" id="dc-tab-btn-user">⭐ 用户头像配置</button>',
      '    <button class="dc-p-tab-btn" id="dc-tab-btn-global">⚙️ 全局配置</button>',
      '  </div>',
      '  <!-- Tab 1 & 2: 角色 / 用户头像配置（一级界面） -->',
      '  <div class="dc-p-content" id="dc-content-chars">',
      '    <div style="display:flex;justify-content:center;margin-bottom:4px;">',
      '      <button class="dc-btn-add-primary" id="dc-btn-open-create">',
      '        <span>➕</span> <span id="dc-btn-open-create-text">添加角色配置</span>',
      '      </button>',
      '    </div>',
      '    <strong id="dc-list-title" style="margin-top:4px;">✨ 已配置列表（点击卡片进入修改）</strong>',
      '    <div class="dc-avatar-grid" id="dc-avatar-grid-list"></div>',
      '  </div>',
      '  <!-- Tab 3: 全局配置 -->',
      '  <div class="dc-p-content dc-hidden" id="dc-content-global">',
      '    <!-- 抽屉 1：布局样式 -->',
      '    <div class="dc-card" style="padding:0;flex-shrink:0;">',
      '      <div class="dc-fold-header" id="dc-fold-layout-btn" style="padding:12px 14px;cursor:pointer;border-radius:8px 8px 0 0;">',
      '        <strong>📐 布局样式</strong>',
      '        <span id="dc-fold-layout-icon" style="color:#949ba4;font-size:12px;">▼ 展开</span>',
      '      </div>',
      '      <div class="dc-fold-body dc-hidden" id="dc-fold-layout-body" style="padding:0 14px 14px 14px;display:flex;flex-direction:column;gap:12px;">',
      '        <div>',
      '          <span style="font-weight:600;color:#f2f3f5;font-size:13px;">💬 气泡对齐</span>',
      '          <div class="dc-input-row" style="margin-top:6px;">',
      '            <select id="dc-layout-align-select" class="dc-select">',
      '              <option value="auto">左右分栏</option>',
      '              <option value="left">全部靠左</option>',
      '              <option value="right">全部靠右</option>',
      '            </select>',
      '          </div>',
      '          <div class="dc-hint">左右分栏：主角靠右，角色靠左</div>',
      '        </div>',
      '        <div>',
      '          <span style="font-weight:600;color:#f2f3f5;font-size:13px;">📜 旁白对齐</span>',
      '          <div class="dc-input-row" style="margin-top:6px;">',
      '            <select id="dc-narration-align-select" class="dc-select">',
      '              <option value="left">左对齐</option>',
      '              <option value="center">居中对齐</option>',
      '              <option value="indent">首行缩进</option>',
      '              <option value="justify">两端对齐</option>',
      '            </select>',
      '          </div>',
      '          <div class="dc-hint">旁白＝没写角色名的叙述句</div>',
      '        </div>',
      '        <div>',
      '          <span style="font-weight:600;color:#f2f3f5;font-size:13px;">💥 音效信息对齐</span>',
      '          <div class="dc-input-row" style="margin-top:6px;">',
      '            <select id="dc-fx-align-select" class="dc-select">',
      '              <option value="center">居中对齐</option>',
      '              <option value="left">靠左对齐</option>',
      '              <option value="right">靠右对齐</option>',
      '            </select>',
      '          </div>',
      '          <div class="dc-hint">只改外框靠哪边；框内文字固定居中</div>',
      '        </div>',
      '        <div>',
      '          <span style="font-weight:600;color:#f2f3f5;font-size:13px;">🔍 头像缩放</span>',
      '          <div class="dc-slider-row" style="margin-top:6px;">',
      '            <input type="range" id="dc-avatar-scale-slider" min="100" max="150" value="100" style="flex:1;min-width:120px;">',
      '            <span id="dc-avatar-scale-val-label" style="font-weight:600;min-width:42px;">100%</span>',
      '          </div>',
      '          <div class="dc-hint">缩放整个头像框（100% = 44px，最高 150% = 66px）</div>',
      '        </div>',
      '        <div>',
      '          <span style="font-weight:600;color:#f2f3f5;font-size:13px;">🔲 圆角</span>',
      '          <div class="dc-slider-row" style="margin-top:6px;">',
      '            <input type="range" id="dc-radius-slider" min="0" max="24" value="10" style="flex:1;min-width:120px;">',
      '            <span id="dc-radius-val-label" style="font-weight:600;min-width:35px;">10px</span>',
      '            <div class="dc-slider-preview" id="dc-slider-preview-box">头像</div>',
      '          </div>',
      '          <div class="dc-hint">气泡 / 头像 / 信息便签共用这一个圆角，保持三者一致。0 = 直角</div>',
      '        </div>',
      '        <div>',
      '          <span style="font-weight:600;color:#f2f3f5;font-size:13px;">🎨 气泡浓度</span>',
      '          <div class="dc-slider-row" style="margin-top:6px;">',
      '            <input type="range" id="dc-opacity-slider" min="0" max="30" value="5" style="flex:1;min-width:120px;">',
      '            <span id="dc-opacity-val-label" style="font-weight:600;min-width:35px;">5%</span>',
      '          </div>',
      '          <div class="dc-hint">气泡底色的浓淡，0% 即全透明</div>',
      '        </div>',
      '      </div>',
      '    </div>',
      '    <!-- 抽屉 2：字体配置 -->',
      '    <div class="dc-card" style="padding:0;flex-shrink:0;">',
      '      <div class="dc-fold-header" id="dc-fold-font-btn" style="padding:12px 14px;cursor:pointer;border-radius:8px 8px 0 0;">',
      '        <strong>🔤 字体配置</strong>',
      '        <span id="dc-fold-font-icon" style="color:#949ba4;font-size:12px;">▼ 展开</span>',
      '      </div>',
      '      <div class="dc-fold-body dc-hidden" id="dc-fold-font-body" style="padding:0 14px 14px 14px;display:flex;flex-direction:column;gap:12px;">',
      '        <!-- 全局字体（1.1.4）：一行搞定 —— 左边选在线/本地，右边是对应的来源 -->',
      '        <div style="background:#232428;padding:12px;border-radius:6px;display:flex;flex-direction:column;gap:8px;">',
      '          <span style="font-weight:600;color:#f2f3f5;">🔠 全局字体</span>',
      '          <div style="display:flex;align-items:center;gap:8px;">',
      '            <select id="dc-font-mode" class="dc-input" style="width:80px;">',
      '              <option value="online">在线</option>',
      '              <option value="local">本地</option>',
      '            </select>',
      '            <input type="text" id="dc-font-url" class="dc-input" style="flex:1 1 auto;min-width:0;" placeholder="字体直链 https://.../font.woff2">',
      '            <button class="dc-btn-secondary" id="dc-font-choose-btn" style="display:none;flex:0 0 auto;font-size:12px;padding:4px 12px;white-space:nowrap;">📂 选择字体文件</button>',
      '            <button id="dc-font-clear-btn" title="清除字体（回到默认）" style="display:none;flex:0 0 auto;background:transparent;border:0;color:#949ba4;cursor:pointer;font-size:14px;line-height:1;padding:2px 4px;">✕</button>',
      '            <input type="file" id="dc-font-file-input" accept=".woff2,.woff,.ttf,.otf" style="display:none;">',
      '          </div>',
      '          <div class="dc-hint" id="dc-font-hint">留空即使用默认字体。在线需填写字体文件直链。</div>',
      '        </div>',
      '        <!-- 旁白字体 -->',
      '        <div style="background:#232428;padding:12px;border-radius:6px;display:flex;flex-direction:column;gap:10px;">',
      '          <div style="display:flex;justify-content:space-between;align-items:center;">',
      '            <span style="font-weight:600;color:#f2f3f5;">📜 旁白字体</span>',
      '            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;font-size:13px;color:#dcddde;">',
      '              <input type="checkbox" id="dc-font-narr-bold" style="cursor:pointer;width:15px;height:15px;"> 加粗',
      '            </label>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span style="min-width:50px;color:#949ba4;font-size:13px;">字号:</span>',
      '            <input type="range" id="dc-font-narr-size" min="12" max="24" step="0.5" value="14" style="flex:1;">',
      '            <span id="dc-font-narr-size-label" style="min-width:45px;font-weight:600;">14px</span>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span style="min-width:50px;color:#949ba4;font-size:13px;">明度:</span>',
      '            <input type="range" id="dc-font-narr-light" min="0" max="100" step="1" value="68" style="flex:1;">',
      '            <span id="dc-font-narr-light-label" style="min-width:45px;font-weight:600;">68%</span>',
      '          </div>',
      '          <div class="dc-hint">作用于旁白段落</div>',
      '        </div>',
      '        <!-- 气泡字体 -->',
      '        <div style="background:#232428;padding:12px;border-radius:6px;display:flex;flex-direction:column;gap:10px;">',
      '          <div style="display:flex;justify-content:space-between;align-items:center;">',
      '            <span style="font-weight:600;color:#f2f3f5;">💬 气泡字体</span>',
      '            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;font-size:13px;color:#dcddde;">',
      '              <input type="checkbox" id="dc-font-dial-bold" style="cursor:pointer;width:15px;height:15px;"> 加粗',
      '            </label>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span style="min-width:50px;color:#949ba4;font-size:13px;">字号:</span>',
      '            <input type="range" id="dc-font-dial-size" min="12" max="24" step="0.5" value="16" style="flex:1;">',
      '            <span id="dc-font-dial-size-label" style="min-width:45px;font-weight:600;">16px</span>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span style="min-width:50px;color:#949ba4;font-size:13px;">明度:</span>',
      '            <input type="range" id="dc-font-dial-light" min="0" max="100" step="1" value="93" style="flex:1;">',
      '            <span id="dc-font-dial-light-label" style="min-width:45px;font-weight:600;">93%</span>',
      '          </div>',
      '          <div class="dc-hint">作用于对白与内心话的气球</div>',
      '        </div>',
      '        <!-- 音效与信息字体 -->',
      '        <div style="background:#232428;padding:12px;border-radius:6px;display:flex;flex-direction:column;gap:10px;">',
      '          <div style="display:flex;justify-content:space-between;align-items:center;">',
      '            <span style="font-weight:600;color:#f2f3f5;">💥 音效信息</span>',
      '            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;font-size:13px;color:#dcddde;">',
      '              <input type="checkbox" id="dc-font-fx-bold" style="cursor:pointer;width:15px;height:15px;" checked> 加粗',
      '            </label>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span style="min-width:50px;color:#949ba4;font-size:13px;">字号:</span>',
      '            <input type="range" id="dc-font-fx-size" min="12" max="24" step="0.5" value="15" style="flex:1;">',
      '            <span id="dc-font-fx-size-label" style="min-width:45px;font-weight:600;">15px</span>',
      '          </div>',
      '          <div class="dc-slider-row">',
      '            <span style="min-width:50px;color:#949ba4;font-size:13px;">明度:</span>',
      '            <input type="range" id="dc-font-fx-light" min="0" max="100" step="1" value="68" style="flex:1;">',
      '            <span id="dc-font-fx-light-label" style="min-width:45px;font-weight:600;">68%</span>',
      '          </div>',
      '          <div class="dc-hint">作用于音效与信息便签</div>',
      '        </div>',
      '      </div>',
      '    </div>',
      '    <!-- 抽屉 3：其它功能 -->',
      '    <div class="dc-card" style="padding:0;flex-shrink:0;">',
      '      <div class="dc-fold-header" id="dc-fold-other-btn" style="padding:12px 14px;cursor:pointer;border-radius:8px 8px 0 0;">',
      '        <strong>🧩 其它功能</strong>',
      '        <span id="dc-fold-other-icon" style="color:#949ba4;font-size:12px;">▼ 展开</span>',
      '      </div>',
      '      <div class="dc-fold-body dc-hidden" id="dc-fold-other-body" style="padding:0 14px 14px 14px;display:flex;flex-direction:column;gap:12px;">',
      '        <div>',
      '          <div style="display:flex;justify-content:space-between;align-items:center;">',
      '            <span style="font-weight:600;color:#f2f3f5;font-size:13px;">✏️ 三击编辑</span>',
      '            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:13px;color:#dcddde;">',
      '              <input type="checkbox" id="dc-triple-click-edit" style="cursor:pointer;width:15px;height:15px;"> 开启',
      '            </label>',
      '          </div>',
      '          <div class="dc-hint">在气泡上连点 3 次，直接进入该楼层编辑</div>',
      '        </div>',
      '        <div>',
      '          <div style="display:flex;justify-content:space-between;align-items:center;">',
      '            <span style="font-weight:600;color:#f2f3f5;font-size:13px;">👀 启用渲染</span>',
      '            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:13px;color:#dcddde;">',
      '              <input type="checkbox" id="dc-render-enabled" style="cursor:pointer;width:15px;height:15px;" checked> 开启',
      '            </label>',
      '          </div>',
      '          <div class="dc-hint">暂时开关插件的气泡渲染；其它功能正常启用。</div>',
      '        </div>',
      '        <div>',
      '          <span style="font-weight:600;color:#f2f3f5;font-size:13px;">🎯 渲染标签</span>',
      '          <input type="text" id="dc-bubble-tags" class="dc-input" style="margin-top:6px;width:100%;" placeholder="content">',
      '          <div class="dc-hint">被这些标签包裹的文字会进行渲染，多个标签用半角逗号分隔，留空则为默认 content。点右上角 🔄 应用</div>',
      '        </div>',
      '        <div>',
      '          <span style="font-weight:600;color:#f2f3f5;font-size:13px;">🚫 忽略标签</span>',
      '          <input type="text" id="dc-ignore-tags" class="dc-input" style="margin-top:6px;width:100%;" placeholder="留空 = 不忽略">',
      '          <div class="dc-hint">在渲染标签包裹的正文中，这些标签会忽略、不进入渲染；多个标签用半角逗号分隔。点右上角 🔄 应用</div>',
      '        </div>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</div>',
      '<!-- 二级配置界面（紧凑优雅整合） -->',
      '<div id="dc-sub-modal">',
      '  <div id="dc-sub-box">',
      '    <div class="dc-sub-header">',
      '      <span class="dc-sub-title" id="dc-sub-modal-title">➕ 添加角色配置</span>',
      '      <button class="dc-p-btn-close" id="dc-sub-close-btn">&times;</button>',
      '    </div>',
      '    <div class="dc-sub-content">',
      '      <!-- 1. 顶部添加/裁剪头像（默认分类：静） + 表情差分抽屉栏（2行×4列） -->',
      '      <div style="display:flex;flex-direction:column;align-items:center;gap:8px;background:#232428;padding:12px;border-radius:8px;flex-shrink:0;">',
      '        <div id="dc-sub-avatar-circle" style="width:56px;height:56px;border-radius:10px;background:#404249;display:flex;align-items:center;justify-content:center;overflow:hidden;border:2px solid rgba(255,255,255,0.12);cursor:pointer;position:relative;">',
      '          <span id="dc-sub-avatar-ph" style="font-size:20px;color:#fff;font-weight:bold;">?</span>',
      '          <span class="dc-default-expr-badge">静</span>',
      '        </div>',
      '        <input type="file" id="dc-file-input" accept="image/*" style="display:none;">',
      '        <button class="dc-btn-secondary" id="dc-choose-img-btn" style="font-size:12px;padding:4px 12px;">📸 选择图片并裁剪头像（静）</button>',
      '        <div class="dc-hint" style="margin-top:0 !important;text-align:center;">默认分类为「静」；未设差分或模型乱输出时自动兜底使用</div>',
      '        <!-- 表情差分抽屉栏：2 行 × 4 列（喜/怒/羞/忧 | 思/悲/恐/惊） -->',
      '        <div class="dc-expr-drawer">',
      '          <div class="dc-expr-drawer-head" id="dc-expr-fold-btn">',
      '            <strong>🎭 表情差分</strong>',
      '            <span id="dc-expr-fold-status" style="color:#949ba4;font-size:11.5px;">0/8 · ▼ 展开</span>',
      '          </div>',
      '          <div class="dc-expr-drawer-body dc-hidden" id="dc-expr-fold-body">',
      '            <div class="dc-expr-import-bar">',
      '              <input type="file" id="dc-expr-zip-input" accept=".zip,application/zip" style="display:none;">',
      '              <button type="button" class="dc-btn-secondary dc-expr-import-btn" id="dc-expr-zip-btn">📦 从压缩包一键导入</button>',
      '              <div class="dc-hint" style="margin-top:0 !important;text-align:center;">命名规范：静/喜/怒/羞/忧/思/悲/恐/惊.png（支持 jpg/webp/英文 id，可只放部分，自动居中裁剪）</div>',
      '            </div>',
      '            <div class="dc-expr-grid" id="dc-expr-grid">',
      EXPR_DIFF_LIST.map(function (ex) {
        return '              <div class="dc-expr-slot" data-expr-id="' + ex.id + '" title="点击上传「' + ex.name + '」差分头像">' +
          '<button type="button" class="dc-expr-del" data-expr-del="' + ex.id + '" title="清除「' + ex.name + '」差分">&times;</button>' +
          '<div class="dc-expr-thumb" id="dc-expr-thumb-' + ex.id + '">+</div>' +
          '<span class="dc-expr-label">' + ex.name + '</span>' +
          '</div>';
      }).join('\n'),
      '            </div>',
      '          </div>',
      '        </div>',
      '      </div>',
      '      <!-- 2. 角色名称（紧凑单行高） -->',
      '      <div style="display:flex;align-items:center;gap:8px;background:#232428;padding:8px 12px;border-radius:8px;">',
      '        <span style="font-weight:600;font-size:13px;color:#f2f3f5;white-space:nowrap;">👤 角色名称:</span>',
      '        <input type="text" id="dc-char-name-input" class="dc-input" style="padding:4px 8px;height:28px;font-size:12.5px;" placeholder="输入角色名（如：月野绫）">',
      '      </div>',
      '      <!-- 3. 角色主题色选择（含 HEX 输入框） -->',
      '      <div class="dc-card" style="padding:10px 12px;">',
      '        <div style="display:flex;align-items:center;justify-content:space-between;">',
      '          <strong style="font-size:13px;">🎨 专属主题色</strong>',
      '          <div style="display:flex;align-items:center;gap:6px;">',
      '            <input type="text" id="dc-color-hex-input" class="dc-input" style="width:76px;height:26px;flex:none;padding:2px 6px;font-family:monospace;font-size:12px;text-align:center;" value="#60a5fa" maxlength="7">',
      '            <div id="dc-color-preview-block" style="width:22px;height:22px;border-radius:4px;background:#60a5fa;border:1px solid rgba(255,255,255,0.2);flex-shrink:0;"></div>',
      '          </div>',
      '        </div>',
      '        <div class="dc-hsl-wrap" style="padding:8px 10px;">',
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
      '      <!-- 4. 底部保存配置按钮（统一蓝紫色） -->',
      '      <button class="dc-btn-primary" id="dc-btn-save-char" style="width:100%;">💾 保存配置</button>',
      '    </div>',
      '  </div>',
      '</div>',
      '<!-- 正方形裁剪弹窗 -->',
      '<div id="dc-crop-modal">',
      '  <div id="dc-crop-box">',
      '    <div style="font-weight:600;font-size:13px;color:#f2f3f5;">✂️ 裁剪头像（拖拽移动 / 缩放）</div>',
      '    <div id="dc-crop-canvas-wrap">',
      '      <canvas id="dc-crop-canvas" width="240" height="240"></canvas>',
      '    </div>',
      '    <div style="display:flex;align-items:center;gap:10px;">',
      '      <span style="font-size:12px;color:#949ba4;">缩放:</span>',
      '      <input type="range" id="dc-crop-scale" min="100" max="400" value="100" style="flex:1;">',
      '    </div>',
      '    <div style="display:flex;justify-content:flex-end;gap:8px;">',
      '      <button id="dc-crop-cancel" style="background:#4e5058;color:#fff;border:none;border-radius:6px;padding:6px 12px;cursor:pointer;font-size:12px;">取消</button>',
      '      <button class="dc-btn-primary" id="dc-crop-confirm" style="font-size:12px;padding:6px 14px;">确认裁剪</button>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('\n');
    doc.body.appendChild(wrap);

    bindEvents();
  }

  function bindEvents() {
    var wrap = doc.getElementById('dc-panel-root-wrap');
    doc.getElementById('dc-close-btn').onclick = function () { wrap.style.display = 'none'; };

    var themeBtn = doc.getElementById('dc-theme-btn');
    if (themeBtn) {
      themeBtn.onclick = function () {
        var newMode = (currentThemeMode === 'light' ? 'dark' : 'light');
        updateThemeBtnUI(newMode);
        setConfigVal('style_themeMode', newMode).then(function () {
          triggerRestyle(false);
          showToast(newMode === 'light' ? '☀️ 已切换为浅色主题' : '🌙 已切换为深色主题');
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
    var contentChars = doc.getElementById('dc-content-chars');
    var contentGlobal = doc.getElementById('dc-content-global');
    var openCreateBtnText = doc.getElementById('dc-btn-open-create-text');

    tabNpc.onclick = function () {
      tabNpc.classList.add('active');
      tabUser.classList.remove('active');
      tabGlobal.classList.remove('active');
      contentChars.classList.remove('dc-hidden');
      contentGlobal.classList.add('dc-hidden');
      editCharState.isUserMode = false;
      openCreateBtnText.innerText = '添加角色配置';
      doc.getElementById('dc-list-title').innerText = '✨ 已配置 NPC 角色列表（点击卡片进入修改）';
      renderAvatarGridList();
    };

    tabUser.onclick = function () {
      tabUser.classList.add('active');
      tabNpc.classList.remove('active');
      tabGlobal.classList.remove('active');
      contentChars.classList.remove('dc-hidden');
      contentGlobal.classList.add('dc-hidden');
      editCharState.isUserMode = true;
      openCreateBtnText.innerText = '添加用户角色';
      doc.getElementById('dc-list-title').innerText = '✨ 已配置用户角色列表（点击卡片进入修改）';
      renderAvatarGridList();
    };

    tabGlobal.onclick = function () {
      tabGlobal.classList.add('active');
      tabNpc.classList.remove('active');
      tabUser.classList.remove('active');
      contentChars.classList.add('dc-hidden');
      contentGlobal.classList.remove('dc-hidden');
      loadPanelConfig();
    };

    var subModal = doc.getElementById('dc-sub-modal');
    doc.getElementById('dc-btn-open-create').onclick = function () {
      openSubModalForCreate();
    };
    doc.getElementById('dc-sub-close-btn').onclick = function () {
      subModal.style.display = 'none';
    };
    subModal.onclick = function (e) {
      if (e.target === subModal) subModal.style.display = 'none';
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

    var exprZipBtn = doc.getElementById('dc-expr-zip-btn');
    var exprZipInput = doc.getElementById('dc-expr-zip-input');
    if (exprZipBtn && exprZipInput) {
      exprZipBtn.onclick = function () {
        exprZipInput.click();
      };
      exprZipInput.onchange = function () {
        var file = exprZipInput.files && exprZipInput.files[0];
        exprZipInput.value = '';
        if (!file) return;
        exprZipBtn.disabled = true;
        var origText = exprZipBtn.innerText;
        exprZipBtn.innerText = '⏳ 正在解析压缩包…';
        importExpressionsFromZip(file).then(function (summary) {
          exprZipBtn.disabled = false;
          exprZipBtn.innerText = origText;
          if (summary.imported.length === 0) {
            showToast('未匹配到符合规范的表情图片（命名如 静.png / 喜.png）');
            return;
          }
          var msg = '已导入 ' + summary.imported.length + ' 张（' + summary.imported.join('/') + '）';
          if (summary.skipped > 0) msg += '，跳过 ' + summary.skipped + ' 个';
          msg += '，请点保存';
          showToast(msg);
        }).catch(function (err) {
          exprZipBtn.disabled = false;
          exprZipBtn.innerText = origText;
          console.warn('[气泡系统] 压缩包导入失败:', err);
          showToast('压缩包导入失败：' + (err && err.message ? err.message : '文件格式不支持'));
        });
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
        alert('请输入角色名称！');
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
          showToast('已保存角色【' + name + '】，点击右上角 🔄 应用到聊天');
          renderAvatarGridList();
        });
      });
    };

    var alignSelect = doc.getElementById('dc-layout-align-select');
    alignSelect.onchange = function () {
      setConfigVal('style_layoutAlign', alignSelect.value);
    };

    var narrAlignSelect = doc.getElementById('dc-narration-align-select');
    narrAlignSelect.onchange = function () {
      setConfigVal('style_narrationAlign', narrAlignSelect.value);
    };

    var fxAlignSelect = doc.getElementById('dc-fx-align-select');
    if (fxAlignSelect) {
      fxAlignSelect.onchange = function () {
        setConfigVal('style_fxAlign', fxAlignSelect.value);
        setConfigVal('style_infoAlign', fxAlignSelect.value);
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
    }

    var radiusSlider = doc.getElementById('dc-radius-slider');
    radiusSlider.oninput = function () {
      // 圆角现在是"总控"：气泡 / 头像 / 信息便签共用，单位 px（旧版本的百分比写法已废弃）
      var px = parseInt(radiusSlider.value, 10);
      if (isNaN(px)) px = 10;
      var val = px + 'px';
      doc.getElementById('dc-radius-val-label').innerText = val;
      doc.getElementById('dc-slider-preview-box').style.borderRadius = val;
      setConfigVal('style_avatarRadius', val);
    };

    var opacitySlider = doc.getElementById('dc-opacity-slider');
    opacitySlider.oninput = function () {
      var percent = parseInt(opacitySlider.value, 10);
      var opacityVal = (percent / 100).toFixed(2);
      doc.getElementById('dc-opacity-val-label').innerText = percent + '%';
      setConfigVal('style_bubbleOpacity', opacityVal);
    };

    var tripleClickChk = doc.getElementById('dc-triple-click-edit');
    if (tripleClickChk) {
      tripleClickChk.onchange = function () {
        setConfigVal('setting_tripleClickEdit', tripleClickChk.checked ? 'true' : 'false');
      };
    }

    // 渲染标签 / 忽略标签：写进 dc_config_meta，插件渲染时实时读取
    var bubbleTagsInput = doc.getElementById('dc-bubble-tags');
    if (bubbleTagsInput) {
      bubbleTagsInput.onchange = function () {
        setConfigVal('setting_bubbleTags', bubbleTagsInput.value.trim());
      };
    }
    var ignoreTagsInput = doc.getElementById('dc-ignore-tags');
    if (ignoreTagsInput) {
      ignoreTagsInput.onchange = function () {
        setConfigVal('setting_ignoreTags', ignoreTagsInput.value.trim());
      };
    }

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
      narrBoldChk.onchange = function () {
        setConfigVal('style_narrationBold', narrBoldChk.checked ? 'true' : 'false');
      };
    }

    var dialBoldChk = doc.getElementById('dc-font-dial-bold');
    if (dialBoldChk) {
      dialBoldChk.onchange = function () {
        setConfigVal('style_dialogueBold', dialBoldChk.checked ? 'true' : 'false');
      };
    }

    var narrSizeSlider = doc.getElementById('dc-font-narr-size');
    narrSizeSlider.oninput = function () {
      doc.getElementById('dc-font-narr-size-label').innerText = narrSizeSlider.value + 'px';
      setConfigVal('style_narrationFontSize', narrSizeSlider.value);
    };

    var narrLightSlider = doc.getElementById('dc-font-narr-light');
    narrLightSlider.oninput = function () {
      doc.getElementById('dc-font-narr-light-label').innerText = narrLightSlider.value + '%';
      setConfigVal('style_narrationLightness', narrLightSlider.value);
    };

    var dialSizeSlider = doc.getElementById('dc-font-dial-size');
    dialSizeSlider.oninput = function () {
      doc.getElementById('dc-font-dial-size-label').innerText = dialSizeSlider.value + 'px';
      setConfigVal('style_dialogueFontSize', dialSizeSlider.value);
    };

    var dialLightSlider = doc.getElementById('dc-font-dial-light');
    dialLightSlider.oninput = function () {
      doc.getElementById('dc-font-dial-light-label').innerText = dialLightSlider.value + '%';
      setConfigVal('style_dialogueLightness', dialLightSlider.value);
    };

    var fxBoldChk = doc.getElementById('dc-font-fx-bold');
    if (fxBoldChk) {
      fxBoldChk.onchange = function () {
        var isB = fxBoldChk.checked ? 'true' : 'false';
        setConfigVal('style_fxBold', isB);
        setConfigVal('style_infoBold', isB);
      };
    }

    var fxSizeSlider = doc.getElementById('dc-font-fx-size');
    if (fxSizeSlider) {
      fxSizeSlider.oninput = function () {
        doc.getElementById('dc-font-fx-size-label').innerText = fxSizeSlider.value + 'px';
        setConfigVal('style_fxFontSize', fxSizeSlider.value);
        setConfigVal('style_infoFontSize', fxSizeSlider.value);
      };
    }

    var fxLightSlider = doc.getElementById('dc-font-fx-light');
    if (fxLightSlider) {
      fxLightSlider.oninput = function () {
        doc.getElementById('dc-font-fx-light-label').innerText = fxLightSlider.value + '%';
        setConfigVal('style_fxLightness', fxLightSlider.value);
        setConfigVal('style_infoLightness', fxLightSlider.value);
      };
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
        applyFontByMode(fontModeSel.value);
        triggerRestyle(false);
      };
    }

    if (fontUrlInput) {
      // 停顿 600ms 再应用，避免每敲一个字符就注入一次 @font-face
      var fontUrlTimer = null;
      fontUrlInput.oninput = function () {
        syncFontRow();
        if (fontUrlTimer) clearTimeout(fontUrlTimer);
        fontUrlTimer = setTimeout(function () {
          setConfigVal('font_url', fontUrlInput.value.trim());
          if (!fontModeSel || fontModeSel.value === 'online') {
            applyUserFontSrc(fontUrlInput.value.trim());   // 空串 → 移除注入，回到默认字体
            triggerRestyle(false);
          }
        }, 600);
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
            return applyFontByMode('local');
          })
          .then(function () {
            triggerRestyle(false);
            showToast('字体已应用：' + f.name);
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
        removeUserFontStyle();
        syncFontRow();
        triggerRestyle(false);
      };
    }

    syncFontRow();

    /* ---------------- 启用渲染（1.1.4） ---------------- */
    var renderEnabledChk = doc.getElementById('dc-render-enabled');
    if (renderEnabledChk) {
      renderEnabledChk.onchange = function () {
        setConfigVal('setting_renderEnabled', renderEnabledChk.checked ? 'true' : 'false');
        triggerRestyle(false);
      };
    }

    setupCropperEvents();
  }

  /* ---------------- 表情差分压缩包一键导入（纯原生 ZIP 解析，零依赖） ---------------- */
  var EXPR_FILE_NAME_MAP = {
    '静': 'calm', 'calm': 'calm',
    '喜': 'joy', 'joy': 'joy',
    '怒': 'anger', 'anger': 'anger',
    '羞': 'shy', 'shy': 'shy',
    '忧': 'worry', 'worry': 'worry',
    '思': 'thought', 'thought': 'thought',
    '悲': 'sadness', 'sadness': 'sadness',
    '恐': 'fear', 'fear': 'fear',
    '惊': 'surprise', 'surprise': 'surprise'
  };
  var EXPR_ID_TO_NAME = {
    calm: '静', joy: '喜', anger: '怒', shy: '羞', worry: '忧',
    thought: '思', sadness: '悲', fear: '恐', surprise: '惊'
  };
  var EXPR_IMG_EXT_MIME = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    avif: 'image/avif'
  };

  function decodeZipEntryName(bytes, isUtf8) {
    if (typeof TextDecoder === 'function') {
      if (isUtf8) {
        try { return new TextDecoder('utf-8').decode(bytes); } catch (e) {}
      } else {
        // 兼容 Windows 旧版压缩工具以 GBK 编码写入中文文件名
        try { return new TextDecoder('gb18030').decode(bytes); } catch (e) {}
        try { return new TextDecoder('utf-8').decode(bytes); } catch (e) {}
      }
    }
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  function inflateRawBytes(compressed) {
    if (typeof DecompressionStream !== 'function') {
      return Promise.reject(new Error('当前浏览器不支持解压 DEFLATE，请用「仅存储(STORE)」方式打包或升级浏览器'));
    }
    var ds = new DecompressionStream('deflate-raw');
    var stream = new Blob([compressed]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }

  function parseZipEntries(arrayBuffer) {
    var view = new DataView(arrayBuffer);
    var bytes = new Uint8Array(arrayBuffer);
    var len = bytes.length;
    if (len < 22) throw new Error('压缩包文件无效');

    // 从尾部向前定位 End of Central Directory (0x06054b50)
    var minOffset = Math.max(0, len - 65557);
    var eocdOffset = -1;
    for (var i = len - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) throw new Error('未找到 ZIP 目录记录，请确认是 .zip 格式（暂不支持 .rar / .7z）');

    var totalEntries = view.getUint16(eocdOffset + 10, true);
    var cdOffset = view.getUint32(eocdOffset + 16, true);
    var entries = [];
    var pos = cdOffset;

    for (var idx = 0; idx < totalEntries && pos + 46 <= len; idx++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      var gpFlag = view.getUint16(pos + 8, true);
      var method = view.getUint16(pos + 10, true);
      var compSize = view.getUint32(pos + 20, true);
      var nameLen = view.getUint16(pos + 28, true);
      var extraLen = view.getUint16(pos + 30, true);
      var commentLen = view.getUint16(pos + 32, true);
      var localHeaderOffset = view.getUint32(pos + 42, true);

      var nameBytes = bytes.subarray(pos + 46, pos + 46 + nameLen);
      var fullName = decodeZipEntryName(nameBytes, (gpFlag & 0x0800) !== 0);
      pos += 46 + nameLen + extraLen + commentLen;

      if (!fullName || fullName.slice(-1) === '/') continue;
      if (fullName.indexOf('__MACOSX/') !== -1) continue;

      if (localHeaderOffset + 30 > len || view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;
      var lhNameLen = view.getUint16(localHeaderOffset + 26, true);
      var lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
      var dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      var dataEnd = dataStart + compSize;
      if (dataEnd > len) continue;

      entries.push({
        fullName: fullName,
        method: method,
        compressed: bytes.subarray(dataStart, dataEnd)
      });
    }
    return entries;
  }

  function matchExprSlotFromZipName(fullName) {
    var base = String(fullName || '').replace(/\\/g, '/').split('/').pop() || '';
    if (!base || base.indexOf('._') === 0) return null;
    var dotIdx = base.lastIndexOf('.');
    if (dotIdx <= 0) return null;
    var ext = base.slice(dotIdx + 1).toLowerCase();
    var mime = EXPR_IMG_EXT_MIME[ext];
    if (!mime) return null;
    var stem = base.slice(0, dotIdx).trim().toLowerCase();
    var slotId = EXPR_FILE_NAME_MAP[stem];
    if (!slotId) return null;
    return { slotId: slotId, mime: mime, base: base };
  }

  function cropBlobCenterSquare(rawBlob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(rawBlob);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) { URL.revokeObjectURL(url); reject(new Error('图片尺寸无效')); return; }
          var side = Math.min(w, h);
          var sx = Math.floor((w - side) / 2);
          var sy = Math.floor((h - side) / 2);
          var outCanvas = doc.createElement('canvas');
          outCanvas.width = 256;
          outCanvas.height = 256;
          var ctx = outCanvas.getContext('2d');
          ctx.drawImage(img, sx, sy, side, side, 0, 0, 256, 256);
          outCanvas.toBlob(function (pngBlob) {
            URL.revokeObjectURL(url);
            if (pngBlob) resolve(pngBlob);
            else reject(new Error('图片转换失败'));
          }, 'image/png');
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('图片解码失败'));
      };
      img.src = url;
    });
  }

  function importExpressionsFromZip(file) {
    return file.arrayBuffer().then(function (ab) {
      var entries = parseZipEntries(ab);
      var imported = [];
      var skipped = 0;
      var matched = [];

      entries.forEach(function (entry) {
        var info = matchExprSlotFromZipName(entry.fullName);
        if (!info) { skipped++; return; }
        matched.push({ entry: entry, info: info });
      });

      var chain = Promise.resolve();
      matched.forEach(function (m) {
        chain = chain.then(function () {
          var extractPromise;
          if (m.entry.method === 0) {
            extractPromise = Promise.resolve(m.entry.compressed);
          } else if (m.entry.method === 8) {
            extractPromise = inflateRawBytes(m.entry.compressed);
          } else {
            skipped++;
            return null;
          }
          return extractPromise.then(function (rawBytes) {
            var rawBlob = new Blob([rawBytes], { type: m.info.mime });
            return cropBlobCenterSquare(rawBlob);
          }).then(function (pngBlob) {
            if (m.info.slotId === 'calm') {
              editCharState.imageBlob = pngBlob;
            } else {
              if (!editCharState.expressions) editCharState.expressions = {};
              editCharState.expressions[m.info.slotId] = pngBlob;
            }
            imported.push(EXPR_ID_TO_NAME[m.info.slotId]);
          }).catch(function () {
            skipped++;
          });
        });
      });

      return chain.then(function () {
        if (imported.length > 0) {
          var nameVal = (doc.getElementById('dc-char-name-input') && doc.getElementById('dc-char-name-input').value) || '';
          var colorVal = (doc.getElementById('dc-color-hex-input') && doc.getElementById('dc-color-hex-input').value) || '#60a5fa';
          updateSubModalAvatarPreview(editCharState.imageBlob, nameVal, colorVal);
          updateExprDiffGridUI();
        }
        return { imported: imported, skipped: skipped };
      });
    });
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
    doc.getElementById('dc-sub-modal-title').innerText = editCharState.isUserMode ? '➕ 添加用户角色' : '➕ 添加角色配置';
    doc.getElementById('dc-btn-save-char').innerText = '💾 保存角色配置';
    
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
  }

  function openSubModalForEdit(item) {
    editCharState.originalAlias = item.alias;
    editCharState.imageBlob = item.imageBlob;
    editCharState.expressions = Object.assign({}, item.expressions || {});
    editCharState.pendingCropTarget = 'calm';
    editCharState.isUserMode = !!item.isUser;
    
    doc.getElementById('dc-char-name-input').value = item.displayName || item.alias;
    doc.getElementById('dc-sub-modal-title').innerText = '✏️ 修改角色配置：' + (item.displayName || item.alias);
    doc.getElementById('dc-btn-save-char').innerText = '💾 保存修改';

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
  }

  function renderAvatarGridList() {
    var grid = doc.getElementById('dc-avatar-grid-list');
    if (!grid) return;

    getAllAvatars().then(function (avatars) {
      var filtered = avatars.filter(function (it) {
        return editCharState.isUserMode ? !!it.isUser : !it.isUser;
      });

      if (!filtered || filtered.length === 0) {
        grid.innerHTML = '<div style="color:#949ba4;grid-column:1/-1;text-align:center;padding:24px 12px;background:#232428;border-radius:8px;">暂无已配置角色，点击上方「添加角色配置」开始添加</div>';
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

    // 圆角：px 总控。旧版本存的是 "50%" 这类百分比 → 回落到新默认 10px（迁移见 migrateVisualDefaults）
    getConfigVal('style_avatarRadius', '').then(function (rad) {
      var num = parseInt(rad, 10);
      if (isNaN(num) || String(rad).indexOf('%') !== -1) num = 10;
      if (num < 0) num = 0;
      if (num > 24) num = 24;
      var slider = doc.getElementById('dc-radius-slider');
      var label = doc.getElementById('dc-radius-val-label');
      var preview = doc.getElementById('dc-slider-preview-box');
      if (slider) slider.value = num;
      if (label) label.innerText = num + 'px';
      if (preview) preview.style.borderRadius = num + 'px';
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
      if (chk) chk.checked = (val === true || val === 'true');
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
      if (chk) chk.checked = (val === true || val === 'true');
    });

    getConfigVal('setting_bubbleTags', '').then(function (val) {
      var el = doc.getElementById('dc-bubble-tags');
      if (el) el.value = val || '';
    });

    getConfigVal('setting_ignoreTags', '').then(function (val) {
      var el = doc.getElementById('dc-ignore-tags');
      if (el) el.value = val || '';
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
      if (chk) chk.checked = (val === 'true' || val === true);
    });

    getConfigVal('style_dialogueBold', 'false').then(function (val) {
      var chk = doc.getElementById('dc-font-dial-bold');
      if (chk) chk.checked = (val === 'true' || val === true);
    });

    getConfigVal('style_fxBold', 'true').then(function (val) {
      var chk = doc.getElementById('dc-font-fx-bold');
      if (chk) chk.checked = (val === 'true' || val === true);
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
      doc.getElementById('dc-crop-scale').value = 100;
      drawCropCanvas();
    };
    img.src = dataUrl;
  }

  function drawCropCanvas() {
    var canvas = doc.getElementById('dc-crop-canvas');
    if (!canvas || !cropState.img) return;
    var ctx = canvas.getContext('2d');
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
      cropState.img = null;
    };

    doc.getElementById('dc-crop-confirm').onclick = function () {
      var canvas = doc.getElementById('dc-crop-canvas');
      var outCanvas = doc.createElement('canvas');
      outCanvas.width = 256;
      outCanvas.height = 256;
      var outCtx = outCanvas.getContext('2d');
      outCtx.drawImage(canvas, 0, 0, 240, 240, 0, 0, 256, 256);

      outCanvas.toBlob(function (blob) {
        if (blob && cropState.callback) {
          cropState.callback(blob);
        }
        doc.getElementById('dc-crop-modal').style.display = 'none';
        cropState.img = null;
      }, 'image/png');
    };
  }

  function openPanel() {
    injectUI();
    renderAvatarGridList();
    loadPanelConfig();
    var wrap = doc.getElementById('dc-panel-root-wrap');
    if (wrap) {
      wrap.style.display = 'flex';
      wrap.scrollTop = 0;
    }
  }

  /**
   * 装载面板里的各项配置值。
   * ⚠️ 这条路径**绝不能依赖任何前置异步步骤**：一旦被挂住，面板就会一直显示 HTML 里的默认值
   * （表现就是"面板里没打勾 / 滑条都在默认位"，但引擎按已存的值照常工作）—— 踩过这个坑。
   * 视觉迁移**不在这里**：它在脚本加载时已经跑过了（见文件末尾），绝不能放在这条交互路径上，
   * 否则用户刚改的值会被迁移的写入盖掉（手机端最容易撞上）。
   */
  function loadPanelConfig() {
    try {
      loadGlobalConfigUI();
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
      if (e.target.closest('textarea, input, select, button, .dc-p-modal, #dc-panel-root-wrap, #dc-main-modal, #dc-sub-modal, #dc-crop-modal')) {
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
