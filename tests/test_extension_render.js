const assert = require('assert');
const fs = require('fs');
const path = require('path');
const parser = require('../src/engine/parser.js');

console.log('--- 开始测试插件消息局部渲染与配置生效逻辑 ---');

const testCfg = {
  style_avatarRadius: '25%',
  style_bubbleOpacity: '0.08',
  style_narrationAlign: 'indent',
  style_layoutAlign: 'auto'
};

const testAvatars = {
  '爱丽丝': {
    alias: '爱丽丝',
    displayName: '爱丽丝',
    isUser: false,
    color: '#ff66aa'
  },
  '主角': {
    alias: '主角',
    displayName: '主角',
    isUser: true,
    color: '#33ccff'
  }
};

// 1. 测试 isUserRole 与对齐识别
assert.strictEqual(parser.getAlignClass('user', testCfg, testAvatars), 'cb-right', '默认 user 应靠右');
assert.strictEqual(parser.getAlignClass('我', testCfg, testAvatars), 'cb-right', '默认 "我" 应靠右');
assert.strictEqual(parser.getAlignClass('主角', testCfg, testAvatars), 'cb-right', '配置为 isUser 的角色应靠右');
assert.strictEqual(parser.getAlignClass('爱丽丝', testCfg, testAvatars), 'cb-left', 'NPC 爱丽丝应靠左');
console.log('✓ 角色身份与左右对齐逻辑测试通过');

