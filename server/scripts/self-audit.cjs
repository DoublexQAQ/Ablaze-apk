// 自查：未使用文件、未使用导出、可疑代码模式
const fs = require('node:fs');
const path = require('node:path');

const SRC = 'F:\\Double\\桌面\\Ablaze-upload\\client\\src';

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

const files = walk(SRC);
const contents = new Map(files.map((f) => [f, fs.readFileSync(f, 'utf8')]));

console.log('=== 1. 未被任何文件引用的模块 ===');
const unusedFiles = [];
for (const f of files) {
  const rel = path.relative(SRC, f).replace(/\\/g, '/').replace(/\.(ts|tsx)$/, '');
  const base = path.basename(f).replace(/\.(ts|tsx)$/, '');
  // 入口文件跳过
  if (base === 'main' || base === 'App') continue;

  let used = false;
  for (const [other, txt] of contents) {
    if (other === f) continue;
    // 匹配 from '../xxx' 或 from './xxx'
    const re = new RegExp(`from\\s+['"][^'"]*${base}['"]|import\\s+['"][^'"]*${base}['"]`);
    if (re.test(txt)) { used = true; break; }
  }
  if (!used) unusedFiles.push(rel);
}
unusedFiles.forEach((f) => console.log('  ⚠️ ' + f));
if (!unusedFiles.length) console.log('  ✅ 无');

console.log('\n=== 2. 每个文件的 export 是否被外部使用 ===');
const trulyUnused = [];
for (const f of files) {
  const txt = contents.get(f);
  const base = path.basename(f).replace(/\.(ts|tsx)$/, '');
  const exports = [...txt.matchAll(/export\s+(?:async\s+)?(?:function|const|class|interface|type|enum)\s+(\w+)/g)].map((m) => m[1]);

  const externals = [];
  for (const name of exports) {
    let usedElsewhere = false;
    for (const [other, otxt] of contents) {
      if (other === f) continue;
      // 别的文件 import 了它
      if (new RegExp(`import[^;]*\\b${name}\\b[^;]*from`).test(otxt)) { usedElsewhere = true; break; }
    }
    // 自己文件内用了几次
    const selfUses = (txt.match(new RegExp(`\\b${name}\\b`, 'g')) || []).length;
    if (!usedElsewhere && selfUses <= 1) externals.push(name);
  }
  if (externals.length) {
    trulyUnused.push({ file: path.relative(SRC, f), names: externals });
  }
}
trulyUnused.forEach((u) => console.log(`  ⚠️ ${u.file}: ${u.names.join(', ')}`));
if (!trulyUnused.length) console.log('  ✅ 无');

console.log('\n=== 3. 可疑代码模式 ===');
const patterns = [
  { name: 'TODO/FIXME', re: /\/\/\s*(TODO|FIXME|XXX|HACK)/i },
  { name: 'console.log 残留', re: /console\.log\(/ },
  { name: '空的 catch', re: /catch\s*(\([^)]*\))?\s*\{\s*\}/ },
  { name: 'any 类型', re: /:\s*any\b/ },
  { name: '未 await 的 Promise', re: /^\s+\w+\([^)]*\);?\s*$/m },
];

for (const p of patterns) {
  const hits = [];
  for (const [f, txt] of contents) {
    const lines = txt.split('\n');
    lines.forEach((line, i) => {
      if (p.re.test(line)) hits.push(`${path.relative(SRC, f)}:${i + 1}`);
    });
  }
  console.log(`  ${p.name}: ${hits.length} 处`);
  if (p.name === '空的 catch' && hits.length) hits.slice(0, 10).forEach((h) => console.log('    ' + h));
}

console.log('\n=== 4. 可能的内存泄漏：未清理的定时器/监听 ===');
for (const [f, txt] of contents) {
  const setT = (txt.match(/setInterval\(/g) || []).length;
  const clearT = (txt.match(/clearInterval\(/g) || []).length;
  const addE = (txt.match(/addEventListener\(/g) || []).length;
  const remE = (txt.match(/removeEventListener\(/g) || []).length;

  if (setT > clearT) console.log(`  ⚠️ ${path.relative(SRC, f)}: setInterval ${setT} vs clearInterval ${clearT}`);
  if (addE > remE) console.log(`  ⚠️ ${path.relative(SRC, f)}: addEventListener ${addE} vs removeEventListener ${remE}`);
}
console.log('  （无输出 = 全部配对）');
