const fs = require('fs');
const text1 = fs.readFileSync('冲突资料/out1.txt', 'utf8');

// 简单检查是否有 backticks 匹配问题
console.log('out1 text backtick count:', (text1.match(/`+/g) || []));
