const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  protocol,
  net,
  Menu,
} = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { VaultService } = require("./vault.cjs");
protocol.registerSchemesAsPrivileged([
  {
    scheme: "iridium",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);
if (process.env.IRIDIUM_USER_DATA)
  app.setPath("userData", process.env.IRIDIUM_USER_DATA);
let win,
  vault,
  registry = { recent: [] };
const config = () => path.join(app.getPath("userData"), "iridium.json");
async function persistRegistry() {
  await fs.mkdir(app.getPath("userData"), { recursive: true });
  await fs.writeFile(config(), JSON.stringify(registry, null, 2));
}
async function openVault(root) {
  const next = new VaultService(root);
  try {
    await next.init();
  } catch (e) {
    await next.close();
    throw e;
  }
  if (vault) await vault.close();
  vault = next;
  vault.on("changed", (s, update) => {
    if (!win?.isDestroyed() && vault === next)
      win.webContents.send(
        "vault:changed",
        update ? { ...update, root: s.root } : s,
      );
  });
  vault.on("issue", (message) => win?.webContents.send("vault:issue", message));
  registry.recent = [root, ...registry.recent.filter((p) => p !== root)].slice(
    0,
    10,
  );
  registry.last = root;
  // The active service has already switched. A preferences write failure
  // must never leave the renderer editing paths in the previous vault.
  try {
    await persistRegistry();
  } catch (e) {
    console.warn("Could not save recent vaults:", e.message);
  }
  return vault.snapshot();
}
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (
      event.sender !== win?.webContents ||
      event.senderFrame !== event.sender.mainFrame
    )
      throw new Error("Invalid sender");
    try {
      return { ok: true, data: await fn(...args) };
    } catch (e) {
      return { ok: false, error: e.message || String(e) };
    }
  });
}
function need() {
  if (!vault) throw new Error("Open a vault first");
  return vault;
}
handle("app:init", () => ({
  vault: vault?.snapshot() || null,
  recent: registry.recent,
  version: app.getVersion(),
}));
handle("vault:choose", async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "Open a folder as a vault",
    properties: ["openDirectory", "createDirectory"],
  });
  return r.canceled ? null : openVault(r.filePaths[0]);
});
handle("vault:recent", (root) => {
  if (!registry.recent.includes(root)) throw new Error("Unknown recent vault");
  return openVault(root);
});
handle("vault:demo", async () => {
  const root = path.join(app.getPath("userData"), "Welcome to Iridium");
  await fs.mkdir(root, { recursive: true });
  const files = require("./welcome.cjs");
  for (const [p, text] of Object.entries(files)) {
    const full = path.join(root, p);
    await fs.mkdir(path.dirname(full), { recursive: true });
    try {
      await fs.writeFile(full, text, { flag: "wx" });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
  return openVault(root);
});
handle("recording:save", (bytes) => need().saveRecording(bytes));
handle("file:read", (p) => need().read(p));
handle("vault:search", (query) => need().search(query));
handle("vault:rebuild", () => need().rebuildIndex());
handle("file:save", (data) => need().save(data));
handle("file:create", (p, text, folder) => need().create(p, text, folder));
handle("file:rename", (a, b, links) => need().rename(a, b, links));
handle("file:remove", (p) => need().remove(p));
handle("file:history", (p) => need().history(p));
handle("trash:list", () => need().trash());
handle("trash:restore", (id) => need().restoreTrash(id));
handle("settings:save", (patch) => need().setSettings(patch));
handle("file:import", async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "Add attachments",
    properties: ["openFile", "multiSelections"],
  });
  return r.canceled ? [] : need().importFiles(r.filePaths);
});
handle("file:reveal", async (p) =>
  shell.showItemInFolder(await need().scoped(p)),
);
handle("vault:reveal", () => shell.openPath(need().root));
handle("link:external", async (url) => {
  const u = new URL(url);
  if (!["https:", "http:", "mailto:"].includes(u.protocol))
    throw new Error("Unsupported link protocol");
  await shell.openExternal(url);
});
handle("window:minimize", () => win.minimize());
handle("window:maximize", () =>
  win.isMaximized() ? win.unmaximize() : win.maximize(),
);
handle("window:close", () => win.close());
handle("window:closeReady", () => win.destroy());
handle("vault:export", async () => {
  const v = need();
  const r = await dialog.showSaveDialog(win, {
    title: "Export vault",
    defaultPath: v.snapshot().name + ".zip",
    filters: [{ name: "ZIP archive", extensions: ["zip"] }],
  });
  if (r.canceled) return null;
  if (path.resolve(r.filePath).startsWith(v.root + path.sep))
    throw new Error("Choose a backup location outside this vault.");
  const archiverModule = await import("archiver");
  const { ZipArchive } = archiverModule;
  await new Promise((resolve, reject) => {
    const output = require("node:fs").createWriteStream(r.filePath);
    const archive = new ZipArchive({ zlib: { level: 6 } });
    output.on("close", resolve);
    output.on("error", reject);
    archive.on("error", reject);
    archive.pipe(output);
    archive.glob("**/*", {
      cwd: v.root,
      dot: false,
      ignore: ["node_modules/**"],
    });
    archive.finalize();
  });
  return r.filePath;
});
handle("note:export", async ({ title, html }) => {
  if (typeof html !== "string" || html.length > 20e6)
    throw new Error("Invalid export");
  const r = await dialog.showSaveDialog(win, {
    title: "Export note as HTML",
    defaultPath: title + ".html",
    filters: [{ name: "HTML document", extensions: ["html"] }],
  });
  if (r.canceled) return null;
  const safeTitle = title.replace(/[<>&"]/g, "");
  await fs.writeFile(
    r.filePath,
    `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https:"><title>${safeTitle}</title><style>body{font:17px/1.75 system-ui;max-width:780px;margin:60px auto;padding:0 25px;color:#252633}pre{padding:20px;background:#f4f4f6;overflow:auto}a{color:#6554bb}img{max-width:100%}blockquote{border-left:3px solid #aa9cff;padding-left:20px}table{border-collapse:collapse}td,th{padding:8px;border:1px solid #ddd}</style></head><body>${html}</body></html>`,
  );
  return r.filePath;
});

handle("note:pdf", async ({ title, html }) => {
  if (typeof html !== "string" || html.length > 20e6)
    throw new Error("Invalid export");
  const r = await dialog.showSaveDialog(win, {
    title: "Export note as PDF",
    defaultPath: title + ".pdf",
    filters: [{ name: "PDF document", extensions: ["pdf"] }],
  });
  if (r.canceled) return null;
  const tmp = path.join(
    app.getPath("userData"),
    "export-" + require("node:crypto").randomUUID() + ".html",
  );
  const safeTitle = title.replace(/[<>&"]/g, "");
  let print;
  try {
    await fs.writeFile(
      tmp,
      `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: iridium:;"><title>${safeTitle}</title><style>body{font:12pt/1.65 system-ui;color:#222;padding:15mm}h1,h2,h3{break-after:avoid}pre{background:#f3f3f5;padding:15px;white-space:pre-wrap}img{max-width:100%}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:6px}a{color:#6752a4}</style></head><body>${html}</body></html>`,
    );
    print = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    await print.loadFile(tmp);
    const pdf = await print.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
    });
    await fs.writeFile(r.filePath, pdf);
    return r.filePath;
  } finally {
    print?.destroy();
    await fs.rm(tmp, { force: true });
  }
});

app.whenReady().then(async () => {
  try {
    registry = {
      ...registry,
      ...JSON.parse(await fs.readFile(config(), "utf8")),
    };
  } catch {}
  protocol.handle("iridium", async (request) => {
    try {
      const u = new URL(request.url);
      if (u.hostname !== "vault")
        return new Response("Not found", { status: 404 });
      const p = decodeURIComponent(u.pathname.slice(1));
      return net.fetch(pathToFileURL(await need().scoped(p)).toString());
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
  app.setAppUserModelId("com.iridium.notes");
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 900,
    minHeight: 600,
    title: "Iridium",
    icon: path.join(__dirname, "../assets/icon.ico"),
    backgroundColor: "#17191f",
    titleBarStyle: "hidden",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e, url) => {
    const current = win.webContents.getURL();
    if (url.split("#")[0] !== current.split("#")[0]) e.preventDefault();
  });
  win.on("close", (e) => {
    e.preventDefault();
    win.webContents.send("app:before-close");
  });
  const root = process.env.IRIDIUM_VAULT || registry.last;
  if (root)
    try {
      await openVault(root);
    } catch (e) {
      console.error("Vault restore:", e.message);
    }
  if (process.argv.includes("--dev"))
    await win.loadURL("http://127.0.0.1:5173");
  else await win.loadFile(path.join(__dirname, "../dist/index.html"));
});
app.on("window-all-closed", async () => {
  if (vault) await vault.close();
  app.quit();
});
