const fs = require('fs');
const raw = fs.readFileSync('冲突资料/输出原文.txt', 'utf8');
const briefingJson = JSON.parse(fs.readFileSync('冲突资料/regex-[ui]_赛前简报.json', 'utf8'));

// 提取赛前简报被替换后的 hidden-data XML 内容
const re = new RegExp(briefingJson.findRegex, 'g');
const match = re.exec(raw);
const xmlString = '<RaceBriefing type=\"' + match[1] + '\">' + match[2] + '</RaceBriefing>';

console.log('XML String length:', xmlString.length);

// 用 xmldom 或正则表达式检查是否有非法字符
const { JSDOM } = require('jsdom');
const dom = new JSDOM();
const parser = new dom.window.DOMParser();
const xmlDoc = parser.parseFromString(xmlString, 'text/xml');
const parserError = xmlDoc.querySelector('parsererror');
if (parserError) {
  console.log('XML Parser Error found:', parserError.textContent);
} else {
  console.log('XML Parsed successfully!');
  console.log('Title:', xmlDoc.querySelector('title')?.textContent);
  console.log('Type:', xmlDoc.querySelector('RaceBriefing')?.getAttribute('type'));
}
