const fs = require('fs');
const out1 = fs.readFileSync('冲突资料/out1.txt', 'utf8');

const blocks = out1.split(/(?=``?html)/);
console.log('Blocks count:', blocks.length);
blocks.forEach((b, i) => {
  console.log('Block ' + i + ' starts with: ' + JSON.stringify(b.slice(0, 20)));
});
