// 一键跑全部回归测试，并逐项报告真实退出码。
//
// 为什么需要这个文件：在 Windows cmd 里用
//   for %f in (...) do @(node tests\%f.js & echo %errorlevel%)
// 报告退出码是不可信的 —— cmd 会在**解析期**就展开 %errorlevel%，拿到的是上一条命令的旧值，
// 于是失败的测试也会被显示成 exit 0（假的"全绿"）。这里用 spawnSync 逐个跑、逐个取真实 status。
//
// 用法（在仓库根目录下）：node tests/run_all.js
const { spawnSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const tests = [
  'test_parser.js',
  'test_security_compat.js',
  'verify_build_sync.js',
  'test_unification.js',
  'test_panel_scroll.js',
  'test_fix_3points.js',
  'test_extension_render.js',
];

let fail = 0;
for (const t of tests) {
  const r = spawnSync(process.execPath, [path.join('tests', t)], { cwd: root, encoding: 'utf8' });
  const code = r.status;
  if (code !== 0) fail++;
  console.log((code === 0 ? '[PASS] ' : '[FAIL] ') + t + '  (exit ' + code + ')');
  if (code !== 0) {
    const out = (r.stdout || '') + (r.stderr || '');
    out.split(/\r?\n/)
      .filter((l) => /✗|❌|Error|失败/.test(l))
      .slice(0, 8)
      .forEach((l) => console.log('        ' + l));
  }
}

console.log('\n合计: ' + (tests.length - fail) + '/' + tests.length + ' 通过' + (fail ? '  ❌ 有 ' + fail + ' 项失败' : '  🎉 全部通过'));
process.exit(fail ? 1 : 0);
