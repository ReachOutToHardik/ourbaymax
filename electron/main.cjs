// Baymax as a desktop app. Two looks:
//  - widget: Baymax floats on the desktop with a see-through background and no window frame
//  - window: a normal small window
const { app, BrowserWindow, ipcMain, net, protocol, screen, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { openOnComputer, loadApps } = require("./computer.cjs");
const { setLevel, media, stopHelper } = require("./laptop.cjs");

// The built page is served from app://baymax/ so the microphone worklet and memory work as on the web.
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const DIST = path.join(__dirname, "..", "dist");
const DEV_URL = process.env.BAYMAX_DEV_URL; // e.g. http://localhost:5173 while developing
const WIDGET = { width: 340, height: 540 };
const WIDGET_MIN = { width: 250, height: 380 };
const WIDGET_MAX = { width: 720, height: 1000 };
const clampSize = (w, h) => ({
  width: Math.round(Math.max(WIDGET_MIN.width, Math.min(WIDGET_MAX.width, Number(w) || WIDGET.width))),
  height: Math.round(Math.max(WIDGET_MIN.height, Math.min(WIDGET_MAX.height, Number(h) || WIDGET.height))),
});

app.setAppUserModelId("com.hardikjoshi.baymax");

// Remembers the chosen look and where the widget was.
const prefsFile = () => path.join(app.getPath("userData"), "prefs.json");
function loadPrefs() {
  try {
    return JSON.parse(fs.readFileSync(prefsFile(), "utf8"));
  } catch {
    return {};
  }
}
function savePrefs(patch) {
  const next = { ...loadPrefs(), ...patch };
  fs.mkdirSync(path.dirname(prefsFile()), { recursive: true });
  fs.writeFileSync(prefsFile(), JSON.stringify(next));
}

let win = null;

function pageUrl(mode) {
  const base = DEV_URL || "app://baymax/index.html";
  return mode === "widget" ? `${base}?widget=1` : base;
}

function createWindow(mode) {
  const prefs = loadPrefs();
  const common = {
    title: "Baymax",
    icon: path.join(__dirname, "icon.ico"),
    alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true },
  };
  if (mode === "widget") {
    const area = screen.getPrimaryDisplay().workArea;
    const size = clampSize(prefs.widgetSize?.width, prefs.widgetSize?.height);
    const pos = prefs.widgetPos ?? { x: area.x + area.width - size.width - 24, y: area.y + area.height - size.height - 24 };
    win = new BrowserWindow({
      ...common,
      ...size,
      ...pos,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      resizable: false,
      maximizable: false,
      hasShadow: false,
    });
    win.on("moved", () => {
      const [x, y] = win.getPosition();
      savePrefs({ widgetPos: { x, y } });
    });
  } else {
    win = new BrowserWindow({
      ...common,
      width: 460,
      height: 820,
      minWidth: 360,
      minHeight: 520,
      backgroundColor: "#0f1115",
      autoHideMenuBar: true,
    });
  }
  // The widget always floats on top; the window follows the Pin button.
  win.setAlwaysOnTop(mode === "widget" ? true : prefs.pinned ?? true, "floating");
  win.loadURL(pageUrl(mode));
  savePrefs({ mode });
}

app.whenReady().then(() => {
  protocol.handle("app", (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
    if (!file.startsWith(DIST)) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // Baymax only ever asks for the microphone.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === "media"));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === "media");

  ipcMain.handle("pin", (_e, on) => {
    win.setAlwaysOnTop(Boolean(on), "floating");
    savePrefs({ pinned: win.isAlwaysOnTop() });
    return win.isAlwaysOnTop();
  });
  ipcMain.handle("pinned", () => win.isAlwaysOnTop());
  ipcMain.handle("set-mode", (_e, mode) => {
    const old = win;
    createWindow(mode === "window" ? "window" : "widget");
    old.destroy();
  });
  ipcMain.handle("minimize", () => win.minimize());
  ipcMain.handle("open", (_e, kind, target, dryRun) => openOnComputer(kind, target, Boolean(dryRun)));
  ipcMain.handle("level", (_e, what, how, percent) => setLevel(what, how, percent));
  ipcMain.handle("media", (_e, action) => media(action));
  // A reminder is due: come back on screen, without taking the keyboard from what the user is doing.
  ipcMain.handle("surface", () => {
    if (win.isMinimized() || !win.isVisible()) win.showInactive();
    win.moveTop();
    if (!win.isFocused()) win.flashFrame(true);
  });
  loadApps(); // read the Start menu once, in the background
  // A see-through window can't be resized from its edges on Windows, so the page asks for a size.
  ipcMain.handle("resize", (_e, w, h) => {
    const size = clampSize(w, h);
    const [x, y] = win.getPosition();
    win.setBounds({ x, y, ...size });
    savePrefs({ widgetSize: size });
    return size;
  });
  ipcMain.handle("size", () => {
    const [width, height] = win.getSize();
    return { width, height };
  });
  ipcMain.handle("close", () => win.close());

  createWindow(loadPrefs().mode === "window" ? "window" : "widget");
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow("widget"));
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", stopHelper);
