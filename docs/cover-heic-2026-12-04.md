# 封面 HEIC 导致破图（2026-12-04）

## 现象

下载页选中《全球死考：刚下刑场你让我去考试二季》（剧号 `7703760419889876030`）后，
左上角 66×88 的封面位置显示浏览器破图图标，剧名作为 alt 文本被挤成四行并溢出方块。

## 根因

详情接口返回的封面是 HEIC，Chromium 不能解码 HEIC，`<img>` 直接进入 error 状态。

实测（同一 URL，无 Referer / 带 Referer 结果一致）：

| 字段 | 值 |
|---|---|
| host | `p3-reading-sign.fqnovelpic.com` |
| path | `/novel-pic/5930410e…~tplv-81nmtwyey9-superreso-aifit:1200:0.heic` |
| status | 200 |
| content-type | `image/heic` |
| 首 12 字节 | `0000001c 66747970 68656963`（`ftyp` + `heic`） |

`src/native/hongguo-app-catalog.js` 里已有 HEIC→JPEG 的改写，但只作用于发现页目录，
详情页两个出口（官网详情 `series_cover`、备用接口 `vd.series_cover / cover_url`）
直接返回原始 HEIC，下载页因此拿到不可解码地址。

## 修复

1. 新增 `src/native/cover-url.js` 的 `compatibleCoverUrl()`，作为唯一出口规则：
   - 非 http(s)、空值、`javascript:`/`data:` → `''`；
   - 非 HEIC → 原样返回；
   - HEIC 且命中白名单（`fqnovelpic.com` / `byteimg.com` + `/novel-pic/` + 含 `~` 模板后缀）
     → 改写为 `https://p3-novel.byteimg.com{对象路径}~tplv-shrink:640:0.image`；
   - 其余 HEIC → `''`，让界面走「暂无海报」占位，绝不把不可解码的地址交给浏览器。
2. `appCover`（搜索）、`catalogCover`（发现页）统一改为调用该函数。
3. 详情页两个出口、`catalog.js` 目录、`main.js` 的下载库回填/注册统一做归一化。
4. 渲染兜底：下载页封面失败时切换占位；发现页卡片、搜索卡、下载任务行、抽屉封面
   在 `onError` 时隐藏图片，避免 alt 文本溢出（其它来源的失效封面同理）。

## 验证

- 改写目标实测：`https://p3-novel.byteimg.com/novel-pic/5930410e…~tplv-shrink:640:0.image`
  → 200，`image/jpeg`，154,456 字节，JPEG SOI `ffd8ff`；`p3`/`p6` 两个节点均可用。
- 同一对象走原始 `p3-reading-sign` 域名 + `~tplv-shrink:640:0.image` → 403，说明只有
  `*-novel.byteimg.com` 节点提供该变体。
- 详情接口现在的封面字段已是上述 JPEG 地址。
- 回归：`src/native/cover-url.test.cjs`（4 项）；`node --test src/native/*.test.cjs` 599 项全通过。
