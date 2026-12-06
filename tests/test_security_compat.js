// 安全与兼容性回归测试：
//   1. 正则捕获组不得放行 </textarea（防止模型输出逃出隐藏 textarea 注入脚本）
//   2. 模型偶发 Markdown 加粗包裹说话人时仍能正确解析
//   3. esc / safeColor 的属性注入防护
//   4. 世界书 81 个情绪词与引擎归类必须完全一致
const fs = require('fs');
const path = require('path');
const base = path.join(__dirname, '..') + '/';

const { parseLine, getMoodRenderState, esc, safeColor } = require(base + 'src/engine/parser.js');

let failed = 0;
function ok(msg) { console.log('✓ ' + msg); }
function bad(msg, extra) {
  failed++;
  console.error('✗ ' + msg, extra === undefined ? '' : extra);
}

console.log('--- 开始安全与兼容性回归测试 ---');

// ---------- 1. 正则注入护栏 ----------
// 脚本版（方式二）自 1.0.1 起暂停维护，正则产物已移出仓库，归档在 ../chatbubble-archive/change record/script (pause)/。
// 这条护栏仍必须成立：将来复活脚本版时，归档被重新生成，下面的断言就是它的守门人。
const regexArchivePath = path.join(base, '..', 'chatbubble-archive', 'change record', 'script (pause)', 'regex-气泡渲染.json');
if (!fs.existsSync(regexArchivePath)) {
  bad('未找到归档正则成品，无法校验注入护栏: ' + regexArchivePath);
} else {
  const regexJson = JSON.parse(fs.readFileSync(regexArchivePath, 'utf8'));
  const mm = regexJson.findRegex.match(/^\/(.*)\/([a-z]*)$/);
  if (!mm) {
    bad('正则成品格式无法解析');
  } else {
    const re = new RegExp(mm[1], mm[2]);
    const dangerous = [
      '</textarea><img src=x onerror=alert(1)>',
      '</TEXTAREA ><script>alert(1)</script>',
      '</textarea/><script>alert(1)</script>',
    ];
    for (const payload of dangerous) {
      const line = '<content>月野绫(温和):晚上好。' + payload + '</content>';
      if (re.test(line)) bad('危险内容仍被正则匹配，存在注入风险: ' + payload);
      else ok('含危险闭合标签的内容已被拒绝匹配: ' + payload.slice(0, 22) + '…');
      re.lastIndex = 0;
    }

    const safeSamples = [
      '<content>月野绫(温和):晚上好呢。</content>',
      '<content>\n非白(不安)::心跳得好快……\n[##咚咚]\n[林警官(短信):行动取消]\n</content>',
      '<now_plot><content>月野绫(温和):晚上好</content></now_plot>',
    ];
    for (const sample of safeSamples) {
      re.lastIndex = 0;
      if (re.test(sample)) ok('正常内容仍能匹配');
      else bad('正常内容被误拒: ' + sample);
      re.lastIndex = 0;
    }
  }
}

// ---------- 2. Markdown 加粗容错 ----------
const boldCases = [
  ['**月野绫(温和)**: 晚上好。', { name: '月野绫', mood: '温和', text: '晚上好。', isThought: false }],
  ['**月野绫(温和):** 晚上好。', { name: '月野绫', mood: '温和', text: '晚上好。', isThought: false }],
  ['__月野绫(温和)__: 晚上好。', { name: '月野绫', mood: '温和', text: '晚上好。', isThought: false }],
  ['**月野绫(温和)::** 心里话。', { name: '月野绫', mood: '温和', text: '心里话。', isThought: true }],
];
for (const [input, expect] of boldCases) {
  const r = parseLine(input);
  if (r && r.isBubble && r.name === expect.name && r.mood === expect.mood && r.text === expect.text && !!r.isThought === expect.isThought) {
    ok('加粗写法解析通过: ' + input);
  } else {
    bad('加粗写法解析失败: ' + input, r);
  }
}

