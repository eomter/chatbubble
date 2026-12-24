const {
  parseLine,
  getExpressionState,
  renderContentText,
  extractSourceText,
  processText,
  renderNode,
  applyGlobalStyles
} = require('../src/engine/parser.js');

console.log('--- 开始测试更新后的 parser.js (9类表情简化格式版) ---');

// 1. 标准半角对白测试
const test1 = '月野绫(静):晚上好呢，非白君。';
const res1 = parseLine(test1);
if (res1 && res1.isBubble && !res1.isThought && res1.name === '月野绫' && res1.expression === '静' && res1.expressionId === 'calm' && res1.text === '晚上好呢，非白君。') {
  console.log('✓ 半角标准对白格式解析通过');
} else {
  console.error('✗ 半角标准对白格式解析失败', res1);
  process.exit(1);
}

// 2. 全角标点对白容错测试
const test2 = '月野绫（喜）：晚上好呢，非白君。';
const res2 = parseLine(test2);
if (res2 && res2.isBubble && !res2.isThought && res2.name === '月野绫' && res2.expression === '喜' && res2.expressionId === 'joy' && res2.text === '晚上好呢，非白君。') {
  console.log('✓ 全角标点对白容错解析通过');
} else {
  console.error('✗ 全角标点对白容错解析失败', res2);
  process.exit(1);
}

// 3. 内心 OS 双冒号测试（半角 & 全角）
const test3 = '非白(恐)::心跳得好快……难道露馅了？';
const res3 = parseLine(test3);
if (res3 && res3.isBubble && res3.isThought && res3.name === '非白' && res3.expression === '恐' && res3.expressionId === 'fear' && res3.text === '心跳得好快……难道露馅了？') {
  const thoughtHtml = renderContentText(res3.text, res3.isThought);
  if (thoughtHtml.includes('cb-thought') && thoughtHtml.includes('心跳得好快……难道露馅了？')) {
    console.log('✓ 内心 OS 双冒号解析与渲染通过');
  } else {
    console.error('✗ 内心 OS 渲染失败', thoughtHtml);
    process.exit(1);
  }
} else {
  console.error('✗ 内心 OS 解析失败', res3);
  process.exit(1);
}

// 4. 音效与环境冲击测试 (各种括号、无#、Markdown加粗、全角等)
const fxTests = [
  { raw: '[#咔嚓]', lvl: 1, text: '咔嚓' },
  { raw: '[##咚咚]', lvl: 2, text: '咚咚' },
  { raw: '[###剧烈爆炸]', lvl: 3, text: '剧烈爆炸' },
  { raw: '[轻微触碰]', lvl: 1, text: '轻微触碰' },
  { raw: '【#咔哒】', lvl: 1, text: '咔哒' },
  { raw: '［##轰鸣］', lvl: 2, text: '轰鸣' },
  { raw: '**[#咔嗒]**', lvl: 1, text: '咔嗒' }
];
fxTests.forEach(fx => {
  const res = parseLine(fx.raw);
  if (res && res.isFx && res.level === fx.lvl && res.text === fx.text) {
    console.log(`✓ 音效 Level ${fx.lvl} [${fx.raw}] 解析通过 (识别为: ${res.text})`);
  } else {
    console.error(`✗ 音效解析失败`, fx, res);
    process.exit(1);
  }
});

// 5. 普通旁白解析测试
const testNarration = '门外突然传来一阵急促的叩门声，打断了房间里的宁静。';
const resNarr = parseLine(testNarration);
if (resNarr && !resNarr.isBubble && !resNarr.isFx && resNarr.text === testNarration) {
  console.log('✓ 普通旁白解析通过');
} else {
  console.error('✗ 普通旁白解析失败', resNarr);
  process.exit(1);
}

