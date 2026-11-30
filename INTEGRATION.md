# Ablaze × LibreTV 点播源集成

把 LibreTV 的「点播源」体系搬进 Ablaze：Apple CMS 采集站聚合搜索 + 直出 m3u8 直链 + 本地无广告播放器。

## 一句话说清改了什么

LibreTV 只有一层东西值钱：**Apple CMS 采集站接口**。它没有任何视频存储，全部是：

```
搜索  {api}?ac=videolist&wd=关键词&pg=页码
详情  {api}?ac=videolist&ids=vod_id
列表  {api}?ac=videolist&t=type_id&pg=页码
分类  {api}?ac=list
```

详情里的 `vod_play_url` 就是 m3u8 直链，格式 `线路A$$$线路B` + `集1$url1#集2$url2`。
把这套接进 Ablaze，就能用 Ablaze 自己的播放器播，不再走 iframe + 弹幕广告层。

## 实测可用的源

| key | 名称 | 接口 | 验证 |
| --- | --- | --- | --- |
| ffzy | 非凡资源 | `https://api.ffzyapi.com/api.php/provide/vod` | ✅ 全分类通 |
| wujin | 无尽资源 | `https://api.wujinapi.com/api.php/provide/vod` | ✅ 全分类通 |
| bdzy | 百度资源 | `https://api.apibdzy.com/api.php/provide/vod` | ✅ 全分类通 |
| ffzy5 | 非凡备用 | `https://ffzy5.tv/api.php/provide/vod` | ✅ |

均不带 CORS 头，所以**必须走本地 Express**，前端不能直连。

## 架构

```
client (React)
  pages/CmsPage.tsx          点播首页：最近更新 + 分类横滑 + 源切换 + 分类目录
  pages/SearchPage.tsx       复用，走 /api/cms/search，多源同名合并
  pages/DetailPage.tsx       复用，加「同片其它源」一键换源
  components/CmsPlayer.tsx   hls.js 直连，线路/清晰度/倍速
  services/cms.ts            前端 API 层
  utils/sources.ts           group='cms' 的源，getSourceById 能认出来

server (Express)
  cms/client.ts     采集接口请求 + TTL 缓存 + vod_play_url 解析
  cms/router.ts     /api/cms/{sources,home,classes,category,search,detail,play,img}
  cms/mapper.ts     CMS 结构 → Ablaze 结构；animeId = <sourceKey>__<vod_id>
  cms/sources.ts    源清单（改这里就能换源）
  proxy/media.ts    m3u8 重写（分片 / EXT-X-KEY / EXT-X-MAP / MEDIA），ts 流式透传
```

## 关键实现点

**1. vod_play_url 多线路解析**（`cms/client.ts: parsePlaylists`）

`vod_play_from` 和 `vod_play_url` 都按 `$$$` 分线路。非凡源第一条线路全是 `/share/xxx` 中转页（播不了），真 m3u8 在后面，所以按「含 .m3u8」优先排序。

**2. animeId 编码**

`<sourceKey>__<vod_id>`，比如 `ffzy__28356`。前端只当字符串用，服务端反解回源，换源就是换前缀。

**3. m3u8 代理必须重写 KEY**

原项目的代理只重写普通分片行，`#EXT-X-KEY:URI="..."` 不管。加密流 key 请求会被防盗链挡掉，HLS 直接解不开。新代理连 `EXT-X-KEY`、`EXT-X-MAP`、`EXT-X-MEDIA`、`EXT-X-I-FRAME-STREAM-INF` 里的 URI 一起代理，并用上游 `resp.url` 而不是请求 URL 当 base（跟随重定向后路径才对）。

**4. 封面防盗链**

源站封面带 Referer 校验，走 `/api/cms/img?url=` 代理转发。

**5. 桌面端布局**

原来 `@media (orientation: landscape)` 把整个 shell 拉满宽，桌面浏览器一开就是满屏大卡。改成只对 `body[data-page='play']` 生效，另加 `(max-width: 900px)` 兜真机横屏。

## 起法

```bash
npm run install:all

# 后端
cd server && npm run dev          # :4000

# 前端
cd client && npm run dev          # :3000
```

打开 http://localhost:3000/cms

生产：`npm run build`（前端产物到 `client/dist`），`cd server && npm start` 会一并托管静态文件。

## 加自己的源

**方式一**：改 `server/src/cms/sources.ts` 的 `CMS_SOURCES` 数组。

**方式二**：环境变量，不用改代码：

```bash
DEFAULT_CMS_SOURCES='[{"name":"我的源","api":"https://x.com/api.php/provide/vod","group":"movie"}]'
```

**方式三**：URL 直接带，`?source=https://x.com/api.php/provide/vod`（`resolveSource` 支持裸 URL）。group 可选 `movie|tv|anime|variety`，只影响首页那几行分类挂什么。

## 已验证

桌面端（Edge，1184×1300 窗口）实测通过：

- 首页 20 条最近更新 + 4 行分类横滑，封面全部正常加载
- 搜索「凡人修仙传」→ 6 条结果、同名合并，卡片标「4 个源」
- 详情 → 3 条线路（ffm3u8 / feifan / 量子120）、202 集网格、简介/导演/声优
- 换源 ffzy → wujin，地区从「大陆」变「中国大陆」，线路名 ffm3u8 → wjm3u8，确认生效
- 播放第 1 集、第 10 集都出画面，1080P，无广告无弹幕
- `npx tsc -b` 通过，`npm run build` 通过；server `npx tsc --noEmit` 通过

## 附加改动

顺手修了 server 里 4 处 `node-fetch` 风格的 `timeout:` 参数（TS 类型不过，`npm run build` 直接挂），换成 `AbortSignal.timeout()`。涉及 `index.ts`、`routes/play.ts`、`utils/fetcher.ts`。
