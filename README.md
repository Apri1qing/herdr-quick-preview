# Herdr Quick Preview

A lightweight (~30 KB) `cmux`-inspired preview mod for [Herdr](https://herdr.dev).

Cmd/Ctrl-click any local file path, image, Markdown document, or web link inside a Herdr terminal to preview it right beside your agent in a single reusable split pane — without switching to an external editor or accumulating endless split panes.

![Quick Preview](preview.png)

## Features

- **Single reusable right-hand split pane**: Clicking multiple files switches cleanly inside one preview pane with a compact tab strip (up to 6 recent files per Herdr tab, each individually closeable).
- **Native image viewer**: GPU-rendered PNG, JPEG, WebP, GIF, BMP, ICO, and SVG previews with `Fit` / `50%` / `100%` / `150%` / `200%` zoom controls and pixel dimensions (macOS).
- **Live-reloading Markdown viewer**: Opens `.md` / `.mdx` directly in rendered `Preview` mode with `Preview` / `Source` toggle, automatic reload on file save, and clickable relative/web links.
- **Code & log viewer with `:line:col` jump**: Syntax-highlighted read-only `Editor` with line numbers, code folding, `Wrap` toggle, and automatic line selection for `path/to/file.ts:42:7` links.
- **Optional [`terminal-browser`](https://github.com/zenbu-labs/terminal-browser) integration**: Auto-detects `terminal-browser` if installed to open `http(s)://` URLs and local `.html` / `.pdf` files in a right-hand `Browser` pane (reusing existing browser panes via `new-tab`). Falls back cleanly to your system browser if `terminal-browser` is not installed.
- **Theme-native**: Uses Herdr's `theme()` tokens so it blends naturally into dark, light, and translucent glass layouts.

## Install

### Option 1: Ask your coding agent (recommended)

Tell your coding agent:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/Apri1qing/herdr-quick-preview
```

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
3. Verify with:
   ```bash
   herdr-app check ~/.config/herdr-app/mods/quick-preview
   ```
4. Confirm `"quick-preview"` is listed under `"link_handlers"` in your active personal layout file under `~/.config/herdr-app/layouts/<your-layout>.json` (Herdr normally adds it automatically on first detection).

## Optional: In-pane Web Browser (`terminal-browser`)

To also open `http(s)://` links, `.html`, and `.pdf` files in a real Chromium pane inside Herdr instead of your external browser:

```bash
curl -fsSL https://terminal-browser.sh/install | bash
```

`quick-preview` detects `terminal-browser` automatically — no extra configuration required.

## License

[MIT](LICENSE)
