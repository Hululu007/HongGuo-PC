# 红果短剧 6.45 发行（下拉框聚焦态修复）

6.45（内部 `6.45.0`）只做一件事：修掉下拉选择框获得焦点后出现的两处显示错乱——箭头铺满
整个输入框、外面多出一圈红框。两处都不是写错某条样式，而是层叠与计算期行为叠加的结果，
因此除了改样式，还把约束写进了平台检查，避免以后重新引入。

## 修复范围

### 1. 聚焦时下拉箭头铺满整格

- 现象：`select.input-field`（目录线路、画质等）在被点击或键盘聚焦后，右侧单个箭头变成
  一张铺满整个框的箭头网格；失焦后恢复正常，所以看起来像「只有部分位置偶尔不对」。
- 定位：`.input-field:focus` 用简写 `background: var(--bg-input)` 覆盖背景色。含 `var()`
  的简写在解析期无法校验，只能作为待替换值保留；计算期展开时，简写没有写出的子属性
  （`background-repeat`、`background-position`、`background-size`）回到初始值，而
  `background-image` 仍由 `select.input-field` 那条规则提供，于是箭头从「右侧 1 个、12px」
  变成「从左上角起、按原始尺寸平铺」。实测计算样式：未聚焦
  `no-repeat / calc(100% - 10px) 50% / 12px 12px`，聚焦变成 `repeat / 0% 0% / auto`。
- 修复：`.input-field`、`.input-field:focus` 以及 RED CINEMA 表面块中的同名规则一律改为
  `background-color`。静息态视觉零变化，聚焦态箭头回到右侧单点。

### 2. 聚焦时红色双层边框

- 定位：三层装饰同时生效——全局 `input:focus-visible, select:focus-visible` 的
  `outline: 3px solid var(--focus-ring); outline-offset: 1px`、`.input-field:focus` 的
  `box-shadow: 0 0 0 3px var(--focus-soft)`、以及 `.input-field` 自身的 `border-color`。
  1px 边框 + 3px 半透明光晕 + 3px 实心轮廓，中间还夹 1px 间隙，成品就是「框套框」。
- 修复：新增 `.input-field:focus-visible { outline: none }`，让输入框与下拉框只保留「品牌红
  边框 + 一圈柔和光晕」；其他控件（播放器菜单、弹幕设置等自带 2px 聚焦轮廓的控件）不受影响。
  边框变色与光晕同时存在，键盘焦点仍然可见。

### 3. 回归守卫

- `scripts/check-window-layout.cjs` 原有的主题断言只覆盖四条主题规则，正好漏掉出问题的
  基础规则与 `:focus` 规则。现扩展为：任何选择器命中 `.input-field` 的规则都不得出现
  `background` 简写；并断言 `.input-field:focus-visible` 必须显式声明 `outline: none`。
- 反向校验：用 6.44 的 `src/index.css` 跑新断言会失败并指出三处简写
  （`.input-field`、`.input-field`、`.input-field:focus`），换回修复后的文件通过。

## 实测证据

### 计算样式（真实 Electron 窗口）

在 Electron 45.5.0（Chromium 156.0.8078.109）窗口里加载 `dist-react` 构建产物的 CSS 与
等价 DOM，聚焦 `select.input-field` 后读取计算样式（等 400ms 让 `transition` 结束后再读）：

| 主题 | background-repeat | background-position | background-size | outline | 边框 | 光晕 |
| --- | --- | --- | --- | --- | --- | --- |
| 浅色 | `no-repeat` | `calc(100% - 10px) 50%` | `12px 12px` | `none` | `rgb(197, 46, 69)` | `0 0 0 3px rgba(197, 46, 69, .19)` |
| 深色 | `no-repeat` | `calc(100% - 10px) 50%` | `12px 12px` | `none` | `rgb(255, 48, 79)` | `0 0 0 3px rgba(255,48,79,.22), 0 0 16px rgba(255,48,79,.18)` |

### 修复前后对照

用当前构建产物在无头 Chromium 里渲染同样的 `select.input-field` 结构并聚焦：

- 修复前：箭头平铺整格，红色轮廓与光晕叠成两层边框。
- 修复后：箭头只在右侧出现一次，边框为单层品牌红加柔和光晕；未聚焦态与修复前逐像素一致。

## 验证结果

