// m3u8 文本级缓存：详情页探活时已拉过 master，观看页可直接复用
// 避免同一 URL 短时间内重复请求源站

const masterCache = new Map<string, { text: string; at: number }>();
const TTL = 3 * 60_000;

export function cacheMaster(url: string, text: string): void {
  if (masterCache.size > 300) {
    const now = Date.now();
    for (const [k, v] of masterCache) if (now - v.at > TTL) masterCache.delete(k);
    if (masterCache.size > 300) masterCache.clear();
  }
  masterCache.set(url, { text, at: Date.now() });
}

export function getMaster(url: string): string | undefined {
  const hit = masterCache.get(url);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TTL) {
    masterCache.delete(url);
    return undefined;
  }
  return hit.text;
}

export function clearMasterCache(): void {
  masterCache.clear();
}
