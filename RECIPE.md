# Quick Preview

Cmd/Ctrl-click any local file path or image in a Herdr terminal and inspect or edit it beside your session in a single reusable `cmux`-aligned right-hand split pane with multi-file tabs, a full file path bar, an icon-only action toolbar, `Open with…` menu, inline `Cmd+S` saving, live-reloading Markdown, frameless zoomable images, and optional direct `terminal-browser` routing for HTML, PDF, audio, and video files.

![Quick Preview](preview.png)

## What you see

A single mod pane opened to the right of the terminal that triggered the click, using the active layout's `theme()` colors so it blends into dark, light, and translucent glass layouts:

- **File tab strip (`30px`, 1px bottom `border`)**:
  - Up to 20 open file tabs per Herdr tab, with multi-level path disambiguation when two files share a basename (`a/index.js` vs. `b/index.js`).
  - Each tab displays a type-specific linear SVG icon (`file-text`, `file-image`, `file-markdown`), truncated label, full path tooltip, dirty indicator dot when edited, and close (`×`) button on active/hover (middle-click also closes).
- **File path & icon toolbar (`30px`, 1px bottom `border`)**:
  - Left: file type icon + draggable full path (`drag_paths`) with tooltip.
  - Right: icon-only toolbar buttons with tooltips (`revert`, `save` / `Cmd+S`, `refresh` / `Cmd+R`, Markdown `code` / `eye` mode toggle, and `external` `Open with…` popup menu).
- **Preview body (fills remaining height)**:
  - **Image**: frameless centered canvas with `on_pinch`, `Cmd`/`Alt`+scroll, and double-click zoom (`Fit` ↔ `100%`/`200%`), plus a floating dimension/zoom pill (`W × H` on hover, `%` click-to-reset when zoomed).
  - **Markdown (`preview` mode)**: rendered natively via `TextView.markdown` with text selection, `raw_html(false)`, live reload via `watchFolder`, clickable relative file links (open as tabs), and clickable `http(s)://` links.
  - **Code / Config / Text / Markdown (`source` mode)**: editable `Editor` (read-only above 450 KB) with line numbers, soft wrap, theme-mapped syntax highlighting, `:line:col` target selection, and atomic `writeTextFile` save on `Cmd+S`.
- **Popup menu overlay (`Open with…`)**:
  - Rendered by the same mod (`props.menu === true`) inside a pointer-anchored `openOverlay` popup with keyboard navigation (`up`/`down`/`enter`/`escape`): `Open in <Default App>`, `Reveal in Finder` / file manager, `Copy Path`, and up to 7 additional apps discovered lazily via macOS `NSWorkspace` JXA and cached by extension.

## How it behaves

- **Clicking a local file path in a terminal (`Cmd+Click` on macOS, `Ctrl+Click` on Linux)**:
  - Regular-file check uses `fs.readdir(dir, { withFileTypes: true })` (zero subprocess; falls back to `/bin/test -f` on error). Directories, missing paths, and remote spaces (`source.machine !== null`) return `"pass"`.
  - **Media / document browser extensions** (`.html`, `.htm`, `.pdf`, `.mp4`, `.webm`, `.mov`, `.m4v`, `.mp3`, `.wav`, `.ogg`, `.m4a`, `.flac`): checks for the `terminal-browser` CLI directly (no third-party browser mod dependency). If found, reuses an existing browser pane in the same Herdr tab via `tb-fast-open.mjs` (120s idle-expiring loopback micro-bridge → direct Unix socket `state` / `activate-tab` / `open-tab`), or splits a new right-hand `terminal-browser` pane. If `terminal-browser` is absent, `link.js` posts a one-time Herdr toast reminder with `curl -fsSL https://terminal-browser.sh/install | bash` and returns `"pass"` so the OS default app opens it cleanly (`null` is never permanently cached, so installing `terminal-browser` works immediately on the next click).
  - **Code, Markdown, and image files**: updates per-tab shared state (`shared("quick-preview.tabs")`, pruning closed tabs) and reuses the existing `quick-preview` pane in the same Herdr tab (adding/activating a tab and renaming the pane), or opens a new right-hand split (new tab when `source.pane` is absent).
- **Per-file sessions & image caching**:
  - Each open tab keeps its own session object in memory (`editor`, unsaved draft, `isDirty`, `mode`, `zoomMode`, `zoomScale`).
  - Images are read directly via `fs.readFile` (zero subprocess), hashed with FNV-1a (`fastBytesHash`), dimension-parsed in memory (`parseImageDimensions` for PNG, GIF, BMP, ICO, WebP VP8/VP8L/VP8X, JPEG, SVG), cached in `imageMemo`, and written to `mods/quick-preview/.cache/` for GPUI `image()`.
