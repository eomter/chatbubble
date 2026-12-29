// ==SillyTavern ChatBubble Extension (Auto-generated)==

// 0. 内置默认世界书格式规则与九宫格差分提示词（单一权威来源：src/world_info/）
if (typeof window !== 'undefined') {
  window.__CB_DEFAULT_WORLDINFO_PROMPT__ = "【正文格式规范】\n1. 对白：角色名(表情):台词（含语气词）\n2. 内心：角色名(表情)::心里话\n3. 音效：[#拟声词]（# 1~3，表响度/冲击）\n4. 通讯：[发送者(类型):内容]（短信/便签/通话/系统通知）\n5. 旁白：环境与动作正常分段，无前缀\n\n【限制】\n\n· 全员适用，含路人；无名者用“路人”或物种名，名字≤5字。\n· 尖叫、叹息等纯语气词按对白格式输出。\n· 台词内禁用引号与加粗。\n· 全部正文置于 <content> 与 </content> 之间。\n\n【表情】\n\n· 括号内仅可选一字：喜、怒、羞、忧、思、悲、恐、惊、静（无法判断选 静）。\n· 依据当前外在神态判断，非内心情绪或台词语义；允许外在表情与真实心理不一致，可伪装、掩饰、控制表情。\n· 无明显特征选 静。严禁填动作或其它词语。\n  错：角色名(打断):… / 角色名(忐忑不安):…\n  对：角色名(怒):… / 角色名(思):…\n\n【示例】\n<content>\n[#叮咚——]\n门铃声突兀地回荡在昏暗的走廊里。\n雪糕(思):这么晚了，会是谁？\n雪糕(恐)::这脚步声听起来不太对劲……\n[林警官(短信):目标已转移，切勿开门。]\n雪糕(惊):啊啊啊！！\n</content>\n";
  window.__CB_DEFAULT_EXPR_PROMPT__ = "请严格以参考图中的角色为准，生成一张 1:1 正方形的 3×3 等分九宫格表情差分头像表，共 9 个完全等大的方格，紧贴排列、无多余留白或粗边框。\n\n保持所有 9 格中的角色身份、画风、线稿、上色、发色、发型、瞳色、服装、配饰、光影和镜头景别（胸像/肩部以上正面或微侧头像）完全一致，仅改变面部表情与细微头部角度；背景统一为简洁纯净的纯色（与参考图一致或柔和浅灰白）。\n\n9 格从左到右、从上到下的表情必须严格按以下顺序排列：\n- 第 1 行：静（平静自然、表情克制放松）、喜（开心微笑、眉眼舒展）、怒（生气皱眉、眼神锐利）\n- 第 2 行：羞（害羞脸红、眼神微闪）、忧（担忧蹙眉、神情低落）、思（眉头微皱，双眼紧闭）\n- 第 3 行：悲（悲伤难过、眼眶微湿或嘴角下垂）、恐（恐惧惊惧、瞳孔收缩、神色紧张）、惊（惊讶错愕、睁大双眼、微微张口）\n\n禁止出现：任何文字、数字、表情标签、水印、气泡对话框、多余肢体或道具、粗黑分割线、人物切边/出框。";
}

