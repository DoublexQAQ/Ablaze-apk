import { useCallback, useEffect, useRef, useState } from 'react';

export interface GestureState {
  /** 'volume' | 'brightness' | 'seek' | null */
  mode: 'volume' | 'brightness' | 'seek' | null;
  /** 0-100 当前值（音量/亮度/进度百分比） */
  value: number;
  /** 提示文案 */
  label: string;
}

interface UsePlayerGesturesOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** 是否启用（全屏才启用） */
  enabled: boolean;
  /** 长按倍速（默认 2x） */
  longPressRate?: number;
  onLongPressChange?: (speeding: boolean) => void;
  /** 轻点（没滑动、没长按）时触发，用于唤出/收起控制条 */
  onTap?: () => void;
}

/**
 * 腾讯视频式手势：
 *  - 左半屏上下滑 = 亮度
 *  - 右半屏上下滑 = 音量
 *  - 横滑 = 快进/快退
 *  - 长按 = 2 倍速
 */
export function usePlayerGestures({
  videoRef,
  containerRef,
  enabled,
  longPressRate = 2,
  onLongPressChange,
  onTap,
}: UsePlayerGesturesOptions) {
  const [gesture, setGesture] = useState<GestureState>({ mode: null, value: 0, label: '' });
  const [brightness, setBrightness] = useState(1);
  const [volume, setVolume] = useState(1);
  const [longPressing, setLongPressing] = useState(false);

  const start = useRef({ x: 0, y: 0, t: 0, v0: 0, vol0: 1, br0: 1, active: false, dir: '' as '' | 'h' | 'v' });
  const timer = useRef<number | null>(null);
  /** 清手势提示的延时器（卸载要清掉，否则 setState on unmounted） */
  const clearHintTimer = useRef<number | null>(null);
  const prevRate = useRef(1);

  /** 应用亮度：给容器加滤镜（原生亮度 API 在 WebView 里不可用） */
  const applyBrightness = useCallback(
    (v: number) => {
      const clamped = Math.max(0.15, Math.min(1, v));
      setBrightness(clamped);
      const el = containerRef.current;
      if (el) el.style.filter = `brightness(${clamped})`;
      try {
        localStorage.setItem('ablaze:brightness', String(clamped));
      } catch {}
    },
    [containerRef]
  );

  /** 恢复上次亮度 */
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem('ablaze:brightness'));
      if (Number.isFinite(saved) && saved > 0.1) {
        setBrightness(saved);
        applyBrightness(saved);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyVolume = useCallback(
    (v: number) => {
      const clamped = Math.max(0, Math.min(1, v));
      setVolume(clamped);
      const vid = videoRef.current;
      if (vid) {
        vid.volume = clamped;
        vid.muted = clamped <= 0.01;
      }
    },
    [videoRef]
  );

  /** 同步初始音量 */
  useEffect(() => {
    const vid = videoRef.current;
    if (vid) setVolume(vid.volume);
  }, [videoRef]);

  const clearLongPress = useCallback(() => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (longPressing) {
      const vid = videoRef.current;
      if (vid) vid.playbackRate = prevRate.current;
      setLongPressing(false);
      onLongPressChange?.(false);
    }
  }, [longPressing, videoRef, onLongPressChange]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!enabled) return;
      const vid = videoRef.current;
      start.current = {
        x: e.clientX,
        y: e.clientY,
        t: Date.now(),
        v0: vid?.currentTime || 0,
        vol0: volume,
        br0: brightness,
        active: true,
        dir: '',
      };
      // 长按加速：420ms 后触发
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const v = videoRef.current;
        if (!v || !start.current.active || start.current.dir) return;
        prevRate.current = v.playbackRate || 1;
        v.playbackRate = longPressRate;
        setLongPressing(true);
        onLongPressChange?.(true);
        setGesture({ mode: null, value: 0, label: `${longPressRate}x 倍速播放中` });
        console.log('[Ablaze] 长按加速', longPressRate);
      }, 420);
    },
    [enabled, videoRef, volume, brightness, longPressRate, onLongPressChange]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!enabled || !start.current.active) return;
      const dx = e.clientX - start.current.x;
      const dy = e.clientY - start.current.y;

      // 判定方向（超过 8px 才定）
      if (!start.current.dir) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        start.current.dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
        // 一旦开始滑，取消长按
        if (timer.current) {
          window.clearTimeout(timer.current);
          timer.current = null;
        }
      }

      const box = containerRef.current?.getBoundingClientRect();
      if (!box) return;

      if (start.current.dir === 'h') {
        // 横滑快进：整屏宽度 = 总时长
        const vid = videoRef.current;
        if (!vid || !isFinite(vid.duration)) return;
        const ratio = dx / box.width;
        const target = Math.max(0, Math.min(vid.duration, start.current.v0 + ratio * vid.duration));
        const pct = (target / vid.duration) * 100;
        setGesture({ mode: 'seek', value: pct, label: `${fmt(target)} / ${fmt(vid.duration)}` });
      } else {
        // 竖滑：左亮度 / 右音量，整屏高度 = 100%
        const ratio = -dy / (box.height * 0.6);
        const isLeft = start.current.x < box.left + box.width / 2;
        if (isLeft) {
          const v = Math.max(0.15, Math.min(1, start.current.br0 + ratio));
          applyBrightness(v);
          setGesture({ mode: 'brightness', value: v * 100, label: `亮度 ${Math.round(v * 100)}%` });
        } else {
          const v = Math.max(0, Math.min(1, start.current.vol0 + ratio));
          applyVolume(v);
          setGesture({ mode: 'volume', value: v * 100, label: `音量 ${Math.round(v * 100)}%` });
        }
      }
    },
    [enabled, containerRef, videoRef, applyBrightness, applyVolume]
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (!enabled) return;
      const box = containerRef.current?.getBoundingClientRect();
      const vid = videoRef.current;
      const moved = start.current.dir !== '';
      const heldMs = Date.now() - start.current.t;

      // 横滑结束才真正 seek
      if (start.current.dir === 'h' && box && vid && isFinite(vid.duration) && gesture.mode === 'seek') {
        const dx = e.clientX - start.current.x;
        const ratio = dx / box.width;
        vid.currentTime = Math.max(0, Math.min(vid.duration, start.current.v0 + ratio * vid.duration));
      }

      // 纯点击（没滑动、按住 < 500ms）→ 通知外层切换控制条
      if (!moved && heldMs < 500) {
        onTap?.();
      }

      start.current.active = false;
      start.current.dir = '';
      clearLongPress();
      // 迟一点清提示，让用户看清数值（卸载时也要清掉）
      if (clearHintTimer.current) window.clearTimeout(clearHintTimer.current);
      clearHintTimer.current = window.setTimeout(
        () => setGesture({ mode: null, value: 0, label: '' }),
        350
      );
    },
    [enabled, containerRef, videoRef, gesture.mode, clearLongPress, onTap]
  );

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      if (clearHintTimer.current) window.clearTimeout(clearHintTimer.current);
    };
  }, []);

  return {
    gesture,
    brightness,
    volume,
    longPressing,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
    applyBrightness,
    applyVolume,
  };
}

function fmt(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '00:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
