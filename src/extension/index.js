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
