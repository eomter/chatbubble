const fs = require('fs');
const panelSrc = fs.readFileSync('src/panel/panel.js', 'utf8');
const styleSrc = fs.readFileSync('src/engine/style.css', 'utf8');
const parserSrc = fs.readFileSync('src/engine/parser.js', 'utf8');

console.log('1. Checking outside click closing removed:');
if (!panelSrc.includes("if (e.target === wrap) wrap.style.display = 'none'") && panelSrc.includes("doc.getElementById('dc-close-btn').onclick = function () { wrap.style.display = 'none'; };")) {
  console.log('✓ Outside click closing removed; only close button closes wrap');
} else {
  console.error('✗ Outside click check failed');
  process.exit(1);
}

console.log('2. Checking unified fx & info controls in panel.js:');
const expectedControls = [
  'dc-fx-align-select',
  'dc-font-fx-bold', 'dc-font-fx-size', 'dc-font-fx-light'
];
expectedControls.forEach(ctrl => {
  if (!panelSrc.includes(ctrl)) {
    console.error('✗ Missing control:', ctrl);
    process.exit(1);
  }
});
if (!panelSrc.includes('dc-info-align-select') && !panelSrc.includes('dc-font-info-size')) {
  console.log('✓ Verified: fx and info are unified into a single control set (no duplicate separate info controls)');
} else {
  console.error('✗ Separate info controls still present in panel.js');
  process.exit(1);
}
if (panelSrc.includes('💥 音效信息对齐') && panelSrc.includes('💥 音效信息')) {
  console.log('✓ Panel labels clearly state unified: 💥 音效信息对齐 / 💥 音效信息');
} else {
  console.error('✗ Unified labels missing in panel.js');
  process.exit(1);
}

console.log('3. Checking theme tokens:');
if (styleSrc.includes('--n-ink: #ffffff') &&
    styleSrc.includes('--n-ink-2: #adadad') &&
    styleSrc.includes('--n-ink-3: #adadad') &&
    styleSrc.includes('--n-sys: #adadad') &&
    styleSrc.includes('--n-ink: #111111') &&
    styleSrc.includes('--n-ink-2: #666666') &&
    styleSrc.includes('--n-sys: #666666') &&
    styleSrc.includes('--n-r: 10px') && styleSrc.includes('--n-bar: 2px') &&
    // 1.1.1 起说话人颜色回到 HEX 内联方案：样式表里不该再有色相变量
    !styleSrc.includes('--cs:') && !styleSrc.includes('--cl:')) {
  console.log('✓ style.css dark & light tokens verified（无色彩倾向纯中性灰阶，说话人颜色已回到 HEX 内联）');
} else {
  console.error('✗ theme tokens in style.css not matching expectations');
  process.exit(1);
}

console.log('4. Checking burst level font size unification:');
if (!styleSrc.includes('font-size: 18px') && !styleSrc.includes('font-size: 20px') &&
    styleSrc.includes('font-size: var(--cb-font-fx, 15px)') &&
    styleSrc.includes('calc(var(--cb-font-fx, 15px) * 1.1333)') &&
    styleSrc.includes('calc(var(--cb-font-fx, 15px) * 1.2667)')) {
  console.log('✓ Burst levels 1/2/3 font-size hardcoding removed, unified to --cb-font-fx (15/17/19)');
} else {
  console.error('✗ Burst level font sizes still present');
  process.exit(1);
}

console.log('5. Checking CJK shift is 5px (1.1.1 起恢复为必须保留):');
if (styleSrc.includes('translate(5px, -0.5px)') && parserSrc.includes('cb-cjk-shift')) {
  console.log('✓ 全角标点重心补偿 5px 保留（样式与标记都在）');
} else {
  console.error('✗ 全角标点重心补偿缺失（style.css 的 translate(5px,-0.5px) 或 parser.js 的 cb-cjk-shift）');
  process.exit(1);
}

