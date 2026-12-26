[English](README.md) · 简体中文

# Herdr Quick Preview

在 [Herdr](https://herdr.dev) 终端里 `Cmd/Ctrl + 点击` 任何文件路径，直接在 Agent 旁边的**同一个右侧面板**里以多 Tab 方式预览或编辑。体验对齐 `cmux`，不用切出去开编辑器，也不会越点分屏越乱。

![Herdr 多文件 Tab 预览动图](assets/demo-tabs.gif)

*依次 `Cmd/Ctrl + 点击` `README.md`、`core.js:16` 和 `sample-image.png`，全部在右侧同一个面板里以可切换的 Tab 打开。*

## 动图演示

### 磁盘改动实时刷新 & `Open with…` 菜单

![实时刷新与 Open with 菜单](assets/demo-live-open.gif)

*Agent 在磁盘上修改文件后，右侧预览会自动刷新。点击右上角 `↗`（**Open with…**）可在 Finder 显示、复制路径，或一键用其他编辑器打开。*

### 面板内直接播放视频 & 切换 PDF（`terminal-browser`）

![面板内视频与 PDF 预览](assets/demo-media-pdf.gif)

*本机装了可选的 `terminal-browser` CLI 后，视频、音频、PDF 和 HTML 会直接在 Herdr 右侧播放，继续点下一个文件自动复用同一浏览器面板（约 1 ms）。*

## 为什么要用它？

- **一个面板，多文件 Tab，告别满屏分屏**：连点 10 个文件，只会在这个右侧面板里新增 10 个可切换的 Tab（每个 Herdr Tab 最多保留 20 个）。切换时未保存的草稿、光标位置和图片缩放状态都会保留。
- **快到无感（<1 ms）**：点击后直接在内存里读文件和解析图片尺寸，不再拉起任何 shell 或系统辅助子进程（比子进程方案**快 100 倍以上**；已有浏览器面板时通过 Unix Socket 直连切 Tab 约 1 ms）。
- **足够轻量（约 40 KB）**：核心运行时一共 531 行原生 JavaScript，**零 npm 依赖**，平时没有常驻后台守护进程。
- **能看、能改，也能一键交给外部软件**：Markdown 支持渲染与源码切换，代码和文本可直接改完按 `Cmd+S` 保存，Agent 在磁盘上改了文件会自动刷新；点右上角 `↗`（**Open with…**）可以打开菜单，在 Finder 显示、复制路径，或用 Cursor / VS Code / 预览 App 打开。

## 不同文件怎么打开？依赖什么？

| 文件类型 | 点击后的效果 | 依赖 | 没装依赖时会怎样 |
| --- | --- | --- | --- |
| **代码、配置与日志**（`.ts`、`.js`、`.py`、`.rs`、`.go`、`.json`、`.yaml`、`file:line:col` 等） | 在 `Quick Preview` Tab 内打开，带语法高亮、行号跳转、自动刷新和 `Cmd+S` 保存 | **无**（Herdr 原生能力） | 开箱即用 |
| **Markdown**（`.md`、`.mdx`） | 在 `Quick Preview` Tab 内以渲染视图打开，自动刷新，可切换 `</>` 编辑源码，支持点相对链接 | **无**（Herdr 原生能力） | 开箱即用 |
| **图片**（`.png`、`.jpg`、`.webp`、`.gif`、`.svg`、`.bmp`、`.ico`） | 在 `Quick Preview` Tab 内居中无边框预览，显示像素尺寸，支持双指捏合 / `Cmd`+滚轮 / 双击缩放 | **无**（Herdr 原生能力） | 开箱即用 |
| **视频、音频、PDF 与 HTML**（`.mp4`、`.mov`、`.webm`、`.m4v`、`.mp3`、`.wav`、`.m4a`、`.ogg`、`.flac`、`.pdf`、`.html`） | 在 Herdr 右侧浏览器面板内打开和播放，并自动复用已有浏览器面板的新 Tab | [`terminal-browser`](https://github.com/zenbu-labs/terminal-browser) CLI *（可选）* | 弹出一次带安装命令的提示，并自动退回系统默认应用（QuickTime、预览 App、默认浏览器） |

> **不依赖任何第三方浏览器 Mod。** `Quick Preview` 打开 PDF、视频、音频和 HTML 时直接调用 `terminal-browser` CLI，不绑定 `pixel-browser` 或其他社区 Web Mod。如果你同时装了这类 Mod（比如需要顶栏 `WEB` 按钮或拦截 `http(s)://` 网页链接），两者也可以和平共处。

## 安装

### 方式 1：直接让你的 Coding Agent 安装（推荐）

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/Apri1qing/herdr-quick-preview
```

Agent 安装时也会顺手检查本机有没有 `terminal-browser`，没有的话会主动提醒并询问你是否安装（用于面板内预览视频、音频、PDF 和 HTML）。

### 方式 2：手动安装

1. 如果你还在用默认内置布局，先克隆一份个人布局（`link_handlers` 只在个人布局里生效）：
   ```bash
   herdr-app do layout.clone '{"name":"main","as":"my-layout"}'
   ```
2. 把 `mods/quick-preview` 复制到 `~/.config/herdr-app/mods/quick-preview`（请用真实目录拷贝，不要用软链接，方便 Herdr 热重载）：
   ```bash
   git clone https://github.com/Apri1qing/herdr-quick-preview.git /tmp/herdr-quick-preview
   cp -R /tmp/herdr-quick-preview/mods/quick-preview ~/.config/herdr-app/mods/quick-preview
   ```
3. 检查是否加载正常：
   ```bash
   herdr-app check ~/.config/herdr-app/mods/quick-preview
   ```
4. 确认当前个人布局文件 `~/.config/herdr-app/layouts/<your-layout>.json` 的 `"link_handlers"` 数组里包含 `"quick-preview"`（首次检测到时 Herdr 通常会自动加上）。
5. *（推荐：想在 Herdr 面板内直接看视频、音频、PDF 和 HTML）* 安装 `terminal-browser` CLI：
   ```bash
   curl -fsSL https://terminal-browser.sh/install | bash
   ```

## 可选：在面板内预览 PDF、视频、音频和 HTML

如果你希望 PDF、视频、音频和本地 HTML 也留在 Herdr 右侧面板里打开，而不是跳去系统应用，安装 `terminal-browser` CLI 即可：

```bash
curl -fsSL https://terminal-browser.sh/install | bash
```

装好后 `Quick Preview` 会自动识别，无需额外配置，也不需要再装其他 Web Mod。

## 常用快捷键

- `Cmd+S`：保存修改（代码 / Markdown 源码）
- `Cmd+R`：刷新当前文件
- `Ctrl+Tab` / `Cmd+Shift+]` / `Ctrl+Shift+Tab` / `Cmd+Shift+[`：切换预览 Tab
- `Cmd+=` / `Cmd+-` / `Cmd+0` / 双击 / 双指捏合 / `Cmd`+滚轮：缩放图片

## 测试

```bash
npm test
```

使用 Node 22+ 运行，零外部依赖，包含 `herdr-app check`、体积与速度门禁以及 1,700+ 次属性测试。

## 协议

[MIT](LICENSE)
