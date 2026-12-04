# 红果短剧 6.44 发行（玻璃质感落地、启动主题一致与解密兜底）

6.44（内部 `6.44.0`）重做界面质感与启动体验，并修复三处可靠性缺陷。最关键的发现是
此前并入的玻璃质感在发行版中**从未生效**：构建工具按默认目标把标准 `backdrop-filter`
整条删除，只保留 Electron 45 的 Chromium 已不再识别的前缀别名。本轮从构建配置修正，
再在其上重建表面系统。

## 修复范围

### 1. 发行版玻璃质感全部失效（项目级根因）

- 现象：源码里 51 处 `backdrop-filter` 声明在开发模式可见，打包后全部无效，界面是平板实色。
- 定位：Vite 8 默认把 lightningcss 的浏览器目标定得较旧，标准属性被降级为
  `-webkit-backdrop-filter` 后**整条标准声明被删除**；Electron 45 的 Chromium 不再把该
  前缀当别名，`getComputedStyle().backdropFilter` 返回 `none`。
- 修复：`vite.config.js` 固定 `build.cssTarget: 'chrome130'`；玻璃声明改用字面量
  （`blur(22px) saturate(180%)` 等）——实测含 `var()` 的值仍会被降级成前缀版本。
  构建产物中标准 `backdrop-filter` 由 0 处恢复为 18 处。
- 表面系统：侧栏、顶栏、标题栏、内容卡片、抽屉/弹层/命令面板、浮层菜单、搜索触发器、
  分集芯片、更新日志条目统一为玻璃面，浅色与深色各一套 token；按钮保持实色；
  `prefers-reduced-transparency` 下退化为实色。

### 2. 启动画面闪黑

- 现象：默认白天模式下每次启动先全黑近 3 秒，再跳到浅色界面。
- 定位：`splash.css` 硬编码深黑径向渐变，与主题无关。
- 修复：全量 token 化并新增跟随主题的环境柔光层；`initializeFallbackTheme` 改为复用
  `theme.js` 的 `applyStoredTheme()`——原实现只判断「保存值是否为 `dark`」，把
  「跟随系统 + 系统深色」误判成浅色。

### 3. 其他界面缺陷

- `--accent-rgb` 未定义：设置页快速导航激活态落到 `rgba(120,120,255,.18)` 蓝紫兜底值，
  与红色品牌冲突，改为语义 `--focus-soft`。
- `.player-rate-notice` 三重定义：最后一重用 `!important` 强制深底 `#24dfff` 青字，
  合并为单一语义化叠加层。
- `Backdrop.jsx` 死 DOM：26 个 dust span 与 3 个 glow 被 `display:none` 关闭且无任何
  可达路径，移除 dust（保留 splash 仍在使用的关键帧），glow 重新启用为玻璃底层。

### 4. 下载完成后临时文件删除失败导致任务误判失败

- 定位：`publishDownloadFile` 已明确「发布成功后删除临时名失败不应把已完成的下载判为
  失败」并做了容错，但 `executeHongguoDownload` 有三处裸调 `fs.unlinkSync(tmpPath)`。
- 修复：抽出 `discardTemporary()` 统一容错；并补齐已有文件分支 `download-completed`
  事件缺失的 `actualQuality` / `qualityNotice`。

### 5. 分集列表重试退避不响应取消

- 定位：`apiCall` 的 `setTimeout` 等待不监听 `abortSignal`，取消要白等最多 6 秒；
  备用接口失败时取消还会被包装成「两个数据源都失败」，被上层当成可重试故障。
- 修复：改为可中断等待，并在 `fetchEpisodeListFresh` 的 catch 里补 `throwIfAborted`。

### 6. 加密分集的解密兜底

- 背景：`contentKey` 本身是 16 字节 AES-128 CENC 密钥，`decryptMp4Buffer` 实现的正是
  CENC-AES-CTR，与 `ffmpeg -decryption_key` 同源；但生产链路里 `spadeA` 恒为 `null`，
  该实现不可达，内置 FFmpeg 一旦缺失或被杀软删除，加密分集直接不可播。
- 修复：新增 `cencCompatibility(data)` 断言 JS 链的能力边界（`cenc` 方案、显式 `senc`、
  每样本 8 字节 IV、无 subsample、32 位 `stco`、`senc` 长度与样本数吻合），
  再以 `decryptContentKeyWithFallback()` 先走 FFmpeg、仅在断言通过时用 `contentKey`
  走 JS 兜底；兜底失败保留 FFmpeg 原始错误并附 `fallbackReason`。下载与在线播放两处
  调用点均已切换。

## 实测证据

### 两条解密路径等价（真实分集）

| 分集 | FFmpeg | JS 兜底 | 结果 |
| --- | --- | --- | --- |
| 11.0MB / 3304 帧 | 126ms | 142ms | 逐帧 MD5 完全一致，整集静音解码通过 |
| 12.3MB / 4538 帧 | 184ms | 175ms | 逐帧 MD5 完全一致，整集静音解码通过 |