// 1. 核心解析与渲染引擎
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

  // 9 类固定表情池（取代原情绪词表与兜底染色）
  // LLM 只需在括号内选择以下 9 个单字之一；乱输出或未收录内容统一兜底为默认表情「静」(calm)。
  var EXPRESSION_GROUPS = [
    { id: 'joy', name: '喜' },
    { id: 'anger', name: '怒' },
    { id: 'shy', name: '羞' },
    { id: 'worry', name: '忧' },
    { id: 'thought', name: '思' },
    { id: 'sadness', name: '悲' },
    { id: 'fear', name: '恐' },
    { id: 'surprise', name: '惊' },
    { id: 'calm', name: '静' }
  ];

  var DEFAULT_EXPRESSION = { id: 'calm', name: '静' };

  var EXPRESSION_MAP = (function() {
    var map = {};
    for (var i = 0; i < EXPRESSION_GROUPS.length; i++) {
      var group = EXPRESSION_GROUPS[i];
      map[group.name] = { id: group.id, name: group.name };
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

    // 2. 角色内心 OS 独白：角色(表情)::独白 或 角色（表情）：：独白
    var thoughtMatch = cleanTrimmed.match(/^([^:：()（）]+)[(（]([^)）]+)[)）]\s*(?:::|：：)\s*([\s\S]+)$/);
    if (thoughtMatch) {
      var thoughtExpr = getExpressionState(thoughtMatch[2]);
      return {
        isBubble: true,
        isThought: true,
        name: thoughtMatch[1].trim(),
        expression: thoughtExpr.name,
        expressionId: thoughtExpr.id,
        text: thoughtMatch[3].trim()
      };
    }

    // 3. 角色对白：角色(表情):对白 或 角色（表情）：对白
    var dialogueMatch = cleanTrimmed.match(/^([^:：()（）]+)[(（]([^)）]+)[)）]\s*(?::|：)\s*([\s\S]+)$/);
    if (dialogueMatch) {
      var dialogueExpr = getExpressionState(dialogueMatch[2]);
      return {
        isBubble: true,
        isThought: false,
        name: dialogueMatch[1].trim(),
        expression: dialogueExpr.name,
        expressionId: dialogueExpr.id,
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

  /**
   * 精确匹配 9 类单字表情（喜/怒/羞/忧/思/悲/恐/惊/静）；
   * 若 LLM 乱输出或未命中，自动兜底为默认表情「静」(calm)。
   */
  function getExpressionState(expr) {
    var clean = (expr || '').trim();
    if (!clean) return DEFAULT_EXPRESSION;
    return EXPRESSION_MAP[clean] || DEFAULT_EXPRESSION;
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

    var exprState = item.expressionId
      ? { id: item.expressionId, name: item.expression || '' }
      : getExpressionState(item.expression);
    var exprAttr = ' data-expression="' + esc(exprState.id) + '"';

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

    return '<div class="cb-msg ' + alignCls + '" data-name="' + esc(key) + '"' + exprAttr + '>' +
      '<div class="cb-avatar-wrap"><div class="cb-avatar" style="background:' + color + ';">' + avatarInner + '</div></div>' +
      '<div class="cb-body">' +
        '<div class="cb-head">' +
          '<span class="cb-name">' + renderName(item.name, color) + '</span>' +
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

  // 取头像链接（支持 9 类表情差分）：
  // · 默认头像（静/calm）缓存键为 name，保持与旧逻辑兼容
  // · 差分头像缓存键为 name + '#' + exprId；未上传对应差分图时自动回退到默认头像（静）
  function resolveAvatarBlob(charData, exprId) {
    if (!charData) return { blob: null, slot: 'calm' };
    var slot = (exprId && exprId !== 'calm') ? exprId : 'calm';
    if (slot !== 'calm' && charData.expressions && charData.expressions[slot]) {
      return { blob: charData.expressions[slot], slot: slot };
    }
    return { blob: charData.imageBlob || null, slot: 'calm' };
  }

  function getAvatarUrl(name, charData, exprId) {
    var resolved = resolveAvatarBlob(charData, exprId);
    if (!resolved.blob) return null;
    var cacheKey = resolved.slot === 'calm' ? name : (name + '#' + resolved.slot);
    var verKey = String((charData && charData.updatedAt) || 0);
    var oldUrl = globalAvatarBlobUrls[cacheKey];
    if (oldUrl && globalAvatarUrlKeys[cacheKey] === verKey) return oldUrl;
    var url = null;
    try {
      url = URL.createObjectURL(resolved.blob);
    } catch (e) {
      return oldUrl || null;
    }
    globalAvatarBlobUrls[cacheKey] = url;
    globalAvatarUrlKeys[cacheKey] = verKey;
    if (oldUrl) {
      // 等本轮消息都换上新链接后再释放旧链接，避免正在显示的图片被提前失效
      setTimeout(function () {
        try { URL.revokeObjectURL(oldUrl); } catch (e) {}
      }, 0);
    }
    return url;
  }

  // 角色被删除或头像/差分被清空时，回收对应的旧链接，避免内存只增不减
  function pruneAvatarUrlCache(fullStoreMap) {
    if (!fullStoreMap) return;
    Object.keys(globalAvatarBlobUrls).forEach(function (cacheKey) {
      var sepIdx = cacheKey.indexOf('#');
      var name = sepIdx === -1 ? cacheKey : cacheKey.slice(0, sepIdx);
      var slot = sepIdx === -1 ? 'calm' : cacheKey.slice(sepIdx + 1);
      var rec = fullStoreMap[name];
      if (rec) {
        if (slot === 'calm' && rec.imageBlob) return;
        if (slot !== 'calm' && rec.expressions && rec.expressions[slot]) return;
      }
      var url = globalAvatarBlobUrls[cacheKey];
      delete globalAvatarBlobUrls[cacheKey];
      delete globalAvatarUrlKeys[cacheKey];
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

  /** 头像缩放：面板存百分比（100~150，默认 100），基准 44px → 44px~66px */
  function normalizeAvatarSize(v) {
    var scale = parseFloat(v);
    if (isNaN(scale)) scale = 100;
    if (scale < 100) scale = 100;
    if (scale > 150) scale = 150;
    return Math.round(44 * scale / 100) + 'px';
  }

  /** 头像圆角：面板存百分比（0% ~ 50%，默认 25%）；兼容旧版 px 值（如 "10px"）按 44px 基准换算 */
  function normalizeAvatarRadius(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '25%';
    var n = parseFloat(s);
    if (isNaN(n)) return '25%';
    if (s.indexOf('px') !== -1) {
      n = Math.round((n / 44) * 100);
    }
    if (n < 0) n = 0;
    if (n > 50) n = 50;
    return n + '%';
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
      // 头像缩放：100% = 44px，150% = 66px
      el.style.setProperty('--cb-avatar-size', normalizeAvatarSize(cfg.style_avatarScale));
      // 头像圆角：0% ~ 50% 独立控制头像（气泡与信息便签保持 --n-r: 10px 不变）
      el.style.setProperty('--cb-avatar-radius', normalizeAvatarRadius(cfg.style_avatarRadius));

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
      if (!charData) continue;
      var exprId = msg.getAttribute('data-expression') || 'calm';
      var url = getAvatarUrl(name, charData, exprId);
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
      getExpressionState: getExpressionState,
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
      getAvatarUrl: getAvatarUrl,
      getAllConfigs: getAllConfigs,
      globalAvatarBlobUrls: globalAvatarBlobUrls,
      snapFxMarks: snapFxMarks,
      buildNarration: buildNarration,
      buildMessage: buildMessage,
      buildFx: buildFx,
      buildInfo: buildInfo,
      buildDivider: buildDivider,
      defaultExpression: DEFAULT_EXPRESSION
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      parseLine: parseLine,
      getExpressionState: getExpressionState,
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
      loadAvatarsFromMap: loadAvatarsFromMap,
      getAvatarUrl: getAvatarUrl,
      buildDivider: buildDivider,
      buildNarration: buildNarration,
      buildMessage: buildMessage,
      buildFx: buildFx,
      buildInfo: buildInfo,
      // 仅测试用：表情表与默认表情
      expressionGroups: EXPRESSION_GROUPS,
      defaultExpression: DEFAULT_EXPRESSION
    };
  }
})();


// 2. 气泡管理面板与头像库系统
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


// 3. 插件生命周期、事件钩子与 UI 挂载
/**
 * SillyTavern 自研极简气泡渲染插件 (ChatBubble Extension)
 * 原生插件入口：挂载酒馆消息生命周期事件，实现非破坏式正文气泡渲染与原生头像联动，
 * 并提供酒馆扩展设置面板与顶栏「气泡管理」快捷入口
 */

import { eventSource, event_types, saveSettingsDebounced } from '../../../../script.js';
import { getContext } from '../../../extensions.js';

// 插件命名空间与配置存储 Key
const EXTENSION_NAME = 'chatbubble';
const STORAGE_KEY = 'dc_bubble_extension_settings';

// 默认配置项
const defaultSettings = {
  enabled: true,
  avatarScale: 100,
  avatarRadius: '25%',
  bubbleOpacity: 0.11,
  dialogueFontSize: 16,
  narrationFontSize: 14,
  narrationAlign: 'left',
  tripleClickEdit: true,
  // 1.1.4：面板里的「启用渲染」总开关。**默认必须为 true** ——
  // 万一 localStorage 里的配置损坏（JSON 解析失败走 catch 兜底），也不能让插件静默停渲染。
  renderEnabled: true
};

let settings = Object.assign({}, defaultSettings);

function loadSettings() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      settings = Object.assign({}, defaultSettings, JSON.parse(saved));
    }
  } catch (e) {
    settings = Object.assign({}, defaultSettings);
  }

  // 与管理面板配置同步
  try {
    const panelCfg = JSON.parse(localStorage.getItem('dc_config_meta') || '{}');
    if (panelCfg.style_avatarScale !== undefined) {
      const s = parseInt(panelCfg.style_avatarScale, 10);
      settings.avatarScale = isNaN(s) ? 100 : Math.min(150, Math.max(100, s));
    }
    if (panelCfg.style_avatarRadius) settings.avatarRadius = panelCfg.style_avatarRadius;
    if (panelCfg.style_bubbleOpacity) settings.bubbleOpacity = panelCfg.style_bubbleOpacity;
    if (panelCfg.style_dialogueFontSize) settings.dialogueFontSize = parseFloat(panelCfg.style_dialogueFontSize);
    if (panelCfg.style_narrationFontSize) settings.narrationFontSize = parseFloat(panelCfg.style_narrationFontSize);
    if (panelCfg.style_fxFontSize) settings.fxFontSize = parseFloat(panelCfg.style_fxFontSize);
    if (panelCfg.style_infoFontSize) settings.infoFontSize = parseFloat(panelCfg.style_infoFontSize);
    if (panelCfg.style_narrationAlign) settings.narrationAlign = panelCfg.style_narrationAlign;
    if (panelCfg.style_fxAlign) settings.fxAlign = panelCfg.style_fxAlign;
    if (panelCfg.style_infoAlign) settings.infoAlign = panelCfg.style_infoAlign;
    if (panelCfg.setting_tripleClickEdit !== undefined) {
      settings.tripleClickEdit = panelCfg.setting_tripleClickEdit === true || panelCfg.setting_tripleClickEdit === 'true';
    }
    // 1.1.4：面板里的「启用渲染」总开关（默认开）。
    // 与 settings.enabled（酒馆扩展面板上的开关）是两个层级：这里关掉只是不渲染，插件本身仍在运行。
    settings.renderEnabled = !(panelCfg.setting_renderEnabled === false || panelCfg.setting_renderEnabled === 'false');
  } catch (e) {}
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (e) {}
}

/**
 * 头像与自定义配置缓存管理
 */
let cachedAvatarStoreMap = null;
let avatarStoreLoadingPromise = null;

function loadAvatarStore(force = false) {
  if (cachedAvatarStoreMap && !force) {
    return Promise.resolve(cachedAvatarStoreMap);
  }
  if (avatarStoreLoadingPromise && !force) {
    return avatarStoreLoadingPromise;
  }
  if (window.BubbleParser && typeof window.BubbleParser.getAvatarStoreData === 'function') {
    avatarStoreLoadingPromise = window.BubbleParser.getAvatarStoreData().then((map) => {
      cachedAvatarStoreMap = map || {};
      avatarStoreLoadingPromise = null;
      return cachedAvatarStoreMap;
    }).catch(() => {
      avatarStoreLoadingPromise = null;
      return {};
    });
    return avatarStoreLoadingPromise;
  }
  return Promise.resolve({});
}

/**
 * 取角色的头像地址。
 *
 * **只认管理面板里上传的头像**（`globalAvatarBlobUrls`，由 blob URL 缓存提供），
 * 没有就返回 null —— 气泡会退回"首字占位块"。
 *
 * ⚠️ 1.1.1 起**移除了与酒馆原生头像的联动**（勿加回来）：以前未配置头像时会依次回落到
 * `消息 DOM 里的 .avatar img` 与 `/characters/<avatar>`（角色卡封面），结果是"没配头像的角色
 * 全都顶着角色卡封面"，与设计稿（首字占位块）不一致、也不受面板控制。现在头像只有一个来源，行为可预期。
 */
function resolveAvatarUrl(speakerName, exprId) {
  if (!speakerName) return null;
  const cleanSpeaker = speakerName.trim().toLowerCase();
  const blobMap = (window.BubbleParser && window.BubbleParser.globalAvatarBlobUrls) || window._dc_blob_urls || {};
  if (exprId && exprId !== 'calm' && blobMap[cleanSpeaker + '#' + exprId]) {
    return blobMap[cleanSpeaker + '#' + exprId];
  }
  return blobMap[cleanSpeaker] || null;
}

/* ──────────────────────────────────────────────────────────────────────────────
 * 标签设置 —— **不写死任何预设标签**，两个值都由管理面板的「全局配置 → 📐 布局样式」提供
 *   · 渲染标签：只有这些标签之间的正文会渲染成气泡（默认 content）
 *   · 忽略标签：这些标签即使被渲染标签圈住，也整块原样保留、绝不被吞掉（默认留空）
 * 面板把它们写进 dc_config_meta 的 setting_bubbleTags / setting_ignoreTags，
 * 这里每次渲染实时读取 → 用户改完点面板右上角 🔄 即生效，不需要改代码、更不用为新预设再改一次。
 * ────────────────────────────────────────────────────────────────────────────── */
const DEFAULT_BUBBLE_TAGS = 'content';
const DEFAULT_IGNORE_TAGS = '';

function splitTagList(str) {
  return String(str === undefined || str === null ? '' : str)
    .split(/[,，、\s]+/)
    .map(function (s) { return s.trim(); })
    .filter(Boolean);
}

/** 本次渲染生效的标签（由 refreshActiveTags() 在渲染开始时写入） */
let activeBubbleTags = splitTagList(DEFAULT_BUBBLE_TAGS);
let activeIgnoreTags = [];

/** 从管理面板的配置里读出当前生效的标签（配置缺失时回落到默认值） */
function refreshActiveTags() {
  let cfg = {};
  try {
    if (window.BubbleParser && typeof window.BubbleParser.getSyncMeta === 'function') {
      cfg = (window.BubbleParser.getSyncMeta() || {}).config || {};
    }
  } catch (e) { cfg = {}; }
  const bubble = splitTagList(cfg.setting_bubbleTags !== undefined ? cfg.setting_bubbleTags : DEFAULT_BUBBLE_TAGS);
  // 面板里清空时回落到默认，避免把渲染整个关掉
  activeBubbleTags = bubble.length ? bubble : splitTagList(DEFAULT_BUBBLE_TAGS);
  activeIgnoreTags = splitTagList(cfg.setting_ignoreTags !== undefined ? cfg.setting_ignoreTags : DEFAULT_IGNORE_TAGS);
}

/** 正则里用到的转义（标签名只会有字母数字下划线连字符，这是保险） */
function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 由「当前渲染标签」生成的正则缓存（键 = 标签组合，配置不变时复用）
const tagRegexCache = {};
function tagRegexes() {
  const key = activeBubbleTags.join('|');
  if (tagRegexCache[key]) return tagRegexCache[key];
  const alt = activeBubbleTags.map(escapeRegex).join('|');
  const r = {
    alt: alt,
    // 原始正文（markdown 之前）里切块：回溯引用保证开闭标签配对
    rawBlock: new RegExp('<' + '(' + alt + ')\\b[^>]*>([\\s\\S]*?)<\\/\\1\\s*>', 'gi'),
    rawOpen: new RegExp('<(?:' + alt + ')\\b[^>]*>([\\s\\S]+)$', 'i'),
    // 有无边界标签的判定：刻意不带 g，避免 .test() 的 lastIndex 陷阱
    hasBoundary: new RegExp('(?:<|&lt;\\/?)(?:' + alt + ')\\b', 'i'),
    // 已渲染 HTML 里切块（兼容外层 <now_plot>、Markdown 包裹的 <p> 与 HTML 转义写法）
    htmlBlock: new RegExp(
      '(?:<p\\b[^>]*>\\s*)?(?:<now_plot\\b[^>]*>|&lt;now_plot\\b[^&]*&gt;)?(?:\\s*<br\\s*\\/?>)?\\s*(?:<p\\b[^>]*>\\s*)?' +
      '(?:<(?:' + alt + ')\\b[^>]*>|&lt;(?:' + alt + ')\\b[^&]*&gt;)' +
      '([\\s\\S]*?)' +
      '(?:<\\/(?:' + alt + ')>|&lt;\\/(?:' + alt + ')&gt;)' +
      '(?:\\s*<\\/p>)?(?:\\s*<br\\s*\\/?>)?\\s*(?:<\\/now_plot>|&lt;\\/now_plot&gt;)?(?:\\s*<\\/p>)?',
      'gi'
    ),
    // 剥离包围标签用的名单（外层容器 + 当前渲染标签）
    wrapperAlt: 'now_plot|dream_plot|dream_body|dream_after_format|dream_done|' + alt
  };
  tagRegexCache[key] = r;
  return r;
}

/**
 * 读取原始正文（markdown 渲染之前的文本）
 *
 * 为什么不直接用 DOM：酒馆的 markdown 会在空行处把正文切成多个 <p>，<content> 只包住第一段，
 * 从 DOM 里只能抠到第一条，于是出现「只渲染第一条、后续全不渲染」。
 * 原始文本没经过 markdown 处理，<content> 是完整的。
 */
function getRawMessageText(mesEl) {
  const mesId = Number(mesEl.getAttribute('mesid'));
  if (!Number.isFinite(mesId)) return '';
  try {
    const context = typeof getContext === 'function' ? getContext() : null;
    const chatMessage = context && Array.isArray(context.chat) ? context.chat[mesId] : null;
    if (!chatMessage) return '';
    const raw = (chatMessage.extra && chatMessage.extra.display_text) ? chatMessage.extra.display_text : chatMessage.mes;
    return typeof raw === 'string' ? raw : '';
  } catch (e) {
    return '';
  }
}

/**
 * 从原始正文里剔除「忽略标签」——连同标签内部的文字一起丢掉。
 *
 * 为什么在**原文**层做，而不是去 DOM 里查那个标签：
 * 预设的正则往往已经把 `<dream_scene>…</dream_scene>` 渲染成了一张卡片（`<div class="…">`），
 * DOM 里**根本没有 `dream_scene` 这个元素**，按标签名/选择器去查必然是空操作（实测踩过）。
 * 在原文里按标签剥离则完全不依赖 DOM 长什么样：剥掉之后，剩下的文字自然定位不到信息栏，
 * 就地替换的区间也就不会覆盖它 —— 信息栏原封不动。
 *
 * 只处理「标签名」形式的忽略项；`.class` / `#id` 这种选择器形式在原文里无从匹配，
 * 交给下面的 shrinkRangeToAvoidProtected 在 DOM 层兜底。
 */
function stripIgnoredTags(text) {
  let out = String(text === undefined || text === null ? '' : text);
  for (let i = 0; i < activeIgnoreTags.length; i++) {
    const tag = activeIgnoreTags[i];
    if (!/^[A-Za-z][\w-]*$/.test(tag)) continue; // 不是纯标签名，跳过
    const t = escapeRegex(tag);
    out = out.replace(new RegExp('<' + t + '\\b[^>]*>[\\s\\S]*?<\\/' + t + '\\s*>', 'gi'), '\n');
    out = out.replace(new RegExp('<' + t + '\\b[^>]*\\/>', 'gi'), ''); // 自闭合写法
  }
  return out;
}

/** 从原始正文里切出所有气泡块的文本（含流式输出尚未闭合的情况） */
function extractContentBlocks(rawText) {
  const blocks = [];
  if (!rawText) return blocks;
  const re = tagRegexes();
  let m;
  re.rawBlock.lastIndex = 0;
  while ((m = re.rawBlock.exec(rawText)) !== null) {
    blocks.push(stripIgnoredTags(m[2]));
  }
  if (!blocks.length) {
    const open = rawText.match(re.rawOpen);
    if (open) blocks.push(stripIgnoredTags(open[1]));
  }
  return blocks;
}

/** 原始文本取不到时的兜底：从已渲染的 HTML 里切气泡块 */
function extractContentBlocksFromHtml(html) {
  const blocks = [];
  if (!html) return blocks;
  const re = new RegExp(tagRegexes().htmlBlock.source, 'gi');
  let m;
  while ((m = re.exec(html)) !== null) {
    // 注意顺序：必须在 extractSourceText（会把标签都剥掉）之前先按原文剥掉忽略标签
    const stripped = stripIgnoredTags(m[1]);
    const text = (window.BubbleParser && typeof window.BubbleParser.extractSourceText === 'function')
      ? window.BubbleParser.extractSourceText(stripped)
      : stripped.replace(/<[^>]+>/g, '');
    blocks.push(text);
  }
  return blocks;
}

/** 把 DOM 文本节点摊平成「去掉所有空白后的字符串 + 节点偏移表」 */
function flattenTextIndex(container) {
  const nodes = [];
  const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let flat = '';
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = (node.data || '').replace(/\s+/g, '');
    if (!text) continue;
    nodes.push({ node: node, start: flat.length, len: text.length });
    flat += text;
  }
  return { nodes: nodes, flat: flat };
}

