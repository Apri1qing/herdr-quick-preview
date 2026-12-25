import { exec, home, panes, run, window } from "herdr";

const ENV_BIN = "/usr/bin/env";

// Cache detected terminal-browser binary path across clicks (null = absent, undefined = unchecked).
let cachedTbBin;

export async function resolveTerminalBrowser() {
  if (cachedTbBin !== undefined) return cachedTbBin;
  const platform = window()?.platform;
  if (platform === "windows") {
    cachedTbBin = null;
    return null;
  }

  const candidates = [
    `${home()}/.local/bin/terminal-browser`,
    "/opt/homebrew/bin/terminal-browser",
    "/usr/local/bin/terminal-browser",
  ];
  for (const bin of candidates) {
    const res = await exec("/bin/test", ["-x", bin]).catch(() => ({ code: 1 }));
    if (res.code === 0) {
      cachedTbBin = bin;
      return bin;
    }
  }

  const whichRes = await exec("/bin/sh", ["-c", "command -v terminal-browser"]).catch(() => ({
    code: 1,
    stdout: "",
  }));
  const found = whichRes.code === 0 ? whichRes.stdout.trim() : "";
  cachedTbBin = found || null;
  return cachedTbBin;
}

export function tbEnvArgs(bin, args) {
  // Herdr sets TERM_PROGRAM=ghostty via libghostty; unset it so terminal-browser
  // does not try to script a standalone Ghostty app window.
  return ["-u", "TERM_PROGRAM", "-u", "GHOSTTY_RESOURCES_DIR", bin, ...args];
}

function parseJsonWithPrefix(raw) {
  if (!raw) return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return JSON.parse(raw.slice(start, end + 1));
}

function extractBrowserKey(parsed) {
  if (!parsed) return null;
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.browsers)
      ? parsed.browsers
      : [];
  if (list.length === 0) return null;
  const item = list[list.length - 1];
  return item?.key ?? item?.id ?? item?.browser ?? null;
}

export function isBrowserPane(p) {
  const name = (p.name || "").toLowerCase();
  const prog = (p.program?.name || p.program?.key || "").toLowerCase();
  const title = (p.title || "").toLowerCase();
  return (
    name === "browser" ||
    prog.includes("terminal-browser") ||
    title.includes("terminal-browser")
  );
}

/**
 * Opens a URL or local HTML/PDF file inside terminal-browser in a right split pane,
 * reusing an existing Browser pane in the same tab via `new-tab` when available.
 * Returns false if terminal-browser is not installed so callers can gracefully fall back.
 */
export async function openInTerminalBrowser(target, { tabId = null, paneId = null, isFile = false } = {}) {
  const bin = await resolveTerminalBrowser();
  if (!bin) return false;

  const tabPanes = tabId ? panes().filter((p) => p.tab === tabId) : [];
  const existingBrowser = tabPanes.find(isBrowserPane);
  const tabTarget = isFile ? `file://${encodeURI(target)}` : target;

  if (existingBrowser) {
    const lsRes = await exec(ENV_BIN, tbEnvArgs(bin, ["ls", "--all", "--json"])).catch(() => ({
      code: 1,
      stdout: "",
    }));
    if (lsRes.code === 0 && lsRes.stdout?.trim()) {
      try {
        const key = extractBrowserKey(parseJsonWithPrefix(lsRes.stdout));
        if (key) {
          const tabRes = await exec(
            ENV_BIN,
            tbEnvArgs(bin, ["new-tab", "--browser", String(key), tabTarget])
          );
          if (tabRes.code === 0) {
            run("pane.focus", { pane: existingBrowser.pane });
            return true;
          }
        }
      } catch {
        // Fall through to opening a fresh right split if output format changes.
      }
    }
  }

  if (paneId) {
    run("pane.focus", { pane: paneId });
    run("terminal.open", {
      argv: [ENV_BIN, ...tbEnvArgs(bin, ["open", target])],
      place: "right",
      name: "Browser",
    });
  } else {
    run("terminal.open", {
      argv: [ENV_BIN, ...tbEnvArgs(bin, ["open", target])],
      place: "tab",
      name: "Browser",
    });
  }
  return true;
}

export async function openExternally(target) {
  const platform = window()?.platform;
  if (platform === "macos") {
    await exec("/usr/bin/open", [target]);
  } else if (platform === "windows") {
    await exec("cmd", ["/c", "start", "", target]);
  } else {
    await exec("xdg-open", [target]);
  }
}
