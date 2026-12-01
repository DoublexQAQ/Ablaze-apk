# Release

## Ablaze-v1.0.5.apk

**正式签名版本** · 可以直接覆盖安装升级

| 项 | 值 |
|---|---|
| 包名 | `com.ablaze.app` |
| 版本 | 1.0.5 (versionCode 15) |
| 大小 | 9.2 MB |
| 最低系统 | Android 7.0 (API 24) |
| 签名 | `CN=Ablaze, O=DoublexQAQ` |
| SHA-256 | 见 `checksums.txt` |

### 安装

```bash
adb install -r Ablaze-v1.0.5.apk
```

或传到手机点击安装（需允许「未知来源」）。

### 校验

```bash
# Windows
certutil -hashfile Ablaze-v1.0.5.apk SHA256

# Linux / macOS
shasum -a 256 Ablaze-v1.0.5.apk
```

和 `checksums.txt` 对比。

### 升级路径

| 从 | 操作 |
|---|---|
| v1.0.1 之前任意 release 版 | 直接覆盖安装 |
| debug 版 | 需先卸载（签名不同） |

### 更新日志

**v1.0.5** — 修掉刘海反复出现

- 全屏刘海模式改用 `SHORT_EDGES`（原来 `ALWAYS` 在系统「刘海=默认」时会被反复重算）
- 系统栏行为从 `BY_SWIPE` 改为 `BY_TOUCH`，滑动不再唤出系统栏
- 加沉浸守护：全屏时每 1.2s 检查系统栏是否被放回，最多重试 5 次
- `onResume` 不再打断全屏：`immersiveNow` 为真时跳过竖屏恢复，`/watch` 也算播放页
- 退出全屏顺序调整：先 `setImmersive(false)` 再恢复 inset，避免读到残留值
**v1.0.4** — 原生下发安全区

- 原生监听 WindowInsets，把系统栏/刘海真实像素值下发给 Web
- CSS 变量改为 `--inset-*` 优先，`env()` 兜底（WebView 的 env() 部分机型返回 0）
- 全屏时 `--inset-*` 全部归零，退出恢复
- 全屏强制清 WebView 及其父容器 padding/margin
- 全屏按钮加大到 40px 高、加 `touchAction` 防误判

**v1.0.3** — 真正全屏

- 解除 `#root` 的 480px 宽度限制（1920 宽视口里内容只占中间 480px，左侧留黑边、按钮偏右）
- 全屏时用 JS 读取 `innerWidth/innerHeight` 写死容器尺寸，不依赖 CSS 的 dvh 时序
- API 30+ 刘海模式改用 `ALWAYS`，API 28-29 用 `SHORT_EDGES`
- 主题层加 `windowLayoutInDisplayCutoutMode=shortEdges`，配合运行时设置双保险
- 全屏分 5 次补应用（120/260/450/700/1000ms）

**v1.0.2** — 刘海屏只在全屏时去掉

- `targetSdk` 从 36 降到 34：35+ 系统强制 edge-to-edge，所有页面都被顶到刘海下且无法关闭
- 全屏用 `LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS`，其他界面 `NEVER`
- CSS 用 `data-fullscreen` 标记，只在真全屏取消安全区（原来 `data-page='play'` 连半屏也去掉了）
- 全屏分 180/420/800ms 三次补应用，覆盖「先转屏后算刘海」的时间差

**v1.0.1** — 全屏与刘海屏修复

- 修复刘海屏/挖孔屏全屏铺不满（`layoutInDisplayCutoutMode = SHORT_EDGES`）
- 修复横屏切换后 WebView 未重新测量，画面只占左半边
- 全屏容器改用 `100dvh` + 安全区内边距，控制条避开刘海与手势条
- 修复 Android 12+ 启动白屏（`postSplashScreenTheme`）
- 缓冲按设备内存分级：低端 40s / 中端 60s / 高端 90s
- 卡顿自愈：30 秒内卡 3 次自动降一档

**v1.0** — 首个正式版

- 多源聚合（非凡/量子），线路实测探活
- 内嵌播放器，上半屏视频下半屏选集
- 全屏手势：亮度 / 音量 / 快进 / 长按 2 倍速
- 腾讯视频式底部控制条，3 秒自动隐藏
- 跨源进度合并，换站续播
- 主页分类：国产剧 → 动漫 → 其他