function rangeFromOffsets(container, nodes, start, end) {
  let startEntry = null;
  let endEntry = null;
  for (let i = 0; i < nodes.length; i++) {
    const e = nodes[i];
    if (!startEntry && start >= e.start && start < e.start + e.len) startEntry = e;
    if (!endEntry && end > e.start && end <= e.start + e.len) endEntry = e;
  }
  if (!startEntry || !endEntry) return null;
  const range = container.ownerDocument.createRange();
  range.setStart(startEntry.node, start - startEntry.start);
  range.setEnd(endEntry.node, end - endEntry.start);
  return range;
}

/**
 * 在「已渲染的 HTML」里定位某个 <content> 块对应的文本区间。
 * 优先精确匹配；匹配不上（正文里的 Markdown 强调/链接被酒馆改写、或生图标签已被其它插件消费掉）时，
 * 以 DOM 里的 <content> 元素为起点、用结尾锚点确定终点。
 */
function locateContentRange(container, blockText) {
  const text = String(blockText || '');
  const candidates = [];
  const full = text.replace(/<[^>]*>/g, '').replace(/\s+/g, '');
  if (full) candidates.push(full);
  // 生图标签可能已被其它插件连同内部文字一起消费掉，去掉整段标签再试一次
  const withoutImages = text.replace(/<bbi_image\b[^>]*>[\s\S]*?<\/bbi_image\s*>/gi, '').replace(/<[^>]*>/g, '').replace(/\s+/g, '');
  if (withoutImages && withoutImages !== full) candidates.push(withoutImages);
  // Markdown 分隔线（--- / *** / ___ 等）在 DOM 中会被渲染为 <hr>，其在文本节点树中不占字符，
  // 导致包含分隔符的正文与 DOM 文本索引对不上而跳过渲染。剔除分隔符再作为候选命中整个区间。
  const withoutDividers = full.replace(/[-*_—─\u2014\u2015]{3,}/g, '');
  if (withoutDividers && withoutDividers !== full) candidates.push(withoutDividers);
  const withoutBoth = withoutImages.replace(/[-*_—─\u2014\u2015]{3,}/g, '');
  if (withoutBoth && withoutBoth !== withoutImages && withoutBoth !== withoutDividers) candidates.push(withoutBoth);
  if (!candidates.length) return null;

  const index = flattenTextIndex(container);
  for (let c = 0; c < candidates.length; c++) {
    const exact = index.flat.indexOf(candidates[c]);
    if (exact >= 0) return rangeFromOffsets(container, index.nodes, exact, exact + candidates[c].length);
  }

  // 兜底锚点：依次尝试当前配置的渲染标签（设置项来自面板，故不能写死 'content'）
  let contentEl = null;
  for (let t = 0; t < activeBubbleTags.length && !contentEl; t++) {
    contentEl = container.querySelector(activeBubbleTags[t]);
  }
  if (!contentEl) return null;

  // 起点：<content> 元素之前所有文本的累计长度
  let startOffset = null;
  let acc = 0;
  const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (contentEl.contains(node)) { startOffset = acc; break; }
    acc += (node.data || '').replace(/\s+/g, '').length;
  }
  if (startOffset === null) startOffset = acc;

  // 终点：用结尾锚点从长到短尝试，避免正文被 Markdown 改写后长度对不上
  for (let c = 0; c < candidates.length; c++) {
    const target = candidates[c];
    for (let len = Math.min(12, target.length); len >= 4; len -= 2) {
      const anchor = target.slice(-len);
      const at = index.flat.indexOf(anchor, startOffset);
      if (at >= 0) {
        const range = rangeFromOffsets(container, index.nodes, startOffset, at + anchor.length);
        if (range) return range;
      }
    }
  }
  return null;
}

