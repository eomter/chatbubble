const assert = require('assert');
const fs = require('fs');
const path = require('path');

const base = path.join(__dirname, '..') + '/';
// 脚本版自 1.0.1 起暂停维护，其正则/助手脚本产物已移出仓库，归档在 chatbubble-archive/ 下
const scriptArchive = path.join(base, '..', 'chatbubble-archive', 'change record', 'script (pause)') + '/';

console.log('--- 开始测试管理面板滚动条与溢出约束配置 ---');

const panelJs = fs.readFileSync(base + 'src/panel/panel.js', 'utf8');

// 1. 检查面板盒与子模态框 min-height: 0
assert(panelJs.includes('#dc-panel-box') && panelJs.includes('min-height: 0 !important;'), 'dc-panel-box 必须包含 min-height: 0 !important;');
assert(panelJs.includes('#dc-sub-box') && panelJs.includes('min-height: 0 !important;'), 'dc-sub-box 必须包含 min-height: 0 !important;');

assert(panelJs.includes('.dc-p-content {') && panelJs.includes('max-height: calc(85vh - 90px) !important;'), '.dc-p-content 必须具备 max-height 计算约束');
assert(panelJs.includes('.dc-p-content') && panelJs.includes('overflow-y: scroll !important;') && panelJs.includes('scrollbar-gutter: stable !important;'), '.dc-p-content 必须具备 overflow-y: scroll 与 scrollbar-gutter: stable 防止滚动条挤占内容');
assert(panelJs.includes('.dc-p-content > *') && panelJs.includes('flex-shrink: 0 !important;'), '.dc-p-content 子项必须设置 flex-shrink: 0 防止被弹性盒压缩');

// 3. 检查自定义滚动条样式 (Webkit + Firefox 标准)
assert(panelJs.includes('.dc-p-content::-webkit-scrollbar'), '.dc-p-content 必须包含 webkit-scrollbar 样式');
assert(panelJs.includes('.dc-p-content::-webkit-scrollbar-thumb'), '.dc-p-content 必须包含 webkit-scrollbar-thumb 样式');
assert(panelJs.includes('scrollbar-width: thin !important;'), '必须支持标准 Firefox thin 滚动条');
assert(panelJs.includes('.dc-sub-content::-webkit-scrollbar'), '.dc-sub-content 必须包含 webkit-scrollbar 样式');

// 4. 检查构建产物与 src 同步（仓库根 index.js 即扩展产物）
const distExt = fs.readFileSync(base + 'index.js', 'utf8');
assert(distExt.includes('.dc-p-content::-webkit-scrollbar'), '根目录 index.js 必须同步更新滚动条样式');

// 归档的脚本版制品（已暂停维护，仅在归档存在时校验）
const assistantArchivePath = scriptArchive + '酒馆助手脚本-气泡渲染管理.json';
if (fs.existsSync(assistantArchivePath)) {
  const distAssistant = JSON.parse(fs.readFileSync(assistantArchivePath, 'utf8'));
  assert(distAssistant.content.includes('.dc-p-content::-webkit-scrollbar'), '归档助手脚本必须同步更新滚动条样式');
} else {
  console.log('· 归档的助手脚本不存在，跳过该项校验（脚本版已暂停维护）');
}

// 5. 「其它功能」抽屉：渲染标签 / 忽略标签两个设置项（含说明文案与配置键）
assert(panelJs.includes("id=\"dc-fold-other-btn\""), '应有独立的「其它功能」抽屉');
assert(panelJs.includes('其它功能'), '抽屉标题应为「其它功能」');
assert(panelJs.includes("id=\"dc-fold-other-body\""), '「其它功能」抽屉应有可折叠主体');
assert(panelJs.includes("id=\"dc-bubble-tags\""), '应有「渲染标签」输入框');
assert(panelJs.includes("id=\"dc-ignore-tags\""), '应有「忽略标签」输入框');
assert(!panelJs.includes('dc-hint'), '面板内小字说明 (.dc-hint) 应已全部移除');
assert(
  (panelJs.includes("setConfigVal('setting_bubbleTags'") || panelJs.includes("setupTagInput('dc-bubble-tags', 'dc-bubble-tags-box', 'dc-bubble-tags-add-btn', 'setting_bubbleTags'")) &&
  (panelJs.includes("setConfigVal('setting_ignoreTags'") || panelJs.includes("setupTagInput('dc-ignore-tags', 'dc-ignore-tags-box', 'dc-ignore-tags-add-btn', 'setting_ignoreTags'")),
  '两个设置项应写入 setting_bubbleTags / setting_ignoreTags');