// 回归保护：普通旁白、正常台词、以星号开头的正文都不应被误改
const untouched = [
  ['**月野绫**在窗边站着。', 'narration'],
  ['月野绫(温和):晚上好。', 'bubble'],
  ['月野绫(温和):*轻声说*你好。', 'bubble'],
  ['月野绫(温和): * 这不是加粗。', 'bubble'],
];
for (const [input, kind] of untouched) {
  const r = parseLine(input);
  if (kind === 'narration' && r && !r.isBubble) ok('旁白未被误判为气泡: ' + input);
  else if (kind === 'bubble' && r && r.isBubble) ok('正文未被误伤: ' + input + ' → ' + JSON.stringify(r.text));
  else bad('解析结果不符合预期: ' + input, r);
}

// ---------- 3. 转义与颜色白名单 ----------
if (esc(`O'Artagnan`) === 'O&#39;Artagnan') ok('esc 转义单引号通过');
else bad('esc 未转义单引号', esc(`O'Artagnan`));

const colorCases = [
  ['#60a5fa', true], ['#abc', true], ['rgba(1,2,3,0.5)', true], ['hsl(210, 80%, 60%)', true],
  ['" onmouseover="alert(1)', false], ['red;background:url(x)', false], ['javascript:alert(1)', false], [null, false],
];
for (const [input, allowed] of colorCases) {
  const got = safeColor(input);
  if (allowed ? got === input : got === null) ok('颜色白名单判定正确: ' + JSON.stringify(input));
  else bad('颜色白名单判定错误: ' + JSON.stringify(input) + ' → ' + JSON.stringify(got));
}

// ---------- 4. 情绪词表不变量与兜底质量 ----------
// 2026-09-10 起策略变更：世界书不再下发词表（只约束「2 个汉字」以省 token），
// 模型自由发挥情绪词，引擎靠词表精确匹配 + 模糊包含兜底，未命中回退中性浅灰。
// 因此原先的「世界书 81 词与引擎一致」不再适用，改守下面四条不变量。
const { moodColorGroups } = require(base + 'src/engine/parser.js');
const prompt = fs.readFileSync(base + 'src/world_info/prompt.txt', 'utf8');

// 4.1 词表内部：同一个词不得被归到两个类（手工增补词表时最容易犯）
const seen = new Map();
let dup = 0;
let total = 0;
for (const g of moodColorGroups) {
  for (const w of g.words) {
    total++;
    if (seen.has(w) && seen.get(w) !== g.id) {
      dup++;
      bad('情绪词重复归类: ' + w + '（同时属于 ' + seen.get(w) + ' 与 ' + g.id + '）');
    }
    seen.set(w, g.id);
  }
}
if (dup === 0) ok('情绪词表无重复归类（共 ' + total + ' 词 / ' + moodColorGroups.length + ' 类）');

// 4.2 词表规模护栏：只许增不许减（防止误删或回退到旧词表）
const MIN_MOOD_WORDS = 149;
if (total >= MIN_MOOD_WORDS) ok('词表规模未缩水（' + total + ' >= ' + MIN_MOOD_WORDS + '）');
else bad('词表规模缩水: ' + total + ' < ' + MIN_MOOD_WORDS);

