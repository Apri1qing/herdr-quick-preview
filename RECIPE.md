# Quick Preview

Cmd/Ctrl-click any file path, image, Markdown document, or web link in a Herdr terminal and inspect it beside your session in a single reusable right-hand split pane — with syntax-highlighted code and `:line:col` navigation, live-reloading Markdown rendering, zoomable image viewing, and optional `terminal-browser` routing for web URLs, HTML, and PDF files.

![Quick Preview](preview.png)

## What you see

A single mod pane opened to the right of the terminal that triggered the click, using the active layout's `theme()` colors (`background`, `chrome`, `surface`, `border`, `selected`, `hover`, `foreground`, `muted`, `dim`, `blocked`, and `ansi1`–`ansi6`) so it blends into both light, dark, and translucent glass layouts:

- **Top bar (34px, `chrome` background, 1px bottom `border`)**:
  - **Left (flex scrollable)**: up to 6 recent file tabs for the current Herdr tab. The active tab uses `selected` background and medium `foreground` text; inactive tabs use `muted` text with `hover` fill. Each tab shows `filename` (or `filename:line` when opened with a line coordinate), full path on hover tooltip, and a 14×14px close button (`mods/pane/close.svg`, 10px) when more than one tab is open.
  - **Right (fixed)**:
    - Metadata badge (`11px`, `dim`): pixel dimensions (`W×H`) for images on macOS, or `L<line>` / `L<line>:<col>` for line-targeted code files.
    - Context controls (`11.5px` pills, 7×3px padding, 6px radius):
      - Markdown files: `Preview` and `Source` toggle pills.
      - Images: `Fit`, `50%`, `100%`, `150%`, `200%` zoom pills.
      - Code files (and Markdown in `Source` mode): `Wrap` soft-wrap toggle pill.
    - `Open` pill: opens the current file in the operating system's default application.
- **Preview body (fills remaining height)**:
  - **Image**: centered in a 28px-padded scrollable viewport inside a `surface` card (6px padding, 10px radius, 1px `border`), rendered natively at `Fit` or percentage scale.
  - **Markdown (`Preview` mode)**: rendered natively via `TextView.markdown` inside a scrollable container (20px horizontal, 16px vertical padding) with text selection enabled and raw HTML shown safely as literal text.
  - **Code / Text / Markdown (`Source` mode)**: read-only `Editor` using `settings().font_family` and `settings().font_size`, with line numbers, code folding, theme-mapped syntax highlighting, and the target line highlighted when opened via `:line` or `:line:col`.

## How it behaves

- **Clicking a local file path in a terminal (`Cmd+Click` on macOS, `Ctrl+Click` on Linux)**:
  - Directories and missing paths return `"pass"` so Herdr's default handler keeps them.
  - Regular code, text, Markdown, and image files open in a right-hand `quick-preview` split pane beside the clicked terminal. If the current Herdr tab already has a `quick-preview` pane, it reuses that pane, renames it to the new file's basename, adds the file to the tab strip, and focuses it instead of creating another split.
  - Opening from a layout terminal block with no `source.pane` opens `quick-preview` in a new tab instead of failing on `pane.split`.
- **Clicking a `.html`, `.htm`, `.pdf` file or `http(s)://` URL**:
  - Automatically checks whether `terminal-browser` is installed. If found, opens it in a right-hand `Browser` split pane (and reuses an existing `Browser` pane in the same Herdr tab via `terminal-browser new-tab --browser <key> <url>`).
  - If `terminal-browser` is not installed, returns `"pass"` so Herdr falls back cleanly to the system browser / default opener.
- **Clicking inside the preview pane**:
  - Clicking a file tab switches directly to that file without jumping back. Clicking its `×` removes it from the tab strip and switches to the next file (closing the pane if none remain).
  - Clicking a relative file link inside rendered Markdown navigates the preview pane directly to that file. Clicking an `http(s)://` link opens it in `terminal-browser` if installed, otherwise in the system browser.
  - Editing the open file on disk triggers a live reload via `watchFolder` (for Markdown, code, and staged images).
  - Remote spaces (`source.machine !== null`) return `"pass"` without attempting local file reads.

## Built from

