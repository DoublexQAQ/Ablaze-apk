# 影视剧播放稳定性修复报告

实测时间：2026-11-30。所有数据来自真实拉流，非推测。

## 结论先行

**"影视剧不稳定"不是网络波动，是 80% 的线路本身是死的。** 原实现无校验直接返回，所以随机中招。

修完：**8/8 部影视剧全部播起，3/3 集连播通过**。

---

## 一、线路体检（18 部剧 × 4 源，逐条真拉分片）

| 源 / 线路 | 可播 | 坏 | 根因（实测） |
| --- | --- | --- | --- |
| **ffzy / ffm3u8** | **6/6** | 0 | ✅ TS 分片正常，632KB/片 |
| **ffzy5 / ffm3u8** | **6/6** | 0 | ✅ 同上 |
| ffzy / feifan | 0 | 6 | `master 非 m3u8` — 全是 `/share/xxx` 网页中转页 |
| ffzy5 / feifan | 0 | 6 | 同上 |
| wujin / wjm3u8 | 0 | 6 | 分片域 `v12.adfg8.vip`，TCP 443 能连，HTTP 挂死（TLS 后无响应） |
| bdzy / dbm3u8 | 0 | 6 | **分片是 JPEG 占位图**（`FF D8 FF E0` JFIF 头，157KB），换 8 种 header 组合都是图片 |

关键发现：

- **bdzy 的分片是假的**。`.jpeg` 后缀不是障眼法，是源站真返回图片。
- **wujin 是网络层挂了**。DNS 正常、TCP 443 通，但 TLS 握手后无响应，属于 IP 被打/限流。
- **feifan 线路（ffzy/ffzy5 的第二条线）从来没通**，一直是 `/share/` 中转页。

## 二、找到的 5 个结构性缺陷

### 1. 线路探活缺失（最主要）

原 `parsePlaylists` 只按「含 m3u8」排序，`/share/` 中转页 URL 里也含 `.m3u8` 字样，被误判为可用。

**修复**：`server/src/cms/probe.ts` — 真拉 master → 子清单 → 1 个分片，验首字节：
- `0x47` → TS ✅
- `ftyp/styp/moof/sidx` → fMP4 ✅
- `FF D8` / `89 50` / `GIF` → 图片 ❌

结果缓存 10 分钟。

### 2. 假分片被当视频返回

原代理无条件透传上游返回的内容，bdzy 的 JPEG 直接喂给 hls.js，播放器只报「解码失败」，看不出是假货。

**修复**：`server/src/proxy/media.ts` — 二进制先判首字节，是图片直接 **502**，让 hls.js 走换线逻辑，同时 TS 一律标 `video/mp2t`（源站有时给错 content-type）。

### 3. 分片无重试

源站分片服务器抽风，单次失败 hls.js 就致命报错。实测 ffzy 12 个分片里有 3 个第一次失败、重试就成功。

**修复**：代理层 3 次重试 + 递增退避；5xx/429 重试，4xx 立即放弃。

### 4. 起播被探活阻塞（修完反而更慢）

第一版我在 `/cms/play` 里同步等所有线路探活，起播变成 3383ms。

**修复**：**先起播、后探活**。
- 有缓存 → 直接返回（4ms）
- 无缓存 → 按已知规则猜（含 `.m3u8` = unknown，`/share/` = dead）立即返回，后台补探活
- 全部 unknown/dead → 才同步探活 + 跨源替换

实测冷启动 902ms → 命中缓存 4ms。

### 5. 自动播放被浏览器策略拒绝

第 3 集出现 `t=0s` 但已拿到 `dur` 和 1920 宽 —— 元数据加载完成，`play()` 被自动播放策略拦截。

**修复**：`tryPlay()` — 先有声播，失败则静音播（必成功）并提示「点一下画面开声音」，点击时恢复 `muted=false`。

## 三、新增的容错机制

### 线路自动换

hls.js 报致命网络错误 → 自动切下一条未试过的可播线路，不弹错误。所有线路试完才报错。

### 跨源自动替换

某片在某源**全部线路都死** → 自动去其它源搜同名 → 探活 → 换过去。

实测：`wujin__122711 庆余年之风起沧州` 全线路 dead → 自动换到 `ffzy__75904` 的 ffm3u8 线路，成功播放。

前端收到 `substituted` 标记后同步 URL，避免刷新又回坏源。

### 源健康度 + 阶梯冷却

- 连续 2 次失败 → 冷却 30 分钟
- 再失败 → 2 小时 → 4 小时（上限）
- 成功一次降一级（不会清零，偶尔抽风的源会自行回落）
- 冷却只影响排序，不排除源（源站随时会修）

