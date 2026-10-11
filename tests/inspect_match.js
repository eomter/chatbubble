const fs = require('fs');
const briefingJson = JSON.parse(fs.readFileSync('冲突资料/regex-[ui]_赛前简报.json', 'utf8'));
const raw = fs.readFileSync('冲突资料/输出原文.txt', 'utf8');

const re = new RegExp(briefingJson.findRegex, 'g');
const match = re.exec(raw);
if (match) {
  console.log('Group 1 (type):', match[1]);
  console.log('Group 2 length:', match[2].length);
  console.log('Group 2 preview:\n', match[2].slice(0, 300));
} else {
  console.log('No match found!');
}
