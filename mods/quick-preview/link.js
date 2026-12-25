import { exec, notify, panes, run, setShared, shared, spaces } from "herdr";
import { openInTerminalBrowser } from "./browser.js";

const BROWSER_EXT = /\.(html?|pdf)$/i;
const PREVIEW_MOD = "quick-preview";
const MAX_HISTORY = 6;

function baseName(filePath) {
  const parts = String(filePath || "").split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || filePath;
}

function pruneMapByActiveTabs(map) {
  const liveTabs = new Set(["global"]);
  for (const sp of spaces()) {
    for (const tab of sp.tabs ?? []) liveTabs.add(tab.id);
  }
  const next = {};
  if (map && typeof map === "object" && !Array.isArray(map)) {
    for (const [k, v] of Object.entries(map)) {
      if (liveTabs.has(k)) next[k] = v;
    }
  }
  return next;
}

function recordTabState(tabKey, entry) {
  const nextHistory = pruneMapByActiveTabs(shared("quick-preview.history"));
  const list = Array.isArray(nextHistory[tabKey]) ? nextHistory[tabKey] : [];
  nextHistory[tabKey] = [entry, ...list.filter((item) => item && item.path !== entry.path)].slice(
    0,
    MAX_HISTORY
  );
  setShared("quick-preview.history", nextHistory);

  const nextTargets = pruneMapByActiveTabs(shared("quick-preview.targets"));
  nextTargets[tabKey] = entry;
  setShared("quick-preview.targets", nextTargets);
}

export async function handleLink(click) {
  // Remote spaces fall back to default host handling since local file paths / browser don't exist there.
  if (click?.source?.machine) return "pass";

  const sourceTab = click?.source?.tab ?? null;
  const sourcePane = click?.source?.pane ?? null;

  try {
    if (click?.link?.kind === "url" && click.link.url) {
      const opened = await openInTerminalBrowser(click.link.url, {
        tabId: sourceTab,
        paneId: sourcePane,
        isFile: false,
      });
      return opened ? "handled" : "pass";
    }

    if (click?.link?.kind !== "file" || !click.link.path) return "pass";
    const filePath = click.link.path;

    // Only intercept regular files; directories fall back to Herdr's default opener.
    const isFile = await exec("/bin/test", ["-f", filePath]).catch(() => ({ code: 1 }));
    if (isFile.code !== 0) return "pass";

    if (BROWSER_EXT.test(filePath)) {
      const opened = await openInTerminalBrowser(filePath, {
        tabId: sourceTab,
        paneId: sourcePane,
        isFile: true,
      });
      return opened ? "handled" : "pass";
    }

    const line = typeof click.link.line === "number" ? click.link.line : null;
    const column = typeof click.link.column === "number" ? click.link.column : null;
    const tabKey = sourceTab || "global";
    const entry = { path: filePath, line, column, seq: Date.now() };

    recordTabState(tabKey, entry);

    const tabPanes = sourceTab ? panes().filter((p) => p.tab === sourceTab) : [];
    const existingPreview = tabPanes.find((p) => p.mod === PREVIEW_MOD);

    if (existingPreview) {
      run("pane.focus", { pane: existingPreview.pane });
      run("pane.rename", { pane: existingPreview.pane, name: baseName(filePath) });
      return "handled";
    }

    if (sourcePane) {
      run("pane.split", {
        direction: "right",
        pane: sourcePane,
        mod: PREVIEW_MOD,
        props: { path: filePath, line, column, tabKey, seq: entry.seq },
      });
    } else {
      run("tab.new", {
        name: baseName(filePath),
        mod: PREVIEW_MOD,
        props: { path: filePath, line, column, tabKey, seq: entry.seq },
      });
    }
    return "handled";
  } catch (err) {
    notify({
      title: "Quick Preview failed",
      body: String(err?.message || err || click?.link?.raw || ""),
      level: "error",
    });
    return "pass";
  }
}