- **Files (`mods/quick-preview/`)**:
  - `mod.json`: `{"place":"none","focusable":true,"link_handlers":[{"kind":"url","pattern":"^https?://"},{"kind":"file","pattern":"."}]}`.
  - `link.js`: exports `handleLink(click)`. Routes URLs and `.html`/`.pdf` to `browser.js`, checks regular files with `/bin/test -f`, records per-tab state in `shared("quick-preview.targets")` and `shared("quick-preview.history")` (pruning keys for closed tabs), and opens or reuses a right-hand `quick-preview` pane.
  - `main.js`: exports `QuickPreview extends View`. Renders the single-row tab/control bar and image (`image`), Markdown (`TextView.markdown`), or code (`Editor` + `EditorState`) view. Stages previewed images into `${appHome()}/mods/quick-preview/.cache/` (keeping the 12 newest files) because `image()` resolves relative to `appHome()`.
  - `browser.js`: shared helper that auto-discovers `terminal-browser` (`${home()}/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, or `PATH`), unsets `TERM_PROGRAM` and `GHOSTTY_RESOURCES_DIR` when invoking it, parses JSON output after any leading Kitty graphics probe sequence, reuses existing `Browser` panes via `new-tab`, and provides cross-platform `openExternally`.
- **Shipped assets**: `mods/pane/close.svg`.
- **Herdr APIs & commands**: `panes()`, `props()`, `spaces()`, `shared()`, `setShared()`, `theme()`, `settings()`, `window()`, `home()`, `appHome()`, `checking()`, `readTextFile()`, `watchFolder()`, `exec()`, `notify()`, `run("pane.split" | "pane.focus" | "pane.rename" | "pane.close" | "tab.new" | "terminal.open")`.
- **Programs run**: `/bin/test`, `/bin/sh`, `stat`, macOS `/usr/bin/sips` (image dimensions) and `/usr/bin/open` (or Linux `xdg-open` / Windows `cmd /c start`), and optionally `terminal-browser` when installed.

## Watch out

- `link_handlers` only activates on a **personal (cloned) layout** (run `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'` if still on a shipped layout) and must include `"quick-preview"` in the layout root's `"link_handlers"` array.
- Never call `cx.notify()` synchronously inside `render()` or `init()`; `syncFromShared` passes `{ fromRender: true }` and only notifies after async file/image loads complete.
- `syncFromShared` must check `entry.seq === this.lastSeq` (not `entry.path === this.filePath`), otherwise clicking a secondary file tab snaps back to the last Cmd-clicked file on the next render.
- Root mod views receive `undefined` as the first argument of `View.init(_props, cx)`: always read pane props (`tabKey`, `path`, `seq`) via `props()` imported from `"herdr"`, and never fall back to `panes().find(p => p.mod === "quick-preview")` across tabs while a newly split pane is not yet listed in `panes()`.
- `Herdr.app` sets `TERM_PROGRAM=ghostty` via `libghostty`; invoking `terminal-browser` without unsetting `TERM_PROGRAM` causes it to try scripting a standalone Ghostty window. `browser.js` always invokes it via `/usr/bin/env -u TERM_PROGRAM -u GHOSTTY_RESOURCES_DIR`.
- Text files are capped at 450 KB; binary files show an inline message with the `Open` button. Image pixel dimensions and `Fit` scaling rely on macOS `sips` (on Linux, images still render with `max_w`/`max_h` fallback).
- Staged images live in `mods/quick-preview/.cache/` (capped at 12 files) and are not tracked in git.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/quick-preview` exits 0 with no errors.
- Cmd/Ctrl-clicking a `.md` file opens it immediately in rendered `Preview` mode beside the terminal, updates live when edited on disk, and toggles cleanly between `Preview` and `Source`.
- Cmd/Ctrl-clicking a code path with `:line` opens the same right-hand pane, adds a switchable tab, highlights the target line, and switches cleanly between open tabs.
- Cmd/Ctrl-clicking a `.png`/`.jpg`/`.webp`/`.svg` renders the image natively with working `Fit` / `50%`–`200%` zoom controls.
- Cmd/Ctrl-clicking an `http(s)://` URL opens in a right-hand `Browser` pane when `terminal-browser` is installed, or falls back to the system browser when it is absent.
