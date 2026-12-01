# 🔥 Ablaze

<p align="center">
  <b>无广告 · 进度记忆 · 多源聚合 · 追番追剧</b><br>
  <sub>React + Capacitor + Express · Apple CMS 采集聚合</sub>
</p>

---

## 下载

**最新版本：v1.0.5**（Android 7.0+）

```
release/Ablaze-v1.0.5.apk   9.2 MB
```

> 包名 `com.ablaze.app` · versionCode 15 · versionName 1.0.5

---

## 这是什么

Ablaze 是一个移动端影视聚合播放器。内容来自公开的 Apple CMS（苹果CMS）采集接口，App 本身不存储任何视频。

核心是**多源聚合 + 智能探活**：同一个片子往往在多个采集站都有，Ablaze 会实测每条线路是否真的能出流（而不是只看 HTTP 200），把可用的排在前面，失效的标出来。

所有个人数据（观看进度、历史、收藏、主题）都存在本机 localStorage，没有账号、没有数据库、不联网同步。

---

## 功能

### 播放

- **多源聚合**：非凡资源 / 非凡备用 / 量子资源，同一部剧跨站搜索
- **线路探活**：实际拉首分片判断 JPEG 占位图、非 m3u8 中继，标出失效线路
- **清晰度锁定**：优先 1080P，没有则取当前源最高档，禁止 ABR 自动掉码
- **智能起播**：等缓冲 ≥3 秒再播，避免「攒 4 秒就播、余量归零就卡」
- **内嵌播放器**：上半屏视频 / 下半屏选集，换集不重建播放器（零闪烁）
- **全屏手势**：
  - 左半屏上下滑 = 亮度
  - 右半屏上下滑 = 音量
  - 横滑 = 快进快退
  - 长按 420ms = 2 倍速
  - 单击 = 显隐控制条（3 秒自动隐藏）

### 界面

- **腾讯视频式布局**：详情 → 内嵌播放页 → 全屏浮层，不用跳转页面
- **全屏选集面板**：右侧滑出，选集 / 线路两个 tab
- **底部控制条**：可拖动进度条 + 播放暂停 + 时间 + 倍速 + 清晰度 + 线路 + 选集
- **6 套主题色**

### 进度记忆

- **跨源合并**：同一部剧在 A 站看到第 5 集 12 分，换到 B 站看会续上（按标题归一化去重）
- **同集续播**：切到别的集从 0 开始，不会串用上一集的进度
- **自动连播**：一集看完自动下一集
- **看完判定**：进度 ≥92% 或剩余 ≤90 秒算看完，继续观看自动指向下一集

---

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | React 18 · TypeScript · Vite · Tailwind · Zustand · React Router 6 |
| 播放 | hls.js（Web）· Media3 ExoPlayer（Android 原生） |
| 移动端 | Capacitor 8（Android 壳） |
| 后端 | Express 4 · TypeScript · tsx · node-fetch |
| 数据 | localStorage，无账号无数据库 |

---

## 目录结构

```
Ablaze-upload/
├── client/                       前端 PWA + Android 工程
│   ├── src/
│   │   ├── components/
│   │   │   ├── CmsPlayer.tsx         播放器核心（hls.js + 控制条 + 手势）
│   │   │   ├── PlayerView.tsx        播放器包装（进度读写、跨源续播）
│   │   │   ├── hlsNativeLoader.ts    CapacitorHttp 加载器（绕过 WebView CORS）
│   │   │   ├── ContinueWatching.tsx  继续观看卡片
│   │   │   └── ...
│   │   ├── hooks/
│   │   │   └── usePlayerGestures.ts  音量/亮度/长按/横滑手势
│   │   ├── pages/
│   │   │   ├── CmsPage.tsx           主页（国产剧 → 动漫 → 其他）
│   │   │   ├── CategoryPage.tsx      分类（带缓存）
│   │   │   ├── DetailPage.tsx        详情
│   │   │   ├── WatchPage.tsx         观看页（内嵌播放 + 选集）
│   │   │   ├── PlayPage.tsx          旧版独立播放页（非 CMS 源用）
│   │   │   └── ProfilePage.tsx       我的
│   │   ├── services/
│   │   │   ├── cms.ts                CMS 接口（自动切 server/native）
│   │   │   ├── cmsDirect.ts          APK 直连实现（不经后端）
│   │   │   ├── playCache.ts          详情/线路/分类缓存
│   │   │   └── m3u8Cache.ts          master playlist 缓存
│   │   ├── stores/                   Zustand（内容 / 用户）
│   │   └── utils/
│   │       ├── storage.ts            进度/历史/跨源合并
│   │       ├── sources.ts            源定义
│   │       └── ...
│   └── android/                      Capacitor Android 工程
│       └── app/src/main/java/com/ablaze/app/
│           ├── MainActivity.java         方向/沉浸/状态栏桥
│           └── AblazePlayerPlugin.java   原生 ExoPlayer 插件
├── server/                       Express 后端
│   └── src/
│       ├── cms/
│       │   ├── sources.ts            采集站清单与优先级
│       │   ├── client.ts             Apple CMS API 客户端 + 缓存
│       │   ├── probe.ts              线路探活（m3u8 → 分片 → 魔数校验）
│       │   ├── health.ts             线路健康度与冷却
│       │   ├── router.ts             全部 /api/cms/* 接口
│       │   └── tvbox.ts              TVBox 配置解析
│       └── proxy/media.ts            m3u8 重写 + 分片代理
├── release/
│   └── Ablaze-v1.0.5.apk           正式版安装包
└── README.md
```