| 验证项 | 结果 |
| --- | --- |
| 本机 `npm test` | 978 项单元测试通过、失败 0；123 项平台检查中 118 项在整轮中通过 |
| 本机被沙箱拦截的 5 项 | `check-download-quality-integration`、`check-hls-errors`、`check-hls-space`、`check-merge-optimization`、`check-playback-later-manifest` 在整轮运行中触发本机沙箱「单次 50 次删除」上限（报 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`），单独重跑全部通过 |
| 新增断言 | `check-window-layout.cjs`：`.input-field` 不得用 `background` 简写、聚焦态必须单层描边；用 6.44 的 CSS 反向验证会失败 |
| 版本回归 | `check-release-version.cjs` 7056 组版本对通过（含新增 6.45） |
| CI 标签 Test | `47351025174` 成功，提交 `c9f68ab88e5620a1509db2b226deb61d7f13fea5` |
| CI Windows 候选 | `47351025055` 成功：`npm test` 输出「unit tests and 123 platform checks passed」；NSIS 隔离安装、同版本重装、6.43.0→6.45.0 真实安装器升级与账号/设置/观看记录保留全部通过 |
| 发布工作流 | `47353249507` 成功：校验标签、提交、两次运行来源与安装/清单摘要后公开 |

## 验证边界

- 本轮没有改动播放取源、下载协议与内容授权范围，未在隔离安装版内逐集实播；本版不应被当作
  播放能力的任何变化。
- 「真实窗口」指在后端加载构建产物 CSS 与等价 DOM 的 Electron 45.5.0 窗口内读取计算样式，
  不是在完整应用界面里逐页点选；界面层结论限于输入框与下拉框的聚焦/静息样式。
- 未做像素级截图基线回归，未覆盖用户自改缩放或系统「减少动画/透明效果」下的聚焦外观。
- 升级基线：本轮候选仍以 6.43.0 为上一正式版（`scripts/check-windows-installer.cjs` 未在
  冻结提交前更新到 6.44.0）。发行后已把基线改为 6.44.0 并核对公开摘要，供下一轮候选使用。
- 公开发行说明中「安装包门禁」一行已按实际基线改为 6.43.0→6.45.0；仅修改 Release 正文，
  资产与标签未变动。

## GitHub 发布回执

- 2026-12-04 14:22:53 UTC／22:22:53（北京时间）公开发布 `v6.45`，标签冻结提交
  `c9f68ab88e5620a1509db2b226deb61d7f13fea5`；Release 名称为「红果短剧 v6.45」，非草稿、非预发布。
- 正式资产仅两个：`hongguo-downloader-6.45-win-x64-setup.exe`（157,174,288 字节，SHA-256
  `ffe469a8d2dde82fbf1a0487435e2827892d3a73192986c7b0818a2615248e15`）与 `latest.yml`
  （455 字节，SHA-256 `8665c862dd843cffb6f773ad38d1d83e37a14c32e1a6789134bb01fe02b90a73`）。
- 公开 `latest.yml` 的版本为 `6.45.0`，安装器文件名、大小、SHA-256 与 SHA-512
  （`9hlx1tEMJ7wnniIL9KyeagpySB6fjdnQJunyKpjzXAl2QFlrdhvZ97bYIS93rCrtW9nm7l1IitT6+PZRWGAuAg==`）
  均与公开安装器一致；两个资产状态为 `uploaded`。
- 标签源码 Test `47351025174`、Windows x64 候选 `47351025055`、发布 `47353249507` 与 README
  同步 `47353337095`、`47353709847` 均成功。
- Release 未上传便携包、blockmap、hash 清单、本地回执或测试媒体。

## 兼容性与限制

- 发行范围仍为 Windows x64 NSIS 安装版；许可与公开源码保持不变（GPL-3.0 派生）。
- 安装包未签名（Authenticode `NotSigned`），与历史版本一致。
- 现有设置、剧库、观看记录与下载任务格式不变，可直接覆盖升级。
- 该修复依赖「简写不写出的子属性在计算期回到初始值」这一浏览器行为；平台检查锁定的是写法
  约束，若将来整体改用其他背景写法，需要同步更新断言。

## 计划发布资产

- `hongguo-downloader-6.45-win-x64-setup.exe`
- `latest.yml`

不发布便携包、blockmap 或 hash 清单；旧客户端更新所需的历史清单保留。
