# Release

## Ablaze-v1.0.7.apk

**正式签名版本** · 可以直接覆盖安装升级

| 项 | 值 |
|---|---|
| 包名 | `com.ablaze.app` |
| 版本 | 1.0.7 (versionCode 17) |
| 大小 | 9.2 MB |
| 最低系统 | Android 7.0 (API 24) |
| 签名 | `CN=Ablaze, O=DoublexQAQ` |
| SHA-256 | 见 `checksums.txt` |

### 安装

```bash
adb install -r Ablaze-v1.0.7.apk
```

或传到手机点击安装（需允许「未知来源」）。

### 校验

```bash
# Windows
certutil -hashfile Ablaze-v1.0.7.apk SHA256
# Linux / macOS
shasum -a 256 Ablaze-v1.0.7.apk
```

和 `checksums.txt` 对比。

### 升级路径

| 从 | 操作 |
|---|---|
| v1.0.7 之前任意 release 版 | 直接覆盖安装 |
| debug 版 | 需先卸载（签名不同） |

### 更新日志

**v1.0.7** — 播放器 UI 重做 + iQOO/vivo 刘海修复

播放器界面

- 半屏底栏改成三段式：剧名(左) — 进度条(中) — 全屏键(右)
- 半屏新增可拖动进度条，拖动时浮出时间气泡
- 全屏按钮从文字胶囊（40×90）改为图标（28×28）
- 全屏顶部新增信息栏：剧名 + 集数 + 线路，跟控制条一起 3 秒自动隐藏
- 全屏底部控制条重做：进度条 3→4px、热区 24→32px、圆点拖动放大、按钮统一 32px 高
- 全屏选集面板改为底部弹出（原来右侧硬切），顶部带进度条与时间

iQOO / vivo 刘海问题（核心修复）

**根因：Capacitor 8 已知 bug #8651**

`SystemBars.java` 里：

```java
boolean shouldPassthroughInsets =
    getWebViewMajorVersion() >= WEBVIEW_VERSION_WITH_SAFE_AREA_FIX && hasViewportCover;
```

WebView 版本 < 140 时 `shouldPassthroughInsets = false`，走下面的分支：

```java
v.setPadding(systemBarsInsets.left, systemBarsInsets.top, ...);
```

给 WebView 父容器设 `padding-left = 刘海宽度`。iQOO 出厂 WebView 通常低于 140，所以：
- 横屏全屏：左边 padding = 刘海宽度 → 画面缩进
- 退出竖屏：inset 未及时更新时 left padding 残留 → 左边一直多出一块

修复：

- `capacitor.config.ts` 加 `SystemBars: { insetsHandling: 'disable' }`，禁用 Capacitor 的 inset 自动处理（**必须跑 `npx cap sync android` 才会写进 APK**）
- `forceRelayout()` 无条件清 WebView 及其父容器 padding（原来只在全屏时清，退出后残留）
- 沉浸守护 `guardRetry` 不再归零，消除死循环重试
- 退出全屏强制 `resetCutoutToNever()` 并清空前端 `--cutout-*` 变量
- 横屏全屏统一 `ALWAYS`（`SHORT_EDGES` 会保留刘海侧安全区，就是「左边黑边」）
- `reapplyImmersive` / `applySystemBars` 两套系统栏 API 改 if/else 分离，不再互相撤销
- `postRelayout` 只调 `updateCutoutMode()`，不走完整 `applySystemBars`
- 竖屏 `--sal/--sar` 恒为 0，只有横屏媒体查询才取 cutout 值

Android 15+ 强制 edge-to-edge

- inset 下发不再靠 `isVisible(statusBars)` 判断（该值在 edge-to-edge 下也是 true，判定失效）
- 改为始终下发真实 inset，由前端按全屏状态决定怎么用

源

- 移除已死的 wujin/bdzy，只留 ffzy/ffzy5/lzizy
- APK 直连播放前探活并回退可播线路，playlists 带 health

**v1.0.6** — 源清理 + 横屏刘海

- 移除已死源，APK 播放前探活
- 横屏全屏 ALWAYS 铺满刘海

**v1.0.5** — 修掉刘海反复出现

**v1.0** — 首个正式版
