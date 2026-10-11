// 测试 Markdown 解析器对 HTML 标签内包含 `html 代码块的处理
const testText1 = '<dream_after_format>\n`html\n<div>Hello</div>\n`\n</dream_after_format>';
const testText2 = '\n\n`html\n<div>Hello</div>\n`\n\n';

console.log('Test 1 raw:', testText1);
console.log('Test 2 raw:', testText2);