// 正文文本用的内联标签：其文字并入气泡文本
const INLINE_TEXT_TAGS = new Set(['q', 'em', 'strong', 'b', 'i', 'u', 's', 'strike', 'del', 'ins', 'code', 'span', 'a', 'small', 'sub', 'sup', 'mark', 'kbd', 'var', 'samp', 'abbr', 'cite', 'time', 'label', 'font', 'big', 'tt', 'ruby', 'rt', 'bdi', 'bdo', 'data', 'dfn', 'nobr', 'wbr']);
// 块级结构标签：边界当换行处理，文字并入气泡文本
const BLOCK_TEXT_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'dl', 'dd', 'dt', 'blockquote', 'pre', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption', 'details', 'summary', 'address', 'center']);
// 透明容器标签（外层包装，只取其中文字）；当前配置的渲染标签也算透明，否则会被当成"外来元素"克隆
const BASE_TRANSPARENT_TAGS = new Set(['now_plot', 'dream_plot', 'dream_body', 'dream_after_format', 'dream_done']);
function isTransparentTag(tag) {
  return BASE_TRANSPARENT_TAGS.has(tag) || activeBubbleTags.indexOf(tag) !== -1;
}
// 明确按「其它插件插入的元素」保留的标签（媒体/控件/占位）
const FOREIGN_TAGS = new Set(['img', 'iframe', 'canvas', 'svg', 'video', 'audio', 'object', 'embed', 'input', 'button', 'select', 'textarea', 'progress', 'meter', 'picture', 'source', 'track', 'map', 'area', 'template']);

