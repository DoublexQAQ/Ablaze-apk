export interface AppTheme {
  id: string;
  name: string;
  color: string;
  glow: string;
}

export const THEMES: AppTheme[] = [
  { id: 'clicli', name: '幻月星穹', color: '#0083FF', glow: '#4FC3FF' },
  { id: 'default', name: '烈焰红', color: '#FF4D2E', glow: '#22D3EE' },
  { id: 'blue', name: '深海蓝', color: '#38BDF8', glow: '#A78BFA' },
  { id: 'purple', name: '暗夜紫', color: '#A78BFA', glow: '#F472B6' },
  { id: 'green', name: '翡翠绿', color: '#34D399', glow: '#22D3EE' },
  { id: 'orange', name: '日落橙', color: '#F97316', glow: '#FBBF24' },
  { id: 'gold', name: '鎏金', color: '#FBBF24', glow: '#FB7185' },
];

export interface AppBackground {
  id: string;
  name: string;
  bg: string;
  panel: string;
  card: string;
  text: string;
  muted: string;
  border: string;
  light: boolean;
}

// 固定夜晚模式：背景与组件均为深色，白天模式已从设置中移除
export const BACKGROUNDS: AppBackground[] = [
  { id: 'night', name: '夜晚模式', bg: '#0B0E16', panel: '#151B29', card: 'rgba(21, 27, 41, 0.86)', text: '#FFFFFF', muted: '#8A93A6', border: 'rgba(148, 163, 184, 0.16)', light: false },
];

function normalizeBackgroundId(_id: string | null): string {
  // 固定夜晚模式：白天模式组件适配不完善，已从设置中移除切换入口
  return 'night';
}

export function getThemeId(): string {
  try {
    return localStorage.getItem('ablaze:theme') || 'clicli';
  } catch {
    return 'clicli';
  }
}

export function getBackgroundId(): string {
  return normalizeBackgroundId(localStorage.getItem('ablaze:background'));
}

export function applyBackground(id: string): void {
  const normalized = normalizeBackgroundId(id);
  try {
    localStorage.setItem('ablaze:background', normalized);
  } catch {}
  const b = BACKGROUNDS.find((x) => x.id === normalized) || BACKGROUNDS[0];
  let style = document.getElementById('ablaze-background-style') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'ablaze-background-style';
    document.head.appendChild(style);
  }
  document.documentElement.setAttribute('data-ablaze-bg', b.light ? 'light' : 'dark');
  style.textContent = `
    :root {
      --ablaze-bg: ${b.bg};
      --ablaze-panel: ${b.panel};
      --ablaze-card: ${b.card};
      --ablaze-text: ${b.text};
      --ablaze-muted: ${b.muted};
      --ablaze-border: ${b.border};
      --ablaze-header: ${b.light ? 'rgba(242, 245, 250, 0.9)' : 'rgba(8, 10, 17, 0.88)'};
      color-scheme: ${b.light ? 'light' : 'dark'};
    }
  `;
}

export function applyTheme(id: string): void {
  try {
    localStorage.setItem('ablaze:theme', id);
  } catch {}
  const t = THEMES.find((x) => x.id === id) || THEMES[0];
  let style = document.getElementById('ablaze-theme-style') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'ablaze-theme-style';
    document.head.appendChild(style);
  }
  style.textContent = `
      :root {
        --ablaze-accent: ${t.color};
        --ablaze-accent-2: ${t.glow};
      }
      .bg-ablaze-accent { background-color: ${t.color} !important; }
      .text-ablaze-accent { color: ${t.color} !important; }
      .border-ablaze-accent { border-color: ${t.color} !important; }
      .from-ablaze-accent { --tw-gradient-from: ${t.color} !important; }
      .ring-ablaze-accent { --tw-ring-color: ${t.color} !important; }
      [class*="bg-ablaze-accent"] { background-color: ${t.color} !important; }
      [class*="text-ablaze-accent"] { color: ${t.color} !important; }
    `;
}
