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

iQOO / vivo 刘海问题

- 修复「刘海反复出现」：沉浸守护的 `guardRetry` 不再归零，消除死循环重试
- 修复「恢复竖屏后一边有黑边」：退出全屏时强制 `resetCutoutToNever()` 并清空前端 `--cutout-*` 变量
- 左右安全区只在横屏生效，竖屏禁用（防止横屏残留值）
- vivo/iQOO/OPPO/realme/OnePlus/Meizu 自动降级到 `SHORT_EDGES`（这类 ROM 在 `ALWAYS` 下会反复重算 inset）

Android 15+ 强制 edge-to-edge

- 不再靠 `immersiveNow` 单条件判断，改问系统 `isVisible(statusBars)`
- 检测到 edge-to-edge 时下发真实 inset，让 Web 自己补 padding

源

- 移除已死的 wujin/bdzy，只留 ffzy/ffzy5/lzizy
- APK 直连播放前探活并回退可播线路，playlists 带 health

**v1.0.6** — 源清理 + 横屏刘海

- 移除已死源，APK 播放前探活
- 横屏全屏 ALWAYS 铺满刘海

**v1.0.5** — 修掉刘海反复出现

**v1.0** — 首个正式版
