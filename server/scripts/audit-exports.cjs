// 精确核实：每个 export 是否真的被外部文件 import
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

// 收集所有 import 语句实际引入的标识符
const importedNames = new Set();
for (const [, txt] of contents) {
  const re = /import\s+(?:type\s+)?(?:(\{[^}]*\})|(\w+)|(\*\s+as\s+\w+))?\s*from\s*['"][^'"]+['"]/g;
  let m;
  while ((m = re.exec(txt))) {
    if (m[1]) {
      m[1].replace(/[{}]/g, '').split(',').forEach((s) => {
        const name = s.trim().split(/\s+as\s+/)[0].trim();
        if (name) importedNames.add(name);
      });
    }
    if (m[2]) importedNames.add(m[2].trim());
  }
}

const results = [];
for (const f of files) {
  const txt = contents.get(f);
  const rel = path.relative(SRC, f).replace(/\\/g, '/');

  // 收集导出的标识符
  const names = [];
  for (const m of txt.matchAll(/export\s+(?:async\s+)?(?:function|const|class|interface|type|enum)\s+(\w+)/g)) {
    names.push(m[1]);
  }
  for (const m of txt.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|class)\s+(\w+)/g)) {
    names.push(m[1]);
  }

  const dead = [];
  for (const name of names) {
    if (importedNames.has(name)) continue;
    // 同文件内自用（排除声明那一行）
    const uses = (txt.match(new RegExp(`\\b${name}\\b`, 'g')) || []).length;
    if (uses <= 1) dead.push(name);
  }
  if (dead.length) results.push({ file: rel, dead });
}

console.log('=== 完全未使用的导出（声明后从未被任何地方引用）===');
if (results.length === 0) console.log('  ✅ 无');
results.forEach((r) => console.log(`  ${r.file}\n    → ${r.dead.join(', ')}`));

console.log('\n=== 零引用文件（整文件没有被 import）===');
const orphan = [];
for (const f of files) {
  const txt = contents.get(f);
  const base = path.basename(f).replace(/\.(ts|tsx)$/, '');
  if (base === 'main' || base === 'App') continue;
  let referenced = false;
  for (const [other, otxt] of contents) {
    if (other === f) continue;
    if (new RegExp(`from\\s+['"][^'"]*/${base}['"]`).test(otxt)) { referenced = true; break; }
  }
  if (!referenced) orphan.push(path.relative(SRC, f).replace(/\\/g, '/'));
}
if (!orphan.length) console.log('  ✅ 无');
orphan.forEach((o) => console.log('  ⚠️ ' + o));