console.log('6. Checking triple click title & explanation:');
if (panelSrc.includes('✏️ 三击编辑') && !panelSrc.includes('在消息文本上连击 3 次快速呼出酒馆原生编辑框')) {
  console.log('✓ Renamed to 三击编辑 and explanation removed');
} else {
  console.error('✗ Triple click edit naming / explanation check failed');
  process.exit(1);
}

console.log('7. Checking 圆角总控 + 旧值迁移:');
if (panelSrc.includes('min="0" max="24" value="10"') &&
    panelSrc.includes('function migrateVisualDefaults') &&
    panelSrc.includes("MIG_KEY = 'style_designRev'")) {
  console.log('✓ 圆角已改为 px 总控（0~24，默认 10），并带一次性迁移');
} else {
  console.error('✗ 圆角总控 / 迁移函数缺失');
  process.exit(1);
}

console.log('8. Checking info-head, info-foot scaling and neutral coloring:');
if (styleSrc.includes('calc(var(--cb-font-info, 16px) / 1.2667)') &&
    styleSrc.includes('width: 1.25em') &&
    styleSrc.includes('color: var(--n-ink-2)')) {
  console.log('✓ 便签头部标题与落款按 3 级音效系数（/ 1.2667）缩小，信封图标跟随 em 联动，字色统一按内心话变灰处理');
} else {
  console.error('✗ 便签头部与落款系数缩放或中性灰配置缺失');
  process.exit(1);
}

console.log('9. Checking 全局字体 / 启用渲染（1.1.4）:');
if (panelSrc.includes('id="dc-font-mode"') &&
    panelSrc.includes('id="dc-font-url"') &&
    panelSrc.includes('id="dc-font-file-input"') &&
    panelSrc.includes('id="dc-font-clear-btn"') &&
    panelSrc.includes('function applyFontByMode') &&
    // 精简后的来源下拉只有 在线 / 本地；「跟随默认」已移除（留空即默认）
    panelSrc.includes('<option value="online">') &&
    panelSrc.includes('<option value="local">') &&
    !panelSrc.includes('<option value="default">') &&
    panelSrc.includes('id="dc-render-enabled"') &&
    panelSrc.includes("'setting_renderEnabled'") &&
    // 位置要求：全局字体在「字体配置」最顶部；启用渲染在「三击编辑」下面
    panelSrc.indexOf('🔠 全局字体') > -1 &&
    panelSrc.indexOf('🔠 全局字体') < panelSrc.indexOf('📜 旁白字体') &&
    panelSrc.indexOf('👀 启用渲染') > panelSrc.indexOf('✏️ 三击编辑')) {
  console.log('✓ 字体配置顶部有全局字体（在线/本地下拉 + 右侧对应控件 + 清除），其它功能的三击编辑下面有启用渲染开关');
} else {
  console.error('✗ 全局字体 / 启用渲染开关缺失，或位置/精简形态不对');
  process.exit(1);
}

console.log('10. Checking IndexedDB 版本一致性（防 VersionError）:');
const parserVer = (parserSrc.match(/var DB_VERSION = (\d+);/) || [])[1];
const panelVer = (panelSrc.match(/var DB_VERSION = (\d+);/) || [])[1];
const bothHaveStores = (src) =>
  src.includes('createObjectStore(ST_AV') && src.includes('createObjectStore(ST_CF') && src.includes('createObjectStore(ST_FT');
if (parserVer && panelVer && parserVer === panelVer && bothHaveStores(parserSrc) && bothHaveStores(panelSrc)) {
  console.log(`✓ parser 与 panel 的 DB_VERSION 都是 v${parserVer}，且两边都能补齐 avatars/config/fonts 三个仓库`);
} else {
  console.error('✗ IndexedDB 版本不一致或仓库补齐缺失 —— 会让头像全部读不出来', { parserVer, panelVer });
  process.exit(1);
}

console.log('\n🎉 All unification tests passed 100%!');