// 6. 9 类单字表情精确匹配测试
const validExpressions = [
  ['喜', 'joy'], ['怒', 'anger'], ['羞', 'shy'], ['忧', 'worry'], ['思', 'thought'],
  ['悲', 'sadness'], ['恐', 'fear'], ['惊', 'surprise'], ['静', 'calm']
];
validExpressions.forEach(([expr, id]) => {
  const st = getExpressionState(expr);
  if (!st || st.id !== id || st.name !== expr) {
    console.error(`✗ 表情【${expr}】映射失败`, st);
    process.exit(1);
  }
});
console.log('✓ 9 类单字表情（喜怒羞忧思悲恐惊静）全部正确识别与映射');
// 7. 规则外表情兜底测试（自动兜底为默认表情「静」/ calm）
const invalidExprs = ['温和', '忐忑不安', '奥特曼变身', ''];
invalidExprs.forEach(expr => {
  const st = getExpressionState(expr);
  if (!st || st.id !== 'calm' || st.name !== '静') {
    console.error(`✗ 非法表情【${expr}】未兜底为默认「静」`, st);
    process.exit(1);
  }
});
const invalidLine = parseLine('月野绫(温和):晚上好。');
if (!invalidLine || !invalidLine.isBubble || invalidLine.expression !== '静' || invalidLine.expressionId !== 'calm') {
  console.error('✗ 非法表情对白行兜底解析失败', invalidLine);
  process.exit(1);
}
console.log('✓ 规则外表情兜底通过（自动兜底为默认表情「静」/ calm）');

// 8. 信息/短讯/通讯便签测试 (含新格式 [发送者(类型):正文] 与旧格式兼容)
const infoTests = [
  { raw: '[路人(信息):今天天气真好，今晚要不要一起去吃烤肉？]', sender: '路人', type: '信息', text: '今天天气真好，今晚要不要一起去吃烤肉？' },
  { raw: '[林警官(短信):今晚行动取消，目标已转移。]', sender: '林警官', type: '短信', text: '今晚行动取消，目标已转移。' },
  { raw: '【神秘人（便签）：密码0721】', sender: '神秘人', type: '便签', text: '密码0721' },
  { raw: '[短信:你现在在哪？]', sender: '', type: '短信', text: '你现在在哪？' },
  { raw: '[未接来电:林警官 (2次)]', sender: '', type: '未接来电', text: '林警官 (2次)' }
];
infoTests.forEach(it => {
  const res = parseLine(it.raw);
  if (res && res.isInfo && res.sender === it.sender && res.infoType === it.type && res.text === it.text) {
    console.log(`✓ 信息便签 [${it.raw}] 解析通过 (发送者: "${res.sender}", 类型: "${res.infoType}", 内容: "${res.text}")`);
  } else {
    console.error(`✗ 信息便签解析失败`, it, res);
    process.exit(1);
  }
});

// 9. 独立头像发言渲染测试（确保每条发言保留独立完整头像与结构，为后续 9 情绪差分表情接入提供基础）
const dummyRoot = {
  innerHTML: '',
  dataset: {},
  querySelectorAll: function() { return []; }
};
const chatInput = {
  value: [
    '月野绫(静):晚上好。',
    '月野绫(思):怎么不说话呢？',
    '月野绫(温和):是在想别的事情吗？',
    '[#咔哒]',
    '月野绫(喜):请喝茶吧。'
  ].join('\n')
};
processText(dummyRoot, chatInput, {}, {});
const rendered = dummyRoot.innerHTML;
if (!rendered.includes('border:1.3px solid')) {
  console.error('✗ 对白气泡 1.3px 实线边框断言失败', rendered);
  process.exit(1);
}
if (rendered.includes('cb-mood')) {
  console.error('✗ 已移除情绪胶囊，不应再渲染 cb-mood', rendered);
  process.exit(1);
}
if (!rendered.includes('data-expression="calm"') || !rendered.includes('data-expression="thought"') || !rendered.includes('data-expression="joy"')) {
  console.error('✗ 合法表情未写入 data-expression 属性', rendered);
  process.exit(1);
}
const calmMatches = rendered.match(/data-expression="calm"/g) || [];
if (calmMatches.length !== 2) {
  console.error('✗ 未收录词未兜底为 data-expression="calm"（应出现 2 次：静 + 温和）', calmMatches);
  process.exit(1);
}
console.log('✓ 独立头像渲染、无情绪胶囊、乱输出兜底 calm 及 data-expression 写入验证通过');
// 10. 方案 F 信息便签 DOM 渲染测试
const dummyInfoRoot = {
  innerHTML: '',
  dataset: {},
  querySelectorAll: function() { return []; }
};
const infoChatInput = {
  value: '[路人(信息):今天天气真好，今晚要不要一起去吃烤肉？]'
};
processText(dummyInfoRoot, infoChatInput, {}, {});
const infoRendered = dummyInfoRoot.innerHTML;
if (infoRendered.includes('info-card') &&
    infoRendered.includes('info-head') &&
    infoRendered.includes('info-body') &&
    infoRendered.includes('info-foot') &&
    infoRendered.includes('今天天气真好') &&
    infoRendered.includes('-- 路人')) {
  console.log('✓ 方案 F 信息便签 DOM 渲染测试通过 (.info-card 三段式结构完整)');
} else {
  console.error('✗ 方案 F 信息便签 DOM 渲染测试失败', infoRendered);
  process.exit(1);
}

