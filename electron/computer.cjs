// What Baymax may do on the computer: open Start-menu apps, websites, a few known folders,
// and Google or YouTube searches. Volume, brightness and media buttons are in laptop.cjs.
// Nothing else: no typing, clicking, files or commands.
const { app, shell } = require("electron");
const { execFile, spawn } = require("node:child_process");

let apps = null; // [{ Name, AppID }] from the Start menu
let loading = null;

/** Start-menu apps that are not worth opening by voice. */
const SKIP = /uninstall|readme|read me|release notes|documentation|help$|website|^about /i;

function loadApps() {
  if (!loading) {
    loading = new Promise((resolve) => {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", "Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress"],
        { windowsHide: true, maxBuffer: 10 * 1024 * 1024, timeout: 20000 },
        (_err, out) => {
          try {
            const list = JSON.parse(out);
            apps = (Array.isArray(list) ? list : [list]).filter((a) => a && a.Name && a.AppID && !SKIP.test(a.Name));
          } catch {
            apps = [];
          }
          loading = null;
          resolve(apps);
        },
      );
    });
  }
  return loading;
}

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9+#]+/g, " ").trim();
const ALIASES = {
  "vs code": "visual studio code",
  vscode: "visual studio code",
  chrome: "google chrome",
  edge: "microsoft edge",
  explorer: "file explorer",
  "file manager": "file explorer",
  files: "file explorer",
  calc: "calculator",
  "control panel": "control panel",
  terminal: "terminal",
  cmd: "command prompt",
  word: "word",
  excel: "excel",
  powerpoint: "powerpoint",
  camera: "camera",
  photos: "photos",
  store: "microsoft store",
  "task manager": "task manager",
};

/** Higher is better; 0 means no match. */
function score(query, name) {
  const q = norm(query);
  const n = norm(name);
  if (!q || !n) return 0;
  if (n === q) return 100;
  if (n.startsWith(q + " ") || n.endsWith(" " + q)) return 80;
  if (n.startsWith(q)) return 70;
  if (n.includes(q)) return 60;
  const qt = q.split(" ");
  const nt = n.split(" ");
  const hits = qt.filter((t) => nt.some((w) => w.startsWith(t))).length;
  return hits === qt.length ? 40 + hits : 0;
}

async function openApp(name, dryRun) {
  const wanted = ALIASES[norm(name)] ?? name;
  if (/^settings?$|^windows settings$/i.test(norm(wanted))) {
    if (!dryRun) shell.openExternal("ms-settings:");
    return "Opened Windows Settings.";
  }
  let list = apps ?? (await loadApps());
  let ranked = list.map((a) => ({ a, s: score(wanted, a.Name) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s || x.a.Name.length - y.a.Name.length);
  if (!ranked.length && apps) {
    // Maybe it was installed since the list was read.
    apps = null;
    list = await loadApps();
    ranked = list.map((a) => ({ a, s: score(wanted, a.Name) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s);
  }
  if (!ranked.length) {
    const near = list
      .map((a) => ({ n: a.Name, s: norm(a.Name).split(" ").filter((w) => norm(wanted).split(" ").some((t) => w[0] === t[0])).length }))
      .filter((x) => x.s)
      .slice(0, 5)
      .map((x) => x.n);
    return `No app called "${name}" is installed.${near.length ? ` Similar names: ${near.join(", ")}.` : ""} Tell the user, or offer to open its website instead.`;
  }
  const pick = ranked[0].a;
  if (!dryRun) spawn("explorer.exe", [`shell:AppsFolder\\${pick.AppID}`], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  return `Opened ${pick.Name}.`;
}

function toUrl(target) {
  let t = String(target).trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = `https://${t.replace(/^\/+/, "")}`;
  try {
    const u = new URL(t);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

const FOLDERS = { downloads: "downloads", download: "downloads", documents: "documents", docs: "documents", desktop: "desktop", pictures: "pictures", photos: "pictures", music: "music", videos: "videos", home: "home" };

/** The one entry point. kind is app, website, folder, web_search or youtube_search. */
async function openOnComputer(kind, target, dryRun = false) {
  const what = String(target ?? "").trim();
  if (!what) return "Nothing to open. Say what to open.";
  switch (kind) {
    case "app":
      return openApp(what, dryRun);
    case "website": {
      const url = toUrl(what);
      if (!url) return `"${what}" is not a web address. Give a full address such as youtube.com.`;
      if (!dryRun) await shell.openExternal(url);
      return `Opened ${new URL(url).hostname} in the browser.`;
    }
    case "web_search": {
      if (!dryRun) await shell.openExternal(`https://www.google.com/search?q=${encodeURIComponent(what)}`);
      return `Opened a Google search for "${what}".`;
    }
    case "youtube_search": {
      if (!dryRun) await shell.openExternal(`https://www.youtube.com/results?search_query=${encodeURIComponent(what)}`);
      return `Opened YouTube results for "${what}".`;
    }
    case "folder": {
      const key = FOLDERS[norm(what).replace(/ folder$/, "")];
      if (!key) return `Baymax can only open these folders: Downloads, Documents, Desktop, Pictures, Music, Videos and Home.`;
      if (!dryRun) {
        const err = await shell.openPath(app.getPath(key));
        if (err) return `Could not open the ${key} folder.`;
      }
      return `Opened the ${key[0].toUpperCase() + key.slice(1)} folder.`;
    }
    default:
      return `Unknown kind "${kind}".`;
  }
}

module.exports = { openOnComputer, loadApps };
