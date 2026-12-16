const { app, BrowserWindow, shell } = require("electron");
const config = require("./config.json");

// The desktop app is a small window around the hosted Pharmacia web app.
// Change the URL in config.json before you build an installer.
const APP_URL = process.env.PHARMACIA_URL || config.url;

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    title: "Pharmacia",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const origin = new URL(APP_URL).origin;

  // Open links from other sites in the system browser.
  const openOutside = (target) => {
    try {
      if (new URL(target).origin !== origin) {
        shell.openExternal(target);
        return true;
      }
    } catch {
      return true;
    }
    return false;
  };

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (openOutside(url)) return { action: "deny" };
    return { action: "allow" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (openOutside(url)) event.preventDefault();
  });

  mainWindow.loadURL(APP_URL);
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
