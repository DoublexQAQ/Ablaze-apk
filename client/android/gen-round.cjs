// 只重新生成圆形图标（正确写法）
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const SRC = 'F:\\Double\\桌面\\Ablaze-upload\\ablaze图标.png';
const RES = 'F:\\Double\\桌面\\Ablaze-upload\\client\\android\\app\\src\\main\\res';
const MAGICK = 'C:\\Program Files\\ImageMagick-7.1.2-Q16-HDRI\\magick.exe';

const SIZES = [
  ['mipmap-mdpi', 48],
  ['mipmap-hdpi', 72],
  ['mipmap-xhdpi', 96],
  ['mipmap-xxhdpi', 144],
  ['mipmap-xxxhdpi', 192],
];

for (const [dir, size] of SIZES) {
  const out = path.join(RES, dir, 'ic_launcher_round.png');
  // 先生成一张同尺寸的圆形遮罩，再合成
  execFileSync(MAGICK, [
    '-size', `${size}x${size}`, 'xc:none',
    '-fill', 'white',
    '-draw', `circle ${size / 2 - 0.5},${size / 2 - 0.5} ${size / 2 - 0.5},0.5`,
    path.join(RES, dir, '_mask.png'),
  ]);
  execFileSync(MAGICK, [
    SRC,
    '-resize', `${size}x${size}`,
    path.join(RES, dir, '_base.png'),
  ]);
  execFileSync(MAGICK, [
    path.join(RES, dir, '_base.png'),
    path.join(RES, dir, '_mask.png'),
    '-alpha', 'off',
    '-compose', 'CopyOpacity',
    '-composite',
    '-strip',
    out,
  ]);
  fs.unlinkSync(path.join(RES, dir, '_mask.png'));
  fs.unlinkSync(path.join(RES, dir, '_base.png'));
  console.log(`✅ ${dir} round ${size}px`);
}
console.log('完成');
