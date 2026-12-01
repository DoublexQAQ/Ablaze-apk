# Release

## Ablaze-v1.0.6.apk

**正式签名版本** · 可以直接覆盖安装升级

| 项 | 值 |
|---|---|
| 包名 | `com.ablaze.app` |
| 版本 | 1.0.6 (versionCode 16) |
| 大小 | 9.2 MB |
| 最低系统 | Android 7.0 (API 24) |
| 签名 | `CN=Ablaze, O=DoublexQAQ` |
| SHA-256 | 见 `checksums.txt` |

### 安装

```bash
adb install -r Ablaze-v1.0.6.apk
```

或传到手机点击安装（需允许「未知来源」）。

### 校验

```bash
# Windows
certutil -hashfile Ablaze-v1.0.6.apk SHA256
# Linux / macOS
shasum -a 256 Ablaze-v1.0.6.apk
```

和 `checksums.txt` 对比。

### 升级路径

| 从 | 操作 |
|---|---|
| v1.0.6 之前任意 release 版 | 直接覆盖安装 |
| debug 版 | 需先卸载（签名不同） |

### 更新日志

**v1.0.6** — 源清理 + 播放源 bug + 横屏刘海

- 移除已死的源：wujin（8 片仅 1 片可播）、bdzy（假分片），只留 ffzy/ffzy5/lzizy
- 修复 APK 直连「部分源不生效」：`directPlay` 之前不探活，选到死线路直接返回坏地址；现在播放前自动探活并回退到可播线路，playlists 带上 health 供前端正确切换
- 探活结果加内存缓存（5 分钟），换集/重播不重复拉分片
- 横屏全屏用 `LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS` 铺满刘海（原来 SHORT_EDGES 在横屏下仍留左右黑边）
- 旋转稳定后按当前方向重新 apply cutout，修「setImmersive 在旋转完成前调用导致用了 NEVER」
- 控制条左右安全区改取 `max(inset, cutout)`，横屏刘海正确内缩

**v1.0.5** — 修掉刘海反复出现

- 全屏刘海模式、系统栏行为、沉浸守护、onResume 不打断全屏、退出顺序等

**v1.0** — 首个正式版

- 多源聚合、内嵌播放器、全屏手势、腾讯视频式控制条、跨源续播、主页分类