/**
 * 判断某个元素是不是「别的插件插进正文的东西」。
 * 是的话就地保留（连同已经插入的图片），不要把它吞进气泡文字里。
 */
function isForeignElement(el) {
  const tag = (el.tagName || '').toLowerCase();
  if (tag === 'hr') return false; // 分隔线由气泡引擎统一渲染为 .cb-divider，不作为外部插件元素复用
  if (isTransparentTag(tag)) return false;
  if (FOREIGN_TAGS.has(tag)) return true;
  if (!INLINE_TEXT_TAGS.has(tag) && !BLOCK_TEXT_TAGS.has(tag)) return true; // 未知/自定义标签
  const hasAttr = !!(el.attributes && el.attributes.length > 0);
  if (!hasAttr) return false;
  // 有属性：块级元素、或内容为空的占位元素，都视为外来元素
  if (BLOCK_TEXT_TAGS.has(tag)) return true;
  return (el.textContent || '').trim() === '';
}

// 原始渲染 HTML 的缓存（按消息元素存）。刻意不在 DOM 里放隐藏副本：
// 否则其它插件（如柏宝绘）会在页面上找到两份占位元素，可能往隐藏的那份里插图片。
const originalHtmlCache = new WeakMap();

// 其它插件插进正文的标签：标签名里带下划线的一律视为插件标签（标准 HTML 标签不含下划线）
// 例：<bbi_image>提示词<negative>负面词</negative><size>portrait</size></bbi_image>
const PLUGIN_TAG_REGEX = /<([a-z][a-z0-9]*_[a-z0-9_]*)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;

/** 生成插件标签对应的占位元素（已知约定优先，未知的给一个通用占位） */
function makePluginPlaceholder(tagName) {
  const name = String(tagName || '').toLowerCase();
  if (name === 'bbi_image') return '<div data-bbi-slot=""></div>';
  return '<div data-plugin-slot="' + escapeHtml(name) + '"></div>';
}

/** 把正文按插件标签切成 [文本段 / 标签段] 序列 */
function splitByPluginTags(text) {
  const parts = [];
  const src = String(text || '');
  let last = 0;
  let m;
  PLUGIN_TAG_REGEX.lastIndex = 0;
  while ((m = PLUGIN_TAG_REGEX.exec(src)) !== null) {
    if (m.index > last) parts.push({ type: 'text', text: src.slice(last, m.index) });
    parts.push({ type: 'tag', tagName: m[1] });
    last = m.index + m[0].length;
  }
  if (last < src.length) parts.push({ type: 'text', text: src.slice(last) });
  return parts;
}

/** 判断节点是不是「插件占位元素 / 空块」——定位范围时需要把它们一起纳入替换区间 */
function isPluginOrEmptyNode(node) {
  if (node.nodeType === 3) return !node.data.trim();
  if (node.nodeType !== 1) return false;
  const tag = node.tagName.toLowerCase();
  if (tag === 'br') return true;
  if (isForeignElement(node)) return true;
  return BLOCK_TEXT_TAGS.has(tag) &&
    !node.textContent.trim() &&
    !node.querySelector('img, canvas, iframe, svg, [data-bbi-slot], [data-plugin-slot]');
}

/**
 * 把定位到的区间向后扩展，把紧跟在正文后面的插件占位元素与空块一起纳入。
 * 否则「标签写在正文末尾」时，占位元素会留在原地，与新建的占位元素重复。
 */
function extendRangeOverTrailingPlugins(range, holder) {
  let node = range.endContainer;
  if (node.nodeType === 3) node = node.parentNode;
  while (node && node.parentNode && node.parentNode !== holder) node = node.parentNode;
  if (!node) return;
  let next = node.nextSibling;
  let last = null;
  while (next && isPluginOrEmptyNode(next)) {
    last = next;
    next = next.nextSibling;
  }
  if (last) range.setEndAfter(last);
}

/**
 * 判断节点是不是「渲染残留的空白」——可以安全删掉、既不影响内容也不动其它插件：
 * 只认空白文本、<br>、空的透明标签（content / now_plot 等）与空的块级元素。
 * ⚠️ 红线：带任何属性的块级元素一律不删 —— 其它插件的占位 div 往往本身就是空的
 * （如生图插件的 <div data-bbi-slot>），删掉它图片就没地方插了；
 * 含图片/画布/iframe/svg/媒体/占位属性的元素同样不删。
 */
function isRenderBlank(node) {
  if (node.nodeType === 3) return !node.data.trim();
  if (node.nodeType !== 1) return false;
  const tag = node.tagName.toLowerCase();
  if (tag === 'br') return true;
  if (node.querySelector('img, canvas, iframe, svg, video, audio, [data-bbi-slot], [data-plugin-slot]')) return false;
  if ((node.textContent || '').trim() !== '') return false;
  if (isTransparentTag(tag)) return true;
  return BLOCK_TEXT_TAGS.has(tag) && !node.attributes.length;
}

/**
 * 删除紧贴渲染结果前后的空白残留。
 *
 * 为什么需要：气泡是从聊天原文里定位到 <content> 的文字区间后就地替换的，区间只覆盖文字本身，
 * 而 <content> / <now_plot> 所在那一行的换行（经酒馆 markdown 之后就是 <br> 或空 <p>）
 * 落在区间之外、留在原地，于是气泡上方/下方凭空多出一块空白。
 * 脚本版是整体正则替换、顺手把包装也吃掉了，所以这个毛病只在插件版出现。
 *
 * 做法：从插入的节点出发，向上逐层清理「紧邻的空白」（含连续多个）。只删空节点，
 * 绝不碰有内容的节点、带属性的占位元素与媒体元素。
 */
function pruneEmptyNeighbors(el, holder) {
  let node = el;
  while (node && node !== holder && node.parentNode) {
    let prev = node.previousSibling;
    while (prev && isRenderBlank(prev)) {
      const before = prev.previousSibling;
      prev.parentNode.removeChild(prev);
      prev = before;
    }
    let next = node.nextSibling;
    while (next && isRenderBlank(next)) {
      const after = next.nextSibling;
      next.parentNode.removeChild(next);
      next = after;
    }
    node = node.parentNode;
  }
}

/**
 * 找出与区间相交的「忽略块」—— activeIgnoreTags 命中的元素（标签名，或 .class / #id 选择器）。
 */
