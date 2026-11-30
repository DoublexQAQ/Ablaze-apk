import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  onError?: (msg: string) => void;
}
interface State {
  err: string;
}

/** 播放器兜底：任何渲染期异常都显示出来，别给一片黑屏 */
export default class PlayerBoundary extends Component<Props, State> {
  state: State = { err: '' };

  static getDerivedStateFromError(e: unknown): State {
    return { err: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }

  componentDidCatch(e: unknown, info: unknown) {
    console.error('[Ablaze] player crashed', e, info);
    this.props.onError?.(e instanceof Error ? e.message : String(e));
  }

  render() {
    if (this.state.err) {
      return (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black px-6 text-center">
          <p className="text-white/90 text-sm">播放器崩了</p>
          <p className="text-white/45 text-[11px] break-all max-w-sm font-number">{this.state.err}</p>
        </div>
      );
    }
    return this.props.children;
  }
}