---

## 本地开发

```bash
npm run install:all     # 装根目录 + client + server 依赖
npm run dev             # 同时起前端 3000 和后端 4000
```

| 地址 | 说明 |
|---|---|
| http://localhost:3000 | 前端（Vite，`/api` 自动代理到 4000） |
| http://localhost:4000 | 后端 API |

> 注意：Vite 只绑 `[::1]`，用 `localhost` 访问，别用 `127.0.0.1`。

---

## 打包

### Debug

```bash
cd client
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

产物：`client/android/app/build/outputs/apk/debug/Ablaze-v1.0-debug.apk`

### Release（正式签名）

1. 生成 keystore：

```bash
keytool -genkeypair -v -keystore ablaze-release.jks -alias ablaze \
  -keyalg RSA -keysize 2048 -validity 10000
```

2. 在 `client/android/keystore.properties` 写：

```properties
storeFile=C:/path/to/ablaze-release.jks
storePassword=你的密码
keyAlias=ablaze
keyPassword=你的密码
```

> **路径必须用 `/` 且不要含中文**，Gradle 对中文路径的编码处理有问题。

3. 打包：

```bash
cd client/android && ./gradlew assembleRelease
```

产物：`client/android/app/build/outputs/apk/release/Ablaze-v1.0-release.apk`

`keystore.properties` 和 `*.jks` 已加进 `.gitignore`，不会进仓库。

---

## 添加采集站

编辑 `server/src/cms/sources.ts`：

```ts
export const CMS_SOURCES: CmsSource[] = [
  {
    key: 'ffzy',                              // 唯一标识
    name: '非凡资源',                          // 显示名
    api: 'http://cj.ffzyapi.com/api.php/provide/vod/',
    site: 'http://cj.ffzyapi.com',
    group: 'movie',
    priority: 10,                             // 越大越优先
  },
  // ...
];
```

APK 直连模式还要同步 `client/src/services/cmsDirect.ts` 里的 `DIRECT_SOURCES`。

判断一个源能不能用：

```bash
cd server
node scripts/probe-sources.mjs        # 批量测
node scripts/probe-lines.mjs          # 测单片的线路
```

探活不只看 HTTP 200，会实际下载首分片校验：

- `0x47` → MPEG-TS，可用
- `ftyp` / `styp` / `moof` / `sidx` → fMP4，可用
- `0x89 0x50` → JPEG，是占位图，**不可用**
- `/share/` 路径 → 中继页不是 m3u8，**不可用**

---

## 已知限制

- 采集站会失效。当前实测只有 `ffzy` / `ffzy5`（同一后端）和 `lzizy` 能真出流；`wujin` / `bdzy` 返回 JPEG 占位图
- 清晰度受源限制。`ffzy` 的 master 是 `1000k_720/hls/mixed.m3u8`，RESOLUTION 标签随片源变（608P–1280P），真 1080P 只有部分片有
- 亮度调节是 CSS `filter: brightness()`，只影响播放器画面，不改系统亮度
- 播放引擎设置项已移除（v1.0），CMS 源固定走内嵌 hls.js 播放器

---

## 免责

内容全部来自第三方公开采集接口，本仓库不存储、不转码、不分发任何视频文件。

仅供个人学习与技术研究，请勿商用。因使用产生的任何后果由使用者自负。