assert(panelJs.includes('.dc-toggle-btn') && panelJs.includes('.dc-tag-chip') && panelJs.includes('id="dc-tag-modal"'), '开关应使用统一圆角切换按钮，标签应使用胶囊样式 + 弹窗添加');

// 6. 三击编辑应搬进「其它功能」抽屉，且排在「渲染标签」之上
{
  const iOther = panelJs.indexOf('dc-fold-other-body');
  const iTriple = panelJs.indexOf('dc-triple-click-edit');
  const iBubble = panelJs.indexOf('dc-bubble-tags');
  const iLayoutBody = panelJs.indexOf('dc-fold-layout-body');
  const iFontBody = panelJs.indexOf('dc-fold-font-body');
  assert(iOther > 0 && iTriple > iOther && iBubble > iTriple,
    '「三击编辑」应位于「其它功能」抽屉内、且排在「渲染标签」之上');
  assert(!(iTriple > iLayoutBody && iTriple < iFontBody),
    '「三击编辑」不应再留在「布局样式」抽屉里');
}

// 7. 面板装载绝不能被任何前置异步步骤门控，且视觉迁移不许待在交互路径上
//    教训 A：曾把 loadGlobalConfigUI 挂在视觉迁移之后 → 一旦那条链路不结算，整个面板就一直显示
//            HTML 里的默认值（"面板里没打勾 / 滑条都在默认位"，但引擎按已存的值照常工作）。
//    教训 B：曾把视觉迁移放在面板打开时跑 → 它是 8 次连续读写，用户刚改的值会被它随后盖掉
//            （手机端最容易撞上，表现为"改了不生效 / 保存不了"）。
{
  assert(panelJs.includes('function loadPanelConfig'),
    '应有独立的 loadPanelConfig：无条件装载');
  const lpStart = panelJs.indexOf('function loadPanelConfig');
  const lpBody = panelJs.slice(lpStart, panelJs.indexOf('\n  function ', lpStart + 10));
  assert(lpBody.includes('loadGlobalConfigUI()'), 'loadPanelConfig 必须调用 loadGlobalConfigUI()');
  assert(!lpBody.includes('migrateVisualDefaults'),
    '视觉迁移不得出现在面板装载路径里（会盖掉用户刚改的值）');

  const opStart = panelJs.indexOf('function openPanel');
  const opBody = panelJs.slice(opStart, panelJs.indexOf('\n  function ', opStart + 10));
  assert(opBody.includes('loadPanelConfig()'), 'openPanel 必须调用 loadPanelConfig()');
  assert(!/migrateVisualDefaults\(\)\s*\.then/.test(opBody), 'openPanel 不得把装载挂在迁移之后');
  assert(!opBody.includes('migrateVisualDefaults'), 'openPanel 不得直接跑视觉迁移');

  // 迁移只允许在脚本加载末尾跑一次
  const migCalls = panelJs.split('migrateVisualDefaults()').length - 1;
  assert(migCalls === 2, 'migrateVisualDefaults 应只有「定义 + 加载时调用一次」两处出现，实为 ' + migCalls);
  const tailIdx = panelJs.lastIndexOf('migrateVisualDefaults()');
  assert(tailIdx > panelJs.lastIndexOf('initTripleClickGlobalListener();'),
    '视觉迁移必须在脚本末尾（加载时）跑，而不是在面板交互路径里');
}

console.log('✓ 面板与弹窗 flexbox 约束 (min-height: 0) 验证通过');
console.log('✓ 内容区域高度约束 (max-height: calc(...)) 与滚动触发机制验证通过');
console.log('✓ Discord 风格精致滚动条样式 (WebKit / Gecko) 验证通过');
console.log('✓ 构建产物完全同步验证通过');
console.log('\n🎉 所有滚动条与视口约束测试顺利通过！');
