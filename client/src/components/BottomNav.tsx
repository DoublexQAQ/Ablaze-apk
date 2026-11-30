import { useLocation, useNavigate } from 'react-router-dom';
import { getSourceById } from '../utils/sources';

const navItems = [
  { path: '/cms', icon: '/clicli/nav_home.png', iconActive: '/clicli/nav_home_selected.png', label: '主页' },
  { path: '/category', icon: '/clicli/nav_new_film.png', iconActive: '/clicli/nav_new_film_selected.png', label: '分类' },
  { path: '/profile', icon: '/clicli/nav_me.png', iconActive: '/clicli/nav_me_selected.png', label: '我的' },
];

export default function BottomNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const sourceParam = params.get('source');

  const sourceGroup = sourceParam ? getSourceById(sourceParam).group : null;

  const isActive = (path: string) => {
    // 主页：/cms 以及从主页进详情/分类
    if (path === '/cms') {
      return (
        location.pathname === '/cms' ||
        ((location.pathname.startsWith('/detail') || location.pathname === '/anime' || location.pathname === '/movies') &&
          sourceGroup !== null)
      );
    }
    // 分类：/category 路由 + 从分类进详情
    if (path === '/category') {
      return (
        location.pathname.startsWith('/category') ||
        (location.pathname.startsWith('/detail') && sourceGroup === 'cms')
      );
    }
    return location.pathname.startsWith(path);
  };

  return (
    <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-app z-50 px-3 pb-[calc(env(safe-area-inset-bottom,0px)+10px)] pointer-events-none">
      <div
        className="relative pointer-events-auto rounded-2xl gradient-border overflow-hidden shadow-[0_18px_50px_rgba(0,0,0,0.6)]"
        style={{
          backgroundImage:
            "linear-gradient(180deg, rgba(8, 10, 17, 0.18), rgba(8, 10, 17, 0.62)), url('/clicli/bottombar_background.png')",
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        <div className="relative flex items-center justify-around h-[62px] px-1">
          {navItems.map(({ path, icon, iconActive, label }) => {
            const active = isActive(path);
            return (
              <button
                key={path}
                onClick={() => {
                  if (active) return;
                  // 底部 tab 一律 replace：不把中间页塞进历史，避免套壳
                  navigate(path, { replace: true });
                }}
                className="relative flex flex-col items-center justify-center gap-1 w-24 h-[58px] min-w-0 active:scale-95 transition-transform"
              >
                <img
                  src={active ? iconActive : icon}
                  alt={label}
                  className={`w-9 h-9 object-contain transition-all duration-300 ${active ? 'drop-shadow-[0_0_10px_rgba(0,131,255,0.75)]' : 'opacity-80'}`}
                />
                <span
                  className={`text-[10px] leading-none ${
                    active ? 'text-white font-bold' : 'text-ablaze-muted font-medium'
                  }`}
                >
                  {label}
                </span>
                <span
                  className={`absolute bottom-0 w-5 h-0.5 rounded-full transition-all duration-300 ${
                    active ? 'bg-ablaze-accent shadow-[0_0_10px_rgba(255,77,46,0.8)]' : 'bg-transparent'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
