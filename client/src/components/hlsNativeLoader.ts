// APK 专用 hls.js loader：把网络请求转给 CapacitorHttp（原生层，无 CORS）
// 桌面/浏览器继续用默认 XHR loader。
type LoaderContext = any;

function capHttp(): any {
  try {
    const w = window as any;
    if (w.Capacitor?.CapacitorHttp) return w.Capacitor.CapacitorHttp;
    if (w.Capacitor?.Plugins?.CapacitorHttp) return w.Capacitor.Plugins.CapacitorHttp;
  } catch {}
  return null;
}

export function isNativePlatform(): boolean {
  try {
    const c = (window as any).Capacitor;
    return !!c && typeof c.isNativePlatform === 'function' && c.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * 构造一个 hls.js 可用的 loader 类。
 * hls.js 会 new 它并调用 load(context, config, callbacks)。
 * 我们只用 CapacitorHttp 拉数组缓冲，然后按 hls.js 约定回调。
 */
export function makeNativeLoader(HlsClass: any) {
  const BaseLoader = HlsClass.DefaultConfig.loader;

  return class NativeHttpLoader extends BaseLoader {
    private _url = '';
    private _ctrl: AbortController | null = null;
    private _aborted = false;

    load(context: LoaderContext, config: any, callbacks: any) {
      this._url = context.url;
      this._aborted = false;
      const ctx = context;
      const cb = callbacks;

      const headers: Record<string, string> = {};
      if (ctx.headers) {
        for (const [k, v] of Object.entries(ctx.headers)) {
          if (typeof v === 'string') headers[k] = v;
        }
      }
      if (config?.loaderConfig?.timeout) {
        // hls 超时由 CapacitorHttp 的 readTimeout 承担
      }

      const timeoutMs = config?.loaderConfig?.timeout || 20000;
      const startTime = performance.now();

      const Http = capHttp();
      if (!Http) {
        // 没有原生 HTTP，退回默认实现
        super.load(context, config, callbacks);
        return;
      }

      cb.onProgress?.({}, ctx, null, null);

      const isManifest = ctx.type === 'manifest' || ctx.type === 'level';

      Http.get({
        url: this._url,
        headers,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        // 分片统一走 arraybuffer；Capacitor 在部分设备上仍会回 base64 字符串，下面兜底解码
        responseType: isManifest ? 'text' : 'arraybuffer',
      })
        .then((res: any) => {
          if (this._aborted) return;
          if (res.status < 200 || res.status >= 400) {
            cb.onError?.(
              { code: res.status, text: `HTTP ${res.status}` },
              ctx,
              res.status === 404 ? null : this._url,
              null
            );
            return;
          }

          let data: any = res.data;

          if (isManifest) {
            // m3u8 → 文本
            if (typeof data !== 'string') {
              try {
                data = new TextDecoder('utf-8').decode(data);
              } catch {
                data = String(data);
              }
            }
          } else {
            // 分片 → 必须是 Uint8Array
            const ct = String(res.headers?.['Content-Type'] || res.headers?.['content-type'] || '');
            let u8: Uint8Array | null = null;

            if (data instanceof ArrayBuffer) {
              u8 = new Uint8Array(data);
            } else if (ArrayBuffer.isView(data)) {
              u8 = new Uint8Array((data as any).buffer, (data as any).byteOffset, (data as any).byteLength);
            } else if (typeof data === 'string') {
              // 关键：Capacitor 常把二进制塞成 base64 字符串
              const isBase64 = /^[A-Za-z0-9+/=\r\n]+$/.test(data.slice(0, 200)) && !ct.includes('text');
              if (isBase64) {
                try {
                  const bin = atob(data.replace(/[\r\n\s]/g, ''));
                  u8 = new Uint8Array(bin.length);
                  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
                } catch {
                  u8 = null;
                }
              }
              // 不是 base64：按 latin1 直转
              if (!u8) {
                u8 = new Uint8Array(data.length);
                for (let i = 0; i < data.length; i++) u8[i] = data.charCodeAt(i) & 0xff;
              }
            }

            if (!u8 || u8.length === 0) {
              cb.onError?.({ code: 0, text: '分片数据为空或无法解码' }, ctx, this._url, null);
              return;
            }
            data = u8;
          }

          const len = isManifest
            ? typeof data === 'string'
              ? data.length
              : data.byteLength
            : data.byteLength;

          const stats = {
            trequest: startTime,
            tfirst: startTime,
            tload: performance.now(),
            aborted: false,
            loaded: len,
            total: isManifest ? 0 : len,
            retry: 0,
            chunkCount: 1,
            bwEstimate: 0,
            loading: { start: startTime, first: startTime, end: performance.now() },
            parsing: { start: 0, end: 0 },
            buffering: { start: 0, first: 0, end: 0 },
          };

          cb.onSuccess?.({ url: this._url, data }, stats, ctx, null);
        })
        .catch((err: any) => {
          if (this._aborted) return;
          cb.onError?.(
            { code: 0, text: String(err?.message || err) },
            ctx,
            this._url,
            err
          );
        });
    }

    abort() {
      this._aborted = true;
      try {
        super.abort();
      } catch {}
    }

    destroy() {
      this._aborted = true;
      try {
        super.destroy();
      } catch {}
    }
  };
}
