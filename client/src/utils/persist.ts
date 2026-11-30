// 观看数据持久化：本地 localStorage（快速读写）+ 公共 Documents 目录备份（卸载 App 也保留）
// APK 环境：每次数据变化后备份到手机 公共文档/Documents/Ablaze/ablaze-data.json
//          → 即使删除 App，观看历史和收藏仍在手机里，除非用户手动删除该文件
// DEV 环境：仅用 localStorage，不做文件备份
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { getMode } from './nativeFetch';

const BACKUP_DIR = 'Ablaze';
const BACKUP_FILE = 'Ablaze/ablaze-data.json';
const isApk = getMode() === 'APK';

/** 收集所有 ablaze: 数据 */
function collectAll(): Record<string, string> {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('ablaze:')) data[k] = localStorage.getItem(k) || '';
  }
  return data;
}

/** 写入公共 Documents 目录（卸载保留） */
export async function backupData(): Promise<void> {
  if (!isApk) return;
  // mkdir 在目录已存在时可能直接抛错，单独吞掉，不能中断写文件
  try {
    await Filesystem.mkdir({ path: BACKUP_DIR, directory: Directory.Documents, recursive: true });
  } catch (mkdirErr) {
    console.warn('[Ablaze] 备份目录已存在(忽略):', (mkdirErr as any)?.message || mkdirErr);
  }
  try {
    await Filesystem.writeFile({
      path: BACKUP_FILE,
      data: JSON.stringify(collectAll()),
      directory: Directory.Documents,
      recursive: true,
      encoding: Encoding.UTF8,
    });
  } catch (e) {
    console.warn('[Ablaze] 数据备份失败(忽略):', (e as any)?.message || e);
  }
}

/** App 启动时：若本地无任何 ablaze 数据，则从公共目录备份恢复（卸载重装后找回数据） */
export async function restoreFromDisk(): Promise<boolean> {
  if (!isApk) return false;
  // 本地已有数据则不覆盖
  let hasLocal = false;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('ablaze:')) { hasLocal = true; break; }
  }
  if (hasLocal) return false;
  try {
    const res = await Filesystem.readFile({ path: BACKUP_FILE, directory: Directory.Documents, encoding: Encoding.UTF8 });
    const data = JSON.parse(res.data as string);
    let restored = 0;
    for (const [k, v] of Object.entries(data)) {
      if (k.startsWith('ablaze:')) { localStorage.setItem(k, v as string); restored++; }
    }
    if (restored > 0) console.log(`[Ablaze] 已从公共目录恢复 ${restored} 条数据`);
    return restored > 0;
  } catch {
    return false;
  }
}

// 防抖备份（数据频繁变化时合并写入）
let _t: ReturnType<typeof setTimeout> | null = null;
export function backupDebounced(): void {
  if (!isApk) return;
  if (_t) clearTimeout(_t);
  _t = setTimeout(() => { _t = null; void backupData(); }, 1200);
}
