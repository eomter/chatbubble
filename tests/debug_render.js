const fs = require('fs');
const path = require('path');

const parser = require('../src/engine/parser.js');

// 模拟各种酒馆真实输入场景
const testCases = [
  {
    name: '场景1：原生带换行字符串',
    raw: `<content>
月野绫(温和):晚上好呢，非白君。这么晚突然跑过来，没吓到你吧？

非白(惊讶):老师？你怎么会这个时候过来……出什么事了吗？

非白(不安)::心跳得好快……该不会是下午的事情露馅了吧……

[林警官(短信):今晚行动取消，目标已转移。]

[##咚咚]
门外突然传来一阵急促的叩门声，打断了房间里的宁静。
</content>`
  },
  {
    name: '场景2：Showdown HTML 转义后（每个段落被包在 <p> 标签中）',
    raw: `<p>&lt;content&gt;</p>
<p>月野绫(温和):晚上好呢，非白君。这么晚突然跑过来，没吓到你吧？</p>
<p>非白(惊讶):老师？你怎么会这个时候过来……出什么事了吗？</p>
<p>非白(不安)::心跳得好快……该不会是下午的事情露馅了吧……</p>
<p>[林警官(短信):今晚行动取消，目标已转移。]</p>
<p>[##咚咚]<br>门外突然传来一阵急促的叩门声，打断了房间里的宁静。</p>
<p>&lt;/content&gt;</p>`
  },
  {
    name: '场景3：Showdown 未转义 content 标签，但内嵌 <p>',
    raw: `<content>
<p>月野绫(温和):晚上好呢，非白君。这么晚突然跑过来，没吓到你吧？</p>
<p>非白(惊讶):老师？你怎么会这个时候过来……出什么事了吗？</p>
<p>非白(不安)::心跳得好快……该不会是下午的事情露馅了吧……</p>
<p>[林警官(短信):今晚行动取消，目标已转移。]</p>
<p>[##咚咚]<br>门外突然传来一阵急促的叩门声，打断了房间里的宁静。</p>
</content>`
  },
  {
    name: '场景4：无 content 标签的纯台词文本',
    raw: `<p>月野绫(温和):晚上好呢，非白君。这么晚突然跑过来，没吓到你吧？</p>
<p>非白(惊讶):老师？你怎么会这个时候过来……出什么事了吗？</p>`
  }
];

function runSimulate(rawHtml) {
  const hasContentTag = /<content\b[^>]*>([\s\S]*?)<\/content>/i.test(rawHtml);
  const hasEscapedContentTag = /&lt;content\b[^&]*&gt;([\s\S]*?)&lt;\/content&gt;/i.test(rawHtml);

  let contentText = rawHtml;
  if (hasContentTag) {
    const m = rawHtml.match(/([\s\S]*?)<content\b[^>]*>([\s\S]*?)<\/content>([\s\S]*)/i);
    if (m) contentText = m[2];
  } else if (hasEscapedContentTag) {
    const m = rawHtml.match(/([\s\S]*?)&lt;content\b[^&]*&gt;([\s\S]*?)&lt;\/content&gt;([\s\S]*)/i);
    if (m) contentText = m[2];
  }

  const cleanText = parser.extractSourceText(contentText);
  const lines = cleanText.split('\n');
  const nodes = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parsed = parser.parseLine(line);
    nodes.push({ line, parsed });
  }

  return { contentText, cleanText, lines, nodes };
}

testCases.forEach(tc => {
  console.log(`\n=================== ${tc.name} ===================`);
  const res = runSimulate(tc.raw);
  console.log(`检测到节点数: ${res.nodes.length}`);
  res.nodes.forEach((n, idx) => {
    console.log(`  [节点 ${idx + 1}] -> isBubble: ${!!(n.parsed && n.parsed.isBubble)}, isInfo: ${!!(n.parsed && n.parsed.isInfo)}, isFx: ${!!(n.parsed && n.parsed.isFx)}, text: "${(n.parsed && n.parsed.text) || n.line}"`);
  });
});
