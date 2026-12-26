const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const baseDir = __dirname;
const srcDir = path.join(baseDir, 'src');

// 仓库根目录 == 扩展目录（这是「粘贴 GitHub 链接就能装」的关键，勿改）
//
// SillyTavern 从 Git URL 安装扩展时，会把整个仓库克隆到
//   public/scripts/extensions/third-party/<仓库名>/
// 然后只在这个目录的**根部**找 manifest.json 与 index.js，找不到就静默跳过整个扩展。
// 同一原因，src/extension/index.js 里那两行 import 的相对层级
// （'../../../../script.js' 与 '../../../extensions.js'）也假定 index.js 直接躺在扩展目录根部。
// 因此 manifest.json / index.js / style.css 必须生成到仓库根，而不是某个子目录。
const outDir = baseDir;

// 脚本版（方式二）自 1.0.1 起暂停维护：产物已移出仓库，归档在
// ../chatbubble-archive/change record/script (pause)/（不随仓库分发）。
// 将来要复活脚本版时跑 `node build.js --script`，产物会直接写进该归档目录。
const BUILD_SCRIPT_VERSION = process.argv.includes('--script');
const scriptArchiveDir = path.join(baseDir, '..', 'chatbubble-archive', 'change record', 'script (pause)');

// 读取源码（插件版与脚本版共用这三份）
const styleContent = fs.readFileSync(path.join(srcDir, 'engine', 'style.css'), 'utf8');
const parserContent = fs.readFileSync(path.join(srcDir, 'engine', 'parser.js'), 'utf8');
const panelJsContent = fs.readFileSync(path.join(srcDir, 'panel', 'panel.js'), 'utf8');

console.log('=== 气泡渲染 · 构建 ===');
console.log('模式：' + (BUILD_SCRIPT_VERSION ? '插件版 + 脚本版（--script）' : '仅插件版（脚本版已暂停维护）') + '\n');

console.log('[1/4] 正在打包酒馆原生插件 (ChatBubble Extension)...');
const extDistDir = outDir;

// 1. 复制 manifest.json（务必剥掉 UTF-8 BOM，勿改回 copyFileSync）
// 旧版酒馆前端解析 manifest 对 BOM 敏感：带 BOM 会让插件既不进扩展列表、也不会加载，
// 而电脑上的新版用 fetch().json()（会自动去掉 BOM），于是在电脑上一切正常、到手机上就"消失"。
// Windows 记事本 / PowerShell 另存 JSON 都会写入 BOM，所以这里必须兜一道。
const manifestPath = path.join(srcDir, 'extension', 'manifest.json');
const manifestContent = fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '');
fs.writeFileSync(path.join(extDistDir, 'manifest.json'), manifestContent, 'utf8');

// 2. 复制 style.css
fs.writeFileSync(path.join(extDistDir, 'style.css'), styleContent, 'utf8');

// 3. 构建独立自包含的 index.js（合并内置世界书规则、九宫格差分提示词、核心 parser 解析引擎、完整管理面板 UI 与插件扩展生命周期）
const promptContent = fs.readFileSync(path.join(srcDir, 'world_info', 'prompt.txt'), 'utf8');
const exprPromptContent = fs.readFileSync(path.join(srcDir, 'world_info', 'expr_prompt.txt'), 'utf8');
const extIndexSrc = fs.readFileSync(path.join(srcDir, 'extension', 'index.js'), 'utf8');
const defaultPromptBootstrap = `// 0. 内置默认世界书格式规则与九宫格差分提示词（单一权威来源：src/world_info/）\nif (typeof window !== 'undefined') {\n  window.__CB_DEFAULT_WORLDINFO_PROMPT__ = ${JSON.stringify(promptContent)};\n  window.__CB_DEFAULT_EXPR_PROMPT__ = ${JSON.stringify(exprPromptContent)};\n}`;
const extBundleContent = `// ==SillyTavern ChatBubble Extension (Auto-generated)==\n\n${defaultPromptBootstrap}\n\n// 1. 核心解析与渲染引擎\n${parserContent}\n\n// 2. 气泡管理面板与头像库系统\n${panelJsContent}\n\n// 3. 插件生命周期、事件钩子与 UI 挂载\n${extIndexSrc}\n`;
fs.writeFileSync(path.join(extDistDir, 'index.js'), extBundleContent, 'utf8');

console.log(`  -> 已生成 manifest.json / index.js / style.css 到仓库根目录（= 扩展目录）`);

// 世界书：教 AI 按 <content> 格式输出
console.log('\n[2/4] 正在打包世界书...');

const worldInfoObj = {
  entries: {
    "0": {
      uid: 0,
      key: [],
      keysecondary: [],
      comment: '气泡对话格式',
      content: promptContent,
      constant: true,
      selective: true,
      order: 999,
      position: 4,
      disable: false,
      addMemo: true,
      probability: 100,
      useProbability: true
    }
    // 原「条目1 · 文风与分镜指导」已于 2026-10-11 移除。
    // 原因：该文风指导文本取自他人作品，随仓库分发有侵权风险。
    // 影响：无功能损失 —— prompt.txt（条目0）已完整覆盖全部标记格式，
    //      原文件第 3 节那份格式说明本就是 prompt.txt 的重复子集。
    // 存档：../../chatbubble-archive/world_info/文风与分镜指导.txt
  },
  originalData: {
    name: '气泡对话格式',
    description: '气泡对话渲染系统的世界书：教 AI 按气泡标记格式输出角色台词'
  }
};
const worldInfoPath = path.join(outDir, '世界书-气泡对话格式.json');
fs.writeFileSync(worldInfoPath, JSON.stringify(worldInfoObj, null, 2), 'utf8');
console.log(`  -> 已生成 ${worldInfoPath}`);