// 11. HTML 多段落与对白智能分行提取测试
const htmlParagraphInput = '<p>月野绫(温和):第一句台词。</p><p>非白(惊讶):第二句台词！</p><p>[林警官(短信):行动取消]</p>';
const cleaned = extractSourceText(htmlParagraphInput);
const splitLines = cleaned.split('\n').map(s => s.trim()).filter(Boolean);
if (splitLines.length === 3 &&
    splitLines[0].includes('月野绫') &&
    splitLines[1].includes('非白') &&
    splitLines[2].includes('林警官')) {
  console.log('✓ HTML 多段落与对白智能分行提取测试通过 (共正确切分 3 句完整对话)');
} else {
  console.error('✗ HTML 多段落分行提取失败', splitLines);
  process.exit(1);
}

// 12. 内心话 ☁ 云朵着色 = 0.30 + 2.0 × 浓度（封顶 1）；气泡边框 = 浓度 × 2.4
//    1.1.3 起底托改为**实心 page 色圆片 + 1px 发丝线**（结构不随浓度变，见 style.css）：
//    云朵形状靠底托兜住，浓度只负责颜色深浅 —— 低浓度时也不会淡成幽灵云。
//    ⚠️ 0.30 是**成心设计的截距**，不是当年那个"偷偷加的最低保底"：它写死在公式里，
//       且浓度 ≤ 0 时整个徽章仍不渲染（"不喜欢就关掉"这条没丢）。
function renderThoughtHtml(opacity) {
  const root = { innerHTML: '', dataset: {}, querySelectorAll: function () { return []; } };
  processText(root, { value: '非白(沉思)::这是一段内心独白。' }, { style_bubbleOpacity: opacity }, {});
  return root.innerHTML;
}
// 从渲染结果里抠出：气泡虚线边框 / 云朵路径的填充与描边
// 注意：只锚定 "fill=… stroke=…"，故意不锚 stroke-width —— 描边宽度会随设计调整，
// 不该连累这条"颜色必须吻合"的断言（宽度另有 style.css 与人工检查负责）。
// 2026-11-04：原先还有个独立的 <circle> 小圆（半透明叠加后会显成一个更浓的圆点），已删除，
// 所以这里不再提取 dot，也不再断言它和云朵同色。
function extractThoughtColors(html) {
  const path = html.match(/fill="(rgba\([^)]+\))" stroke="(rgba\([^)]+\))"/) || [];
  return {
    border: (html.match(/border:1\.3px dashed (rgba\([^)]+\)) !important/) || [])[1] || '',
    cloudFill: path[1] || '',
    cloudStroke: path[2] || ''
  };
}
function rgbaAlpha(s) {
  const m = String(s).match(/rgba\([^)]+,([\d.]+)\)/);
  return m ? parseFloat(m[1]) : NaN;
}
const cloudAlpha = (op) => Math.min(1, 0.30 + 2.0 * op);
const thoughtHtml18 = renderThoughtHtml('0.18');
const thoughtColors18 = extractThoughtColors(thoughtHtml18);
const thoughtHtml05 = renderThoughtHtml('0.05');
const thoughtColors05 = extractThoughtColors(thoughtHtml05);
const thoughtHtmlZero = renderThoughtHtml('0');
const near = (a, b) => Math.abs(a - b) < 1e-9;
if (thoughtHtml18.includes('cb-badge-plate') &&
    thoughtHtml18.includes('border:1.3px dashed') &&
    near(rgbaAlpha(thoughtColors18.border), 0.18 * 2.4) &&
    near(rgbaAlpha(thoughtColors18.cloudFill), cloudAlpha(0.18)) &&
    thoughtColors18.cloudFill === thoughtColors18.cloudStroke &&
    near(rgbaAlpha(thoughtColors05.border), 0.05 * 2.4) &&
    near(rgbaAlpha(thoughtColors05.cloudFill), cloudAlpha(0.05)) &&
    // 底托改为结构着色：不得再内联 border/background，也不再需要 SVG 里的 --n-page 遮罩层
    thoughtHtml18.includes('<span class="cb-badge-plate">') &&
    !thoughtHtml18.includes('var(--n-page') &&
    // 2026-11-04：徽章里不得再出现独立的 <circle>（半透明叠色会显成一个更浓的圆点）
    !/<circle\b/.test(thoughtHtml18) &&
    !thoughtHtmlZero.includes('cb-badge-plate') &&
    thoughtHtmlZero.includes('border:1.3px dashed rgba(74,222,128,0) ')) {
  console.log('✓ 内心话 ☁ 云朵 = 0.30+2.0×浓度、边框 = 浓度×2.4（0.18/0.05 精确吻合，0 档徽章整体消失）测试通过');
} else {
  console.error('✗ 内心话气泡 ☁ 动态底色测试失败', { at018: thoughtColors18, at005: thoughtColors05, htmlZero: thoughtHtmlZero.slice(0, 400) });
  process.exit(1);
}

