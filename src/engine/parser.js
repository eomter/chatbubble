(function() {
  'use strict';

  var DB_NAME = 'SimpleBubbleDialogue';
  // ⚠️ 必须与 src/panel/panel.js 里的 DB_VERSION 保持一致！
  // 同一个库被两处打开：这里一旦低于库的实际版本，open() 会直接抛 VersionError，
  // 表现就是"配置的头像全部不显示 / 配置读不出来"（2026-11-04 踩过：面板升到 v2、这里还是 v1）。
  var DB_VERSION = 2;
  var ST_AV = 'avatars';
  var ST_CF = 'config';
  var ST_FT = 'fonts';

  /**
   * 统一的数据库打开方式（引擎侧只读，但库结构由这里兜底补齐）：
   * · onupgradeneeded 补齐三个仓库 —— 谁先打开都不会让库缺表；
   * · 返回的请求由调用方在 onsuccess 里挂 onversionchange 主动关闭，
   *   否则本连接会**挡住**面板的 v1→v2 升级（表现为面板整个卡住）。
   */
  function openDbConn(idb) {
    var r = idb.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = function (e) {
      var db = e.target.result;
      if (!db.objectStoreNames.contains(ST_AV)) db.createObjectStore(ST_AV, { keyPath: 'alias' });
      if (!db.objectStoreNames.contains(ST_CF)) db.createObjectStore(ST_CF, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(ST_FT)) db.createObjectStore(ST_FT, { keyPath: 'id' });
    };
    return r;
  }

  // 9 大情绪分类池（149 个贴近日常的高频情绪词）
  // 词表只作为「精确匹配 + 模糊包含」的兜底：模型可自由发挥情绪词，命中即着色，未命中回退中性浅灰。
  // 世界书不再下发词表（只约束「2 个汉字」），因此这里的词表可以随时增补，追加到各组数组末尾即可。
  var MOOD_COLOR_GROUPS = [
    { id: 'joy', color: '#f59e0b', name: '喜', words: ['得意', '满足', '兴奋', '欣慰', '激动', '期待', '愉悦', '狂喜', '自豪', '调侃', '撒娇', '感激', '陶醉', '放松', '雀跃', '欣喜', '惬意', '沉醉'] },
    { id: 'anger', color: '#ef4444', name: '怒', words: ['愤怒', '暴躁', '怨恨', '恼火', '敌意', '不爽', '愤恨', '反感', '凌厉', '挑衅', '不满', '憋屈', '嫉妒', '嘲讽', '恼怒', '厌恶', '愠怒', '嫌弃'] },
    { id: 'shy', color: '#ec4899', name: '羞', words: ['腼腆', '窘迫', '羞愧', '惭怍', '难堪', '娇羞', '羞涩', '含羞', '心虚', '尴尬', '结巴', '羞赧', '愧疚', '惭愧', '羞耻'] },
    { id: 'worry', color: '#6366f1', name: '忧', words: ['焦虑', '苦恼', '担忧', '沉闷', '忧郁', '彷徨', '疲惫', '烦闷', '焦急', '急切', '幽怨', '困倦', '忐忑', '惆怅', '迷茫', '犹豫'] },
    { id: 'thought', color: '#8b5cf6', name: '思', words: ['好奇', '牵挂', '沉思', '困惑', '专注', '渴望', '回味', '憧憬', '琢磨', '疑惑', '试探', '关切', '纳闷', '出神', '思忖', '玩味', '迷恋'] },
    { id: 'sadness', color: '#3b82f6', name: '悲', words: ['悲伤', '哀痛', '心碎', '伤感', '沮丧', '落寞', '凄凉', '酸楚', '失落', '委屈', '绝望', '失神', '心疼', '心酸', '黯然', '苦涩'] },
    { id: 'fear', color: '#eab308', name: '恐', words: ['恐惧', '害怕', '惊慌', '不安', '战栗', '胆怯', '畏惧', '心悸', '恐慌', '慌乱', '颤抖', '警惕', '惶恐', '慌张', '惊惶', '忌惮'] },
    { id: 'surprise', color: '#f97316', name: '惊', words: ['惊讶', '诧异', '震惊', '意外', '骇然', '错愕', '惊叹', '震动', '惊愕', '惊喜', '愕然', '吃惊', '讶异'] },
    { id: 'calm', color: '#10b981', name: '静', words: ['平静', '温和', '从容', '无奈', '自信', '麻木', '淡然', '冷淡', '释然', '严肃', '冷漠', '坚定', '顺从', '冷酷', '沉稳', '温柔', '宠溺', '怜惜', '坦然', '冷静'] }
  ];

  var MOOD_COLOR_MAP = (function() {
    var map = {};
    for (var i = 0; i < MOOD_COLOR_GROUPS.length; i++) {
      var group = MOOD_COLOR_GROUPS[i];
      for (var j = 0; j < group.words.length; j++) {
        map[group.words[j]] = { color: group.color, id: group.id };
      }
    }
    return map;
  })();

  var COLOR_PALETTE = [
    '#60a5fa', '#f472b6', '#34d399', '#fbbf24',
    '#a78bfa', '#38bdf8', '#fb7185', '#4ade80'
  ];

  // 按名字哈希取固定色：颜色只由名字本身决定，与出场顺序、所在消息无关，跨消息不漂移
  function getAutoCharColor(name) {
    var key = (name || '').trim().toLowerCase();
    if (!key) return COLOR_PALETTE[0];
    var hash = 0;
    for (var i = 0; i < key.length; i++) {
      hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    }
    return COLOR_PALETTE[hash % COLOR_PALETTE.length];
  }

  /** #rrggbb → {h,s,l}（h 为 0~360 整数，s/l 为 0~100 整数） */
  function hexToHsl(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.substring(0, 2), 16) / 255;
    var g = parseInt(h.substring(2, 4), 16) / 255;
    var b = parseInt(h.substring(4, 6), 16) / 255;
    if (isNaN(r) || isNaN(g) || isNaN(b)) return { h: 210, s: 55, l: 68 };
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var l = (max + min) / 2, s = 0, hue = 0;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) hue = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) hue = (b - r) / d + 2;
      else hue = (r - g) / d + 4;
      hue /= 6;
    }
    return { h: Math.round(hue * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  /**
   * 情绪胶囊的内联变量：颜色只活在 5px 圆点里，胶囊本身中性（见 style.css 的 .cb-mood::before）
   */
  function getMoodVars(mState) {
    if (!mState) return '';
    if (mState.isUnknown) return '--mh:210;--ms:8%;';
    var c = hexToHsl(mState.color);
    return '--mh:' + c.h + ';--ms:' + c.s + '%;';
  }

  function hex2rgba(h, a) {
    try {
      if (!h || typeof h !== 'string') return 'rgba(255,255,255,' + a + ')';
      if (h.indexOf('hsl') === 0 || h.indexOf('rgb') === 0) return h;
      var clean = h.replace('#', '');
      if (clean.length === 3) {
        clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
      }
      var r = parseInt(clean.slice(0, 2), 16);
      var g = parseInt(clean.slice(2, 4), 16);
      var b = parseInt(clean.slice(4, 6), 16);
      return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
    } catch(e) {
      return 'rgba(255,255,255,' + a + ')';
    }
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // 只放行安全的颜色写法再拼进 style 属性：脏数据（例如被改过的 localStorage）无法借引号逃出属性
  function safeColor(c) {
    if (typeof c !== 'string') return null;
    var v = c.trim();
    if (/^#[0-9a-fA-F]{3}$/.test(v) || /^#[0-9a-fA-F]{6}$/.test(v)) return v;
    if (/^rgba?\(\s*[\d.%\s,]+\)$/.test(v)) return v;
    if (/^hsla?\(\s*[\d.%\s,deg]+\)$/.test(v)) return v;
    return null;
  }

  function decodeHtmlEntities(html) {
    if (typeof document === 'undefined') return html || '';
    var textarea = document.createElement('textarea');
    textarea.innerHTML = html || '';
    return textarea.value;
  }

  function extractSourceText(rawHtml) {
    var text = decodeHtmlEntities(rawHtml || '');
    return text
      .replace(/<\/?(now_plot|dream_plot|dream_body|dream_after_format|dream_done|content)\b[^>]*>/gi, '')
      .replace(/\r\n?/g, '\n')
      .replace(/<hr\b[^>]*\/?>/gi, '\n---\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(div|p|blockquote|pre|h[1-6]|ul|ol|li)>/gi, '\n')
      .replace(/<(div|p|blockquote|pre|h[1-6]|ul|ol|li)\b[^>]*>/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n?/g, '\n')
      .replace(/([^\n])\s*([\[［【〔]#{0,3}[^\]］】〕\n\r]+[\]］】〕])/g, function(_, a, b) {
        return a + '\n' + b;
      })
      .replace(/([\[［【〔]#{0,3}[^\]］】〕\n\r]+[\]］】〕])\s*([^\n])/g, function(_, a, b) {
        return a + '\n' + b;
      });
  }

  function cleanTextBrackets(text) {
    var t = (text || '').trim();
    if (t.charAt(0) === '[' && t.charAt(t.length - 1) === ']') {
      return t.slice(1, -1).trim();
    }
    return t;
  }

  function parseLineCore(line) {
    var trimmed = (line || '').trim();
    if (!trimmed) return null;

    // 0. 分隔线 / 场景切换：---, ***, ___ 等 Markdown 水平分割线
    if (/^([-*_—─\u2014\u2015])\1{2,}$/.test(trimmed.replace(/\s+/g, ''))) {
      return {
        isDivider: true,
        text: trimmed
      };
    }

    // 剥离可能存在的外部 Markdown 加粗或斜体标记，如 **[#咔哒]**
    var cleanTrimmed = trimmed.replace(/^(\*{1,3}|_{1,3})|(\*{1,3}|_{1,3})$/g, '').trim();

    // 1. 信息 / 简讯 / 通讯便签：
    // 优先匹配标准格式 [发送者(类型):正文] (如 [路人(信息):今天天气真好]、[林警官(短信):行动取消])
    var infoSenderMatch = cleanTrimmed.match(/^[\[［【〔]\s*([^:：()（）\[\]]+)[(（]([^)）]+)[)）]\s*[:：]\s*([\s\S]+?)[\]］】〕]$/);
    if (infoSenderMatch) {
      var rawSender = infoSenderMatch[1].replace(/^#+\s*/, '').trim();
      var rawType = infoSenderMatch[2].trim();
      var rawContent = infoSenderMatch[3].trim();
      if (rawType && rawContent) {
        return {
          isInfo: true,
          sender: rawSender,
          infoType: rawType,
          text: rawContent
        };
      }
    }
    // 兼容简写/旧格式 [类型:正文] (如 [短信:你现在在哪？]、[未接来电:林警官])
    var infoMatch = cleanTrimmed.match(/^[\[［【〔]\s*([^:：\[\]()（）]+)\s*[:：]\s*([\s\S]+?)[\]］】〕]$/);
    if (infoMatch) {
      var rawType = infoMatch[1].replace(/^#+\s*/, '').trim();
      var rawContent = infoMatch[2].trim();
      if (rawType && rawContent) {
        return {
          isInfo: true,
          sender: '',
          infoType: rawType,
          text: rawContent
        };
      }
    }

    // 2. 音效 / 环境冲击：[#*音效名] (支持半角 []、全角 ［］、中文 【】、〔〕，支持 0~3 个 #)
    var fxMatch = cleanTrimmed.match(/^[\[［【〔]\s*(#{0,3})\s*([^\]］】〕]+)[\]］】〕]$/);
    if (fxMatch) {
      var hashes = fxMatch[1] || '';
      var level = hashes.length === 0 ? 1 : Math.min(3, hashes.length);
      return {
        isFx: true,
        level: level,
        text: fxMatch[2].trim()
      };
    }

    // 2. 角色内心 OS 独白：角色(情绪)::独白 或 角色（情绪）：：独白
    var thoughtMatch = cleanTrimmed.match(/^([^:：()（）]+)[(（]([^)）]+)[)）]\s*(?:::|：：)\s*([\s\S]+)$/);
    if (thoughtMatch) {
      return {
        isBubble: true,
        isThought: true,
        name: thoughtMatch[1].trim(),
        mood: thoughtMatch[2].trim(),
        text: thoughtMatch[3].trim()
      };
    }

    // 3. 角色对白：角色(情绪):对白 或 角色（情绪）：对白
    var dialogueMatch = cleanTrimmed.match(/^([^:：()（）]+)[(（]([^)）]+)[)）]\s*(?::|：)\s*([\s\S]+)$/);
    if (dialogueMatch) {
      return {
        isBubble: true,
        isThought: false,
        name: dialogueMatch[1].trim(),
        mood: dialogueMatch[2].trim(),
        text: dialogueMatch[3].trim()
      };
    }

    // 4. 普通旁白 / 叙述
    return { isBubble: false, isFx: false, text: trimmed };
  }

  // 剥离模型偶发加上的 Markdown 强调标记：**角色(情绪)**: 台词 / **角色(情绪):** 台词
  function stripMdEmphasis(line) {
    return String(line || '')
      .replace(/^(\*{1,3}|_{1,3})\s*/, '')
      .replace(/\s*(\*{1,3}|_{1,3})$/, '')
      .replace(/([)）])\s*(\*{1,3}|_{1,3})\s*([:：])/g, '$1$3')
      .replace(/([:：]{1,2})\s*(\*{2,3}|_{2,3})\s+(?=\S)/g, '$1')
      .trim();
  }

  function parseLine(line) {
    var result = parseLineCore(line);

    // 兼容 **角色(情绪)**: 台词 —— 首轮被判成旁白时，再用剥离强调标记的版本重试一次
    if (result && !result.isBubble && !result.isFx && !result.isInfo && !result.isDivider) {
      var normalized = stripMdEmphasis(line);
      if (normalized && normalized !== String(line || '').trim()) {
        var retry = parseLineCore(normalized);
        if (retry && (retry.isBubble || retry.isFx || retry.isInfo || retry.isDivider)) return retry;
      }
    }

    // 兼容 **角色(情绪):** 台词 —— 冒号后残留的加粗标记从正文里去掉
    if (result && result.isBubble && result.text) {
      var cleanedText = result.text.replace(/^(\*{2,3}|_{2,3})\s+/, '');
      if (cleanedText !== result.text) {
        result = Object.assign({}, result, { text: cleanedText });
      }
    }

    return result;
  }

  function renderContentText(text, isThought) {
    var trimmed = text || '';
    if (isThought) {
      // 若已有星号或括号修饰，剥离多余星号
      var inner = trimmed;
      if (inner.charAt(0) === '*' && inner.charAt(inner.length - 1) === '*') {
        inner = inner.slice(1, -1).trim();
      }
      return '<span class="cb-thought">' + esc(inner) + '</span>';
    }
    var starMatch = trimmed.match(/^(\(|（)?\*([\s\S]+?)\*(\)|）)?$/);
    if (starMatch) {
      return '<span class="cb-thought">' + esc(starMatch[2].trim()) + '</span>';
    }
    return esc(trimmed);
  }

  function getMoodRenderState(mood) {
    var clean = (mood || '').trim();
    if (!clean) return null;
    if (MOOD_COLOR_MAP[clean]) return MOOD_COLOR_MAP[clean];
    for (var i = 0; i < MOOD_COLOR_GROUPS.length; i++) {
      var g = MOOD_COLOR_GROUPS[i];
      for (var j = 0; j < g.words.length; j++) {
        if (clean.indexOf(g.words[j]) !== -1 || g.words[j].indexOf(clean) !== -1) {
          return { color: g.color, id: g.id };
        }
      }
    }
    // 未知/规则外情绪词：兜底为无色/中性浅灰处理
    return { color: '#949ba4', id: 'unknown', isUnknown: true };
  }

  /**
   * 昵称：第 1 字大号染色、第 3 字小号染色，其余中性（1.1.1 起回到这套原方案）
   */
  function renderName(name, color) {
    var html = '';
    for (var i = 0; i < name.length; i++) {
      var ch = esc(name.charAt(i));
      if (i === 0) {
        html += '<span class="ch" style="color:' + color + ';">' + ch + '</span>';
      } else if (i === 2) {
        html += '<span class="cs" style="color:' + color + ';">' + ch + '</span>';
      } else {
        html += '<span class="cn">' + ch + '</span>';
      }
    }
    return html;
  }

  function isUserRole(charName, avatarDataMap) {
    var key = (charName || '').trim().toLowerCase();
    if (!key) return false;
    if (key === 'user' || key === '我') return true;
    if (avatarDataMap && avatarDataMap[key] && avatarDataMap[key].isUser) {
      return true;
    }
    return false;
  }

  function getAlignClass(charName, cfg, avatarDataMap) {
    var mode = (cfg && cfg.style_layoutAlign) || 'auto';
    if (mode === 'left') return 'cb-left';
    if (mode === 'right') return 'cb-right';

    if (isUserRole(charName, avatarDataMap)) {
      return 'cb-right';
    }
    return 'cb-left';
  }

  /** 把对齐配置值（left/center/right）转成设计稿的 al-* 类名 */
  function alignClass(al) {
    return al === 'left' ? 'al-left' : (al === 'right' ? 'al-right' : 'al-center');
  }

  /**
   * 音效/便签的刻度对齐：把左右刻度微调到整数像素上。
   * 旧版音效的 SVG 几何（updateBurstBubble 那一整套按 offsetWidth/offsetHeight 重算路径的机制）
   * 已随纯 CSS 刻度线一并删除 —— 现在只需要把半像素错位修掉。
   */
  function snapFxMarks(root) {
    if (!root || !root.querySelectorAll) return;
    var fxAll = root.querySelectorAll('.fx');
    for (var i = 0; i < fxAll.length; i++) {
      var marks = fxAll[i].querySelectorAll('.mark');
      for (var j = 0; j < marks.length; j++) {
        var m = marks[j];
        m.style.transform = 'none';
        if (typeof m.getBoundingClientRect !== 'function') continue;
        var x = m.getBoundingClientRect().left;
        var frac = x - Math.round(x);
        if (Math.abs(frac) > 0.02) {
          m.style.transform = 'translateX(' + (-frac).toFixed(2) + 'px)';
        }
      }
    }
  }

  // （此处原有 ICON_THOUGHT 静态标记，2026-10-24 随云朵改版删除：
  //   它是没人引用的死代码，真正的徽章一律由下面的 buildThoughtBadge 动态生成。）

  function buildThoughtBadge(color, opacity) {
    var op = (typeof opacity === 'number') ? opacity : parseFloat(opacity || 0.05);
    if (isNaN(op)) op = 0.05;
    // 1.1.3 起：云朵着色 = 0.30 + 2.0 × 浓度（封顶 1）。
    // 底托的"结构"（半透明中性底 + 1px 发丝线 + 轻投影，见 style.css）**不随浓度变** ——
    // 形状由底托 + 2px 描边兜住，浓度只负责颜色深浅；这样低浓度时云朵也不会淡成一团幽灵。
    // ⚠️ 底托刻意**不用** --n-page 实心色：那个 token 只有"主题正好是默认深/浅两色"时才无缝，
    //    灰主题、带色主题、壁纸背景下会露成一块硬色块（1.1.3 第一版踩过，2026-10-24 改回半透明）。
    // 浓度 ≤ 0 时整体不渲染（不喜欢云朵的人可以靠滑条彻底关掉）。
    // ⚠️ 这里的 0.30 是**成心设计的截距**，不是当年那个"偷偷加的最低保底"：
    //    旧问题是保底让滑条数值与实际透明度对不上；现在公式写死在这一行、0 档仍然整体消失，
    //    改公式时同步改 tests/test_parser.js 用例 12 即可。
    if (op <= 0) return '';
    var cloudColor = hex2rgba(color, Math.min(1, 0.30 + 2.0 * op));
    return '<span class="cb-badge-plate">' +
      '<svg class="cb-ic" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M6.5 17.5h10.2a4 4 0 0 0 .5-7.97A5.4 5.4 0 0 0 7.4 8.9a4.3 4.3 0 0 0-.9 8.6Z" fill="' + cloudColor + '" stroke="' + cloudColor + '" stroke-width="2"/>' +
      '</svg>' +
    '</span>';
  }
  /** 信息便签的图标：18px 单色线性信封（取代旧版的 ✉️ emoji） */
  var ICON_MAIL = '<svg class="cb-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="2.2"/><path d="m4 7.6 8 5.6 8-5.6"/></svg>';

  /* ------------------------- 共用元素构造器 -------------------------
     插件版（src/extension/index.js）也调用这几个函数，保证两处标记只有一份实现。
     以前两边各自手写同样的 HTML，改一次视觉要改两遍、容易分叉。 */

  function buildNarration(item, cfg) {
    var isIndent = cfg && cfg.style_narrationAlign === 'indent';
    return '<div class="cb-narration' + (isIndent ? ' cb-indent' : '') + '">' + esc(item.text) + '</div>';
  }

  function buildFx(item, cfg) {
    var al = alignClass((cfg && (cfg.style_fxAlign || cfg.style_infoAlign)) || 'center');
    // 全角感叹号/问号（！/？）视觉重心补偿：向右平移 5px（与文字固定居中配套，勿移除）
    var shift = /[！？]/.test(item.text || '') ? ' cb-cjk-shift' : '';
    var waveL = '<span class="wave"><i></i><i></i><i></i><i></i></span>';
    var waveR = '<span class="wave rev"><i></i><i></i><i></i><i></i></span>';
    return '<div class="fx lv' + item.level + ' ' + al + '">' +
      '<span class="grp">' +
        '<span class="mark l"><span class="bar"></span>' + waveL + '</span>' +
        '<span class="txt' + shift + '">' + esc(item.text) + '</span>' +
        '<span class="mark r">' + waveR + '<span class="bar"></span></span>' +
      '</span>' +
    '</div>';
  }

  function buildInfo(item, cfg) {
    var al = alignClass((cfg && (cfg.style_infoAlign || cfg.style_fxAlign)) || 'center');
    var typeLabel = esc(item.infoType || '信息');
    if (!/[:：]$/.test(typeLabel)) typeLabel += ':';
    var footerHtml = item.sender ? ('<div class="info-foot">-- ' + esc(item.sender) + '</div>') : '';
    return '<div class="info-card ' + al + '">' +
      '<div class="info-head">' + ICON_MAIL + '<span>' + typeLabel + '</span></div>' +
      '<div class="info-body">' + esc(item.text) + '</div>' +
      footerHtml +
    '</div>';
  }

  /**
   * 对白 / 内心话。
   * avatarUrl 由调用方决定（插件版会先解析酒馆原生头像或面板上传的头像），为空则退回首字占位。
   */
  function buildMessage(item, cfg, avatarDataMap, avatarUrl) {
    var key = (item.name || '').toLowerCase();
    var customCharData = avatarDataMap ? avatarDataMap[key] : null;
    // 说话人颜色（1.1.1 起回到原方案）：面板里配过就用它，没配过用名字哈希取的 8 色盘色
    var color = (customCharData && safeColor(customCharData.color)) || getAutoCharColor(item.name);
    var firstChar = esc(item.name.charAt(0) || '?');
    var alignCls = getAlignClass(item.name, cfg, avatarDataMap);

    var moodHtml = '';
    if (item.mood) {
      var mState = getMoodRenderState(item.mood);
      if (mState) {
        moodHtml = '<span class="cb-mood" data-mood-group="' + mState.id + '" style="' + getMoodVars(mState) + '">' +
          esc(item.mood) + '</span>';
      }
    }

    var avatarInner = avatarUrl
      ? '<img src="' + avatarUrl + '" alt="' + esc(item.name) + '"/>'
      : firstChar;

    // 气泡底色/描边：
    // 对白沿用原算法（底色 = 浓度，描边 = 浓度 × 2.4，实线 1px）；
    // 内心话采用 方案一（独立徽章底托款）+ 虚线边框（粗细 1.3px 虚线边框，透明度 = 浓度×2.4，无任何保底 ——
    // 滑条为 0 时边框与云朵徽章一起消失；浓度滑条由此一条公式贯穿对白/内心话，勿再给任何一处单独设保底）
    var opacity = parseFloat((cfg && cfg.style_bubbleOpacity) || 0.05);
    if (isNaN(opacity)) opacity = 0.05;
    var borderOpacity = Math.min(1, opacity * 2.4);
    var bubbleBorder = item.isThought
      ? 'border:1.3px dashed ' + hex2rgba(color, borderOpacity) + ' !important;'
      : 'border:1.3px solid ' + hex2rgba(color, borderOpacity) + ' !important;';
    var bubbleStyle = 'background:' + hex2rgba(color, opacity) + ' !important;' + bubbleBorder;

    return '<div class="cb-msg ' + alignCls + '" data-name="' + esc(key) + '">' +
      '<div class="cb-avatar-wrap"><div class="cb-avatar" style="background:' + color + ';">' + avatarInner + '</div></div>' +
      '<div class="cb-body">' +
        '<div class="cb-head">' +
          '<span class="cb-name">' + renderName(item.name, color) + '</span>' +
          moodHtml +
        '</div>' +
        '<div class="cb-bubble ' + (item.isThought ? 'cb-thought' : 'cb-say') + '" style="' + bubbleStyle + '">' +
          renderContentText(item.text, item.isThought) +
          (item.isThought ? buildThoughtBadge(color, opacity) : '') +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function buildDivider(cfg) {
    return '<hr class="cb-divider"/>';
  }

  function renderNode(item, cfg, avatarDataMap) {
    if (item.isDivider) return buildDivider(cfg);
    if (item.isInfo) return buildInfo(item, cfg);
    if (item.isFx) return buildFx(item, cfg);
    if (!item.isBubble) return buildNarration(item, cfg);
    return buildMessage(item, cfg, avatarDataMap, null);
  }


  function processText(root, sourceEl, cfg, avatarDataMap, isForceFull) {
    if (!root) return;
    applyGlobalStyles(cfg, root);
    var sourceRaw = sourceEl ? (sourceEl.value || sourceEl.textContent || sourceEl.innerText || '') : '';

    // 如果未要求强制全量重绘且源码未发生改变，只温和增量更新头像，绝不摧毁重建 DOM（杜绝闪烁）
    if (!isForceFull && root.dataset.dcRendered === '1' && root.dataset.dcLastSource === sourceRaw) {
      loadAvatarsFromMap(root, avatarDataMap);
      snapFxMarks(root);
      return;
    }

    var cleanText = extractSourceText(sourceRaw);
    var lines = cleanText.split('\n');
    var html = '';

    for (var i = 0; i < lines.length; i++) {
      var parsed = parseLine(lines[i]);
      if (parsed) {
        html += renderNode(parsed, cfg, avatarDataMap);
      }
    }


    if (!html.trim()) {
      html = '<div class="cb-narration">' + esc(sourceRaw) + '</div>';
    }

    root.innerHTML = html;
    root.dataset.dcRendered = '1';
    root.dataset.dcLastSource = sourceRaw;
    loadAvatarsFromMap(root, avatarDataMap);
    snapFxMarks(root);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function() {
        snapFxMarks(root);
      });
    }
  }

  var globalAvatarBlobUrls = (typeof window !== 'undefined' && window._dc_blob_urls) ? window._dc_blob_urls : {};
  if (typeof window !== 'undefined') window._dc_blob_urls = globalAvatarBlobUrls;

  // 记录每个头像 URL 对应的 updatedAt：用户在面板换图/重传后，这里能察觉并换成新图
  var globalAvatarUrlKeys = {};

  // 取头像链接；只有当头像记录的 updatedAt 变了才会重建链接（换图即时生效，且旧链接会被释放）
  function getAvatarUrl(name, charData) {
    var key = String((charData && charData.updatedAt) || 0);
    var oldUrl = globalAvatarBlobUrls[name];
    if (oldUrl && globalAvatarUrlKeys[name] === key) return oldUrl;
    var url = null;
    try {
      url = URL.createObjectURL(charData.imageBlob);
    } catch (e) {
      return oldUrl || null;
    }
    globalAvatarBlobUrls[name] = url;
    globalAvatarUrlKeys[name] = key;
    if (oldUrl) {
      // 等本轮消息都换上新链接后再释放旧链接，避免正在显示的图片被提前失效
      setTimeout(function () {
        try { URL.revokeObjectURL(oldUrl); } catch (e) {}
      }, 0);
    }
    return url;
  }

  // 角色被删除或头像被清空时，回收对应的旧链接，避免内存只增不减
  function pruneAvatarUrlCache(fullStoreMap) {
    if (!fullStoreMap) return;
    Object.keys(globalAvatarBlobUrls).forEach(function (name) {
      var rec = fullStoreMap[name];
      if (rec && rec.imageBlob) return;
      var url = globalAvatarBlobUrls[name];
      delete globalAvatarBlobUrls[name];
      delete globalAvatarUrlKeys[name];
      if (url) {
        try { URL.revokeObjectURL(url); } catch (e) {}
      }
    });
  }

  function getSyncMeta() {
    var meta = { avatars: {}, config: {} };
    try {
      var avStr = '';
      if (typeof localStorage !== 'undefined') avStr = localStorage.getItem('dc_avatars_meta') || '';
      if (!avStr && typeof window !== 'undefined' && window.parent && window.parent !== window) {
        try { avStr = window.parent.localStorage.getItem('dc_avatars_meta') || ''; } catch (e) {}
      }
      if (avStr) meta.avatars = JSON.parse(avStr) || {};
    } catch (e) {}

    try {
      var cfStr = '';
      if (typeof localStorage !== 'undefined') cfStr = localStorage.getItem('dc_config_meta') || '';
      if (!cfStr && typeof window !== 'undefined' && window.parent && window.parent !== window) {
        try { cfStr = window.parent.localStorage.getItem('dc_config_meta') || ''; } catch (e) {}
      }
      if (cfStr) meta.config = JSON.parse(cfStr) || {};
    } catch (e) {}

    return meta;
  }

  function getAvatarStoreData() {
    return new Promise(function(ok) {
      var done = false;
      var timer = setTimeout(function() {
        if (!done) { done = true; ok({}); }
      }, 3000);

      function finish(val) {
        if (!done) {
          done = true;
          clearTimeout(timer);
          ok(val || {});
        }
      }

      var idb = null;
      try { idb = window.indexedDB || (window.parent && window.parent.indexedDB); } catch(e) {}
      if (!idb) { finish({}); return; }

      try {
        var r = openDbConn(idb);
        r.onsuccess = function(e) {
          try {
            var db = e.target.result;
            // 让路：面板要升级库时主动关闭本连接，否则会把它卡在 onblocked
            db.onversionchange = function() { try { db.close(); } catch (err) {} };
            if (!db.objectStoreNames.contains(ST_AV)) { finish({}); return; }
            var tx = db.transaction(ST_AV, 'readonly');
            var g = tx.objectStore(ST_AV).getAll();
            g.onsuccess = function() {
              var map = {};
              var metaMap = {};
              (g.result || []).forEach(function(item) {
                map[item.alias] = item;
                metaMap[item.alias] = {
                  alias: item.alias,
                  displayName: item.displayName || item.alias,
                  isUser: !!item.isUser,
                  color: item.color || '#60a5fa'
                };
              });
              try {
                localStorage.setItem('dc_avatars_meta', JSON.stringify(metaMap));
                if (window.parent && window.parent !== window) {
                  window.parent.localStorage.setItem('dc_avatars_meta', JSON.stringify(metaMap));
                }
              } catch(e) {}
              finish(map);
            };
            g.onerror = function() { finish({}); };
          } catch(err) { finish({}); }
        };
        r.onerror = function() { finish({}); };
        r.onblocked = function() { finish({}); };
      } catch (e) { finish({}); }
    });
  }

  function getAllConfigs() {
    return new Promise(function(ok) {
      var done = false;
      var timer = setTimeout(function() {
        if (!done) { done = true; ok({}); }
      }, 3000);

      function finish(val) {
        if (!done) {
          done = true;
          clearTimeout(timer);
          ok(val || {});
        }
      }

      var idb = null;
      try { idb = window.indexedDB || (window.parent && window.parent.indexedDB); } catch(e) {}
      if (!idb) { finish({}); return; }

      try {
        var r = openDbConn(idb);
        r.onsuccess = function(e) {
          try {
            var db = e.target.result;
            // 同上：让路给需要升级的连接
            db.onversionchange = function() { try { db.close(); } catch (err) {} };
            if (!db.objectStoreNames.contains(ST_CF)) { finish({}); return; }
            var tx = db.transaction(ST_CF, 'readonly');
            var g = tx.objectStore(ST_CF).getAll();
            g.onsuccess = function() {
              var map = {};
              (g.result || []).forEach(function(item) { map[item.key] = item.value; });
              try {
                localStorage.setItem('dc_config_meta', JSON.stringify(map));
                if (window.parent && window.parent !== window) {
                  window.parent.localStorage.setItem('dc_config_meta', JSON.stringify(map));
                }
              } catch(e) {}
              finish(map);
            };
            g.onerror = function() { finish({}); };
          } catch(err) { finish({}); }
        };
        r.onerror = function() { finish({}); };
        r.onblocked = function() { finish({}); };
      } catch(e) { finish({}); }
    });
  }

  /** 圆角：面板存的是 px（旧版本存过 "50%" 这类百分号值，超出 0~24px 时回落默认 10px） */
  function normalizeRadius(v) {
    var n = parseFloat(v);
    if (isNaN(n) || String(v).indexOf('%') !== -1) return '10px';
    if (n < 0) n = 0;
    if (n > 24) n = 24;
    return n + 'px';
  }

  function applyGlobalStyles(cfg, targetRoot) {
    if (!cfg && typeof getSyncMeta === 'function') {
      try { cfg = getSyncMeta().config; } catch (e) {}
    }
    // 主题模式：由管理面板右上角按钮手动切换（style_themeMode: 'light' | 'dark'），默认为深色
    var isDark = !(cfg && (cfg.style_themeMode === 'light' || cfg.style_theme === 'light'));
    var roots = [];
    if (targetRoot) {
      if (targetRoot.classList && targetRoot.classList.contains('cb-root')) {
        roots.push(targetRoot);
      }
      var subRoots = targetRoot.querySelectorAll ? targetRoot.querySelectorAll('.cb-root') : [];
      for (var sIdx = 0; sIdx < subRoots.length; sIdx++) roots.push(subRoots[sIdx]);
    } else if (typeof document !== 'undefined') {
      var allRoots = document.querySelectorAll('.cb-root');
      for (var aIdx = 0; aIdx < allRoots.length; aIdx++) roots.push(allRoots[aIdx]);
    }
    roots.forEach(function(el) {
      if (isDark) {
        el.classList.remove('cb-theme-light');
      } else {
        el.classList.add('cb-theme-light');
      }

      if (!cfg) return;
      // 圆角总控：气泡 / 头像 / 便签共用（style_avatarRadius 键名保留，兼容旧配置）
      el.style.setProperty('--n-r', normalizeRadius(cfg.style_avatarRadius));

      // 字号
      if (cfg.style_dialogueFontSize) el.style.setProperty('--cb-font-dialogue', cfg.style_dialogueFontSize + 'px');
      if (cfg.style_narrationFontSize) el.style.setProperty('--cb-font-narration', cfg.style_narrationFontSize + 'px');
      var fxSize = cfg.style_fxFontSize || cfg.style_infoFontSize;
      if (fxSize) {
        el.style.setProperty('--cb-font-fx', fxSize + 'px');
        el.style.setProperty('--cb-font-info', fxSize + 'px');
      }

      // 加粗
      if (cfg.style_dialogueBold !== undefined) {
        var isDBold = cfg.style_dialogueBold === 'true' || cfg.style_dialogueBold === true;
        el.style.setProperty('--cb-weight-dialogue', isDBold ? '700' : 'normal');
      }
      if (cfg.style_narrationBold !== undefined) {
        var isNBold = cfg.style_narrationBold === 'true' || cfg.style_narrationBold === true;
        el.style.setProperty('--cb-weight-narration', isNBold ? '700' : 'normal');
      }
      var fxBold = cfg.style_fxBold !== undefined ? cfg.style_fxBold : cfg.style_infoBold;
      if (fxBold !== undefined) {
        var isFBold = fxBold === 'true' || fxBold === true;
        el.style.setProperty('--cb-weight-fx', isFBold ? '700' : 'normal');
        el.style.setProperty('--cb-weight-info', isFBold ? '700' : 'normal');
      }

      // 明度（深色主题默认：旁白 68%、气泡 93%、音效信息 68%；浅色主题默认：旁白 39%、气泡 12%、音效信息 39%）
      // 这四组默认值对应新的 token（--n-ink / --n-ink-2），改token时这里要一起改
      if (isDark) {
        var dl = cfg.style_dialogueLightness !== undefined ? parseInt(cfg.style_dialogueLightness, 10) : 93;
        var nl = cfg.style_narrationLightness !== undefined ? parseInt(cfg.style_narrationLightness, 10) : 68;
        var fl = cfg.style_fxLightness !== undefined ? parseInt(cfg.style_fxLightness, 10) : (cfg.style_infoLightness !== undefined ? parseInt(cfg.style_infoLightness, 10) : 68);
        if (!isNaN(dl)) {
          // 气泡字体：同时控制普通对白与内心话台词
          // 方案 A 等比变灰：内心话随气泡明度变化，按 68/93 (~0.73) 比例变灰
          var tl = Math.round(dl * (68 / 93));
          el.style.setProperty('--cb-color-dialogue', 'hsl(0, 0%, ' + dl + '%)');
          el.style.setProperty('--n-ink', 'hsl(0, 0%, ' + dl + '%)');
          el.style.setProperty('--cb-color-thought', 'hsl(0, 0%, ' + tl + '%)');
          el.style.setProperty('--n-ink-2', 'hsl(0, 0%, ' + tl + '%)');
          el.style.setProperty('--n-ink-3', 'hsl(0, 0%, ' + tl + '%)');
          el.style.setProperty('--n-sys', 'hsl(0, 0%, ' + tl + '%)');
        }
        if (!isNaN(nl)) {
          // 旁白字体：严格只作用于旁白段落，绝不影响内心话
          el.style.setProperty('--cb-color-narration', 'hsl(0, 0%, ' + nl + '%)');
        }
        if (!isNaN(fl)) {
          el.style.setProperty('--cb-color-fx', 'hsl(0, 0%, ' + fl + '%)');
          el.style.setProperty('--cb-color-info', 'hsl(0, 0%, ' + fl + '%)');
        }
      } else {
        var dl = cfg.style_dialogueLightness_light !== undefined ? parseInt(cfg.style_dialogueLightness_light, 10) : 12;
        var nl = cfg.style_narrationLightness_light !== undefined ? parseInt(cfg.style_narrationLightness_light, 10) : 39;
        var fl = cfg.style_fxLightness_light !== undefined ? parseInt(cfg.style_fxLightness_light, 10) : (cfg.style_infoLightness_light !== undefined ? parseInt(cfg.style_infoLightness_light, 10) : 39);
        if (!isNaN(dl)) {
          // 浅色主题下的方案 A 等比变灰（浅底对比度按 61/88 比例换算）
          var tl = Math.round(100 - (100 - dl) * (61 / 88));
          el.style.setProperty('--cb-color-dialogue', 'hsl(0, 0%, ' + dl + '%)');
          el.style.setProperty('--n-ink', 'hsl(0, 0%, ' + dl + '%)');
          el.style.setProperty('--cb-color-thought', 'hsl(0, 0%, ' + tl + '%)');
          el.style.setProperty('--n-ink-2', 'hsl(0, 0%, ' + tl + '%)');
          el.style.setProperty('--n-ink-3', 'hsl(0, 0%, ' + tl + '%)');
          el.style.setProperty('--n-sys', 'hsl(0, 0%, ' + tl + '%)');
        }
        if (!isNaN(nl)) {
          // 旁白字体：严格只作用于旁白段落，绝不影响内心话
          el.style.setProperty('--cb-color-narration', 'hsl(0, 0%, ' + nl + '%)');
        }
        if (!isNaN(fl)) {
          el.style.setProperty('--cb-color-fx', 'hsl(0, 0%, ' + fl + '%)');
          el.style.setProperty('--cb-color-info', 'hsl(0, 0%, ' + fl + '%)');
        }
      }

      // 对齐方式：旁白是"盒内文本对齐"（这个设置项本来就是这个语义）；
      // 音效与便签的文本**固定居中**，面板里的那项只改外框位置（由渲染时的 al-* 类决定），
      // 所以这里不再设 --cb-fx-align / --cb-info-align。
      if (cfg.style_narrationAlign) {
        var align = cfg.style_narrationAlign;
        el.style.setProperty('--cb-narration-align', align === 'indent' ? 'left' : align);
      }
    });
  }

  function loadAvatarsFromMap(root, avatarDataMap) {
    if (!avatarDataMap || !root) return;
    var msgs = root.querySelectorAll('.cb-msg');
    for (var i = 0; i < msgs.length; i++) {
      var msg = msgs[i];
      var name = msg.getAttribute('data-name');
      if (!name) continue;
      var charData = avatarDataMap[name];
      if (charData && charData.imageBlob) {
        var url = getAvatarUrl(name, charData);
        if (url) {
          var box = msg.querySelector('.cb-avatar');
          if (box) {
            var existingImg = box.querySelector('img');
            if (!existingImg || existingImg.src !== url) {
              box.innerHTML = '<img src="' + url + '" alt="' + esc(name) + '"/>';
            }
          }
        }
      }
    }
  }

  function scheduleAvatarEnhancement(root, avatarDataMap) {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function() {
        setTimeout(function() { loadAvatarsFromMap(root, avatarDataMap); }, 30);
      });
      return;
    }
    setTimeout(function() { loadAvatarsFromMap(root, avatarDataMap); }, 30);
  }

  function findSourceEl(root) {
    var parent = root.parentElement;
    if (parent) {
      var s = parent.querySelector('textarea.dc-source');
      if (s) return s;
    }
    var prev = root.previousElementSibling;
    if (prev && (prev.classList.contains('dc-source') || prev.id === 'dcSource')) return prev;
    return document.querySelector('textarea.dc-source');
  }

  function renderImmediateSync() {
    if (typeof document === 'undefined') return;
    var meta = getSyncMeta();
    applyGlobalStyles(meta.config);
    var roots = document.querySelectorAll('.cb-root');
    for (var i = 0; i < roots.length; i++) {
      var root = roots[i];
      var src = findSourceEl(root);
      if (src && !root.dataset.dcRendered) {
        processText(root, src, meta.config, meta.avatars);
      }
    }
  }

  function doFullRestyle(isForceFull) {
    var meta = getSyncMeta();
    applyGlobalStyles(meta.config);

    Promise.all([getAllConfigs(), getAvatarStoreData()]).then(function(res) {
      var cfg = Object.assign({}, meta.config, res[0] || {});
      var avatarMap = Object.assign({}, meta.avatars, res[1] || {});
      applyGlobalStyles(cfg);
      var roots = document.querySelectorAll('.cb-root');
      for (var i = 0; i < roots.length; i++) {
        var root = roots[i];
        var src = findSourceEl(root);
        if (src) {
          processText(root, src, cfg, avatarMap, !!isForceFull);
        }
      }
      // 仅在强制全量重绘（点 🔄）后回收：此时所有消息的 DOM 都已按最新头像重建
      if (isForceFull) pruneAvatarUrlCache(res[1] || {});
    }).catch(function() {
      renderImmediateSync();
    });
  }

  function renderAllRoots() {
    if (typeof document === 'undefined') return;
    renderImmediateSync();
  }

  if (typeof window !== 'undefined') {
    // 立即执行一次同步渲染（利用本地同步元数据，0ms 呈现对齐与配色，绝不闪烁）
    renderImmediateSync();

    var handleRestyleEvent = function () { doFullRestyle(true); };
    window.addEventListener('dc:restyle', handleRestyleEvent);

    try {
      if (window.parent && window.parent !== window) {
        window.parent.addEventListener('dc:restyle', handleRestyleEvent);
      }
    } catch(e) {}

    // 仅响应显式点击 🔄 刷新按钮触发的事件，绝不响应滑条或打开面板事件
    window.addEventListener('storage', function(e) {
      if (e.key === 'dc_restyle_trigger') {
        doFullRestyle(true);
      }
    });

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        var bc = new BroadcastChannel('dc_bubble_channel');
        bc.onmessage = function(ev) {
          if (ev && ev.data === 'restyle') doFullRestyle(true);
        };
      }
    } catch(e) {}

    window.addEventListener('resize', function() {
      snapFxMarks(document);
    });

    // 监听气泡沙箱内的三击事件，穿透触发宿主楼层编辑
    document.addEventListener('click', function(e) {
      if (e.detail !== 3) return;
      var parentWin = null;
      try {
        if (window.parent && window.parent !== window) {
          parentWin = window.parent;
        }
      } catch (err) {}
      if (!parentWin) return;

      var cfg = {};
      try {
        cfg = JSON.parse(parentWin.localStorage.getItem('dc_config_meta') || '{}');
      } catch (err) {}
      // 默认开启，仅显式为 false / 'false' 时关闭
      if (cfg.setting_tripleClickEdit === false || cfg.setting_tripleClickEdit === 'false') {
        return;
      }

      try {
        var frame = null;
        try { frame = window.frameElement; } catch (err) {}
        if (!frame && parentWin.document) {
          var iframes = parentWin.document.querySelectorAll('iframe');
          for (var i = 0; i < iframes.length; i++) {
            if (iframes[i].contentWindow === window) {
              frame = iframes[i];
              break;
            }
          }
        }
        if (frame) {
          var hostMes = frame.closest('.mes');
          if (hostMes) {
            var targetText = '';
            try {
              var sel = window.getSelection ? window.getSelection().toString() : '';
              if (sel && sel.trim()) {
                targetText = sel.trim();
              }
            } catch (selErr) {}
            if (!targetText && e.target) {
              var contentEl = e.target.closest('.info-card, .info-body, .cb-bubble, .cb-narration, .cb-body');
              if (contentEl) {
                targetText = (contentEl.innerText || contentEl.textContent || '').trim();
              }
            }

            if (typeof parentWin.__dc_triggerMessageEdit === 'function') {
              parentWin.__dc_triggerMessageEdit(hostMes, targetText);
            } else {
              var editSelectors = ['.mes_edit', '.fa-pencil', '.fa-edit', '[title*="编辑"]', '[title*="Edit"]'];
              for (var j = 0; j < editSelectors.length; j++) {
                var btn = hostMes.querySelector(editSelectors[j]);
                if (btn) {
                  var clickTarget = btn.closest('button, .mes_button, a') || btn;
                  clickTarget.click();
                  break;
                }
              }
            }
            try {
              var selRange = window.getSelection ? window.getSelection() : null;
              if (selRange) selRange.removeAllRanges();
            } catch (err) {}
          }
        }
      } catch (err) {
        console.warn('Bubble triple click error:', err);
      }
    }, true);

    var hasBooted = false;
    function boot() {
      if (hasBooted) return;
      hasBooted = true;
      renderImmediateSync();
      // 平滑缓冲 1.8 秒，统一进行一次静默补全（温和挂载 IndexedDB 头像，无任何视觉闪烁）
      setTimeout(function() {
        doFullRestyle(false);
      }, 1800);
    }

    if (document.readyState === 'complete' || document.readyState === 'interactive') {
      boot();
    } else {
      document.addEventListener('DOMContentLoaded', boot, { once: true });
      window.addEventListener('load', boot, { once: true });
    }
  }

  if (typeof window !== 'undefined') {
    window.BubbleParser = {
      parseLine: parseLine,
      getMoodRenderState: getMoodRenderState,
      getAutoCharColor: getAutoCharColor,
      renderName: renderName,
      getAlignClass: getAlignClass,
      renderContentText: renderContentText,
      extractSourceText: extractSourceText,
      processText: processText,
      renderNode: renderNode,
      applyGlobalStyles: applyGlobalStyles,
      loadAvatarsFromMap: loadAvatarsFromMap,
      getSyncMeta: getSyncMeta,
      getAvatarStoreData: getAvatarStoreData,
      getAllConfigs: getAllConfigs,
      globalAvatarBlobUrls: globalAvatarBlobUrls,
      snapFxMarks: snapFxMarks,
      getMoodVars: getMoodVars,
      buildNarration: buildNarration,
      buildMessage: buildMessage,
      buildFx: buildFx,
      buildInfo: buildInfo,
      buildDivider: buildDivider
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      parseLine: parseLine,
      getMoodRenderState: getMoodRenderState,
      getAutoCharColor: getAutoCharColor,
      renderName: renderName,
      getAlignClass: getAlignClass,
      renderContentText: renderContentText,
      extractSourceText: extractSourceText,
      processText: processText,
      renderNode: renderNode,
      snapFxMarks: snapFxMarks,
      safeColor: safeColor,
      stripMdEmphasis: stripMdEmphasis,
      esc: esc,
      applyGlobalStyles: applyGlobalStyles,
      buildDivider: buildDivider,
      buildNarration: buildNarration,
      buildMessage: buildMessage,
      buildFx: buildFx,
      buildInfo: buildInfo,
      // 仅测试用：词表本身（不在 window.BubbleParser 上暴露，避免扩大运行时接口）
      moodColorGroups: MOOD_COLOR_GROUPS
    };
  }
})();
