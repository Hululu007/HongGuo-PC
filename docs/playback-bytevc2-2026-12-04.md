# ByteVC2 分集「视频解密失败」定位与修复（2026-12-04）

## 1. 结论

- 用户报告 6.42 播放《全球死考：刚下刑场你让我去考试二季》第 2 集提示
  「视频解密失败，请重新获取片源后重试。」，第 1 集正常。
- 该集在已验证画像（`74732` / `7.4.7.32`，`device_level: 2`）下的播放模型
  **只返回 `codec_type: bytevc2` 的 5 档片源**。媒体容器为 `encv`，`frma` 原始
  格式为 `bvc2`，方案 `cenc`。内置 FFmpeg 没有 ByteVC2 解码器，解密后流复制
  报 `Could not find tag for codec none in stream #0`，于是被归类为
  `MEDIA_DECRYPT_FAILED`。**这不是密钥或签名故障**，解密本身是正确的。
- 单变量实测：同一身份、同一端点、同一请求体，只改 `biz_param.device_level`，
  第 2 集在 `0 / 1 / 4` 下返回 `bytevc1`（即 HEVC `hvc1`），在 `2 / 3` 下返回
  `bytevc2`。用 `device_level: 4` 取到的 1080p 片源下载、`-decryption_key` 解密、
  整集静音解码全部通过。
- 修复后同一集由 `preload-primary` 返回 1080p HEVC，播放链路不再出现解密失败。

## 2. 证据

### 2.1 分集模型（同一身份、同一端点、只改 device_level）

| 分集 | `device_level` | 返回编码（360p–1080p） |
| --- | --- | --- |
| 2 | 0 | `bytevc1` ×5 |
| 2 | 1 | `bytevc1` ×5 |
| 2 | 2 | `bytevc2` ×5 |
| 2 | 3 | `bytevc2` ×5 |
| 2 | 4 | `bytevc1` ×5 |
| 1 | 2 | `hevc`（`hvc1`），可正常播放 |
| 3 | 2 | `bytevc2` ×5 |

### 2.2 媒体容器

第 2 集 1080p（`device_level: 2`）下载后盒结构：`encv` / `enca` / `senc` /
`saiz` / `saio` / `sinf` / `tenc`，`frma` 指向 `bvc2`，`schm` 为 `cenc`。
不带密钥的 ffprobe 能读出容器，带 `-decryption_key` 解密成功，但 mp4 复用器
无法为未知编码写入 tag，退出码非 0。

### 2.3 整集验收（真实分集、独立临时目录、全程静音）

| 分集 | 解析编码 | 字节 | 解密后 | 整集 `-an -f null -` |
| --- | --- | --- | --- | --- |
| 1 | hevc 1080p | 11,762,779 | 11,733,846 | 通过 |
| 2 | hevc 1080p（修复后） | 6,550,094 | 6,525,697 | 通过 |
| 3 | hevc 1080p（修复后） | 2,580,139 | 2,560,406 | 通过 |

修复前第 2、3 集解析为 `bytevc2 1080p`，解密复用失败；修复后同一取源入口返回
HEVC，三层验收通过。测试不使用彩条或测试图，媒体写入独立临时目录并在同一轮删除。

## 3. 代码改动

- `src/native/app-source.js`
  - `parseAppPlayModel` 不再把 `bytevc2` 作为可播放候选：它没有可用解码器，
    交给播放器只会得到误导性的解密失败。仅剩 ByteVC2 时抛出
    `BYTEVC2_UNSUPPORTED`，消息说明「本集仅提供播放器不支持的 ByteVC2 编码」。
  - `fetchAppPlayUrlFresh` 在主线路（`preload-primary`）只返回 ByteVC2 时，
    用**同一签名请求、同一端点、同一请求体**再问一次，仅把
    `biz_param.device_level` 换成 `COMPAT_MODEL_DEVICE_LEVEL`（4）。最多一次，
    受现有模型预算与取消信号约束；兼容回答仍不可播时保留原始明确错误。
  - 删除不可达的 ByteVC2 变体标注分支。
- `src/native/playback-profiles.js`
  - 新增 `COMPAT_MODEL_DEVICE_LEVEL = 4` 常量；已验证画像
    （`device_level: 2`）与 `compatibleProfile()` 守卫保持不变，避免把兼容
    重问升级成新的固定画像。
- `src/native/playback-errors.js`、`src/components/playbackRecovery.mjs`、
  `src/components/playbackDiagnosticDisplay.mjs`、`src/native/download-error.js`
  - 新增故障码 `BYTEVC2_UNSUPPORTED`：终止自动恢复与画质降级，提示在官方
    App 观看；诊断、下载与播放使用同一文案，不再显示「解密失败」。
- 回归：`src/native/app-source-bytevc2.test.cjs`
  - ByteVC2-only 触发一次兼容重问并返回 HEVC；
  - 已有 H.264/HEVC 档位时不发兼容请求；
  - 兼容回答仍为 ByteVC2 时终止并保留 `BYTEVC2_UNSUPPORTED`，只问一次。

## 4. 限制

- 兼容重问依赖服务端按 `device_level` 提供不同编码，属于实测行为，没有官方
  协议文档；若服务端后续对 `device_level: 4` 也只返回 ByteVC2，应用会给出明确
  的不支持提示，而不是伪造可播。
- ByteVC2 仍无法在本客户端解码或下载，不由本修复改变；本修复只是避免把
  `device_level: 2` 下可替换的 ByteVC2 档位当成唯一片源。
- 其余剧集、其余分集与不同 CDN 线路仍需逐集判断；本次只验证了报告剧集的
  第 1、2、3 集。
- 仅 Windows x64 属于发行范围；本轮未做安装包与旧版更新验收。
