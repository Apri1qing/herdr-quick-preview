English · [简体中文](README.zh-CN.md)

# Herdr Quick Preview

Cmd/Ctrl-click any file path in a [Herdr](https://herdr.dev) terminal to preview or edit it right beside your coding agent in **one reusable split pane with tabs**. Inspired by `cmux`, without jumping to an external editor or piling up split panes.

![Multi-tab file preview in Herdr](assets/demo-tabs.gif)

*Cmd/Ctrl-click `README.md`, `core.js:16`, and `sample-image.png` — all three open as switchable tabs inside one reusable right-hand pane.*

## See It in Action

### Live Auto-Reload & `Open with…` Menu

![Live reload and Open with menu](assets/demo-live-open.gif)

*When your agent updates a file on disk, the preview refreshes automatically. Click `↗` (**Open with…**) to Reveal in Finder, Copy Path, or jump straight into your editor.*

### In-Pane Video & PDF Preview (`terminal-browser`)

![In-pane video and PDF preview](assets/demo-media-pdf.gif)

*With the optional `terminal-browser` CLI installed, video, audio, PDF, and HTML open right inside Herdr — and clicking the next file reuses the same browser pane (~1 ms).*

## Why Quick Preview?

- **One pane, real tabs — zero split clutter**: Click 10 files and get 10 switchable tabs (up to 20 per Herdr tab) inside a single right-hand pane. Unsaved edits, cursor position, and image zoom stay intact as you switch tabs.
- **Instant (<1 ms)**: Reads files and parses image dimensions directly in memory with zero shell or helper subprocesses on click (**100×+ faster** than subprocess-based previews; ~1 ms browser tab switching via direct Unix socket).
- **Featherlight (~40 KB)**: 531 lines of plain JavaScript with **zero npm dependencies** and no idle background daemon.
- **Look, edit, or jump to your favorite app**: Toggle rendered Markdown vs. source, edit text/code inline with `Cmd+S`, auto-reload when your agent changes a file on disk, or click the `↗` (**Open with…**) menu to Reveal in Finder, Copy Path, or open in Cursor / VS Code / Preview.

## What Opens Where & Dependencies

| File Type | What happens on Cmd/Ctrl+Click | Dependency | If not installed |
| --- | --- | --- | --- |
| **Code, Config & Logs** (`.ts`, `.js`, `.py`, `.rs`, `.go`, `.json`, `.yaml`, `file:line:col`, …) | Opens in a `Quick Preview` tab with syntax highlighting, `:line` jump, live reload, and `Cmd+S` inline save | **None** (built into Herdr) | Works out of the box |
| **Markdown** (`.md`, `.mdx`) | Opens in a `Quick Preview` tab in live-reloading rendered view, with `</>` source/edit toggle and clickable relative links | **None** (built into Herdr) | Works out of the box |
| **Images** (`.png`, `.jpg`, `.webp`, `.gif`, `.svg`, `.bmp`, `.ico`) | Opens in a `Quick Preview` tab on a frameless centered canvas with pixel dimensions and pinch / `Cmd`+scroll / double-click zoom | **None** (built into Herdr) | Works out of the box |
| **Video, Audio, PDF & HTML** (`.mp4`, `.mov`, `.webm`, `.m4v`, `.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`, `.pdf`, `.html`) | Opens and plays inside a right-hand browser pane in Herdr, reusing existing browser tabs automatically | [`terminal-browser`](https://github.com/zenbu-labs/terminal-browser) CLI *(optional)* | Shows a one-time toast tip with the install command and falls back cleanly to your OS default app (QuickTime, Preview, default browser) |

> **No third-party browser mod required.** `Quick Preview` talks to the `terminal-browser` CLI directly for PDF, video, audio, and HTML files. It does **not** depend on `pixel-browser` or any other Herdr web mod — though it works smoothly alongside them if you want a top-bar `WEB` button and `http(s)://` URL handling.

## Install

### Option 1: Ask your coding agent (recommended)

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/Apri1qing/herdr-quick-preview
```

Your agent will also check whether `terminal-browser` is installed and ask if you want to install it for in-pane video, audio, PDF, and HTML preview.

### Option 2: Manual install

1. Clone your active layout if you are still on a shipped layout (`link_handlers` only runs on personal layouts):
   ```bash
   herdr-app do layout.clone '{"name":"main","as":"my-layout"}'
   ```
2. Copy `mods/quick-preview` into `~/.config/herdr-app/mods/quick-preview` (use a real folder copy, not a symlink, so Herdr hot-reloads it):
   ```bash
   git clone https://github.com/Apri1qing/herdr-quick-preview.git /tmp/herdr-quick-preview
   cp -R /tmp/herdr-quick-preview/mods/quick-preview ~/.config/herdr-app/mods/quick-preview
   ```
3. Verify the mod loads cleanly:
   ```bash
   herdr-app check ~/.config/herdr-app/mods/quick-preview
   ```
4. Confirm `"quick-preview"` is listed under `"link_handlers"` in your active personal layout file under `~/.config/herdr-app/layouts/<your-layout>.json` (Herdr normally adds it automatically on first detection).
5. *(Recommended for video, audio, PDF & HTML preview inside Herdr)* Install the `terminal-browser` CLI:
   ```bash
   curl -fsSL https://terminal-browser.sh/install | bash
   ```

## Optional: In-pane PDF, Video, Audio & HTML Preview

To preview PDF, video, audio, and local HTML files inside a Herdr pane instead of your system app, install `terminal-browser`:

```bash
curl -fsSL https://terminal-browser.sh/install | bash
```

`Quick Preview` detects it automatically — no extra configuration or third-party mod needed.

## Shortcuts

- `Cmd+S`: Save edits (code / Markdown source)
- `Cmd+R`: Reload the current file
- `Ctrl+Tab` / `Cmd+Shift+]` / `Ctrl+Shift+Tab` / `Cmd+Shift+[`: Switch preview tabs
- `Cmd+=` / `Cmd+-` / `Cmd+0` / double-click / pinch / `Cmd`+scroll: Zoom images

## Tests

```bash
npm test
```

Runs with Node 22+ and zero dependencies — covers `herdr-app check`, runtime size & performance gates, and 1,700+ property-based tests.

## License

[MIT](LICENSE)
