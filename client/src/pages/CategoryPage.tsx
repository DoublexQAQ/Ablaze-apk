import { useEffect, useState } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import CategoryPanel from '../components/CategoryPanel';
import VideoCard from '../components/VideoCard';
import { VideoGridSkeleton } from '../components/VideoCardSkeleton';
import { ANIME_CATEGORIES, MOVIE_CATEGORIES, getSourceById, getCmsSourceKey } from '../utils/sources';
import { fetchCmsClasses } from '../services/cms';
import { getCachedClasses, cacheClasses } from '../services/playCache';
import { ChevronLeft, RotateCw, ChevronRight } from 'lucide-react';

const CMS_SOURCE_ID = 'cms';

interface CmsClass {
  type_id: number;
  type_pid: number;
  type_name: string;
}

export default function CategoryPage() {
  const { categoryId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const sourceId = searchParams.get('source') || CMS_SOURCE_ID;
  const source = getSourceById(sourceId);

  // ── CMS：分类目录（按父类分组）──
  const [classes, setClasses] = useState<CmsClass[]>([]);
  const [classLoading, setClassLoading] = useState(true);
  const [classErr, setClassErr] = useState('');

  useEffect(() => {
    if (source.group !== 'cms') return;
    let alive = true;

    // 先吃缓存：反复进出分类页不重拉、不闪骨架
    const srcKey = getCmsSourceKey();
    const cached = getCachedClasses(srcKey);
    if (cached && cached.length > 0) {
      setClasses(cached as CmsClass[]);
      setClassLoading(false);
      return;
    }

    setClassLoading(true);
    setClassErr('');
    fetchCmsClasses(srcKey)
      .then((list) => {
        if (!alive) return;
        setClasses(list as CmsClass[]);
        cacheClasses(srcKey, list as { type_id: number; type_pid: number; type_name: string }[]);
      })
      .catch((e) => {
        if (alive) setClassErr(e?.message || '分类加载失败');
      })
      .finally(() => {
        if (alive) setClassLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [source.group, sourceId]);

  // 非 CMS 源：保持原有行为
  if (source.group !== 'cms') {
    const categories = source.group === 'movie' ? MOVIE_CATEGORIES : ANIME_CATEGORIES;
    const activeId = categoryId || categories[0]?.id || '1';
    return (
      <CategoryPanel
        sourceId={sourceId}
        categories={categories}
        categoryId={activeId}
        onCategoryChange={(id) => navigate(`/category/${id}?source=${sourceId}`)}
        onBack={() => navigate(-1)}
      />
    );
  }

  // ── CMS 分类列表态（带 categoryId）──
  if (categoryId) {
    const cur = classes.find((c) => String(c.type_id) === categoryId);
    // 标签条只列同一父类下的兄弟分类；找不父类就用子类全集
    const siblings = cur
      ? classes.filter((c) => c.type_pid === cur.type_pid && c.type_pid !== 0)
      : [];
    const tabs = siblings.length > 0 ? siblings : classes.filter((c) => c.type_pid !== 0);

    return (
      <div>
        <div
          className="sticky top-0 z-40 backdrop-blur-xl px-4 py-3 flex items-center gap-2"
          style={{ backgroundColor: 'var(--ablaze-header)', borderBottom: '1px solid var(--ablaze-border)' }}
        >
          <button onClick={() => navigate('/category')} className="icon-btn flex-shrink-0" aria-label="返回分类">
            <ChevronLeft size={19} className="text-white" />
          </button>
          <h1 className="text-base font-title font-bold text-white truncate">{cur?.type_name || '分类'}</h1>
          {classLoading && <span className="text-[10px] text-ablaze-muted">加载中…</span>}
        </div>
        <CategoryPanel
          sourceId={CMS_SOURCE_ID}
          categories={tabs.map((c) => ({ id: String(c.type_id), name: c.type_name }))}
          categoryId={categoryId}
          onCategoryChange={(id) =>
            // replace：切换兄弟分类不堆历史，返回时直接回目录
            navigate(`/category/${id}?source=${CMS_SOURCE_ID}`, { replace: true })
          }
        />
      </div>
    );
  }

  // ── CMS 分类目录态（无 categoryId）──
  const roots = classes.filter((c) => c.type_pid === 0);
  const childrenOf = (pid: number) => classes.filter((c) => c.type_pid === pid);
  // 有些源分类是扁平结构（没有 type_pid），直接平铺
  const flat = roots.length === 0 || classes.every((c) => c.type_pid === 0) ? classes : [];

  return (
    <div className="pb-4">
      <header
        className="sticky top-0 z-40 backdrop-blur-xl"
        style={{ backgroundColor: 'var(--ablaze-header)', borderBottom: '1px solid var(--ablaze-border)' }}
      >
        <div className="px-4 pt-3 pb-3">
          <div className="flex items-end gap-2">
            <h1 className="text-[28px] font-title font-black text-gradient leading-none tracking-wide">分类</h1>
            <span className="text-[11px] text-ablaze-muted font-medium mb-0.5">共 {classes.length} 个</span>
          </div>
        </div>
      </header>

      {classLoading ? (
        <div className="p-4"><VideoGridSkeleton count={6} /></div>
      ) : classErr ? (
        <div className="px-4 pt-16 flex flex-col items-center gap-3">
          <p className="text-red-400 text-sm">{classErr}</p>
          <button onClick={() => window.location.reload()} className="chip chip-active text-xs">
            <RotateCw size={13} />
            重试
          </button>
        </div>
      ) : (
        <div className="px-4 pt-3 space-y-5">
          {flat.length > 0
            ? (
              <div className="grid grid-cols-3 gap-2.5">
                {flat.map((c) => (
                  <button
                    key={c.type_id}
                    onClick={() => navigate(`/category/${c.type_id}?source=${CMS_SOURCE_ID}`)}
                    className="glass rounded-xl px-3 py-4 text-sm text-white active:scale-95 transition-transform flex items-center justify-between gap-1"
                  >
                    <span className="truncate">{c.type_name}</span>
                    <ChevronRight size={13} className="text-ablaze-muted flex-shrink-0" />
                  </button>
                ))}
              </div>
            )
            : (
              roots.map((root) => {
                const kids = childrenOf(root.type_id);
                return (
                  <section key={root.type_id}>
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-1 h-3.5 rounded-full bg-ablaze-accent" />
                      <h2 className="text-sm font-bold text-white">{root.type_name}</h2>
                      <span className="text-[10px] text-ablaze-muted">{kids.length}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      {kids.map((c) => (
                        <button
                          key={c.type_id}
                          onClick={() => navigate(`/category/${c.type_id}?source=${CMS_SOURCE_ID}`)}
                          className="glass rounded-xl px-3 py-3 text-[13px] text-white active:scale-95 transition-transform flex items-center justify-between gap-1 min-w-0"
                        >
                          <span className="truncate">{c.type_name}</span>
                          <ChevronRight size={12} className="text-ablaze-muted flex-shrink-0" />
                        </button>
                      ))}
                    </div>
                  </section>
                );
              })
            )}
        </div>
      )}
    </div>
  );
}
