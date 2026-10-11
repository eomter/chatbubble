// 临时脚本：生成 v2 音效爆炸框本地预览页（真实渲染链路：style.css + parser.js）
// 输出深色版 burst-v2.html 与浅色版 burst-v2-light.html（自动检测 body 背景切换主题）
const fs = require('fs');
const base = 'D:/My Project/sillytavern/自研气泡系统/';

const style = fs.readFileSync(base + 'src/engine/style.css', 'utf8');
const parser = fs.readFileSync(base + 'src/engine/parser.js', 'utf8');

function block(sourceText) {
  return '<div style="background:#2b2d31;border:1px solid rgba(255,255,255,0.06);border-radius:12px;padding:16px 14px;margin:0 0 22px 0;">' +
    '<textarea class="dc-source" style="display:none;">' + sourceText.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</textarea>' +
    '<div class="dc-root"></div>' +
  '</div>';
}

function blockLight(sourceText) {
  return '<div style="background:#ffffff;border:1px solid rgba(0,0,0,0.08);border-radius:12px;padding:16px 14px;margin:0 0 22px 0;">' +
    '<textarea class="dc-source" style="display:none;">' + sourceText.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</textarea>' +
    '<div class="dc-root"></div>' +
  '</div>';
}

function page(bg, card, label) {
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    '<title>音效爆炸框 v2 预览 - ' + label + '</title><style>' +
    'body{margin:0;padding:24px 18px;background:' + bg + ';font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;}' +
    'h2{color:' + (label === '浅色' ? '#57606a' : '#949ba4') + ';font-size:14px;font-weight:600;margin:18px 0 10px;}' +
    style +
    '</style></head><body>' +
    '<h2>1 级音效 [#咔嚓]</h2>' + (label === '浅色' ? blockLight : block)('\u005b#\u5494\u5693\u005d') +
    '<h2>2 级音效 [##咚咚咚]</h2>' + (label === '浅色' ? blockLight : block)('\u005b##\u54da\u54da\u54da\u005d') +
    '<h2>3 级音效 [###剧烈爆炸！！]</h2>' + (label === '浅色' ? blockLight : block)('\u005b###\u5267\u70c8\u7206\u70b8\uff01\uff01\u005d') +
    '<h2>长文本 2 级（验证直线拓展连接）</h2>' + (label === '浅色' ? blockLight : block)('\u005b##\u5495\u565c\u5495\u565c\u5495\u565c\u5495\u565c\u5495\u565c\u5495\u565c\u5495\u565c\u5495\u565c\u005d') +
    '<h2>混合消息（对白+音效+旁白）</h2>' + (label === '浅色' ? blockLight : block)(
      '\u6708\u91ce\u7eeb(\u6e29\u548c):\u665a\u4e0a\u597d\u5462\uff0c\u975e\u767d\u541b\u3002\\n\\n' +
      '\u005b##\u54da\u54da\u005d\\n\\n' +
      '\u95e8\u5916\u7a81\u7136\u4f20\u6765\u4e00\u9635\u6025\u4fc3\u7684\u53e9\u95e8\u58f0\u3002'
    ) +
    '<script>try{' + parser + '}catch(e){document.body.innerHTML += "<pre>" + e.stack + "</pre>";}</script>' +
    '</body></html>';
}

fs.writeFileSync(base + 'preview/burst-v2.html', page('#313338', '', '深色'), 'utf8');
fs.writeFileSync(base + 'preview/burst-v2-light.html', page('#e8e9eb', '', '浅色'), 'utf8');
console.log('OK -> preview/burst-v2.html + preview/burst-v2-light.html');
