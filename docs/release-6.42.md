# 红果短剧 6.42 发行（App 播放签名恢复）

6.42（内部 `6.42.0`）修复 2026-12-03 起部分剧集提示「官网当前入口未提供本集，App 播放接口返回空响应」的问题。红果 App 播放链路同时更换了客户端画像、Medusa 签名字段与单集模型请求格式；本版按当前协议恢复分集目录和播放取源，并加入定时播放健康探针、更新依赖与安全修复。

## 修复范围

- 播放画像从 `74532` / `7.4.5.32` / Medusa 字段 21=`312` 更新为 `74732` / `7.4.7.32` / `369`。
  旧字段对新注册匿名设备在分集目录与播放模型接口上均返回 HTTP 200、0 字节正文。
- 补齐 Medusa 设备信封至字段 38，加入字段 15 常量、字段 16 设备令牌和全零 H13 标志；
  字段 21 仍只允许内置画像，拒绝远程覆盖。
- 单集 `video_model` 请求改为当前 App 的扁平 gzip JSON：`video_id`、`video_id_type=0`、
  `device_level=4`、`video_platform=1024`、`source=4` 等；端点与回退顺序不变。
- 新增播放健康定时探针：轻量巡检每小时、深度巡检每 6 小时检查目录、取源、媒体三层；
  同指纹故障合并到同一 issue，恢复后自动关闭。
- 依赖更新与安全修复：vite `8.4.0`、js-yaml `5.5.0`、actions/cache `6.1.0`、
  actions/download-artifact `8.0.2` 及 actions 组更新；`tar` 覆盖为 `8.1.0`、
  `cross-spawn` 覆盖为 `8.0.0`，`npm audit` 为 0 漏洞。`@xmldom/xmldom` 保持 `0.8.15`：
  0.9.12 会改变 NAS NFO 身份回读行为，且当前版本没有对应的安全告警，未在本轮升级。

## 单变量实测

所有对照使用同一匿名身份、同一端点与同一时间窗口，只改变一个变量；完整记录见
[playback-source-2026-12-03.md](playback-source-2026-12-03.md)。

| 接口 | 旧 `312` | 当前 `369` |
| --- | --- | --- |
| `multi_video_detail/preload/v1` | HTTP 200，0 字节 | HTTP 200，code 0，250 集 |
| `multi_video_model/preload/v1` | HTTP 200，0 字节 | HTTP 200，code 0，1080p HEVC 模型 |
| `video_model/v1/` | HTTP 200，0 字节 | HTTP 200，code 0；需扁平请求体 |

公开上游客户端 `N3urda/hongguoTV` 0.16.30 的签名源码与样例用于对照；本项目的
`hashF13` 与 CarrierV5 对其样例分别 32/32、4/4 逐字节一致，最终结果均以真实请求
`code 0` 复核。

## 验证结果

| 验证项 | 结果 | 回执 |
| --- | --- | --- |
| `npm test` | 通过；778 项单元测试与 122 项平台检查，失败 0、跳过 0 | 本轮源码工作区执行 |
| 用户报告剧集目录 | 《全球死考：刚下刑场你让我去考试二季》250 集，编号 1–250 连续、唯一 | `docs/playback-source-2026-12-03.md` |
| 用户报告剧集探针 | `scope=full` 通过；目录、取源、媒体三层均 ok，5/5 采样分集取得地址并读到媒体字节 | `scripts/probe-playback-health.cjs` |
| 随机剧集探针 | `scope=full` 通过；随机 3 部剧、15 个采样分集，三层均 ok | `scripts/probe-playback-health.cjs` |
| 随机剧集整集解码 | 《狂龙出山，我在城里打拼成为枭雄》100 集；随机第 21/61/65 集，1080p HEVC，下载→解密→整集静音解码通过 | `.local/analysis/verify-playback-2026-12-03.json` |
| 用户剧集整集解码 | 随机第 57 集，720p HEVC，整集静音解码通过；第 59/80/100 集仅提供 ByteVC2，按既有策略提示不支持 | 同上 |
| 安装载荷 | 主程序、`app.asar`、FFmpeg、FFprobe 与构建产物逐字节一致，主程序为 x64 PE 镜像 | `scripts/check-installer-payload.cjs` |
| 安装、重装与旧版升级 | 候选工作流 16 项通过；隔离安装、同版本重装、6.41.0→6.42.0 真实安装器升级并保留资料 | `installer-result.json`（CI `47140145155`） |
| 安装版逐集播放 | 隔离安装的 6.42.0，静音实测第 1、57、200、220、250 集全部播放通过 | `scripts/verify-playback-later.cjs` |

