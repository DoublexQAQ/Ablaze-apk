# Release

## Ablaze-v1.0.8.apk

**正式签名版本** · 可以直接覆盖安装升级

| 项 | 值 |
|---|---|
| 包名 | `com.ablaze.app` |
| 版本 | 1.0.8 (versionCode 18) |
| 大小 | 9.2 MB |
| 最低系统 | Android 7.0 (API 24) |
| 签名 | `CN=Ablaze, O=DoublexQAQ` |
| SHA-256 | 见 `checksums.txt` |

### 安装

```bash
adb install -r Ablaze-v1.0.8.apk
```

或传到手机点击安装（需允许「未知来源」）。

### 校验

```bash
# Windows
certutil -hashfile Ablaze-v1.0.8.apk SHA256
# Linux / macOS
shasum -a 256 Ablaze-v1.0.8.apk
```

和 `checksums.txt` 对比。

### 升级路径

| 从 | 操作 |
|---|---|
| v1.0.0 ~ v1.0.7 | 直接覆盖安装 |
| debug 版 | 需先卸载（签名不同） |

---

## 更新日志

### v1.0.8 — 6 源 + 搜索重构 + 启动提速

**源：4 → 6**

全量实测 52 个候选源（cms-player/vod-source 24 个 + fangkuia/XPTV 81 站的 CMS 部分 + HuTV 13 个 + 自测变体 20 个），逐个实拉首分片验真伪：

| 源 | 清晰度 | 成功率 | 状态 |
|---|---|---|---|
| 非凡资源 ffzy | 1080p~1280p | 100% | 主力 |
| 非凡备用 ffzy5 | 1080p~1280p | 100% | 主力（同后端备份域名） |
| 魔都动漫 mdzy | 1080p~1280p | 100% | 新增，补足动漫 |
| 量子资源 lzizy | 608p | 100% | 主力 |
| 360资源 360zy | 最高 1280p | 38% | 新增，兜底 |
| 百度云 bdzy | 最高 720p | 13% | 新增，兜底 |

46 个源实测不可用：24 个 DNS/连接失败、4 个 HTTP 403、3 个 404/526、9 个返回非 JSON、6 个线路全挂。

**修复 mdzy 无法播放（关键）**

原来 m3u8 子清单用 `base + uri` 拼接，遇到以 `/` 开头的根相对路径就拼错：

```
base = https://play.modujx16.com/20241127/yiLl9T4Y/
uri  = /20241127/yiLl9T4Y/1500kb/hls/index.m3u8

错误: https://play.modujx16.com/20241127/yiLl9T4Y//20241127/yiLl9T4Y/1500kb/hls/index.m3u8 → 404
正确: https://play.modujx16.com/20241127/yiLl9T4Y/1500kb/hls/index.m3u8 → 200
```

新增 `resolveUrl()` 按 RFC 3986 处理根相对 / 协议相对 / 普通相对三种情况。修完后 mdzy 从 0/3 变成 3/3 可播。

**搜索重构（原来完全不可用）**

搜索一直走 HTML 抓取老路径，APK 里必然失败：

```
SearchPage → https://www.acgkkkk.com/index.php/vod/search.html?wd=庆余年 → 404
```

改为 CMS 多源聚合搜索：

- APK 直连模式先用 `directSearchAll` 跨 6 个源并发搜
- 按「片名 + 年份」归一化去重，同一部剧合并多个源
- 拿不到结果才回退老接口

实测搜「庆余年」返回 28 条，跨 3 个源，卡片显示「2 个源」「3 个源」。

**修搜索结果点击 404**

`VideoCard` 传的是老 sourceId（`acgkkkk`），详情页走错分支。CMS 项 id 形如 `ffzy__79613`，详情页能从 id 解析源，应该传 `source=cms`：

```tsx
const isCmsItem = /^[a-z0-9]+__\d+$/i.test(String(item.id || ''));
if (isCmsItem) qs.set('source', 'cms');
```

**修动漫行被挤掉**

不同源分类结构不一样：

- `ffzy`：纯树形，动漫/剧集都是子类（`type_pid ≠ 0`）
- `mdzy`：混合，动漫是顶层（`pid=0`），剧集/电影才是子类

原逻辑只查子类，mdzy 的「国产动漫 / 日韩动漫」全被过滤，首页只剩剧集。改为子类没命中时回退查父类。

现在三个源的首页行：

```
ffzy  → 国产剧 / 国产动漫 / 日韩动漫 / 欧美动漫 / 港台动漫 / 海外动漫
mdzy  → 国产剧 / 国产动漫 / 日韩动漫 / 欧美动漫 / 港台动漫 / 动漫电影
lzizy → 国产剧 / 国产动漫 / 日韩动漫 / 欧美动漫 / 港台动漫 / 动画片
```

**启动提速**

路由懒加载（原来 873KB 单包首屏必须全下完）：

```
前:  index.js  873KB
后:  index.js  242KB  ← 首屏只加载这个（降 72%）
     PlayerBoundary.js  546KB  ← 进播放页才拉
     WatchPage  25KB / DetailPage  11KB / SearchPage  5KB
```

主页请求并行（`directHome` 原来串行三段）：

```js
// 前：latest → classes → 6 个分类（三段串行）
// 后：latest + classes 并行，再拉 6 个分类（两段）
//     省 600~900ms
```

真机实测：DOMContentLoaded 712ms、load 828ms、首屏图片就绪 254ms。

---

### v1.0.7 — 播放器 UI 重做 + iQOO/vivo 刘海修复

**Capacitor 8 bug #8651（iQOO 全屏左边黑边根因）**

`SystemBars.java` 里：

```java
boolean shouldPassthroughInsets =
    getWebViewMajorVersion() >= WEBVIEW_VERSION_WITH_SAFE_AREA_FIX && hasViewportCover;
```

WebView 版本 < 140 时 `shouldPassthroughInsets = false`，走：

```java
v.setPadding(systemBarsInsets.left, systemBarsInsets.top, ...);
```

给 WebView 父容器设 `padding-left = 刘海宽度`。iQOO 出厂 WebView 通常低于 140，所以横屏全屏画面缩进、退出竖屏残留。

修复：

- `capacitor.config.ts` 加 `SystemBars: { insetsHandling: 'disable' }`（必须跑 `npx cap sync android` 才进 APK）
- `forceRelayout()` 无条件清 WebView 及其父容器 padding
- 沉浸守护 `guardRetry` 不再归零，消除死循环重试
- 退出全屏强制 `resetCutoutToNever()` 并清空 `--cutout-*`
- 横屏全屏统一 `ALWAYS`
- 两套系统栏 API 改 if/else 分离
- `postRelayout` 只调 `updateCutoutMode()`
- 竖屏 `--sal/--sar` 恒为 0

**播放器界面**

- 半屏底栏三段式：剧名（左）— 可拖动进度条（中）— 全屏键（右）
- 全屏按钮从文字胶囊（40×90px）改为图标（28×28px）
- 全屏顶部信息栏：剧名 + 集数 + 线路，跟控制条一起 3 秒隐藏
- 全屏底部控制条重做：进度条 3→4px、热区 24→32px、圆点拖动放大
- 全屏选集面板改底部弹出（原右侧硬切），顶部带进度条与时间

---

### v1.0.6 — 源清理 + 横屏刘海

- 移除已死的 wujin / bdzy
- APK 直连播放前探活并回退可播线路

### v1.0.5 — 修掉刘海反复出现

### v1.0 — 首个正式版
