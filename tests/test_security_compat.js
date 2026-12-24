// 安全与兼容性回归测试：
//   1. 正则捕获组不得放行 </textarea（防止模型输出逃出隐藏 textarea 注入脚本）
//   2. 模型偶发 Markdown 加粗包裹说话人时仍能正确解析
//   3. esc / safeColor 的属性注入防护
//   4. 9 类单字表情表与世界书规则校验
const fs = require('fs');
const path = require('path');
const base = path.join(__dirname, '..') + '/';

const { parseLine, getExpressionState, esc, safeColor } = require(base + 'src/engine/parser.js');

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
  ['**月野绫(静)**: 晚上好。', { name: '月野绫', expression: '静', expressionId: 'calm', text: '晚上好。', isThought: false }],
  ['**月野绫(静):** 晚上好。', { name: '月野绫', expression: '静', expressionId: 'calm', text: '晚上好。', isThought: false }],
  ['__月野绫(静)__: 晚上好。', { name: '月野绫', expression: '静', expressionId: 'calm', text: '晚上好。', isThought: false }],
  ['**月野绫(静)::** 心里话。', { name: '月野绫', expression: '静', expressionId: 'calm', text: '心里话。', isThought: true }],
];
for (const [input, expect] of boldCases) {
  const r = parseLine(input);
  if (r && r.isBubble && r.name === expect.name && r.expression === expect.expression && r.expressionId === expect.expressionId && r.text === expect.text && !!r.isThought === expect.isThought) {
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

// ---------- 4. 9 类表情系统与世界书规范校验 ----------
const { expressionGroups } = require(base + 'src/engine/parser.js');
const prompt = fs.readFileSync(base + 'src/world_info/prompt.txt', 'utf8');

// 4.1 固定 9 类单字表情，无重复 id/name
const expectedNames = ['喜', '怒', '羞', '忧', '思', '悲', '恐', '惊', '静'];
const seenIds = new Set();
const seenNames = new Set();
let exprDup = 0;
for (const g of expressionGroups) {
  if (seenIds.has(g.id) || seenNames.has(g.name)) {
    exprDup++;
    bad('表情定义重复: ' + JSON.stringify(g));
  }
  seenIds.add(g.id);
  seenNames.add(g.name);
}
if (exprDup === 0 && expressionGroups.length === 9 && expectedNames.every((n) => seenNames.has(n))) {
  ok('9 类单字表情定义完整且无重复（' + expectedNames.join('/') + '）');
} else {
  bad('9 类单字表情定义异常', expressionGroups);
}

// 4.2 精确匹配校验：9 个单字全部命中，词表外输入统一兜底为默认表情「静」(calm)
for (const g of expressionGroups) {
  const st = getExpressionState(g.name);
  if (!st || st.id !== g.id || st.name !== g.name) bad('表情映射失败: ' + g.name, st);
}
const fallbackSamples = ['温和', '开心', '忐忑不安', '微笑', '喜怒', ''];
for (const w of fallbackSamples) {
  const st = getExpressionState(w);
  if (!st || st.id !== 'calm' || st.name !== '静') bad('非 9 类单字表情未兜底为「静」(calm): ' + w, st);
}
ok('精确匹配与乱输出兜底「静」(calm) 校验通过');

// 4.3 世界书必须列出 9 个单字表情并保留 <content> 包裹约束
if (/(9\s*个单字|仅可选一字)/.test(prompt) && expectedNames.every((n) => prompt.includes(n)) && prompt.includes('<content>') && prompt.includes('</content>')) {
  ok('世界书已切换为 9 类单字表情选择规范，并保留 <content> 包裹约束');
} else {
  bad('世界书表情选择规范或 <content> 约束缺失');
}
if (!/2\s*个汉字的情绪/.test(prompt)) ok('世界书已移除旧版两字情绪词要求');
else bad('世界书仍残留旧版两字情绪词要求');

// ---------- 汇总 ----------
if (failed > 0) {
  console.error('\n❌ 安全与兼容性回归测试失败 ' + failed + ' 项');
  process.exit(1);
}
console.log('\n🎉 安全与兼容性回归测试全部通过！');
