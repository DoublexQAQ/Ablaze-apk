// 从源图生成 Android 全套 launcher 图标
// 1. 传统 mipmap-*dpi/ic_launcher.png + ic_launcher_round.png
// 2. 自适应图标 mipmap-anydpi-v26 用的 ic_launcher_foreground.png + 背景
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const SRC = 'F:\\Double\\桌面\\Ablaze-upload\\ablaze图标.png';
const RES = 'F:\\Double\\桌面\\Ablaze-upload\\client\\android\\app\\src\\main\\res';

// 传统图标尺寸（48dp 基准）
const MIPMAPS = [
  ['mipmap-mdpi', 48],
  ['mipmap-hdpi', 72],
  ['mipmap-xhdpi', 96],
  ['mipmap-xxhdpi', 144],
  ['mipmap-xxxhdpi', 192],
];

// 自适应图标：前景 108dp，安全区 66dp（内容占 66/108 ≈ 61%）
const FOREGROUNDS = [
  ['mipmap-mdpi', 108],
  ['mipmap-hdpi', 162],
  ['mipmap-xhdpi', 216],
  ['mipmap-xxhdpi', 324],
  ['mipmap-xxxhdpi', 432],
];

function findMagick() {
  const cands = [
    'magick',
    'C:\\Program Files\\ImageMagick-7.1.2-Q16-HDRI\\magick.exe',
    'C:\\Program Files\\ImageMagick-7.1.0-Q16\\magick.exe',
  ];
  for (const c of cands) {
    try {
      execFileSync(c, ['-version'], { stdio: 'ignore' });
      return c;
    } catch {}
  }
  return null;
}

const magick = findMagick();
console.log('ImageMagick:', magick || '未找到');

if (!magick) {
  console.log('\n需要 ImageMagick。安装：winget install ImageMagick.ImageMagick');
  process.exit(1);
}

// ── 1. 传统方形 + 圆形图标 ──
for (const [dir, size] of MIPMAPS) {
  const out = path.join(RES, dir);
  fs.mkdirSync(out, { recursive: true });

  // 方形（圆角由系统处理，直接输出矩形；图片本身是圆形构图，边缘是粉色）
  execFileSync(magick, [
    SRC,
    '-resize', `${size}x${size}`,
    '-strip',
    path.join(out, 'ic_launcher.png'),
  ]);

  // 圆形
  execFileSync(magick, [
    SRC,
    '-resize', `${size}x${size}`,
    '(', '+clone', '-alpha', 'extract',
    '-draw', `circle ${size / 2},${size / 2} ${size / 2},0`,
    '-negate',
    ')',
    '-compose', 'CopyOpacity',
    '-composite',
    '-strip',
    path.join(out, 'ic_launcher_round.png'),
  ]);

  console.log(`✅ ${dir}  ic_launcher ${size}px + round`);
}

// ── 2. 自适应图标前景 ──
// 前景内容要缩到 66/108，居中留白，避免被系统裁切
for (const [dir, size] of FOREGROUNDS) {
  const out = path.join(RES, dir);
  fs.mkdirSync(out, { recursive: true });
  const inner = Math.round(size * (66 / 108));

  execFileSync(magick, [
    SRC,
    '-resize', `${inner}x${inner}`,
    '-background', 'none',
    '-gravity', 'center',
    '-extent', `${size}x${size}`,
    '-strip',
    path.join(out, 'ic_launcher_foreground.png'),
  ]);

  console.log(`✅ ${dir}  自适应前景 ${size}px（内容 ${inner}px）`);
}

// ── 3. 背景色：取源图四角的颜色 ──
try {
  const txt = execFileSync(magick, [SRC, '-resize', '1x1', '-format', '%[pixel:p{0,0}]', 'info:'], {
    encoding: 'utf8',
  });
  console.log('\n取到背景色:', txt.trim());
} catch {}

console.log('\n完成');