真实片源结构：`stbl` 含 `senc`、`flags=0`（无 subsample）、`senc` 体长度恰为
8×样本数、无 `co64`、moov 居前；`encv` 条目头 86 字节（8 + 78 VisualSampleEntry）、
`enca` 36 字节，与现有代码偏移一致。

### 玻璃质感（真实 Electron 窗口）

浅色与深色下侧栏、顶栏、标题栏的计算样式均为 `blur(...)` 且 `saturate(180%)`；
死 DOM 计数为 0；3 团柔光可见；全新配置启动为浅色主题（无保存偏好、无媒体播放）。

### 逐项排除的两个疑似缺陷

- `rebuildMoov` 无条件调整 `stco` 偏移：用合成 CENC MP4 验证 moov 在 mdat 之后时
  mdat 数据起点恒小于 delta，`v >= delta` 不成立故不调整，两种布局都正确，非缺陷。
- 已有文件/可复用缓存的清晰度校验比下载策略更严格：`check-download-quality-integration.cjs`
  两条断言明确锁定该不对称是设计不变量（已有 720p 不得被当作 1080p、缓存 720p 不得为
  1080p 提交发布），改动已全部撤销。

## 验证结果

| 验证项 | 结果 |
| --- | --- |
| `npm test` | 通过；978 项单元测试与 123 项平台检查，失败 0、跳过 0 |
| 新增平台检查 | `scripts/check-cenc-fallback.cjs`：接受真实布局，拒绝 16 字节 IV、`saiz/saio`-only、`co64`、`cbcs`、明文、`senc` 长度不符 |
| 真实窗口主题 | 浅色/深色双主题玻璃生效；全新 profile 首启为浅色 |
| 真实分集兜底 | 与 FFmpeg 逐帧一致，整集静音解码通过 |
| 安装、重装与升级 | CI 候选完成隔离安装、同版本重装与 6.43.0→6.44.0 安装器升级 |

## 验证边界

- 本轮未在本机生成安装包；安装相关结论来自 CI 候选中隔离环境执行的结果。
- 未在隔离安装版内逐集实播；界面验收来自源码级真实 Electron 窗口，解密验收来自真实分集。
- 解密兜底仅覆盖 8 字节 IV、显式 `senc`、32 位 `stco` 的 CENC 布局；超出范围会拒绝并
  交回内置 FFmpeg，行为是明确报错而非静默产出坏文件。
- 未验证扬声器声音输出质量；整集解码验收全程静音。
- 其他剧集、分集与线路仍需逐集判断，不得用本轮结果推广为全平台可播。

## GitHub 发布回执

- 2026-12-04 12:34:46 UTC／20:34:46（北京时间）公开发布 `v6.44`，标签冻结提交为
  `9df44fa407bd553d3e2e41ff354ede096e65dd0a`；Release 名称为「红果短剧 v6.44」，
  非草稿、非预发布。
- 正式资产仅有 `hongguo-downloader-6.44-win-x64-setup.exe`（157,176,837 字节，SHA-256
  `c737da9881ad2654e2dce0536f6b39f7b1ab786a0a984514e09065281222b793`）和 `latest.yml`
  （455 字节，SHA-256 `64eefb4e13722f35938652c9a9a938fc1661bc0684aa7bc37de560c4c9e49579`）。
- 公开 `latest.yml` 的版本为 `6.44.0`，安装器文件名、大小、SHA-256 与 SHA-512
  （`6WJXxRFBEsZcM0N3q+880MGzOcEU2lIobnAoQeMOstrptnHTogcVQV5qmliB1idE9rD/th2wsHDetQjkkGoq5Q==`）
  均与公开安装器一致；两个资产状态为 `uploaded`。
- 标签源码 Test `47333698917`、Windows x64 候选 `47333699095`、发布 `47335487005`
  和 README 同步 `47335560882` 均成功。候选完成单元与 123 项平台检查、默认主题检查、
  NSIS 安装/重装/6.43.0 升级，以及安装载荷校验。
- Release 未上传便携包、blockmap、hash 清单、本地回执或测试媒体。

## 兼容性与限制

- 发行范围仍为 Windows x64 NSIS 安装版；许可与公开源码保持不变（GPL-3.0 派生）。
- 未改动播放签名、端点、匿名身份或回退顺序；不支持的分集继续如实提示，不绕过内容保护。
- 现有设置、剧库、观看记录和下载记录格式不变，可直接覆盖升级。
- 玻璃表面依赖 Chromium 的 `backdrop-filter`；用户启用系统「减少透明效果」时自动退化为实色。
- 解密兜底依赖片源布局；出现 16 字节 IV、`saiz/saio`-only、`co64` 或 `cbcs` 时会拒绝并
  交回内置 FFmpeg，因此仍需随片源变化重新核对。
- 其余剧集、分集和 CDN 线路仍需逐集判断，不能由本轮结果推广为全平台可播。

## 计划发布资产

- `hongguo-downloader-6.44-win-x64-setup.exe`
- `latest.yml`

不发布便携包、blockmap 或 hash 清单；旧客户端更新所需的历史清单保留。
