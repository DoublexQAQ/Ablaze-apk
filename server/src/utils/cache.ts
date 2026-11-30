import { LRUCache } from 'lru-cache';

const cache = new LRUCache<string, any>({
  max: 500,
  ttl: 1000 * 60 * 5, // 5 minutes
});

export function getCache(key: string): any | undefined {
  return cache.get(key);
}

export function setCache(key: string, value: any): void {
  cache.set(key, value);
}

export function hasCache(key: string): boolean {
  return cache.has(key);
}

export function clearCache(): void {
  cache.clear();
}