// 4.3 兜底覆盖率红线：同一批词表外新词，回退中性灰的比例不得超过阈值。
// 这批词是固定的回归样本，词表增补后覆盖率只应上升；下降说明改坏了匹配。
const novelSample = [
  '雀跃', '窃喜', '欣然', '惬意', '甜蜜', '开怀', '欢快', '欣喜', '恼怒', '愠怒', '愤懑', '气恼', '厌恶',
  '羞赧', '歉疚', '愧疚', '惭愧', '害臊', '忐忑', '惆怅', '怅然', '惘然', '迷茫', '犹豫', '踌躇', '迟疑',
  '忧虑', '纳闷', '思忖', '出神', '凝神', '心酸', '苦涩', '黯然', '心疼', '心痛', '懊悔', '惶恐', '慌张',
  '惊惶', '心惊', '惴惴', '忌惮', '胆寒', '愕然', '瞠目', '愣住', '呆住', '吃惊', '讶异', '温柔', '宠溺',
  '怜惜', '决然', '坦然', '漠然', '恬静', '安宁',
];
const gray = novelSample.filter((w) => {
  const st = getMoodRenderState(w);
  return !st || st.isUnknown;
});
const grayRatio = gray.length / novelSample.length;
// 阈值说明：本样本是**刻意挑的难样本**（全是词表外的近义新词），当前回灰 27/58 ≈ 46.6%。
// 阈值取略高于现状，作用是**单向回归护栏** —— 增补词表只会让灰变少、绝不会变多，
// 所以一旦超标就说明匹配被改坏了（或词表被误删），而不是"样本太难"。
const MAX_GRAY_RATIO = 0.47;
if (grayRatio <= MAX_GRAY_RATIO) {
  ok('兜底覆盖率达标：新词回退中性灰 ' + gray.length + '/' + novelSample.length + ' = ' + (grayRatio * 100).toFixed(1) + '%（阈值 ' + MAX_GRAY_RATIO * 100 + '%）');
} else {
  bad('兜底覆盖率不足：回退中性灰 ' + (grayRatio * 100).toFixed(1) + '%，超过阈值 ' + MAX_GRAY_RATIO * 100 + '%（仍为灰: ' + gray.join('、') + '）');
}

// 4.4 归类正确性：已知语义归属的词必须落对类，宁可回灰也不许错色
const labeled = [
  ['忐忑', 'worry'], ['惶恐', 'fear'], ['心疼', 'sadness'], ['恼怒', 'anger'], ['羞赧', 'shy'],
  ['温柔', 'calm'], ['吃惊', 'surprise'], ['欣慰', 'joy'], ['心酸', 'sadness'], ['困惑', 'thought'],
  ['尴尬', 'shy'], ['焦虑', 'worry'], ['狂喜', 'joy'], ['惊喜', 'surprise'], ['厌恶', 'anger'],
];
let misfire = 0;
for (const [w, expect] of labeled) {
  const st = getMoodRenderState(w);
  if (!st || st.isUnknown) { bad('已收录词未识别: ' + w); misfire++; continue; }
  if (st.id !== expect) { bad('情绪归类错误: ' + w + ' 期望 ' + expect + ' 实际 ' + st.id); misfire++; }
}
if (misfire === 0) ok('标注样本 ' + labeled.length + ' 词归类全部正确（无错色）');

// 4.5 世界书仍须保留「2 个汉字」约束（删掉会让 >2 字写法回归，可能破坏 (情绪) 解析）
//     2026-12-06 措辞改版：正文改为「必须且仅能填写【2个汉字…】」+「严禁填写四字成语或短语」，
//     所以判据改成这两条的组合，意图不变（2 字约束 + 明确禁止更长的写法）。
if (/2\s*个汉字/.test(prompt) && /严禁填写四字|超过两字|超过 2 字|禁止超过/.test(prompt)) {
  ok('世界书保留「2 个汉字」情绪标注约束');
} else {
  bad('世界书缺少「情绪词只用 2 个汉字」的约束，>2 字写法可能破坏格式解析');
}
if (!/严格从以下\s*9\s*大类/.test(prompt)) ok('世界书已不再内嵌情绪词表（token 已省）');
else bad('世界书仍内嵌情绪词表，未达成省 token 目标');

// ---------- 汇总 ----------
if (failed > 0) {
  console.error('\n❌ 安全与兼容性回归测试失败 ' + failed + ' 项');
  process.exit(1);
}
console.log('\n🎉 安全与兼容性回归测试全部通过！');