// ---------- [3/4] 本机安装包（不随仓库分发，供直接拖进酒馆）----------
//
// 产物本身就在仓库根（= 扩展目录，理由见文件开头），但根目录同时躺着 src/ / tests/ / build.js
// 这些开发文件，从那里挑文件容易挑错、也容易漏。所以额外打一份"只含安装所需文件"的副本，
// 放在仓库外的 ../chatbubble-archive/dist/，拖拽路径一目了然：
//   dist/chatbubble/             → 整个文件夹拖进 SillyTavern/public/scripts/extensions/third-party/
//   dist/世界书-气泡对话格式.json  → 拖进酒馆的「世界信息 (World Info)」面板
// 每次构建都整目录重建，所以这份副本不可能与仓库产物脱节
// （万一忘了构建，verify_build_sync.js 会先在仓库根产物上报错）。
console.log('\n[3/4] 正在生成本机安装包（供拖进酒馆，不随仓库分发）...');
const installDir = path.join(baseDir, '..', 'chatbubble-archive', 'dist');
const installPluginDir = path.join(installDir, 'chatbubble');
fs.rmSync(installDir, { recursive: true, force: true });   // 整目录重建，避免改名后的旧文件残留
fs.mkdirSync(installPluginDir, { recursive: true });
fs.writeFileSync(path.join(installPluginDir, 'manifest.json'), manifestContent, 'utf8');
fs.writeFileSync(path.join(installPluginDir, 'style.css'), styleContent, 'utf8');
fs.writeFileSync(path.join(installPluginDir, 'index.js'), extBundleContent, 'utf8');
fs.writeFileSync(path.join(installDir, '世界书-气泡对话格式.json'), JSON.stringify(worldInfoObj, null, 2), 'utf8');
console.log(`  -> 已生成 ${installDir}`);
console.log('     · chatbubble\\  → 整个文件夹拖进 extensions/third-party/');
console.log('     · 世界书-气泡对话格式.json  → 拖进酒馆的「世界信息」面板');

// 脚本版（正则 + 助手脚本）：默认跳过
console.log('\n[4/4] 脚本版产物（正则 / 酒馆助手脚本）...');
if (!BUILD_SCRIPT_VERSION) {
  console.log('  -> 已暂停维护，跳过。产物归档见 ../chatbubble-archive/change record/script (pause)/');
  console.log('  -> 需要重新生成时：node build.js --script');
} else {
  if (!fs.existsSync(scriptArchiveDir)) {
    fs.mkdirSync(scriptArchiveDir, { recursive: true });
  }

  // 关键安全隔离：将 JS 引擎 Base64 编码，从根本上杜绝任何酒馆正则占位符（$1, $2 等）替换导致的语法破坏
  const parserBase64 = Buffer.from(parserContent, 'utf8').toString('base64');
  const safeStyleContent = styleContent.replace(/\$/g, '$$$$');

  const htmlTemplate = `\`\`\`\`html\n<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n<style>\nbody { margin: 0; padding: 0; background: transparent; }\n${safeStyleContent}\n</style>\n</head>\n<body>\n<textarea id="dcSource" class="dc-source" style="display:none;">$1</textarea>\n<div class="dc-root" id="dcRoot"></div>\n<script>\ntry {\n  eval(decodeURIComponent(escape(window.atob("${parserBase64}"))));\n} catch(e) {\n  console.error("Bubble engine init error:", e);\n}\n</script>\n</body>\n</html>\n\`\`\`\`\n`;

  // 安全护栏（勿删）：捕获组 $1 会被原样塞进模板里隐藏的 <textarea> 中。
  // 若模型输出里出现 </textarea（HTML 里唯一能提前结束该 textarea 的写法），后面的内容就会被当成真实
  // HTML/脚本解析，而酒馆助手的渲染 iframe 与酒馆页面同源，等于可以执行任意脚本。
  // 这里用负向前瞻让含 </textarea 的内容直接不匹配：宁可这条消息退化为纯文本显示，也绝不注入。
  // 注意：模板自身的 </textarea> 在捕获组之外，不受影响。
  const findRegex = '/(?:<now_plot>\\s*)?<content>((?:(?!<\\/textarea[\\s\\/>])[\\s\\S])*?)<\\/content>(?:\\s*<\\/now_plot>)?/gi';

  const regexObj = {
    id: crypto.randomUUID(),
    scriptName: '气泡渲染',
    findRegex: findRegex,
    replaceString: htmlTemplate,
    trimStrings: [],
    placement: [2],
    disabled: false,
    markdownOnly: true,
    promptOnly: false,
    runOnEdit: true,
    substituteRegex: 0,
    minDepth: 0,
    maxDepth: 999
  };
  const regexPath = path.join(scriptArchiveDir, 'regex-气泡渲染.json');
  fs.writeFileSync(regexPath, JSON.stringify(regexObj, null, 4), 'utf8');
  console.log(`  -> 已生成 ${regexPath}`);

  const assistantObj = {
    type: 'script',
    enabled: true,
    name: '气泡渲染管理',
    id: crypto.randomUUID(),
    content: panelJsContent,
    info: 'Discord 极简风气泡管理面板',
    button: {
      enabled: true,
      buttons: [
        {
          name: '气泡管理',
          visible: true
        }
      ]
    },
    data: {}
  };
  const assistantPath = path.join(scriptArchiveDir, '酒馆助手脚本-气泡渲染管理.json');
  fs.writeFileSync(assistantPath, JSON.stringify(assistantObj, null, 2), 'utf8');
  console.log(`  -> 已生成 ${assistantPath}`);
}

console.log('\n🎉 打包完成！');
