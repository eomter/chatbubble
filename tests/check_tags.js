const fs = require('fs');
const p = fs.readFileSync('src/panel/panel.js', 'utf8');
const start = p.indexOf('id="dc-content-global"');
const end = p.indexOf('<!-- 二级配置界面');
const globalPart = p.substring(start, end);

const lines = globalPart.split('\n');
let depth = 0;
lines.forEach((line, idx) => {
  const re = /<\/?([a-zA-Z0-9]+)[^>]*>/g;
  let m;
  while ((m = re.exec(line)) !== null) {
    const tag = m[1].toLowerCase();
    const isClose = m[0].startsWith('</');
    const isSelf = m[0].endsWith('/>') || ['input', 'br', 'img', 'hr'].includes(tag);
    if (isSelf) continue;
    if (!isClose) {
      depth++;
      console.log(`+ [${depth}] L${idx}: ${m[0]}`);
    } else {
      depth--;
      console.log(`- [${depth}] L${idx}: ${m[0]}`);
    }
  }
});