// 13. 手动切换主题模式测试（按钮驱动，废除自动跟随，验证 style_themeMode 控制类名与样式）
const mockRoot = {
  classList: {
    classes: new Set(['cb-root']),
    contains(c) { return this.classes.has(c); },
    add(c) { this.classes.add(c); },
    remove(c) { this.classes.delete(c); }
  },
  style: {
    props: {},
    setProperty(k, v) { this.props[k] = v; }
  }
};

// 默认/dark 配置
applyGlobalStyles({ style_themeMode: 'dark' }, mockRoot);
const isDarkSuccess = !mockRoot.classList.contains('cb-theme-light') &&
  mockRoot.style.props['--cb-color-dialogue'] === 'hsl(0, 0%, 93%)';

// light 配置
applyGlobalStyles({ style_themeMode: 'light' }, mockRoot);
const isLightSuccess = mockRoot.classList.contains('cb-theme-light') &&
  mockRoot.style.props['--cb-color-dialogue'] === 'hsl(0, 0%, 12%)';

if (isDarkSuccess && isLightSuccess) {
  console.log('✓ 手动主题切换逻辑测试通过（style_themeMode: dark/light 精准控制 .cb-theme-light 与明度 token）');
} else {
  console.error('✗ 手动主题切换逻辑测试失败', { isDarkSuccess, isLightSuccess, classes: Array.from(mockRoot.classList.classes) });
  process.exit(1);
}

// 14. 内心话与旁白解耦 + 气泡明度方案 A（等比变灰）测试
const decoupleRoot = {
  classList: { contains: (c) => c === 'cb-root', add: () => {}, remove: () => {} },
  style: { props: {}, setProperty(k, v) { this.props[k] = v; } }
};

// 调旁白明度（如 40%），气泡明度保持 93%
applyGlobalStyles({ style_narrationLightness: '40', style_dialogueLightness: '93' }, decoupleRoot);
const narrColor = decoupleRoot.style.props['--cb-color-narration'];
const thoughtColor = decoupleRoot.style.props['--cb-color-thought'];
const dialogueColor = decoupleRoot.style.props['--cb-color-dialogue'];

const isDecoupled = narrColor === 'hsl(0, 0%, 40%)' &&
  thoughtColor === 'hsl(0, 0%, 68%)' &&
  dialogueColor === 'hsl(0, 0%, 93%)';

// 调气泡明度为 100%，内心话等比变灰为 73%
applyGlobalStyles({ style_dialogueLightness: '100' }, decoupleRoot);
const thoughtAt100 = decoupleRoot.style.props['--cb-color-thought'];
const isOptionASuccess = thoughtAt100 === 'hsl(0, 0%, 73%)';

if (isDecoupled && isOptionASuccess) {
  console.log('✓ 内心话与旁白明度解耦测试通过（旁白滑块只管旁白，气泡滑块联动内心话按方案 A 等比变灰 68/93）');
} else {
  console.error('✗ 内心话解耦或方案 A 测试失败', { narrColor, thoughtColor, thoughtAt100 });
  process.exit(1);
}

// 15. Markdown 分隔符（---, ***, ___ 等）识别与分割线渲染测试
const divDash = parseLine('---');
const divDashSpaces = parseLine('- - -');
const divAsterisk = parseLine('***');
const divUnderscore = parseLine('___');
const divEmDash = parseLine('———');
const nonDivInline = parseLine('角色(喜):等等---别走');
const nonDivNarration = parseLine('--- 场景一 ---');