function findProtectedInRange(range, holder) {
  if (!activeIgnoreTags.length) return [];
  const out = [];
  for (let i = 0; i < activeIgnoreTags.length; i++) {
    const sel = activeIgnoreTags[i];
    let list;
    try {
      list = holder.querySelectorAll(sel);
    } catch (e) {
      console.warn('[气泡渲染] 忽略标签不是合法的选择器，已跳过：' + sel);
      continue;
    }
    for (let j = 0; j < list.length; j++) {
      if (rangeTouchesNode(range, list[j])) out.push(list[j]);
    }
  }
  return out;
}

/**
 * 区间与节点是否有重叠。
 * 刻意不用 range.intersectsNode()：它的语义容易踩坑，这里用 compareBoundaryPoints 写死
 * 「区间起点 < 节点终点 && 区间终点 > 节点起点」，语义明确。
 * ⚠️ 注意这个 API 的命名是反直觉的（勿凭名字猜）：
 *    START_TO_END 比较的是「本区间的 end」与「源区间的 start」；
 *    END_TO_START 比较的是「本区间的 start」与「源区间的 end」。
 */
function rangeTouchesNode(range, node) {
  try {
    const nodeRange = node.ownerDocument.createRange();
    nodeRange.selectNodeContents(node);
    const startBeforeNodeEnd = range.compareBoundaryPoints(range.END_TO_START, nodeRange) < 0;
    const endAfterNodeStart = range.compareBoundaryPoints(range.START_TO_END, nodeRange) > 0;
    return startBeforeNodeEnd && endAfterNodeStart;
  } catch (e) {
    return false;
  }
}

/**
 * 把忽略块排除到气泡区间之外 —— 它们必须原样留在原地。
 *
 * 为什么需要：模型经常不守规矩，把边界标签插到信息栏之前，于是信息栏被圈进气泡区间、被当正文吞掉，
 * 预设自己的信息栏渲染就废了。这里做「收缩」而不是「克隆搬走」：忽略块压根不进区间，
 * DOM 上不动它一根毫毛（克隆会丢事件、搬家，同样破坏预设的渲染）。
 *
 * 策略：取**最后一个忽略块之后**的那一段（信息栏在最前面时，正文正好紧随其后）。
 * 若收缩后没有任何内容，说明这个边界里只有忽略块、没有正文 —— 那就整块不渲染，
 * 并打印一条警告（绝不静默丢正文）。
 */
function shrinkRangeToAvoidProtected(range, holder) {
  const protectedEls = findProtectedInRange(range, holder);
  if (!protectedEls.length) return range;

  const last = protectedEls[protectedEls.length - 1];
  const shrunk = range.cloneRange();
  try {
    shrunk.setStartAfter(last);
  } catch (e) {
    return null;
  }
  if (shrunk.collapsed) {
    console.warn('[气泡渲染] 气泡边界内只有被忽略的内容，已跳过渲染以免吞掉它。');
    return null;
  }
  // 收缩掉的部分若含「忽略块之外」的可见文字，说明我们可能吃掉了正文 —— 必须显式告知，不能静默。
  // 注意要先把忽略块自身的文字扣除，否则信息栏自己的日期/地点会被当成"被丢掉的正文"而误报。
  try {
    const dropped = range.cloneRange();
    dropped.setEndAfter(last);
    let droppedText = (dropped.toString() || '').trim();
    for (let i = 0; i < protectedEls.length; i++) {
      const elText = (protectedEls[i].textContent || '').trim();
      if (elText && droppedText.indexOf(elText) !== -1) droppedText = droppedText.split(elText).join('');
    }
    droppedText = droppedText.trim();
    if (droppedText) {
      console.warn('[气泡渲染] 为保护被忽略的标签，已跳过其之前的正文（' + droppedText.slice(0, 30) + '…）。'
        + '若这不是你要的，请把渲染标签 <' + activeBubbleTags[0] + '> 写在信息栏之后。');
    }
  } catch (e) {}
  return shrunk;
}

/**
 * 核心消息渲染函数
 */
