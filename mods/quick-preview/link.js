import * as fs from "fs/promises";
import { appHome, exec, hc, home, notify, panes, run, setShared, shared, spaces, window } from "herdr";
import { BROWSER_EXT, PREVIEW_MOD, TABS_KEY, applyTabOpen, baseName, dirName } from "./core.js";

let cachedTbBin, cachedPort = null, hintedTb = false;
const pidCache = new Map();
const isBrowserPane = (p) => (p.name || "").toLowerCase() === "browser" || /terminal-browser/i.test(`${p.program?.name || ""} ${p.program?.key || ""} ${p.title || ""}`);

export async function resolveTerminalBrowser() {
  if (cachedTbBin) return cachedTbBin;
  if (window()?.platform === "windows") return null;
  for (const bin of [`${home()}/.local/bin/terminal-browser`, "/opt/homebrew/bin/terminal-browser", "/usr/local/bin/terminal-browser"]) {
    if (await fs.exists(bin).catch(() => false)) return (cachedTbBin = bin);
  }
  const r = await exec("/bin/sh", ["-c", "command -v terminal-browser"]).catch(() => ({ code: 1, stdout: "" }));
  return r.code === 0 && r.stdout.trim() ? (cachedTbBin = r.stdout.trim()) : null;
}

async function isRegularFile(filePath) {
  try {
    const hit = (await fs.readdir(dirName(filePath), { withFileTypes: true })).find((e) => e.name === baseName(filePath));
    return Boolean(hit && !hit.isDirectory());
  } catch { return (await exec("/bin/test", ["-f", filePath]).catch(() => ({ code: 1 }))).code === 0; }
}

async function resolvePid(term) {
  if (pidCache.has(term)) return pidCache.get(term);
  const r = await hc(["get", term, "--json"]).catch(() => ({ code: 1, stdout: "" }));
  try {
    const pid = r.code === 0 ? String(JSON.parse(r.stdout).pid || "") : "";
    if (pid) pidCache.set(term, pid);
    return pid || null;
  } catch { return null; }
}

export async function openInTerminalBrowser(target, { tabId = null, paneId = null } = {}) {
  const bin = await resolveTerminalBrowser();
  if (!bin) return false;
  const ex = tabId ? panes().filter((p) => p.tab === tabId).find(isBrowserPane) : null;
  if (ex?.terminal) {
    const pid = await resolvePid(ex.terminal);
    if (pid) {
      const portFile = `${appHome()}/mods/${PREVIEW_MOD}/.cache/tb.port`;
      if (cachedPort === null && await fs.exists(portFile).catch(() => false)) cachedPort = (await fs.readFile(portFile, "utf8").catch(() => "")).trim() || null;
      if (cachedPort) {
        const res = await fetch(`http://127.0.0.1:${cachedPort}/open`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ target, hint: pid }) }).catch(() => null);
        if (res?.ok) { run("pane.focus", { pane: ex.pane }); return true; }
        cachedPort = null;
      }
      if ((await exec("node", [`${appHome()}/mods/${PREVIEW_MOD}/tb-fast-open.mjs`, target, pid, portFile], { timeout: 2500 }).catch(() => ({ code: 1 }))).code === 0) {
        run("pane.focus", { pane: ex.pane }); return true;
      }
    }
  }
  const argv = ["/usr/bin/env", "-u", "TERM_PROGRAM", "-u", "GHOSTTY_RESOURCES_DIR", bin, "open", target];
  if (paneId) run("pane.split", { direction: "right", pane: paneId, argv });
  else run("terminal.open", { argv, place: "tab", name: "Browser" });
  return true;
}

export const openExternally = (t) => (window()?.platform === "macos" ? exec("/usr/bin/open", [t]) : window()?.platform === "windows" ? exec("cmd", ["/c", "start", "", t]) : exec("xdg-open", [t]));

export async function handleLink(click) {
  if (click?.source?.machine || click?.link?.kind !== "file" || !click.link.path) return "pass";
  const filePath = click.link.path, sourceTab = click.source.tab ?? null, sourcePane = click.source.pane ?? null;
  try {
    if (!(await isRegularFile(filePath))) return "pass";
    if (BROWSER_EXT.test(filePath)) {
      if (await openInTerminalBrowser(filePath, { tabId: sourceTab, paneId: sourcePane })) return "handled";
      return (!hintedTb && (hintedTb = true) && notify({ title: "Install terminal-browser for in-pane media & PDF", body: "curl -fsSL https://terminal-browser.sh/install | bash", level: "info", timeout: 8000 }), "pass");
    }
    const entry = { path: filePath, line: typeof click.link.line === "number" ? click.link.line : null, column: typeof click.link.column === "number" ? click.link.column : null, seq: Date.now() };
    const tabKey = sourceTab || "global", ex = sourceTab ? panes().find((p) => p.tab === sourceTab && p.mod === PREVIEW_MOD) : null;
    const live = new Set(["global", ...spaces().flatMap((s) => (s.tabs ?? []).map((t) => t.id))]);
    const next = Object.fromEntries(Object.entries(shared(TABS_KEY) ?? {}).filter(([k]) => live.has(k)));
    next[tabKey] = applyTabOpen(next[tabKey]?.items, entry, Boolean(ex));
    setShared(TABS_KEY, next);
    if (ex) { run("pane.focus", { pane: ex.pane }); run("pane.rename", { pane: ex.pane, name: baseName(filePath) }); }
    else if (sourcePane) run("pane.split", { direction: "right", pane: sourcePane, mod: PREVIEW_MOD, props: { ...entry, tabKey } });
    else run("tab.new", { name: baseName(filePath), mod: PREVIEW_MOD, props: { ...entry, tabKey } });
    return "handled";
  } catch (err) {
    notify({ title: "Quick Preview failed", body: String(err?.message || err), level: "error" });
    return "pass";
  }
}
