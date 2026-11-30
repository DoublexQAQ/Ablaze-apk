import { useEffect } from 'react';
import { Routes, Route, useNavigate } from 'react-router-dom';
import { Navigate } from 'react-router-dom';
import BottomNav from './components/BottomNav';
import { useLocation } from 'react-router-dom';
import CategoryPage from './pages/CategoryPage';
import DetailPage from './pages/DetailPage';
import PlayPage from './pages/PlayPage';
import SearchPage from './pages/SearchPage';
import ProfilePage from './pages/ProfilePage';
import CmsPage from './pages/CmsPage';
import WatchPage from './pages/WatchPage';

/** 全局 SPA 导航桥：供非组件上下文（返回键监听）调用，避免整页 reload */
let _nav: ((p: string, opt?: { replace?: boolean }) => void) | null = null;
function navigateTo(p: string, replace = false) {
  if (_nav) _nav(p, { replace });
  else window.history.pushState(null, '', p);
}

/**
 * 清空栈直接回主页。
 * 多层套壳的根因：每次 navigateTo 都是 push，栈越堆越深，
 * 按返回永远退不完。用 replace 覆盖当前条目 + popstate 重置 Router。
 */
function hardGoHome() {
  try {
    // 先把栈压到底：连续 replace 让 history.length 不增长
    window.history.replaceState({ ablaze: 'home' }, '', '/cms');
    // 通知 React Router 重新解析 location
    window.dispatchEvent(new PopStateEvent('popstate', { state: { ablaze: 'home' } }));
  } catch {
    window.location.replace('/cms');
  }
}

export default function App() {
  const routerNavigate = useNavigate();
  useEffect(() => {
    _nav = (p, opt) => routerNavigate(p, opt);
    return () => {
      _nav = null;
    };
  }, [routerNavigate]);

  // 拦截 Android 返回键，改为浏览器后退而非退出应用
  useEffect(() => {
    const win = window as any;
    if (!win.Capacitor) return;
    let active = true;

    /**
     * 分层退出（防套壳）：
     *  全屏 → 观看页 → 详情 → 主页 → 退出
     * 关键：不做「history.back()」，一律显式导航，
     * 否则栈里堆积的中间态会让返回键行为不可预测。
     */
    const BackAct = (path: string): 'exit' | 'back' | 'handled' | 'home' | 'detail' => {
      // 1. 有浮层全屏：先退出全屏
      const fsFlag = (window as any).__ablazeFullscreen;
      if (fsFlag) {
        window.dispatchEvent(new CustomEvent('ablaze:exit-fullscreen'));
        return 'handled';
      }
      // 2. 主页 → 退出 App
      if (path === '/cms' || path === '/') return 'exit';
      // 3. 观看页 → 回来源详情
      if (path.startsWith('/watch') || path.startsWith('/play')) return 'detail';
      // 4. 详情/分类/搜索/我的 → 回主页
      return 'home';
    };

    import('@capacitor/app').then((mod) => {
      mod.App.addListener('backButton', () => {
        if (!active) return;
        const path = window.location.pathname;

        // 离开播放相关页先恢复竖屏
        if (path.startsWith('/play') || path.startsWith('/watch')) {
          try { (window as any).NativeBridge?.setOrientation?.('portrait'); } catch {}
        }

        const act = BackAct(path);

        if (act === 'exit') {
          mod.App.exitApp();
          return;
        }
        if (act === 'handled') {
          return;
        }
        if (act === 'home') {
          hardGoHome();
          return;
        }
        if (act === 'detail') {
          // 观看页/播放页 → 它的来源详情页（用 replace，不再堆栈）
          const aid = path.split('/').filter(Boolean)[1];
          if (aid) navigateTo(`/detail/${aid}?source=cms`, true);
          else hardGoHome();
          return;
        }
        // 兜底
        hardGoHome();
      });
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  // 页面内返回/整页返回都会触发 popstate：离开 /play 时兜底恢复竖屏，
  // 因为“继续观看”整页跳转进入播放页时，组件 cleanup 不会可靠执行。
  useEffect(() => {
    const win = window as any;
    const restoreIfLeavingPlay = () => {
      if (!window.location.pathname.startsWith('/play')) {
        try { win.NativeBridge?.setOrientation?.('portrait'); } catch {}
      }
    };
    window.addEventListener('popstate', restoreIfLeavingPlay);
    return () => window.removeEventListener('popstate', restoreIfLeavingPlay);
  }, []);

  const location = useLocation();
  // 按路由标记页面背景：home/secondary/profile/play 使用不同 clicli 背景图
  useEffect(() => {
    const p = location.pathname;
    if (p === '/' || p === '/cms') {
      document.body.dataset.page = 'home';
    } else if (p === '/profile') {
      document.body.dataset.page = 'profile';
    } else if (p.startsWith('/play') || p.startsWith('/watch')) {
      document.body.dataset.page = 'play';
    } else {
      document.body.dataset.page = 'secondary';
    }
    console.log('[Ablaze] route', JSON.stringify({ path: p, bg: document.body.dataset.page }));
  }, [location.pathname]);
  // 路由级兜底：离开播放相关页才恢复竖屏。
  // /watch 全屏时也要保持横屏+沉浸，不能在这里强改（否则一进全屏就被打回）。
  useEffect(() => {
    const inPlayer = location.pathname.startsWith('/play') || location.pathname.startsWith('/watch');
    const isFs = !!(window as any).__ablazeFullscreen;
    if (inPlayer || isFs) {
      // 播放页 / 全屏浮层自己管方向与沉浸，这里不动
      return;
    }
    const restore = () => {
      try {
        (window as any).NativeBridge?.setOrientation?.('portrait');
        (window as any).NativeBridge?.setImmersive?.(false);
      } catch {}
    };
    restore();
    const t = setTimeout(restore, 350);
    return () => clearTimeout(t);
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-ablaze-bg">
      <Routes>
        <Route path="/" element={<Navigate to="/cms" replace />} />
        <Route path="/cms" element={<WithNav><CmsPage /></WithNav>} />
        <Route path="/category/:categoryId?" element={<WithNav><CategoryPage /></WithNav>} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/detail/:animeId" element={<DetailPage />} />
        <Route path="/watch/:animeId/:playlistId/:episode" element={<WatchPage />} />
        <Route path="/play/:animeId/:playlistId/:episode" element={<PlayPage />} />
        <Route path="/profile" element={<WithNav><ProfilePage /></WithNav>} />
        {/* 旧路径兜底：/anime /movies 一律回主页 */}
        <Route path="/anime" element={<Navigate to="/cms" replace />} />
        <Route path="/movies" element={<Navigate to="/cms" replace />} />
        <Route path="*" element={<Navigate to="/cms" replace />} />
      </Routes>
    </div>
  );
}

function WithNav({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="safe-bottom">{children}</div>
      <BottomNav />
    </>
  );
}
