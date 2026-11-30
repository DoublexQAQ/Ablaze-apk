// 轻量浏览器 HTML 解析器
export function parseHTML(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const q = (sel: string) => {
    try { const e = doc.querySelectorAll(sel); return mk(Array.from(e)); }
    catch { return mk([]); }
  };
  return q;
}
function mk(els: Element[]) {
  return {
    els, length: els.length,
    first() { return els.length > 0 ? mk([els[0]]) : mk([]); },
    find(s: string) { const r: Element[] = []; els.forEach(e => { try { r.push(...Array.from(e.querySelectorAll(s))); } catch {} }); return mk(r); },
    each(f: Function) { els.forEach((e, i) => f(i, mk([e]))); },
    text() { return els.map(e => e.textContent?.trim() || '').join(' ').trim(); },
    attr(n: string) { return els[0]?.getAttribute(n) || null; },
    html() { return els[0]?.innerHTML || ''; },
  };
}
