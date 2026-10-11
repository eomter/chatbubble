// 真实 DOM 回归（jsdom）：两块内容
//   A. 就地替换后不得留下空白残余（<br> / 空 <p> / 空边界标签）
//   B. 渲染标签 / 忽略标签两个设置项：忽略标签即使被渲染标签圈住，也必须原样留在原地
//
// 为什么需要：插件版是「按文字区间就地替换」，区间只覆盖文字本身 —— 边界标签那一行的换行
// （markdown 之后就是 <br> 或空 <p>）会留在原地显示成一块空白；而模型又常把边界标签划错位置、
// 把信息栏圈进来。这两件事都无法用正则模拟测出来，必须跑真实 DOM（Range / deleteContents）。
//
// 标签设置通过 window.BubbleParser.getSyncMeta() 提供（与管理面板写入的配置同一路径），
// 因此本测试同时覆盖了「面板配置能生效」这件事。
//
// 为什么放在 tests/dom/ 且不接入 run_all.js：它需要 jsdom，而本项目**刻意保持零依赖**。
// 找不到 jsdom 就明确跳过，绝不假装通过。
//
// 跑法（临时目录装一次 jsdom，用 NODE_PATH 指过去）：
//   mkdir /tmp/d && cd /tmp/d && npm i jsdom
//   NODE_PATH=/tmp/d/node_modules node tests/dom/repro_blank_gap.js
//   Windows: set "NODE_PATH=D:\tmp\d\node_modules" && node tests\dom\repro_blank_gap.js
const fs = require('fs');
const path = require('path');

let JSDOM;
try {
  JSDOM = require('jsdom').JSDOM;
} catch (e) {
  console.log('SKIPPED: 未找到 jsdom，跳过真实 DOM 回归（项目刻意零依赖，这不是失败）。');
  console.log('         启用方式：临时目录 npm i jsdom，再用 NODE_PATH 指向其 node_modules。');
  process.exit(0);
}

const srcPath = path.join(__dirname, '..', '..', 'src', 'extension', 'index.js');
const rawSrc = fs.readFileSync(srcPath, 'utf8');

/** 把源码装载进一个 jsdom 环境；config 模拟面板写进 dc_config_meta 的内容 */
function loadEngine(config) {
  let src = rawSrc.replace(/^\s*import\s.*$/gm, '');
  src += `;globalThis.__DC = { locateContentRange, extendRangeOverTrailingPlugins, pruneEmptyNeighbors,
    shrinkRangeToAvoidProtected, refreshActiveTags, extractContentBlocks,
    getTags: function () { return { bubble: activeBubbleTags, ignore: activeIgnoreTags }; } };`;

  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const { window } = dom;
  window.BubbleParser = { getSyncMeta: function () { return { avatars: {}, config: config || {} }; } };
  new Function('window', 'document', 'NodeFilter', 'Node', 'jQuery', 'console', src)(
    window, window.document, window.NodeFilter, window.Node, () => {}, console);
  return { window, DC: globalThis.__DC };
}

/** 走一遍 renderBubbleMessage 的替换流程（与源码一致，含忽略块收缩） */
function runReplace(window, DC, holderHtml, blockText) {
  DC.refreshActiveTags();
  const holder = window.document.createElement('div');
  holder.innerHTML = holderHtml;
  let range = DC.locateContentRange(holder, blockText);
  if (!range) return { holder, outcome: 'locate-failed' };
  DC.extendRangeOverTrailingPlugins(range, holder);
  range = DC.shrinkRangeToAvoidProtected(range, holder);
  if (!range) return { holder, outcome: 'skipped-by-protection' };
  const marker = window.document.createElement('div');
  marker.className = 'dc-root';
  marker.textContent = 'BUBBLES';
  const firstInserted = marker;
  range.deleteContents();
  range.insertNode(marker);
  DC.pruneEmptyNeighbors(firstInserted, holder);
  return { holder, outcome: 'rendered' };
}

