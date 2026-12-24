const assert = require('assert');
const fs = require('fs');

console.log('--- 开始针对视觉红线进行严格校验 ---');

const panelJs = fs.readFileSync('src/panel/panel.js', 'utf8');
const styleCss = fs.readFileSync('src/engine/style.css', 'utf8');
const parserJs = fs.readFileSync('src/engine/parser.js', 'utf8');

// 1. 抽屉独立展开（绝不做抽屉互斥，允许同时点开）
const layoutHandler = panelJs.slice(panelJs.indexOf('var foldLayoutBtn'), panelJs.indexOf('var foldFontBtn'));
const fontHandler = panelJs.slice(panelJs.indexOf('var foldFontBtn'), panelJs.indexOf('var foldOtherBtn'));
assert(!layoutHandler.includes('foldFontBody'), '展开布局样式时不应收起字体配置');
assert(!fontHandler.includes('foldLayoutBody'), '展开字体配置时不应收起布局样式');
console.log('✓ 抽屉自由独立展开逻辑（无互斥）验证通过');

// 2. 旁白定位条常驻（1.1.0 起宽度 2.5px→2px、变量改名为 --n-bar / --n-bar-c，但"常驻"这条不许变）
assert(!styleCss.includes('border-left: none !important;'), 'style.css 中不得包含清空旁白定位条的代码');
assert(styleCss.includes('--n-bar-c:'), 'style.css 必须包含旁白定位条颜色变量');
assert(styleCss.includes('border-left: var(--n-bar) solid var(--n-bar-c)'), '旁白块必须具备常驻的 border-left 定位条');
assert(styleCss.includes('--n-bar: 2px'), '旁白定位条宽度应为 --n-bar: 2px（与便签的重音条共用同一 token）');
console.log('✓ 旁白左侧定位条常驻保留逻辑验证通过');

// 3. 音效与便签"跟排版走"（外框位置），但**框内文字固定居中**
//    （1.1.1 起：面板的「音效信息对齐」只改外框；旧红线的"永久居中"在 1.1.0 被废止）
assert(!styleCss.includes('justify-content: center !important;\n  align-items: center !important;\n  width: 100% !important;'),
  '音效/便签不应再被强制永久居中（外框应跟排版走）');
assert(styleCss.includes('.cb-root .fx.al-left') && styleCss.includes('.cb-root .fx.al-center') && styleCss.includes('.cb-root .fx.al-right'),
  '音效三档对齐必须有 al-left / al-center / al-right 三个类');
assert(styleCss.includes('.cb-root .info-card.al-center') && styleCss.includes('.cb-root .info-card.al-right'),
  '便签必须有跟排版走的 al-center / al-right 边距规则');
assert(parserJs.includes("'al-left'") && parserJs.includes("'al-right'"), 'parser.js 必须按配置生成 al-* 对齐类');
assert(!parserJs.includes('--cb-fx-justify') && !parserJs.includes('--cb-info-justify'),
  'parser.js 不应修改 fx/info 容器的 justify-content');
assert(!parserJs.includes("'--cb-fx-align'") && !parserJs.includes("'--cb-info-align'"),
  'parser.js 不应再设 --cb-fx-align / --cb-info-align（框内文字固定居中，不跟随设置）');
assert(/\.cb-root \.fx \.txt \{[\s\S]*?text-align: center/.test(styleCss), '音效文字必须固定居中');
assert(/\.info-body \{[\s\S]*?text-align: center/.test(styleCss), '便签正文必须固定居中');
console.log('✓ 音效与便签跟排版走、框内文字固定居中 验证通过');

// 3.1 全角标点重心补偿（！/？右移 5px）必须保留
assert(styleCss.includes('.cb-root .fx .txt.cb-cjk-shift'), 'style.css 必须保留 .cb-cjk-shift 规则');
assert(styleCss.includes('translate(5px, -0.5px)'), '全角感叹号/问号的右偏移 5px 不许移除');
assert(parserJs.includes('cb-cjk-shift'), 'parser.js 必须给含 ！/？ 的音效文本加上位移类');
console.log('✓ 全角标点 5px 重心补偿保留 验证通过');

// 4. 圆角分离：气泡 / 便签固定使用 --n-r (10px)，头像独立使用 --cb-avatar-radius (0%~50%)
assert(styleCss.includes('border-radius: var(--n-r) !important;'), '气泡必须使用 --n-r');
assert(/\.cb-root \.cb-avatar \{[^}]*border-radius: var\(--cb-avatar-radius/.test(styleCss), '头像必须独立使用 --cb-avatar-radius');
assert(/\.cb-root \.info-card \{[^}]*border-radius: var\(--n-r\)/.test(styleCss), '信息便签必须使用 --n-r');
assert(styleCss.includes('--n-r: 10px') && styleCss.includes('--n-r-tail: min(3px, var(--n-r))'),
  '气泡/便签圆角默认 10px、尾巴角 3px');
console.log('✓ 头像圆角独立（0%~50%）、气泡与便签保持 --n-r: 10px 验证通过');

// 5. 情绪胶囊已移除（变更切换为 9 类单字表情系统，预留给头像表情差分）
assert(!styleCss.includes('.cb-root .cb-mood'), 'style.css 不应再保留 .cb-mood 情绪胶囊样式');
assert(!parserJs.includes('cb-mood') && !parserJs.includes('getMoodVars'), 'parser.js 不应再渲染情绪胶囊或输出情绪变量');
assert(parserJs.includes('function getExpressionState') && parserJs.includes('data-expression'), 'parser.js 必须保留表情解析与 data-expression 属性输出');
console.log('✓ 情绪胶囊移除与 9 类表情系统接口 验证通过');

console.log('\n🎉 视觉红线全部校验通过！');
