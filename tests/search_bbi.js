const fs = require('fs');
const path = require('path');

function searchDir(dir, pattern) {
  const files = fs.readdirSync(dir);
  for (const f of files) {
    const full = path.join(dir, f);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      searchDir(full, pattern);
    } else if (/\.(ts|vue|js)$/.test(f)) {
      const content = fs.readFileSync(full, 'utf8');
      if (pattern.test(content)) {
        console.log('Match in file:', full);
      }
    }
  }
}

searchDir('冲突资料/ST-BaiBai-Image/src', /imageTagSlotScript|data-bbi-slot|bbi_image/i);
