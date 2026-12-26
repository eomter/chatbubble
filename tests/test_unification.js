const fs = require('fs');
const panelSrc = fs.readFileSync('src/panel/panel.js', 'utf8');
const styleSrc = fs.readFileSync('src/engine/style.css', 'utf8');
const parserSrc = fs.readFileSync('src/engine/parser.js', 'utf8');

console.log('1. Checking outside click closing removed & close triggers restyle:');
if (!panelSrc.includes("if (e.target === wrap) wrap.style.display = 'none'") &&
    /dc-close-btn'\)\.onclick = function \(\) \{\s*wrap\.style\.display = 'none';\s*triggerRestyle\(false\);\s*\};/.test(panelSrc)) {
  console.log('✓ Outside click closing removed; close button closes wrap and triggers restyle');
} else {
  console.error('✗ Close button check failed');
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
if (panelSrc.includes('音效信息对齐') && panelSrc.includes('音效信息')) {
  console.log('✓ Panel labels clearly state unified: 音效信息对齐 / 音效信息');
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
if (panelSrc.includes('三击编辑') && !panelSrc.includes('在消息文本上连击 3 次快速呼出酒馆原生编辑框')) {
  console.log('✓ Renamed to 三击编辑 and explanation removed');
} else {
  console.error('✗ Triple click edit naming / explanation check failed');
  process.exit(1);
}

console.log('7. Checking 头像圆角（0%~50%）+ 旧值迁移 + 下拉箭头:');
if (panelSrc.includes('min="0" max="50" value="25"') &&
    panelSrc.includes('>头像圆角<') &&
    panelSrc.includes('function migrateVisualDefaults') &&
    panelSrc.includes("MIG_KEY = 'style_designRev'") &&
    /\.dc-select \{[^}]*background-image: url\("data:image\/svg\+xml/.test(panelSrc)) {
  console.log('✓ 头像圆角已独立为 0%~50%（默认 25%），且 .dc-select 内置自定义 SVG 下拉箭头');
} else {
  console.error('✗ 头像圆角 / 迁移函数 / 下拉箭头缺失');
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
    panelSrc.indexOf('全局字体') > -1 &&
    panelSrc.indexOf('全局字体') < panelSrc.indexOf('旁白字体') &&
    panelSrc.indexOf('启用渲染') > panelSrc.indexOf('三击编辑')) {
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

console.log('11. Checking 头像缩放滑条位置与 CSS 变量联动:');
const scaleIdx = panelSrc.indexOf('id="dc-avatar-scale-slider"');
const radiusIdx = panelSrc.indexOf('id="dc-radius-slider"');
if (scaleIdx > -1 && radiusIdx > -1 && scaleIdx < radiusIdx &&
    panelSrc.includes('min="100" max="150" value="100"') &&
    panelSrc.includes("'style_avatarScale'") &&
    styleSrc.includes('--cb-avatar-size: 44px') &&
    parserSrc.includes('--cb-avatar-size')) {
  console.log('✓ 头像缩放滑条（100%~150%）位于圆角调节上方，并与 --cb-avatar-size 联动');
} else {
  console.error('✗ 头像缩放滑条缺失、位置不对或未与样式联动');
  process.exit(1);
}

console.log('12. Checking 默认头像分类「静」与 2×4 表情差分抽屉栏:');
const chooseBtnIdx = panelSrc.indexOf('id="dc-choose-img-btn"');
const exprDrawerIdx = panelSrc.indexOf('id="dc-expr-fold-btn"');
const exprGridMatches = panelSrc.match(/data-expr-id="/g) || [];
if (chooseBtnIdx > -1 && exprDrawerIdx > chooseBtnIdx &&
    panelSrc.includes('>裁剪头像<') &&
    panelSrc.includes('>一键导入<') &&
    panelSrc.includes('grid-template-columns: repeat(4, minmax(0, 1fr))') &&
    panelSrc.includes('EXPR_DIFF_LIST') &&
    parserSrc.includes("var DEFAULT_EXPRESSION = { id: 'calm', name: '静' }")) {
  console.log('✓ 默认分类已标为「静」，选择按钮下方有 2×4 表情差分抽屉栏，引擎默认兜底「静」(calm)');
} else {
  console.error('✗ 默认分类「静」或 2×4 表情差分抽屉栏校验失败', { chooseBtnIdx, exprDrawerIdx, exprGridMatches: exprGridMatches.length });
  process.exit(1);
}

console.log('13. Checking 1:1 九宫格表情差分裁切（替代 ZIP 一键导入）:');
const gridBtnIdx = panelSrc.indexOf('id="dc-expr-grid-btn"');
const gridModalIdx = panelSrc.indexOf('id="dc-grid-crop-modal"');
if (gridBtnIdx > -1 && gridModalIdx > -1 &&
    panelSrc.includes('function openGridCropper') &&
    panelSrc.includes('function drawGridCropCanvas') &&
    panelSrc.includes('function setupGridCropperEvents') &&
    panelSrc.includes('GRID_CROP_SLOTS') &&
    !panelSrc.includes('parseZipEntries') &&
    !panelSrc.includes('importExpressionsFromZip') &&
    /GRID_CROP_SLOTS = \[\s*\{\s*id:\s*'calm',\s*name:\s*'静'\s*\}/.test(panelSrc)) {
  console.log('✓ 已替换为 1:1 九宫格裁切（静在第一格，支持缩放/拖拽/格距内缩），ZIP 代码已清空');
} else {
  console.error('✗ 九宫格裁切校验失败或仍有 ZIP 代码残留');
  process.exit(1);
}

console.log('14. Checking 统一刷新机制（仅点 🔄 或关闭面板时刷新）:');
const extSrc = fs.readFileSync('src/extension/index.js', 'utf8');
const themeHandler = panelSrc.slice(panelSrc.indexOf("var themeBtn ="), panelSrc.indexOf("var refreshBtn ="));
const fontHandler = panelSrc.slice(panelSrc.indexOf("var fontModeSel ="), panelSrc.indexOf("var renderEnabledChk ="));
const renderChkHandler = panelSrc.slice(panelSrc.indexOf("var renderEnabledChk ="), panelSrc.indexOf("setupCropperEvents();"));
if (!themeHandler.includes('triggerRestyle') &&
    !fontHandler.includes('triggerRestyle') &&
    !renderChkHandler.includes('triggerRestyle') &&
    panelSrc.includes('function flushPendingFontUrl') &&
    /if \(e\.key === 'dc_restyle_trigger'\)/.test(extSrc) &&
    !extSrc.includes("e.key === 'dc_config_meta'")) {
  console.log('✓ 主题/全局字体/启用渲染不再即时重绘，统一由 🔄 或关面板触发，且跨标签页不再误重绘');
} else {
  console.error('✗ 统一刷新机制校验失败');
  process.exit(1);
}

console.log('15. Checking 面板列表标题统一与重开状态同步:');
const openPanelStart = panelSrc.indexOf('function openPanel()');
const openPanelBody = panelSrc.slice(openPanelStart, panelSrc.indexOf('\n  function ', openPanelStart + 10));
if (panelSrc.includes("已配置角色列表（点击可修改）") &&
    panelSrc.includes("已配置用户列表（点击可修改）") &&
    !panelSrc.includes('已配置 NPC 角色列表') &&
    !panelSrc.includes('已配置用户角色列表') &&
    !panelSrc.includes('已配置列表（点击卡片进入修改）') &&
    openPanelBody.includes('editCharState.isUserMode = false;')) {
  console.log('✓ 列表标题已统一为两套文案，且重开面板时重置 isUserMode 防止 Tab 与内容错位');
} else {
  console.error('✗ 面板列表标题或重开状态同步校验失败');
  process.exit(1);
}

console.log('16. Checking 内置世界书、差分提示词与「规则配置」双抽屉:');
const buildSrc = fs.readFileSync('build.js', 'utf8');
const extSrc2 = fs.readFileSync('src/extension/index.js', 'utf8');
const bundleSrc = fs.readFileSync('index.js', 'utf8');
if (buildSrc.includes('__CB_DEFAULT_WORLDINFO_PROMPT__') &&
    buildSrc.includes('__CB_DEFAULT_EXPR_PROMPT__') &&
    bundleSrc.includes('window.__CB_DEFAULT_WORLDINFO_PROMPT__') &&
    bundleSrc.includes('window.__CB_DEFAULT_EXPR_PROMPT__') &&
    extSrc2.includes('async function importBubbleWorldInfo') &&
    extSrc2.includes('window.__cb_importWorldInfo = importBubbleWorldInfo') &&
    panelSrc.includes('id="dc-tab-btn-rules"') &&
    panelSrc.includes('>规则配置<') &&
    panelSrc.includes('id="dc-fold-rule-btn"') &&
    panelSrc.includes('class="dc-expr-drawer-body dc-hidden" id="dc-fold-rule-body"') &&
    panelSrc.includes('id="dc-fold-expr-prompt-btn"') &&
    panelSrc.includes('class="dc-expr-drawer-body dc-hidden" id="dc-fold-expr-prompt-body"') &&
    panelSrc.includes('id="dc-rule-prompt-textarea"') &&
    panelSrc.includes('id="dc-rule-reset-btn"') &&
    panelSrc.includes('id="dc-rule-import-btn"') &&
    panelSrc.includes('id="dc-expr-prompt-textarea"') &&
    panelSrc.includes('id="dc-expr-prompt-reset-btn"') &&
    panelSrc.includes('id="dc-expr-prompt-copy-btn"') &&
    panelSrc.includes('>一键复制<')) {
  console.log('✓ 内置世界书规则与差分提示词已打包进产物，「规则配置」双抽屉（默认收起）校验通过');
} else {
  console.error('✗ 内置世界书、差分提示词或「规则配置」双抽屉校验失败');
  process.exit(1);
}

console.log('\n🎉 All unification tests passed 100%!');
