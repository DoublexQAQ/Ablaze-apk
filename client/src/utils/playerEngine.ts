export type PlayerEngine = 'native' | 'web';

const KEY = 'ablaze:playerEngine';

export function getPlayerEngine(): PlayerEngine {
  try {
    return localStorage.getItem(KEY) === 'web' ? 'web' : 'native';
  } catch {
    return 'native';
  }
}

export function canUseNativePlayer(): boolean {
  const c = (window as any).Capacitor;
  return !!c && c.isNativePlatform?.() && !!c.Plugins?.AblazePlayer;
}