// 独立于源码的保守判空：带属性的元素一律不算空白（可能是别的插件的东西）
function isBlank(n) {
  if (n.nodeType === 3) return !n.data.trim();
  if (n.nodeType !== 1) return false;
  if (n.tagName.toLowerCase() === 'br') return true;
  if (n.attributes.length || n.children.length) return false;
  return (n.textContent || '').trim() === '';
}
function blanksAround(el) {
  const out = [];
  let n = el;
  while (n && n.parentNode && !(n.classList && n.classList.contains('mes_text'))) {
    for (let p = n.previousSibling; p && isBlank(p); p = p.previousSibling) out.push(p.nodeName);
    for (let p = n.nextSibling; p && isBlank(p); p = p.nextSibling) out.push(p.nodeName);
    n = n.parentNode;
  }
  return out;
}

let failed = 0;
function report(ok, name, detail) {
  if (!ok) failed++;
  console.log((ok ? '✓ ' : '✗ ') + name);
  if (detail) console.log('    ' + detail);
}

// ══════════════════════ A. 空白残余（默认配置）══════════════════════
const { window: W, DC } = loadEngine({});
console.log('--- A. 就地替换的空白残余 ---');
console.log('（默认设置：渲染标签=' + JSON.stringify(DC.getTags().bubble) + ', 忽略标签=[]）');

const gapCases = [
  { name: '边界标签保留为元素 + <br> 分隔', dom: '<div class="mes_text"><p><content><br>傍晚的余晖早已被夜色吞没。<br><br>非白(平静):嗯，最近有什么新游戏吗？<br></content></p></div>', text: '傍晚的余晖早已被夜色吞没。\n\n非白(平静):嗯，最近有什么新游戏吗？' },
  { name: '边界标签独占一行（留下空块）', dom: '<div class="mes_text"><p><content></p><p>傍晚的余晖早已被夜色吞没。</p></div>', text: '傍晚的余晖早已被夜色吞没。' },
  { name: '标签被消毒器剥掉，只剩 <br>', dom: '<div class="mes_text"><p><br>傍晚的余晖早已被夜色吞没。<br></p></div>', text: '傍晚的余晖早已被夜色吞没。' },
  { name: '空行渲染成独立空 <p>', dom: '<div class="mes_text"><p></p><p>傍晚的余晖早已被夜色吞没。</p><p></p></div>', text: '傍晚的余晖早已被夜色吞没。' },
];
for (const c of gapCases) {
  const { holder } = runReplace(W, DC, c.dom, c.text);
  const rootEl = holder.querySelector('.dc-root');
  const blanks = rootEl ? blanksAround(rootEl) : [];
  report(!!rootEl && blanks.length === 0, c.name, blanks.length ? '残留空白: ' + blanks.join(' + ') : '');
}

// 红线：其它插件的空占位 / 已生成的图片不得被误删
const redCases = [
  { name: '红线：正文之后的生图占位 div 存活', dom: '<div class="mes_text"><p><content><br>傍晚的余晖早已被夜色吞没。<br></content></p><div data-bbi-slot=""></div></div>', text: '傍晚的余晖早已被夜色吞没。', sel: '[data-bbi-slot]' },
  { name: '红线：正文之前的生图占位 div 存活', dom: '<div class="mes_text"><div data-bbi-slot=""></div><p><br>傍晚的余晖早已被夜色吞没。<br></p></div>', text: '傍晚的余晖早已被夜色吞没。', sel: '[data-bbi-slot]' },
  { name: '红线：已生成的图片存活', dom: '<div class="mes_text"><p><content><br>傍晚的余晖早已被夜色吞没。<br></content></p><p><img src="generated.png"></p></div>', text: '傍晚的余晖早已被夜色吞没。', sel: 'img' },
];
for (const c of redCases) {
  const { holder } = runReplace(W, DC, c.dom, c.text);
  const rootEl = holder.querySelector('.dc-root');
  const blanks = rootEl ? blanksAround(rootEl) : [];
  const survived = !!holder.querySelector(c.sel);
  report(survived && blanks.length === 0, c.name, survived ? '' : '被误删! ' + c.sel);
}

