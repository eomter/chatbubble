const fs = require('fs');
const lines = fs.readFileSync('冲突资料/out1.txt', 'utf8').split('\n');
lines.forEach((l, idx) => {
  if (l.includes('`') || l.includes('RaceBriefing') || l.includes('dream_after_format') || l.includes('<!DOCTYPE')) {
    console.log('Line ' + (idx + 1) + ': ' + l.slice(0, 100));
  }
});
