# Release

## Ablaze-v1.0.apk

**正式签名版本** · 可以直接覆盖安装升级

| 项 | 值 |
|---|---|
| 包名 | `com.ablaze.app` |
| 版本 | 1.0 (versionCode 10) |
| 大小 | 9.2 MB |
| 最低系统 | Android 7.0 (API 24) |
| 签名 | `CN=Ablaze, O=DoublexQAQ` |
| SHA-256 | 见 `checksums.txt` |

### 安装

```bash
adb install Ablaze-v1.0.apk
```

或直接传到手机点击安装（需要允许「未知来源」）。

### 校验

```bash
# Windows
certutil -hashfile Ablaze-v1.0.apk SHA256

# Linux / macOS
shasum -a 256 Ablaze-v1.0.apk
```

和 `checksums.txt` 对比。

### 升级注意

- 从 **debug 版**升级需要先卸载（签名不同，会报 `INSTALL_FAILED_UPDATE_INCOMPATIBLE`）
- 从 **旧 release 版**升级可直接覆盖，观看记录保留

### 更新日志

**v1.0** — 首个正式版 + 2026-12-01 修复

- 多源聚合（非凡/量子），线路实测探活
- 内嵌播放器，上半屏视频下半屏选集
- 全屏手势：亮度 / 音量 / 快进 / 长按 2 倍速
- 腾讯视频式底部控制条，3 秒自动隐藏
- 跨源进度合并，换站续播
- 主页分类：国产剧 → 动漫 → 其他
- 智能起播（预缓冲 3 秒），实测卡顿从 4/20 次降到 0/20

### 2026-12-01 更新

- 修复部分机型启动白屏（补 postSplashScreenTheme）
- 修复 colors.xml 缺失导致的主题引用悬空
- 缓冲按设备内存分级：低端 40s / 中端 60s / 高端 90s
- 起播预缓冲：低端 5s，其余 4s
- 卡顿自愈：30 秒内卡 3 次自动降一档