// ══════════════════════ B. 渲染标签 / 忽略标签 ══════════════════════
console.log('\n--- B. 渲染标签 / 忽略标签（面板配置）---');

const INFO = '<dream_scene><date>2026年6月1日 周日</date><time>下午 12:40</time><location>日本 - 东京都 - 星野家</location></dream_scene>';

// B0 默认：忽略列表为空 —— 插件对第三方标签不做任何额外处理（本次修复的核心前提）
{
  const tags = loadEngine({}).DC.getTags();
  report(tags.ignore.length === 0 && tags.bubble.length === 1 && tags.bubble[0] === 'content',
    'B0 默认不忽略任何标签（代码里不写死任何预设标签）',
    '渲染标签=' + JSON.stringify(tags.bubble) + ', 忽略=' + JSON.stringify(tags.ignore));
}

// B1 正常布局：边界标签在信息栏之后，信息栏应完全不受影响
{
  const { window, DC: d } = loadEngine({ setting_ignoreTags: 'dream_scene' });
  const dom = '<div class="mes_text">' + INFO + '<content><br>非白把碗筷往桌边推了推。<br></content></div>';
  const { holder, outcome } = runReplace(window, d, dom, '非白把碗筷往桌边推了推。');
  const ok = outcome === 'rendered' && !!holder.querySelector('dream_scene') && holder.textContent.includes('2026年6月1日') && holder.textContent.includes('星野家');
  report(ok, 'B1 正常布局：信息栏原样保留、气泡正常渲染', 'outcome=' + outcome);
}

// B2 模型划错：边界标签开在信息栏之前 —— 信息栏必须存活且位置不变
//    ⚠️ 必须校验「文字完整」，只校验元素还在是不够的：deleteContents 不会删掉作为祖先的 <dream_scene>，
//    但会把里面的日期/时间/地点文字全部抹掉 —— 这正是真机上「信息栏被破坏」的真面目。
{
  const { window, DC: d } = loadEngine({ setting_ignoreTags: 'dream_scene' });
  const dom = '<div class="mes_text"><content><br>' + INFO + '<br>非白把碗筷往桌边推了推。<br></content></div>';
  const { holder, outcome } = runReplace(window, d, dom, INFO + '\n非白把碗筷往桌边推了推。');
  const scene = holder.querySelector('dream_scene');
  const rootEl = holder.querySelector('.dc-root');
  const textOk = holder.textContent.includes('2026年6月1日') && holder.textContent.includes('下午 12:40') && holder.textContent.includes('星野家');
  const before = scene && rootEl ? (scene.compareDocumentPosition(rootEl) & 4) !== 0 : false;
  report(outcome === 'rendered' && !!scene && textOk && before,
    'B2 划错位置：信息栏文字完整、仍原样保留在气泡之前',
    'outcome=' + outcome + ', 文字完整=' + textOk + ', 位置在气泡前=' + before);
}

// B3 最坏情况：边界标签只圈住了信息栏（没有正文）—— 跳过渲染并告警，绝不吞掉
{
  const { window, DC: d } = loadEngine({ setting_ignoreTags: 'dream_scene' });
  const dom = '<div class="mes_text"><content><br>' + INFO + '<br></content></div>';
  const { holder, outcome } = runReplace(window, d, dom, INFO);
  const textOk = holder.textContent.includes('2026年6月1日') && holder.textContent.includes('星野家');
  report(outcome === 'skipped-by-protection' && !!holder.querySelector('dream_scene') && textOk && !holder.querySelector('.dc-root'),
    'B3 只圈住信息栏：跳过渲染、信息栏文字完好（不静默吞掉）',
    'outcome=' + outcome + ', 文字完整=' + textOk);
}

