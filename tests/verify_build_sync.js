// 校验脚本：检查构建产物（仓库根 manifest.json / index.js / style.css）是否与 src 源码一致（防止忘记构建）
//
// 自 1.0.1 起脚本版（方式二）暂停维护，其正则 / 助手脚本产物已移出仓库，
// 归档在 ../chatbubble-archive/change record/script (pause)/，不再随构建产出，因此这里只做「存在即校验」的宽松检查；
// 当前维护的插件版与两者共用的世界书则严格校验，不一致直接以非 0 退出。
const fs = require('fs');
const path = require('path');
const base = path.join(__dirname, '..') + '/';
const scriptArchive = path.join(base, '..', 'chatbubble-archive', 'change record', 'script (pause)') + '/';

const parser = fs.readFileSync(base + 'src/engine/parser.js', 'utf8');
const style = fs.readFileSync(base + 'src/engine/style.css', 'utf8');
const panel = fs.readFileSync(base + 'src/panel/panel.js', 'utf8');
const prompt = fs.readFileSync(base + 'src/world_info/prompt.txt', 'utf8');
const styleGuide = fs.readFileSync(base + 'src/world_info/文风与分镜指导.txt', 'utf8');

let failed = 0;
function check(label, pass) {
  console.log(label, pass);
  if (!pass) failed++;
}
function note(label) {
  console.log(label);
}

// ---------- 世界书（插件版与脚本版共用，始终随构建产出）----------
const wiJson = JSON.parse(fs.readFileSync(base + '世界书-气泡对话格式.json', 'utf8'));
check('worldinfo 条目0 (prompt) 一致  :', wiJson.entries['0'] && wiJson.entries['0'].content === prompt);
check('worldinfo 条目1 (文风指导) 一致:', wiJson.entries['1'] && wiJson.entries['1'].content === styleGuide);
check('worldinfo 包含信息便签格式规范 :', prompt.includes('【通讯/信息便签】：[发送者(类型):具体内容]'));

// ---------- 插件版（当前维护版本）：产物即仓库根目录 ----------
const extDir = base;
const extManifest = fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8');
const extStyle = fs.readFileSync(path.join(extDir, 'style.css'), 'utf8');
const extIndex = fs.readFileSync(path.join(extDir, 'index.js'), 'utf8');
check('extension manifest 文件存在且合法:', extManifest.includes('气泡渲染') && extManifest.includes('index.js'));
check('extension manifest 不含 UTF-8 BOM:', !extManifest.startsWith('\uFEFF'));
check('extension style 与 src/engine 一致 :', extStyle === style);
check('extension index 包含管理面板与挂载 :', extIndex.includes('BubbleParser') && extIndex.includes('openBubbleDialogueAdmin') && extIndex.includes('CHARACTER_MESSAGE_RENDERED'));

// ---------- src 内容抽查 ----------
check('panel 抽屉更名为 📐 布局样式  :', panel.includes('<strong>📐 布局样式</strong>'));
check('panel 包含三击开关配置项      :', panel.includes('id="dc-triple-click-edit"'));
check('parser 包含三击提取文本并穿透传递:', parser.includes('targetText') && parser.includes('__dc_triggerMessageEdit'));
check('panel 包含小铅笔智能定位与滚动计算:', panel.includes('locateAndScrollTextarea') && panel.includes('__dc_textarea_mirror'));
check('parser 连续发言保持独立头像(无合并):', !parser.includes('isConsecutive') && !parser.includes('dc-msg-consecutive'));
// 1.1.0 统一视觉语言：便签从"透明底 + 大虚线"改为"发丝线实线 + 2px 强调条 + 半透明底"
check('style 包含统一便签样式(发丝线+强调条):',
  style.includes('.info-card') && style.includes('border: 1px solid var(--n-hair)') &&
  style.includes('border-left: var(--n-bar) solid var(--n-sys)') && style.includes('var(--n-sys-wash)'));
check('style 包含统一 token(圆角/发丝线/强调条):',
  style.includes('--n-r: 10px') && style.includes('--n-bar: 2px') && style.includes('--n-hair:'));
check('style 已移除旧音效 SVG 外框样式:', !style.includes('dc-burst-outline') && !style.includes('stroke-width: 1.6px'));
check('parser 已移除音效测量机制(更新为刻度对齐):',
  !/function updateBurstBubble|function updateAllBurstBubbles|function updateAllInfoBubbles/.test(parser) &&
  parser.includes('function snapFxMarks'));
check('parser 不再自行拼装气泡标记(交由共享构造器):', !parser.includes("class=\"dc-burst-svg\"") && parser.includes('function buildMessage'));
check('extension 已改为调用引擎共享构造器(不再重复标记):',
  extIndex.includes('BP.buildMessage') && extIndex.includes('BP.buildInfo') &&
  !extIndex.includes('dc-burst-svg') && !extIndex.includes('dc-info-card'));

// ---------- 脚本版归档（暂停维护：存在才校验，且只校验结构与安全护栏）----------
console.log('--- 脚本版归档（暂停维护）---');
const regexArchivePath = scriptArchive + 'regex-气泡渲染.json';
const assistantArchivePath = scriptArchive + '酒馆助手脚本-气泡渲染管理.json';

if (!fs.existsSync(regexArchivePath) || !fs.existsSync(assistantArchivePath)) {
  note('· 归档缺失，跳过脚本版校验（node build.js --script 可重新生成）');
} else {
  const regexJson = JSON.parse(fs.readFileSync(regexArchivePath, 'utf8'));
  const assistantJson = JSON.parse(fs.readFileSync(assistantArchivePath, 'utf8'));

  const m = regexJson.replaceString.match(/window\.atob\("([^"]+)"\)/);
  check('归档正则含 Base64 引擎        :', !!m);
  if (m) {
    const distParser = Buffer.from(m[1], 'base64').toString('utf8');
    // 归档是暂停时的快照，src 继续演进后允许不一致，仅作提示
    note('· 归档正则内嵌 parser 与当前 src 一致: ' + (distParser === parser) + '（不一致属正常：脚本版已暂停）');
  }
  const escapedStyle = style.replace(/\$/g, '$$$$');
  note('· 归档正则内嵌 style 与当前 src 一致 : ' + regexJson.replaceString.includes(escapedStyle) + '（同上）');
  check('归档正则保留 </textarea 注入护栏:', /\(\?!<\\\/textarea\[\\s\\\/>\]\)/.test(regexJson.findRegex));
  check('归档助手脚本内嵌面板          :', assistantJson.content.includes('.dc-p-content'));

  console.log('---');
  console.log('归档 findRegex    :', regexJson.findRegex);
  console.log('归档 placement    :', JSON.stringify(regexJson.placement));
  console.log('归档 markdownOnly :', regexJson.markdownOnly);

  // 用归档的 findRegex 实际跑一个示例，验证能从完整输出中抽出 <content>
  const src = '前言叙述\n<content>\n月野绫(温和):晚上好呢。\n[##咚咚]\n旁白。\n</content>\n后记';
  const body = regexJson.findRegex.replace(/^\//, '').replace(/\/gi$/, '');
  const re = new RegExp(body, 'gi');
  console.log('归档正则抽取结果（应为 content 内部文本）:', JSON.stringify(src.replace(re, '$1')));
}

// ---------- 汇总 ----------
if (failed > 0) {
  console.error('\n❌ 构建产物与 src 不一致 ' + failed + ' 项，请先运行 node build.js');
  process.exit(1);
}
console.log('\n🎉 构建产物与 src 完全一致！');