function renderBubbleMessage(mesEl) {
  // 1.1.4：面板里的「启用渲染」关掉时完全不渲染，也不碰 DOM（保持酒馆原始输出）
  if (!settings.enabled || !settings.renderEnabled || !mesEl) return;
  // 每次渲染都从面板配置刷新标签设置（用户改完点 🔄 即生效）
  refreshActiveTags();
  const mesText = mesEl.querySelector('.mes_text');
  if (!mesText) return;

  // 1. 取「原始渲染 HTML」：已由我们渲染过就用缓存，否则用当前 DOM
  const cached = originalHtmlCache.get(mesEl);
  const alreadyRendered = !!mesText.querySelector('.cb-root');
  const currentRaw = (alreadyRendered && cached && cached.html) ? cached.html : mesText.innerHTML;

  if (!currentRaw || !currentRaw.trim()) return;

  // 2. 取气泡文本：优先聊天数据里的原始正文（markdown 之前），取不到再退回已渲染的 HTML
  const contentBlocks = extractContentBlocks(getRawMessageText(mesEl));
  if (!contentBlocks.length) {
    // 严格遵循用户要求：未包裹 <content> 的内容完全不转气泡，原汁原味保留酒馆正文、思考链与其它文本
    if (!tagRegexes().hasBoundary.test(currentRaw)) {
      return;
    }
    const fallbackBlocks = extractContentBlocksFromHtml(currentRaw);
    if (!fallbackBlocks.length) return;
    contentBlocks.push.apply(contentBlocks, fallbackBlocks);
  }

  // 3. 读取本地配置元数据（同步0ms读取，杜绝闪烁）
  const meta = (window.BubbleParser && typeof window.BubbleParser.getSyncMeta === 'function')
    ? window.BubbleParser.getSyncMeta()
    : { avatars: {}, config: {} };
  const cfg = meta.config || {};
  const avatarDataMap = meta.avatars || {};

  // 4. 逐块渲染成气泡容器（外层思考链与其它正文保持原位）
  /**
   * 把一段正文渲染成气泡 —— 四种元素的标记**全部**交给引擎的共享构造器生成。
   * 以前这里逐字重复了引擎的 HTML（对白/旁白/音效/便签各一份），改一次视觉要改两遍、极易分叉；
   * 现在只有 src/engine/parser.js 一处实现。
   */
  const buildBlockHtml = function (innerContent) {
    let cleanText = '';
    if (window.BubbleParser && typeof window.BubbleParser.extractSourceText === 'function') {
      cleanText = window.BubbleParser.extractSourceText(innerContent);
    } else {
      cleanText = innerContent
        .replace(new RegExp('<\\/?(?:' + tagRegexes().wrapperAlt + ')\\b[^>]*>', 'gi'), '')
        .replace(new RegExp('&lt;\\/?(?:' + tagRegexes().wrapperAlt + ')\\b[^&]*&gt;', 'gi'), '')
        .replace(/\r\n?/g, '\n')
        .replace(/<hr\b[^>]*\/?>/gi, '\n---\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(div|p|blockquote|pre|h[1-6]|ul|ol|li)>/gi, '\n')
        .replace(/<(div|p|blockquote|pre|h[1-6]|ul|ol|li)\\b[^>]*>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/\u00a0/g, ' ');
    }

    const BP = window.BubbleParser;
    const lines = cleanText.split('\n');
    const renderedNodes = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const parsed = BP ? BP.parseLine(line) : null;
      // 引擎不可用时（理论上不会发生）退化为纯旁白或水平线，保证正文不丢
      if (!BP) {
        if (/^([-*_—─\u2014\u2015])\1{2,}$/.test(line.replace(/\s+/g, ''))) {
          renderedNodes.push('<hr class="cb-divider"/>');
        } else {
          renderedNodes.push('<div class="cb-narration">' + escapeHtml(line) + '</div>');
        }
        continue;
      }

      // 解析不出来的一律当旁白（与引擎 processText 的行为一致）
      const item = parsed || { text: line, isBubble: false, isFx: false, isInfo: false };

      if (item.isDivider) {
        renderedNodes.push(BP.buildDivider ? BP.buildDivider(cfg) : '<hr class="cb-divider"/>');
      } else if (item.isInfo) {
        renderedNodes.push(BP.buildInfo(item, cfg));
      } else if (item.isFx) {
        renderedNodes.push(BP.buildFx(item, cfg));
      } else if (!item.isBubble) {
        renderedNodes.push(BP.buildNarration(item, cfg));
      } else {
        // 头像由插件侧解析（面板上传的头像及对应表情差分），交给共享构造器输出
        renderedNodes.push(BP.buildMessage(item, cfg, avatarDataMap, resolveAvatarUrl(item.name, item.expressionId)));
      }
    }

    const narrAlignStyle = cfg.style_narrationAlign === 'indent' ? 'left' : (cfg.style_narrationAlign || 'left');
    // 只有旁白是"盒内文本对齐"；音效与便签的文字固定居中（外框位置由 al-* 类决定），故不再传对齐变量
    const rootStyle = `--cb-narration-align: ${narrAlignStyle};`;
    return `<div class="cb-root" style="${rootStyle}">${renderedNodes.join('')}</div>`;
  };

  // 5. 就地替换：按原始正文组装气泡；其它插件插进来的元素（占位 div、已生成的图片等）原样保留
  const buildRegionNodes = function (regionNodes, blockText) {
    // 先收集 DOM 里其它插件插入的元素（按文档顺序），供按序复用
    const foreignEls = [];
    const collect = function (nodes) {
      Array.prototype.slice.call(nodes).forEach(function (node) {
        if (node.nodeType !== 1) return;
        const tag = node.tagName.toLowerCase();
        if (tag === 'br' || isTransparentTag(tag)) {
          collect(node.childNodes);
          return;
        }
        if (isForeignElement(node)) {
          foreignEls.push(node);
          return;
        }
        collect(node.childNodes);
      });
    };
    collect(regionNodes);

    // 按原始正文组装：文本段 -> 气泡；插件标签 -> 复用 DOM 里对应的元素，没有就补一个占位元素
    const output = document.createDocumentFragment();
    let foreignIdx = 0;
    splitByPluginTags(blockText).forEach(function (part) {
      if (part.type === 'text') {
        if (!part.text.trim()) return;
        const html = buildBlockHtml(part.text);
        if (!html) return;
        const tmp = document.createElement('div');
        tmp.innerHTML = html;
        while (tmp.firstChild) output.appendChild(tmp.firstChild);
        return;
      }
      const el = foreignEls[foreignIdx++];
      if (el) {
        output.appendChild(el.cloneNode(true));
        return;
      }
      const tmp = document.createElement('div');
      tmp.innerHTML = makePluginPlaceholder(part.tagName);
      while (tmp.firstChild) output.appendChild(tmp.firstChild);
    });
    // 原始正文里没有对应标签、但 DOM 里存在的外来元素也一并保留
    while (foreignIdx < foreignEls.length) output.appendChild(foreignEls[foreignIdx++].cloneNode(true));
    return output;
  };

  const holder = document.createElement('div');
  holder.innerHTML = currentRaw;
  for (let i = contentBlocks.length - 1; i >= 0; i--) {
    let range = locateContentRange(holder, contentBlocks[i]);
    if (!range) continue;
    extendRangeOverTrailingPlugins(range, holder);
    // 受保护块（如预设的信息栏）绝不进区间：模型把边界划错了也不能吞掉它
    range = shrinkRangeToAvoidProtected(range, holder);
    if (!range) continue;
    const replacement = buildRegionNodes(range.cloneContents().childNodes, contentBlocks[i]);
    if (!replacement.childNodes.length) continue;
    // 先记下首尾节点：insertNode 之后 fragment 就空了，而清理空白要围着插入结果做
    const firstInserted = replacement.firstChild;
    const lastInserted = replacement.lastChild;
    range.deleteContents();
    range.insertNode(replacement);
    // 清掉 <content> 标签行留下的 <br> / 空 <p>（否则气泡上下会多出一块空白）
    if (firstInserted) pruneEmptyNeighbors(firstInserted, holder);
    if (lastInserted && lastInserted !== firstInserted) pruneEmptyNeighbors(lastInserted, holder);
  }

  // 缓存本次使用的原始渲染 HTML，供改配置/点 🔄 时重绘
  originalHtmlCache.set(mesEl, { html: currentRaw });
  mesText.innerHTML = holder.innerHTML;

  // 立即应用全局配置样式（字体大小、粗细、透明度、明度、浅色主题检测）
  if (window.BubbleParser && typeof window.BubbleParser.applyGlobalStyles === 'function') {
    window.BubbleParser.applyGlobalStyles(cfg, mesText);
  }

  // 音效刻度对齐到像素格（旧版的 SVG 外框测量机制已随纯 CSS 刻度线删除）
  if (window.BubbleParser && typeof window.BubbleParser.snapFxMarks === 'function') {
    window.BubbleParser.snapFxMarks(mesText);
  }

  // 异步补全已上传自定义头像（从 IndexedDB 提取并平滑挂载，无任何视觉闪烁）
  loadAvatarStore().then((storeMap) => {
    if (storeMap && window.BubbleParser && typeof window.BubbleParser.loadAvatarsFromMap === 'function') {
      window.BubbleParser.loadAvatarsFromMap(mesText, storeMap);
    }
  });
}