- **URL handling**:
  - `mod.json` only registers `{ "kind": "file", "pattern": "." }`. `http(s)://` URLs remain free for Herdr's default handler or any dedicated browser mod.

## Built from

- **Files (`mods/quick-preview/`, 531 lines runtime JS/MJS total, ~40 KB, zero npm dependencies)**:
  - `mod.json`: `{"place":"none","focusable":true,"link_handlers":[{"kind":"file","pattern":"."}]}`.
  - `core.js` (116 lines): pure helpers — extension classification, `toFileUrl`, `resolveRelativePath`, `computeLineRange`, `computeTabLabels`, `applyTabOpen`, `applyTabClose`, zoom math, `fastBytesHash`, `parseImageDimensions`.
  - `link.js` (83 lines): `handleLink(click)`, `resolveTerminalBrowser()`, `openInTerminalBrowser()`, `openExternally()`.
  - `main.js` (245 lines): `QuickPreview extends View` — multi-tab bar, path/icon toolbar, `Open with…` popup overlay, image canvas, Markdown viewer, inline code editor with `Cmd+S` save.
  - `tb-fast-open.mjs` (87 lines): direct Unix-socket client for `~/.local/state/terminal-browser*/instances/*.sock` and 120s idle-expiring `127.0.0.1` loopback HTTP bridge (`--serve`).
  - `icons/*.svg`: 12 linear SVG icons (`app-window`, `code`, `copy`, `external`, `eye`, `file-image`, `file-markdown`, `file-text`, `folder-open`, `refresh`, `revert`, `save`).
- **Shipped assets**: `mods/pane/close.svg`.
- **Herdr APIs & commands**: `fs/promises` (`readFile`, `writeFile`, `readdir`, `exists`, `mkdir`), `panes()`, `props()`, `spaces()`, `shared()`, `setShared()`, `theme()`, `settings()`, `window()`, `home()`, `appHome()`, `checking()`, `readTextFile()`, `writeTextFile()`, `watchFolder()`, `exec()`, `hc()`, `notify()`, `openOverlay()`, `closeOverlay()`, `run("pane.split" | "pane.focus" | "pane.rename" | "pane.close" | "tab.new" | "terminal.open")`.
- **Programs run**: optional `terminal-browser` CLI (and `node tb-fast-open.mjs` for fast Unix-socket reuse), macOS `/usr/bin/osascript` (lazy JXA `NSWorkspace` lookup only when opening the menu) and `/usr/bin/open` / `pbcopy` (or Linux `xdg-open` / Windows `cmd`), and `/bin/test` fallback only if `fs.readdir` throws.

## Watch out

- **Install check for coding agents**: When installing this mod for a user, check whether `terminal-browser` is installed (`command -v terminal-browser`, or `~/.local/bin/terminal-browser` / `/opt/homebrew/bin/terminal-browser`). If missing, proactively tell the user that code, Markdown, and images already work out of the box, and ask whether they want to install `terminal-browser` right now (`curl -fsSL https://terminal-browser.sh/install | bash`) so video, audio, PDF, and HTML files also open directly inside a Herdr split pane.
- `link_handlers` only activates on a **personal (cloned) layout** (`herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`) and requires `"quick-preview"` in the layout root's `"link_handlers"` array.
- Do not add `{"kind":"url",...}` to `mod.json`; keep URL clicks decoupled for dedicated browser mods or OS defaults.
- `Herdr.app` sets `TERM_PROGRAM=ghostty` via `libghostty`; always invoke `terminal-browser` via `/usr/bin/env -u TERM_PROGRAM -u GHOSTTY_RESOURCES_DIR`.
- Root mod views receive `undefined` as the first argument of `View.init(_p, cx)`; always read props via `props()` from `"herdr"`.
- Never call `cx.notify()` synchronously inside `render()` or `init()`; guard initial sync with `{ fromRender: true }`.
- `fs/promises` in Herdr does not provide `fs.stat`; regular-file checks use `fs.readdir(..., { withFileTypes: true })`.
- Files larger than 450 KB are truncated and opened read-only. Staged images in `mods/quick-preview/.cache/` are ignored by git.

## Done when

- `npm test` passes (runs `herdr-app check` on repo/live copies, icon/sync/LOC/speedup smoke checks, and property-based tests).
- Cmd/Ctrl-clicking code, Markdown, and image files opens them inside one reusable right-hand pane with switchable tabs, inline `Cmd+S` saving, live reload, zoomable images, and the `Open with…` popup menu.
- Cmd/Ctrl-clicking PDF, video, audio, or HTML opens in a right-hand `terminal-browser` pane when `terminal-browser` CLI is installed (without requiring any third-party browser mod), or shows a one-time install toast and falls back cleanly to the OS default app when absent.
- When installed by a coding agent, the agent checks for `terminal-browser` and prompts the user to install it (`curl -fsSL https://terminal-browser.sh/install | bash`) if missing.