// B4 信息栏在 DOM 里是预设生成的卡片 div 时，忽略标签写类选择器同样生效
{
  const { window, DC: d } = loadEngine({ setting_ignoreTags: '.dream-info-card' });
  const dom = '<div class="mes_text"><content><br><div class="dream-info-card">2026年6月1日 周日</div><br>非白把碗筷往桌边推了推。<br></content></div>';
  const { holder, outcome } = runReplace(window, d, dom, '2026年6月1日 周日\n非白把碗筷往桌边推了推。');
  const textOk = holder.textContent.includes('2026年6月1日');
  report(outcome === 'rendered' && !!holder.querySelector('.dream-info-card') && textOk,
    'B4 忽略标签支持类/ID 选择器（信息栏已是卡片 div 时也能护住）',
    'outcome=' + outcome + ', 文字完整=' + textOk);
}

// B5 渲染标签可改成别的（例如预设自带、模型从不遗忘的 <dream_body>）
{
  const { DC: d } = loadEngine({ setting_bubbleTags: 'content, dream_body' });
  d.refreshActiveTags();
  const blocks = d.extractContentBlocks('<dream_body>甲</dream_body>\n<content>乙</content>');
  const tags = d.getTags();
  report(tags.bubble.length === 2 && blocks.length === 2 && blocks[0].includes('甲') && blocks[1].includes('乙'),
    'B5 渲染标签可由面板改（加 dream_body 后能切出多个气泡块）',
    '渲染标签=' + JSON.stringify(tags.bubble) + ', 切出 ' + blocks.length + ' 块');
}

// B6 渲染标签被清空时回落到默认，避免把渲染整个关掉
{
  const { DC: d } = loadEngine({ setting_bubbleTags: '' });
  d.refreshActiveTags();
  report(d.getTags().bubble.length === 1 && d.getTags().bubble[0] === 'content',
    'B6 渲染标签留空 → 回落默认 content（不会把渲染关掉）',
    '渲染标签=' + JSON.stringify(d.getTags().bubble));
}

// B7 关键场景：渲染标签=dream_body、忽略标签=dream_scene，
//    且预设的正则**已经把信息栏渲染成卡片 div**（DOM 里根本没有 dream_scene 元素）。
//    这正是实测踩到的坑：按标签名/选择器去 DOM 里查必然落空，
//    所以忽略必须在**原文层**按标签剥离 —— 剥掉后剩下的正文自然定位不到信息栏。
{
  const { window, DC: d } = loadEngine({ setting_bubbleTags: 'dream_body', setting_ignoreTags: 'dream_scene' });
  d.refreshActiveTags();
  const rawBlock = '<dream_scene><date>2026年6月1日 周日</date><time>下午 12:40 到 下午 1:10</time><location>日本 - 东京都 - 星野家</location></dream_scene>\n非白把碗筷往桌边推了推。\n星野咲(愉悦):多谢款待。';
  const blocks = d.extractContentBlocks('<dream_body>' + rawBlock + '</dream_body>');
  const card = '<div class="dream-info-card">2026年6月1日 周日 下午 12:40 到 下午 1:10 日本 - 东京都 - 星野家</div>';
  const dom = '<div class="mes_text">' + card + '<p><br>非白把碗筷往桌边推了推。<br>星野咲(愉悦):多谢款待。<br></p></div>';
  const { holder, outcome } = runReplace(window, d, dom, blocks[0]);
  const cardEl = holder.querySelector('.dream-info-card');
  const rootEl = holder.querySelector('.dc-root');
  const cardOk = !!cardEl && holder.textContent.includes('2026年6月1日') && holder.textContent.includes('星野家');
  // 关键：标记必须落在卡片之后 —— 说明区间从卡片之后的正文开始，压根没碰到信息栏
  const afterCard = cardEl && rootEl ? (cardEl.compareDocumentPosition(rootEl) & 4) !== 0 : false;
  report(outcome === 'rendered' && cardOk && afterCard,
    'B7 渲染标签包住信息栏 + 忽略标签生效（信息栏已变卡片、DOM 里无原标签）',
    'outcome=' + outcome + ', 卡片文字完整=' + cardOk + ', 渲染区在其之后=' + afterCard);
}

if (failed) {
  console.error('\n❌ 真实 DOM 回归失败 ' + failed + ' 项');
  process.exit(1);
}
console.log('\n🎉 真实 DOM 回归全部通过（无空白残留、其它插件元素完好、标签设置生效）');