function escapeHtml(str) {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// hex2rgba 已随旧的"内联底色/边框"写法一并删除：气泡与情绪的颜色现在由
// --ch/--cs/--cl 三个变量 + style.css 的 hsl(... / A) 统一算（见 parser.js 的 getSpeakerVars）。

/**
 * 监听全量消息渲染与更新事件
 */
function onMessageEvent(messageId) {
  if (!messageId && messageId !== 0) return;
  const mesEl = document.querySelector(`div[mesid="${messageId}"]`);
  if (mesEl) renderBubbleMessage(mesEl);
}

function onChatChanged() {
  loadSettings();
  loadAvatarStore(true);
  setTimeout(() => {
    const allMes = document.querySelectorAll('div.mes[mesid]');
    allMes.forEach(mesEl => renderBubbleMessage(mesEl));
  }, 100);
}

/**
 * 把已经渲染过的楼层还原成原始 HTML —— 供「启用渲染」被关掉时使用。
 * 依赖 originalHtmlCache：只要是本页里我们渲染的，就一定有缓存；
 * 没有缓存说明那条本来就没被渲染过（或页面已刷新），跳过即可。
 */
function unrenderAll() {
  document.querySelectorAll('div.mes[mesid]').forEach((mesEl) => {
    const mesText = mesEl.querySelector('.mes_text');
    if (!mesText || !mesText.querySelector('.cb-root')) return;
    const cached = originalHtmlCache.get(mesEl);
    if (cached && typeof cached.html === 'string') {
      mesText.innerHTML = cached.html;
      originalHtmlCache.delete(mesEl);
    }
  });
}

/**
 * 配置变化后的统一入口：开 → 全量重绘；关 → 全部还原成原文。
 */
function refreshAllMessages() {
  loadSettings();
  if (!settings.renderEnabled) {
    unrenderAll();
    return;
  }
  onChatChanged();
}

/**
 * 注册原生三击快速定位编辑事件
 */
function setupTripleClickEdit() {
  // 管理面板脚本（panel.js）已注册了带智能定位的三击监听器；此处不再重复绑定，避免同一次三击触发两次编辑
  if (window.__dc_triple_click_initialized) return;

  document.addEventListener('click', (e) => {
    if (e.detail !== 3 || !settings.tripleClickEdit) return;
    const mesEl = e.target.closest('div.mes[mesid]');
    if (!mesEl) return;

    // 优先尝试点击消息的小铅笔原生编辑按钮
    const editBtn = mesEl.querySelector('.mes_edit, .fa-pencil, .fa-edit, [title*="编辑"], [title*="Edit"]');
    if (editBtn) {
      editBtn.click();
    }
  });
}

/**
 * 在酒馆顶栏扩展魔棒菜单中挂载「气泡管理」入口
 */
function setupUIEntry() {
  const checkInterval = setInterval(() => {
    const extMenu = document.querySelector('#extensionsMenu');
    if (extMenu && !document.querySelector('#dc-nav-bubble-btn')) {
      const menuBtn = document.createElement('div');
      menuBtn.id = 'dc-nav-bubble-btn';
      menuBtn.className = 'list-group-item flex-container flexGap5';
      menuBtn.style.cursor = 'pointer';
      menuBtn.innerHTML = '<i class="fa-solid fa-comments"></i> <span>气泡管理</span>';
      menuBtn.addEventListener('click', () => {
        if (typeof window.openBubbleDialogueAdmin === 'function') {
          window.openBubbleDialogueAdmin();
        }
      });
      extMenu.appendChild(menuBtn);
    }
  }, 1000);

  // 10秒后停止轮询，避免常驻开销
  setTimeout(() => clearInterval(checkInterval), 10000);
}

/**
 * 内置世界书自动创建 / 更新（供管理面板「规则配置」一键导入调用）
 * 动态加载 world-info.js，确保兼容 SillyTavern 各版本导出差异而不阻断插件启动。
 */
const DEFAULT_WI_BOOK_NAME = '气泡对话格式';
const DEFAULT_WI_ENTRY_COMMENT = '气泡对话格式';

async function importBubbleWorldInfo(content, bookName) {
  const targetName = String(bookName || DEFAULT_WI_BOOK_NAME).trim() || DEFAULT_WI_BOOK_NAME;
  const text = String(content == null ? '' : content).trim();
  if (!text) {
    return { ok: false, error: '规则内容为空，无法导入' };
  }

  let wi = null;
  try {
    wi = await import('../../../world-info.js');
  } catch (e) {
    return { ok: false, error: '无法加载酒馆世界书模块（请在酒馆环境内使用）' };
  }

  try {
    let created = false;
    let data = null;
    if (typeof wi.loadWorldInfo === 'function') {
      try { data = await wi.loadWorldInfo(targetName); } catch (e) {}
    }

    if (!data || typeof data !== 'object' || !data.entries || typeof data.entries !== 'object') {
      if (typeof wi.createNewWorldInfo === 'function') {
        try {
          await wi.createNewWorldInfo(targetName, { interactive: false });
          created = true;
        } catch (e) {}
        if (typeof wi.loadWorldInfo === 'function') {
          try { data = await wi.loadWorldInfo(targetName); } catch (e) {}
        }
      }
      if (!data || typeof data !== 'object' || !data.entries || typeof data.entries !== 'object') {
        data = { entries: {} };
        created = true;
      }
    }

    // 复用同名条目（comment === '气泡对话格式'），不覆盖用户自己追加的其它条目
    let targetUid = null;
    let maxUid = -1;
    Object.keys(data.entries).forEach((k) => {
      const entry = data.entries[k];
      const num = parseInt(k, 10);
      if (!isNaN(num) && num > maxUid) maxUid = num;
      if (entry && entry.comment === DEFAULT_WI_ENTRY_COMMENT) {
        targetUid = num >= 0 ? num : k;
      }
    });
    if (targetUid === null) {
      targetUid = maxUid + 1;
    }

    const uidKey = String(targetUid);
    data.entries[uidKey] = Object.assign({}, data.entries[uidKey] || {}, {
      uid: typeof targetUid === 'number' ? targetUid : 0,
      key: [],
      keysecondary: [],
      comment: DEFAULT_WI_ENTRY_COMMENT,
      content: text,
      constant: true,
      selective: true,
      order: 999,
      position: 4,
      depth: 4,
      role: 0,
      disable: false,
      addMemo: true,
      probability: 100,
      useProbability: true
    });

    if (typeof wi.saveWorldInfo !== 'function') {
      return { ok: false, error: '当前酒馆版本不支持 saveWorldInfo 接口' };
    }
    await wi.saveWorldInfo(targetName, data, true);

    if (typeof wi.updateWorldInfoList === 'function') {
      try { await wi.updateWorldInfoList(); } catch (e) {}
    }

    // 尝试将世界书加入全局启用列表
    let enabledGlobal = false;
    try {
      if (Array.isArray(wi.selected_world_info)) {
        if (!wi.selected_world_info.includes(targetName)) {
          wi.selected_world_info.push(targetName);
        }
        enabledGlobal = true;
        if (typeof jQuery === 'function') {
          const $sel = jQuery('#world_info');
          if ($sel.length) {
            $sel.val(wi.selected_world_info).trigger('change');
          }
        }
        if (typeof saveSettingsDebounced === 'function') {
          saveSettingsDebounced();
        }
      }
    } catch (e) {}

    return { ok: true, name: targetName, created, enabledGlobal };
  } catch (e) {
    console.warn('[ChatBubble] 导入世界书失败:', e);
    return { ok: false, error: (e && e.message) ? e.message : String(e) };
  }
}

window.__cb_importWorldInfo = importBubbleWorldInfo;

/**
 * 插件初始化挂载
 */
jQuery(async () => {
  loadSettings();
  setupTripleClickEdit();
  setupUIEntry();

  if (eventSource && event_types) {
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, onMessageEvent);
    eventSource.on(event_types.USER_MESSAGE_RENDERED, onMessageEvent);
    eventSource.on(event_types.MESSAGE_UPDATED, onMessageEvent);
    eventSource.on(event_types.CHAT_CHANGED, onChatChanged);
  }

  // 监听管理面板的实时样式广播
  // 注意：必须走 refreshAllMessages —— 面板里关掉「启用渲染」时要把已有气泡还原成原文，
  // 而不是再渲染一遍（onChatChanged 只会重新渲染，关不掉）。
  window.addEventListener('dc:restyle', () => {
    refreshAllMessages();
  });

  window.addEventListener('storage', (e) => {
    // 统一刷新机制：仅响应显式刷新触发（点 🔄 或关闭管理面板），避免另一标签页改滑条时本页跟着重绘
    if (e.key === 'dc_restyle_trigger') {
      refreshAllMessages();
    }
  });

  // 初始加载当前已存在的消息
  refreshAllMessages();

  console.log('[ChatBubble] 极简气泡渲染原生插件已成功加载启动！');
});