const isDivDashValid = divDash && divDash.isDivider && divDash.text === '---';
const isDivDashSpacesValid = divDashSpaces && divDashSpaces.isDivider;
const isDivAsteriskValid = divAsterisk && divAsterisk.isDivider;
const isDivUnderscoreValid = divUnderscore && divUnderscore.isDivider;
const isDivEmDashValid = divEmDash && divEmDash.isDivider;
const isNonDivInlineDialogue = nonDivInline && nonDivInline.isBubble && !nonDivInline.isDivider;
const isNonDivNarrationNarration = nonDivNarration && !nonDivNarration.isDivider;

const divRender = renderNode(divDash, {}, {});
const isDivRenderValid = divRender === '<hr class="cb-divider"/>';

const hrExtracted = extractSourceText('<p>第一段</p><hr><p>第二段</p>');
const isHrExtractedValid = hrExtracted.includes('---');

if (isDivDashValid && isDivDashSpacesValid && isDivAsteriskValid &&
    isDivUnderscoreValid && isDivEmDashValid && isNonDivInlineDialogue &&
    isNonDivNarrationNarration && isDivRenderValid && isHrExtractedValid) {
  console.log('✓ 分隔线 --- 识别、HTML <hr> 提取与 .cb-divider 渲染测试通过');
} else {
  console.error('✗ 分隔线测试失败', {
    divDash, divDashSpaces, divAsterisk, divUnderscore, divEmDash,
    nonDivInline, nonDivNarration, divRender, hrExtracted
  });
  process.exit(1);
}

// 16. 头像缩放（100%~150% -> 44px~66px）测试
const scaleRoot = {
  classList: { contains: (c) => c === 'cb-root', add: () => {}, remove: () => {} },
  style: { props: {}, setProperty(k, v) { this.props[k] = v; } }
};
applyGlobalStyles({ style_avatarScale: '100' }, scaleRoot);
const size100 = scaleRoot.style.props['--cb-avatar-size'];
applyGlobalStyles({ style_avatarScale: '150' }, scaleRoot);
const size150 = scaleRoot.style.props['--cb-avatar-size'];
applyGlobalStyles({ style_avatarScale: '200' }, scaleRoot);
const sizeClampHigh = scaleRoot.style.props['--cb-avatar-size'];
applyGlobalStyles({ style_avatarScale: '50' }, scaleRoot);
const sizeClampLow = scaleRoot.style.props['--cb-avatar-size'];
if (size100 === '44px' && size150 === '66px' && sizeClampHigh === '66px' && sizeClampLow === '44px') {
  console.log('✓ 头像缩放 --cb-avatar-size 映射与边界钳位（100%~150% -> 44px~66px）测试通过');
} else {
  console.error('✗ 头像缩放测试失败', { size100, size150, sizeClampHigh, sizeClampLow });
  process.exit(1);
}

// 17. 头像圆角独立控制（0%~50%，兼容旧版 px 值换算，不覆盖气泡 --n-r）
const radRoot = {
  classList: { contains: (c) => c === 'cb-root', add: () => {}, remove: () => {} },
  style: { props: {}, setProperty(k, v) { this.props[k] = v; } }
};
applyGlobalStyles({ style_avatarRadius: '50%' }, radRoot);
const r50 = radRoot.style.props['--cb-avatar-radius'];
const nRUnchanged = radRoot.style.props['--n-r'] === undefined;
applyGlobalStyles({ style_avatarRadius: '10px' }, radRoot);
const rFromPx = radRoot.style.props['--cb-avatar-radius'];
applyGlobalStyles({ style_avatarRadius: '80%' }, radRoot);
const rClampHigh = radRoot.style.props['--cb-avatar-radius'];
applyGlobalStyles({ style_avatarRadius: '' }, radRoot);
const rDefault = radRoot.style.props['--cb-avatar-radius'];
if (r50 === '50%' && nRUnchanged && rFromPx === '23%' && rClampHigh === '50%' && rDefault === '25%') {
  console.log('✓ 头像圆角 --cb-avatar-radius 独立控制与旧 px 换算测试通过');
} else {
  console.error('✗ 头像圆角测试失败', { r50, nRUnchanged, rFromPx, rClampHigh, rDefault });
  process.exit(1);
}

console.log('\n🎉 所有单元测试顺利通过！');
