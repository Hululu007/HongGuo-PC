# 红果短剧 6.43 发行（ByteVC2 分集播放恢复与封面 HEIC 修复）

6.43（内部 `6.43.0`）修复两处用户可见故障：个别分集提示「视频解密失败」而无法播放，
实际是这些分集只提供内置播放器无法解码的 ByteVC2 编码；下载页封面显示为破图并把剧名
挤成多行，实际是封面原图为 HEIC。两处均按单变量证据定位并加入回归测试。

## 修复范围

### 1. ByteVC2 分集不再被误判为解密失败

- 现象：用户报告《全球死考：刚下刑场你让我去考试二季》第 2 集提示「视频解密失败，请
  重新获取片源后重试。」，同一剧第 1 集正常。
- 定位：`contentKey` 解密成功，失败发生在解密后按 ByteVC2 重新封装；容器里 `frma`
  指向 `bvc2`、方案为 `cenc`，内置 FFmpeg 没有该解码器，remux 报
  `Could not find tag for codec none`，被归成 `MEDIA_DECRYPT_FAILED`，文案误导为密钥问题。
- 修复：`parseAppPlayModel` 不再把 `bytevc2` 当可播放候选；仅 ByteVC2 时抛
  `BYTEVC2_UNSUPPORTED`。`fetchAppPlayUrlFresh` 对 preload 主路由做一次兼容重问，
  只把 `biz_param.device_level` 换成 `4`，路由、签名、请求体形状与画像常量保持不变；
  失败则保留明确提示，不进入自动重试或画质降级。
- 新故障码贯通播放诊断、界面文案、下载错误与恢复策略，文案改为「本集仅提供 ByteVC2
  编码，内置播放器无法解码；请在红果官方 App 观看。」

### 2. 封面 HEIC 归一化

- 现象：下载页 66×88 封面位置显示破图图标，剧名作为 alt 文本挤成四行并溢出。
- 定位：详情接口返回 `image/heic`（`ftyp` + `heic`，HTTP 200）。Chromium 不能解码
  HEIC，`<img>` 直接进入 error。原有 HEIC→JPEG 改写只覆盖发现页目录，详情页两个出口
  （官网 `series_cover`、备用接口 `vd.series_cover / cover_url`）原样透传。
- 修复：新增 `src/native/cover-url.js` 的 `compatibleCoverUrl()` 作为唯一出口规则，
  搜索、目录、详情、下载库回填、剧库读入统一调用；已验证的 HEIC 对象改写为
  `https://p3-novel.byteimg.com{对象路径}~tplv-shrink:640:0.image`，其余 HEIC 返回空串
  走「暂无海报」占位。渲染层再补 `onError` 兜底，避免 alt 文本溢出。
- 历史数据：`data.json` 中 14 部剧有 11 部封面为 HEIC，剧库读入时原地归一化。

## 单变量实测

### 设备等级与编码（同身份、同端点、同请求体、同时间窗口）

| `biz_param.device_level` | 返回编码 | 内置播放器 |
| --- | --- | --- |
| 0 / 1 / 4 | `bytevc1`（即 HEVC `hvc1`） | 可播放 |
| 2 / 3 | `bytevc2`（5 档全部） | 不可解码 |

当前冻结画像为 `device_level: 2`，所以该集在 6.42 上必然拿到 ByteVC2。兼容重问只改
这一个变量，取到 `hevc/1080p`。

### 封面对象（同一对象，不同变体）

| 请求 | 结果 |
| --- | --- |
| 原始 `p3-reading-sign.fqnovelpic.com/...~tplv-...heic` | 200，`image/heic`，122,219 字节 |
| `p3-novel.byteimg.com/...~tplv-shrink:640:0.image` | 200，`image/jpeg`，154,456 字节，`ffd8ff` |
| `p6-novel.byteimg.com` 同路径 | 200，`image/jpeg` |
| 原域名换 `~tplv-shrink:640:0.image` | 403，说明只有 `*-novel.byteimg.com` 提供该变体 |

## 验证结果

| 验证项 | 结果 | 回执 |
| --- | --- | --- |
| `npm test` | 通过；785 项单元测试与 122 项平台检查，失败 0、跳过 0 | 本轮源码工作区执行 |
| 用户剧集逐集解码 | 第 1、2、3、21、57、250 集下载→解密→整集静音解码通过；第 2、3 集在修复前解密后无法封装 | `.local/analysis/decrypt-diag.cjs` |
| 兼容重问准确度 | 第 2 集取到 `hevc/1080p`（6,550,094 字节 → 解密 6,525,697 字节 → 整集解码通过） | 同上 |
| 封面归一化 | 详情接口返回 JPEG 地址；14 部历史剧 11 部 HEIC 封面已归一化 | `.local/analysis/cover-probe.cjs` |
| 回归测试 | `src/native/app-source-bytevc2.test.cjs`（3 项）、`src/native/cover-url.test.cjs`（4 项） | `node --test` |
| 安装、重装与旧版升级 | 候选工作流包含隔离安装、同版本重装与 6.42.0→6.43.0 真实安装器升级 | `installer-result.json`（CI 回执） |
| 安装版逐集播放 | 隔离安装版静音实测用户剧集第 2 集 | `scripts/verify-playback-later.cjs` |

整集验收使用项目内 FFmpeg/FFprobe：以返回的 `contentKey` 解密并流复制为 MP4，再用
`-an -f null -` 全片静音解码；媒体写入独立临时目录并在同一轮删除，未记录账号凭据、
设备标识或带签名的媒体地址。

## 兼容性与限制

- 发行范围仍为 Windows x64 NSIS 安装版；许可与公开源码保持不变。
- 未改动播放签名、端点、匿名身份或回退顺序；不支持的分集继续如实提示，不绕过内容保护。
- 现有设置、剧库、观看记录和下载记录格式不变，可直接覆盖升级。
- 只见 ByteVC2、没有可播 HEVC 档位的分集仍不在支持范围，应用给出明确提示。
- 其余剧集、分集和 CDN 线路仍需逐集判断，不能由本轮结果推广为全平台可播。
- 封面 JPEG 变体依赖官方图床的尺寸模板参数，接口改版后需重新确认。

## 计划发布资产

- `hongguo-downloader-6.43-win-x64-setup.exe`
- `latest.yml`

不发布便携包、blockmap 或 hash 清单；旧客户端更新所需的历史清单保留。