整集验收使用项目内 FFmpeg/FFprobe：以返回的 `contentKey` 解密并流复制为 MP4，再用
`-an -f null -` 全片静音解码。媒体写入独立临时目录并在同一轮删除；未记录账号凭据、
设备标识或带签名的媒体地址；全程未播放声音。

## 本机候选回执

- 本机安装器为 157,172,068 字节，SHA-256
  `ed2df80d04ec542ae95bd102797d3e1e1f523f0c2f54d186485f0fb3f4512c1a`；对应
  `latest.yml` 为 380 字节，SHA-256
  `93971f93fb07015dec5ec275dfccda04f418055103a8af2e34c2e5920be8fc96`；安装器
  SHA-512 为 `qKQjHDCdhg9/b57L+80waTMFt5ab5eu2zczLtPRmbGkkjkCEaP+Q8jVExemRFwYrmsclaF9EsiWM10HkX3tosA==`。
- 安装后主程序为 250,521,088 字节，SHA-256
  `102afb847836677cbbfd30d4c9abca2c1c05fe0dec470e2f37eef75bc6a9b9e8`；
  `app.asar`、FFmpeg 与 FFprobe 摘要见本机校验输出。
- 暂存目录 88 个文件、456,861,664 字节与 `dist/win-unpacked` 逐文件 SHA-256 一致，
  再从该副本生成安装器。
- 安装包未做代码签名。
- 未验证扬声器声音输出质量；播放验收为静音。

## GitHub 发布回执

- 2026-12-03 15:43:56 UTC／23:43:56（北京时间）公开发布 `v6.42`，标签冻结提交为
  `16772b3ca01b9bdbd7c0b274441af5e9564e395d`；Release 名称为「红果短剧 v6.42」，
  非草稿、非预发布。
- 正式资产仅有 `hongguo-downloader-6.42-win-x64-setup.exe`（157,170,712 字节，SHA-256
  `1411de21285d79bf01703b1e85dadfda6be6f72cfff862bfacb84c12d146d358`）和
  `latest.yml`（455 字节，SHA-256
  `22a16e3c7c0df9d45461032da30bbe2667fb5d55029272854d6781e1be5a9977`）。
- 公开 `latest.yml` 的版本为 `6.42.0`，安装器文件名、大小、SHA-256 和 SHA-512 均与公开
  安装器一致；公开安装器 SHA-512 为
  `qVMHvXXBig/NgFaiXoeDBbKuVXGMoHetYa0rCM4YrJlsW1J4R88SkuQdPLS84+kZjaq2jbOjNW5CZESmTJ7q1Q==`。
- 标签源码 Test `47140145108`、Windows x64 候选 `47140145155`、发布 `47141949638`
  和 README 同步 `47142096035` 均成功。候选包含隔离安装、同版本重装、从公开 6.41.0
  安装器升级并保留资料，共 16 项检查。
- 首发 `v6.42` 标签在发布前曾因旧 1.80 安装器下载地址已返回 HTTP 404 使候选
  `47137710154` 失败；未创建 Release。随后把升级基线改为仍公开可用的 6.41.0 安装器，
  重建尚未发布的标签并重新跑通候选；正式冻结提交以本节为准。
- 旧客户端所需的 `latest.yml` 已从公开下载入口取得（HTTP 200），与正式 EXE 保持一一
  对应；Release 未上传便携包、blockmap、hash 清单、本地回执或测试媒体。

## 兼容性与限制

- 发行范围仍为 Windows x64 NSIS 安装版；GPL-3.0 许可和公开源码保持不变。
- 现有设置、剧库、观看记录和下载记录格式不变，可直接覆盖升级。
- ByteVC2 编码分集仍不在内置播放器支持范围，应用继续给出明确提示；这不是本轮空正文故障。
- 其余剧集、分集和 CDN 线路仍需逐集判断，不能由本轮结果推广为全平台可播。
- HTTP 200 空正文是服务端行为观测，没有官方协议文档；后续改版仍须按单变量报文对照确认。

## 计划发布资产

- `hongguo-downloader-6.42-win-x64-setup.exe`
- `latest.yml`

不发布便携包、blockmap 或 hash 清单；旧客户端更新所需的历史清单保留。