// 2. 测试角色自定义颜色继承（1.1.1 起回到 HEX 内联方案）
const aliceNode = parser.renderNode(parser.parseLine('爱丽丝(开心):你好啊！'), testCfg, testAvatars);
assert.ok(aliceNode.includes('#ff66aa'), '爱丽丝应使用配置的专属颜色 #ff66aa');
const protagonistNode = parser.renderNode(parser.parseLine('主角(温和):走吧。'), testCfg, testAvatars);
assert.ok(protagonistNode.includes('#33ccff'), '主角应使用配置的专属颜色 #33ccff');
assert.ok(protagonistNode.includes('cb-right'), '主角节点应具有 cb-right 靠右对齐类');
// 名称：第 1 字（.ch）与第 3 字（.cs）都要染色，其余中性
assert.ok(aliceNode.includes('class="ch"') && aliceNode.includes('class="cs"'), '昵称应有 .ch 与 .cs 两个染色字位');
assert.ok((aliceNode.match(/#ff66aa/g) || []).length >= 2, '第 1 字与第 3 字都应染上专属色');
// 气泡底色/描边沿用原算法：底色=浓度、描边=浓度×2.4
assert.ok(/background:rgba\(255,102,170,0\.08\)/.test(aliceNode), '气泡底色应按浓度算成 rgba');
console.log('✓ 角色专属颜色与节点对齐生成测试通过');

// 3. 测试旁白首行缩进
const narrationNode = parser.renderNode(parser.parseLine('阳光透过树梢洒在地面上。'), testCfg, testAvatars);
assert.ok(narrationNode.includes('cb-indent'), '当配置为 indent 时旁白应带有 cb-indent 类');
console.log('✓ 旁白首行缩进配置测试通过');

// 4. 测试 <content> 精确局部提取与周围内容完全隔离
const CONTENT_BLOCK_REGEX = /(?:<p\b[^>]*>\s*)?(?:<now_plot\b[^>]*>|&lt;now_plot\b[^&]*&gt;)?(?:\s*<br\s*\/?>)?\s*(?:<p\b[^>]*>\s*)?(?:<content\b[^>]*>|&lt;content\b[^&]*&gt;)([\s\S]*?)(?:<\/content>|&lt;\/content&gt;)(?:\s*<\/p>)?(?:\s*<br\s*\/?>)?\s*(?:<\/now_plot>|&lt;\/now_plot&gt;)?(?:\s*<\/p>)?/gi;

const rawSample = `
<div class="mes_text">
  <p><think>这是AI的思考过程：需要分析玩家意图...</think></p>
  <p>&lt;now_plot&gt;<br>&lt;content&gt;<br>爱丽丝(开心):终于等到你了！<br>&lt;/content&gt;<br>&lt;/now_plot&gt;</p>
  <p>【系统提示】：获得物品「便当」x1</p>
</div>
`;

const replaced = rawSample.replace(CONTENT_BLOCK_REGEX, function(match, inner) {
  return '<div class="cb-root">REPLACED_BUBBLE</div>';
});

assert.ok(replaced.includes('<think>这是AI的思考过程：需要分析玩家意图...</think>'), '思考链 <think> 应原样保留');
assert.ok(replaced.includes('【系统提示】：获得物品「便当」x1'), '外层后记/提示应原样保留');
assert.ok(replaced.includes('<div class="cb-root">REPLACED_BUBBLE</div>'), '<content> 区域应被精准替换为气泡');
assert.ok(!replaced.includes('&lt;content&gt;'), '原始 content 标签已被替换');
console.log('✓ 局部内容精准隔离与外层思考链保留测试通过');

// 5. 防退化：扩展必须从「聊天原文」取气泡内容，并就地按文本定位替换
//    （酒馆 markdown 会在空行处把 <content> 切成多个 <p>，只看 DOM 会退化成"只渲染第一条"）
const extSrc = fs.readFileSync(path.join(__dirname, '../src/extension/index.js'), 'utf8');
assert.ok(extSrc.includes('getRawMessageText'), '扩展应从聊天原文读取气泡内容');
assert.ok(extSrc.includes('extractContentBlocks'), '扩展应从原文切出 <content> 块');
assert.ok(extSrc.includes('locateContentRange'), '扩展应按文本定位 <content> 区间（兼容空行被切成多段）');
assert.ok(extSrc.includes('buildBlockHtml'), '扩展应逐块渲染气泡');
assert.ok(!/currentRaw\.replace\(regexToUse/.test(extSrc), '扩展不应再把 DOM 上的 <content> 正则替换作为主路径');
assert.ok(extSrc.includes('__dc_triple_click_initialized'), '三击编辑不应与管理面板重复绑定');
assert.ok(extSrc.includes('isForeignElement'), '扩展应识别其它插件插入的元素（占位 div / 已生成的图片）并原样保留');
assert.ok(extSrc.includes('splitByPluginTags'), '扩展应把正文里的插件标签切出来（不当作旁白文本渲染）');
assert.ok(extSrc.includes('makePluginPlaceholder'), '插件标签应生成占位元素（如 <div data-bbi-slot>）');
assert.ok(extSrc.includes('extendRangeOverTrailingPlugins'), '标签写在正文末尾时，占位元素不应被落下造成重复');
assert.ok(extSrc.includes('originalHtmlCache'), '原始 HTML 应缓存在 JS 里，而不是往 DOM 塞隐藏副本');
assert.ok(!extSrc.includes('dc-raw-content'), '扩展不应再往 DOM 写隐藏备份容器（否则插件会找到两份占位元素）');

// 5b. 「启用渲染」开关（1.1.4）：默认开；关掉后不渲染，并把已渲染的楼层还原成原文
assert.ok(/settings\.renderEnabled/.test(extSrc), '扩展应读取并尊重面板的「启用渲染」开关');
assert.ok(/if \(!settings\.enabled \|\| !settings\.renderEnabled/.test(extSrc),
  '渲染入口必须被 renderEnabled 拦住（关掉就不许再动 DOM）');
assert.ok(extSrc.includes('function unrenderAll'), '关掉渲染时应能把已渲染的楼层还原成原文');
assert.ok(/dc:restyle'[\s\S]{0,160}refreshAllMessages/.test(extSrc),
  '样式广播必须走 refreshAllMessages —— 否则关掉开关后已有气泡还原不了');
assert.ok(extSrc.includes('function refreshAllMessages'), '应存在「开则重绘 / 关则还原」的统一入口');

// 6. 防退化：就地替换后必须清掉 <content> 标签行留下的空白（<br> / 空 <p>）
//    现象：气泡上方/下方凭空多出一块空白（脚本版是整体正则替换，所以只有插件版会出现）。
//    真实 DOM 回归见 tests/dom/repro_blank_gap.js（需 jsdom，项目保持零依赖故不接入 run_all）。
assert.ok(extSrc.includes('function pruneEmptyNeighbors'), '应清理插入结果前后的空白残留（pruneEmptyNeighbors）');
assert.ok(extSrc.includes('function isRenderBlank'), '空白判定应独立成 isRenderBlank');
assert.ok(/pruneEmptyNeighbors\(firstInserted, holder\)/.test(extSrc), '替换后应对插入结果调用 pruneEmptyNeighbors');
assert.ok(/BLOCK_TEXT_TAGS\.has\(tag\) && !node\.attributes\.length/.test(extSrc),
  '空白判定必须排除「带属性的块级元素」——其它插件的空占位 div（如 data-bbi-slot）绝不能被删');
assert.ok(/querySelector\('img, canvas, iframe, svg, video, audio, \[data-bbi-slot\], \[data-plugin-slot\]'\)/.test(extSrc),
  '空白判定必须排除含媒体/占位元素的节点');
console.log('✓ 就地替换后清理空白残留，且不误删其它插件的空占位元素');

// 7. 标签设置来自管理面板（不写死任何预设标签），忽略块不得被吞
assert.ok(extSrc.includes('DEFAULT_BUBBLE_TAGS') && extSrc.includes('DEFAULT_IGNORE_TAGS'),
  '渲染标签/忽略标签应有默认值常量（默认 content / 留空）');
assert.ok(/const DEFAULT_BUBBLE_TAGS = 'content'/.test(extSrc), '渲染标签默认应为 content');
assert.ok(/const DEFAULT_IGNORE_TAGS = ''/.test(extSrc), '忽略标签默认应为空（不预设任何第三方标签）');
assert.ok(extSrc.includes('refreshActiveTags'), '每次渲染应从面板配置刷新标签设置');
assert.ok(extSrc.includes('setting_bubbleTags') && extSrc.includes('setting_ignoreTags'),
  '标签设置应读写面板配置键 setting_bubbleTags / setting_ignoreTags');
assert.ok(!/const PROTECTED_SELECTOR/.test(extSrc), '不应再写死 PROTECTED_SELECTOR（改为面板配置的忽略标签）');
assert.ok(!/const BUBBLE_TAGS = \[/.test(extSrc), '不应再写死 BUBBLE_TAGS 常量（改为面板配置）');
assert.ok(!/querySelector\('content'\)/.test(extSrc), '兜底锚点不应写死 querySelector(\'content\')，要遍历当前渲染标签');
assert.ok(extSrc.includes('tagRegexes'), '各处正则应由当前渲染标签动态生成并缓存（单一来源）');
assert.ok(extSrc.includes('hasBoundary'), '“有无气泡块”的判定应走专用无 g 正则（避免 lastIndex 陷阱）');
assert.ok(extSrc.includes('shrinkRangeToAvoidProtected'), '忽略块必须通过收缩区间排除在外，绝不进气泡区间');
assert.ok(extSrc.includes('rangeTouchesNode'), '重叠判定应用 compareBoundaryPoints 自己写，别依赖 intersectsNode 的歧义语义');
assert.ok(/shrunk\.setStartAfter\(last\)/.test(extSrc), '收缩应把区间起点移到最后一个忽略块之后');
assert.ok(extSrc.includes('isTransparentTag'), '当前渲染标签应算透明容器（否则会被当成外来元素克隆）');
assert.ok(extSrc.includes('stripIgnoredTags'), '忽略标签必须在**原文层**剥离（DOM 里可能已无那个标签）');
assert.ok(/stripIgnoredTags\(m\[2\]\)/.test(extSrc), '主路径（原文切块）应剥离忽略标签');
assert.ok(/stripIgnoredTags\(m\[1\]\)/.test(extSrc), 'HTML 兜底路径应剥离忽略标签');
console.log('✓ 渲染标签/忽略标签均可由面板配置，且忽略块不会被吞掉或搬走');

// 8. 防分叉：气泡标记只允许在引擎里存在一份实现
assert.ok(extSrc.includes('BP.buildMessage') && extSrc.includes('BP.buildInfo') && extSrc.includes('BP.buildFx') && extSrc.includes('BP.buildNarration'),
  '插件侧必须调用引擎的共享构造器生成标记');
for (const dup of ['dc-burst-svg', 'dc-info-card', 'dc-fx-wrap', 'dc-avatar-placeholder', 'dc-mood']) {
  assert.ok(!extSrc.includes(dup), '插件侧不应再自己拼气泡标记（发现残留: ' + dup + '）');
}
console.log('✓ 气泡标记只有引擎一处实现（插件侧不再重复拼装，防止再次分叉）');

// 9. 头像只有一个来源（管理面板上传）。1.1.1 起移除了与酒馆原生头像的联动，勿加回来
const avStart = extSrc.indexOf('function resolveAvatarUrl');
const avFn = extSrc.slice(avStart, extSrc.indexOf('\nfunction ', avStart + 10));
assert.ok(avFn.length > 0, '应能找到 resolveAvatarUrl 函数体');
assert.ok(!avFn.includes('.avatar img'), '头像解析不得再回落到消息 DOM 里的酒馆原生头像');
assert.ok(!avFn.includes('/characters/'), '头像解析不得再回落到角色卡封面');
assert.ok(avFn.includes('globalAvatarBlobUrls'), '头像解析只认面板上传的头像（blob URL 缓存）');
assert.ok(/function resolveAvatarUrl\(speakerName,\s*exprId\)/.test(extSrc), 'resolveAvatarUrl 只接受说话人名字与可选表情差分 id（不再需要消息元素与角色数据）');
console.log('✓ 头像只认管理面板上传的那一份（已移除角色卡封面联动）');
// 10. 分隔符 --- 支持：DOM 中 <hr> 不阻断气泡定位，正文 --- 正常渲染为分割线
assert.ok(extSrc.includes('withoutDividers'), 'locateContentRange 应包含剔除分隔符的候选以匹配 DOM <hr>');
assert.ok(extSrc.includes('item.isDivider'), 'buildBlockHtml 应处理 isDivider 节点');
assert.ok(!/FOREIGN_TAGS = new Set\(\[[^\]]*'hr'/.test(extSrc), 'FOREIGN_TAGS 不应包含 hr（避免分割线被当作外部插件元素冗余追加）');
console.log('✓ 分隔符 --- 容错与分割线渲染支持测试通过');

console.log('\n🎉 插件扩展全部核心特性测试通过！');