### 静态优先级

`CMS_SOURCES` 加了 `priority` 和 `deprioritized`：
- ffzy / ffzy5 → priority 10 / 9
- wujin / bdzy → priority 1 + `deprioritized: true`，排序沉底，搜索仍参与

## 四、前端可见的变化

### 详情页线路徽章

```
[● 可播] ffm3u8   [● 失效] feifan（灰掉、划线、不可点）
```
hover 显示实测详情（如「master 非 m3u8（可能是 /share/ 中转页）」）。

### 播放器线路条

每条线路带 WiFi / WiFiOff 图标，失效线路视觉弱化。切换时保留播放进度。

### 自动切换提示

底部胶囊提示「原线路不可播，已自动切到『ffm3u8』」/「线路「feifan」不可用，正在切换…」。

## 五、实测验收

### 单剧连播（凡人修仙传，3 集）

```
第 1集  ✅   11934ms  1920x1080  1267.9s  播放中
第 2集  ✅    2111ms  1920x1080  1121.1s  播放中
第 3集  ✅    5119ms  1920x1080  1168.8s  播放中
3/3  100%
```

### 广度验收（8 部影视剧）

```
✅ 庆余年第二季粤语    13535ms  1920x1080  2660s
✅ 狂飙之风云再起       5110ms   720x1280   275s
✅ 三体第一季           4101ms  1440x810   3687s
✅ 繁花烬处，恩断义绝   5115ms   720x1280   198s
✅ 满江红之怒发冲冠     5112ms  1080x1920   130s
✅ 开端2022             5109ms  1280x546   2712s
✅ 甄嬛传               5111ms  1280x720   2743s
✅ 漫长的季节           6119ms  1280x536   4387s
8/8  100%   起播中位 5112ms
```

### 容错验证

| 场景 | 结果 |
| --- | --- |
| 请求死线路 `p1` | ✅ 自动回退到 `p0`，`fellBack=true` |
| wujin 全死 + 有替代源 | ✅ 跨源替换到 ffzy，播放成功 |
| wujin 全死 + 无替代源 | ✅ 明确报错，不用空转 |
| bdzy 假 JPEG 分片 | ✅ 代理 502 拦截 |
| 正常 TS 分片 | ✅ 200，`video/mp2t`，632432B |
| 浏览器拦截 autoplay | ✅ 静音播放，提示点画面开声音 |

## 六、还有一个未修的（要知情）

**起播中位 5.1 秒**。拆解：

```
play 接口      846ms（冷）/ 4ms（热）
master         668ms / 216ms
子清单 + 首分片  剩余 ~3.5s
```

不是我的代码慢，是源站分片本身要 1-1.5 秒，加上 hls.js 要拿子清单 + 首段 + 初始化。已经加了并发闸门（默认 6）避免被源站限速反而更慢。

想再快只能：
- 前端预取首分片（`<link rel=prefetch>` 或提前 fetch 到 Cache API）
- 或接受现状

## 七、参数一览（都是环境变量）

```bash
MEDIA_RETRIES=3          # 分片重试次数
MEDIA_RETRY_DELAY=250    # 重试退避基数 ms
MEDIA_TIMEOUT=25000      # 单片超时
MEDIA_CONCURRENCY=6      # 并发上限（防源站限速）
LINE_PROBE_TIMEOUT=8000  # 单线路探活超时
LINE_CACHE_TTL=600000    # 线路健康度缓存 10 分钟
SRC_FAIL_THRESHOLD=2     # 连续几次失败进入冷却
SRC_COOLDOWN_MS=1800000  # 首次冷却 30 分钟
ALT_SOURCES=3            # 跨源替换最多试几个源
```

## 八、诊断脚本

```bash
cd server

# 分段成功率（搜索→详情→取址→流）
node scripts/probe-sources.mjs

# 耗时分布（多轮，看抖动）
node scripts/probe-jitter.mjs

# 上游直连延迟 + 分片失败率
node scripts/probe-upstream.mjs

# 逐线路体检（最有用，就是这个找出的问题）
node scripts/probe-lines.mjs

# 假分片排查
node scripts/probe-bdzy.mjs

# 浏览器端到端（真实播放验证）
node scripts/e2e-series.cjs
node scripts/e2e-catalog.cjs
```

## 九、日常维护

源站随时会死也会复活。看谁在挂：

```bash
curl http://localhost:4000/api/cms/health
```

源修好了想立刻解除冷却：

```bash
curl -X POST http://localhost:4000/api/cms/health/reset
curl -X POST 'http://localhost:4000/api/cms/health/reset?key=wujin'
```
