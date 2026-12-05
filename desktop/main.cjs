const { app, BrowserWindow, Menu, Tray, dialog, shell, nativeImage } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const PORT = 3000;
const HEALTH_URL = `http://127.0.0.1:${PORT}/health`;

let mainWindow = null;
let splashWindow = null;
let tray = null;
let serverProc = null;
let isQuitting = false;
let trayNoticeShown = false;

app.setAppUserModelId('com.trenchdesk.quant');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function getRuntimeDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'runtime');
  }
  return path.resolve(__dirname, '..');
}

function getUserDataDir() {
  return app.getPath('userData');
}

function getIconPath() {
  const ico = path.join(__dirname, 'assets', 'icon.ico');
  const png = path.join(__dirname, 'assets', 'icon.png');
  return fs.existsSync(ico) ? ico : png;
}

function ensureUserEnvFile(runtimeDir, userDir) {
  fs.mkdirSync(userDir, { recursive: true });
  const envFile = path.join(userDir, '.env');
  const exampleFile = path.join(runtimeDir, '.env.example');
  if (!fs.existsSync(envFile) && fs.existsSync(exampleFile)) {
    fs.copyFileSync(exampleFile, envFile);
  }
}

function probeHealth() {
  return new Promise((resolve) => {
    const req = http.get(HEALTH_URL, { timeout: 1500 }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(null);
        try {
          resolve(JSON.parse(body));
        } catch {
          resolve({ status: 'ok' });
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });
}

async function waitForServerReady(timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const health = await probeHealth();
    if (health) return health;
    await new Promise((r) => setTimeout(r, 350));
  }
  return null;
}

function startEmbeddedBackend() {
  const runtimeDir = getRuntimeDir();
  const userDir = getUserDataDir();
  ensureUserEnvFile(runtimeDir, userDir);

  const desktopModules = path.join(__dirname, 'node_modules');
  const rootModules = path.join(runtimeDir, 'node_modules');
  const nodePathEntries = [desktopModules, rootModules].filter((p) => fs.existsSync(p));
  const tsxCli =
    [
      path.join(desktopModules, 'tsx', 'dist', 'cli.mjs'),
      path.join(rootModules, 'tsx', 'dist', 'cli.mjs'),
    ].find((p) => fs.existsSync(p)) || 'tsx';

  const logPath = path.join(userDir, 'trenchdesk-desktop.log');
  const logStream = fs.createWriteStream(logPath, { flags: 'a' });

  serverProc = spawn(process.execPath, [tsxCli, path.join(runtimeDir, 'server.ts')], {
    cwd: runtimeDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      PORT: String(PORT),
      NODE_PATH: nodePathEntries.join(path.delimiter),
      TRENCHDESK_USER_DIR: userDir,
      TRENCHDESK_ENV_DIR: userDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProc.stdout.pipe(logStream);
  serverProc.stderr.pipe(logStream);

  serverProc.on('exit', (code) => {
    serverProc = null;
    if (!isQuitting && code !== 0 && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showErrorBox(
        'TrenchDesk Backend',
        `Le serveur local s'est arrêté de façon inattendue (code ${code}). Consultez ${logPath}.`
      );
    }
  });
}

function openExternalSafe(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      void shell.openExternal(parsed.toString());
    }
  } catch {
    // Ignore malformed URLs
  }
}

function createApplicationMenu() {
  const template = [
    {
      label: 'Fichier',
      submenu: [
        {
          label: 'Clés API (.env)',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            if (mainWindow) {
              mainWindow.show();
              mainWindow.webContents.send('trenchdesk:open-setup');
            }
          },
        },
        {
          label: 'Ouvrir dossier Données & .env',
          click: () => void shell.openPath(getUserDataDir()),
        },
        {
          label: 'Ouvrir dans le navigateur',
          click: () => openExternalSafe(`http://127.0.0.1:${PORT}/`),
        },
        { type: 'separator' },
        {
          label: 'Quitter TrenchDesk',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
        { label: 'Recharger', accelerator: 'CmdOrCtrl+R', role: 'reload' },
        { label: 'Plein écran', accelerator: 'F11', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'Zoom +', role: 'zoomIn' },
        { label: 'Zoom -', role: 'zoomOut' },
        { label: 'Zoom 100%', role: 'resetZoom' },
      ],
    },
    {
      label: 'Aide',
      submenu: [
        {
          label: 'Dépôt GitHub TrenchDesk',
          click: () => openExternalSafe('https://github.com/mlelanno/sol-bot'),
        },
        {
          label: 'À propos de TrenchDesk',
          click: () => {
            dialog.showMessageBox({
              type: 'info',
              title: 'TrenchDesk Quant',
              message: `TrenchDesk Desktop v${app.getVersion()}`,
              detail: `Dossier données : ${getUserDataDir()}\nServeur local : http://127.0.0.1:${PORT}`,
            });
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  const trayCandidate = path.join(__dirname, 'assets', 'tray.png');
  const iconPath = fs.existsSync(trayCandidate) ? trayCandidate : getIconPath();
  let img = nativeImage.createFromPath(iconPath);
  if (!img.isEmpty()) {
    img = img.resize({ width: 16, height: 16 });
  }
  tray = new Tray(img);
  tray.setToolTip('TrenchDesk Quant — Arène Solana 24/7');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Ouvrir TrenchDesk',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Configurer Clés API (.env)',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send('trenchdesk:open-setup');
        }
      },
    },
    {
      label: 'Ouvrir dossier Données',
      click: () => void shell.openPath(getUserDataDir()),
    },
    { type: 'separator' },
    {
      label: 'Quitter complètement',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createSplashWindow() {
  splashWindow = new BrowserWindow({
    width: 440,
    height: 220,
    frame: false,
    transparent: false,
    resizable: false,
    center: true,
    backgroundColor: '#0B0F17',
    icon: getIconPath(),
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  void splashWindow.loadFile(path.join(__dirname, 'splash.html'));
}

function createMainWindow(openSetupOnStart) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    title: 'TrenchDesk — Solana Autonomous Quant Fund',
    backgroundColor: '#0B0F17',
    icon: getIconPath(),
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
      if (!trayNoticeShown && process.platform === 'win32') {
        trayNoticeShown = true;
        tray.displayBalloon({
          title: 'TrenchDesk reste actif en arrière-plan',
          content: 'Le serveur local et l’arène continuent de tourner. Clic droit sur l’icône pour rouvrir ou quitter.',
        });
      }
    }
  });

  const targetUrl = openSetupOnStart
    ? `http://127.0.0.1:${PORT}/?setup=1`
    : `http://127.0.0.1:${PORT}/`;
  void mainWindow.loadURL(targetUrl);

  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    mainWindow.show();
  });
}

app.whenReady().then(async () => {
  createSplashWindow();
  createApplicationMenu();

  let health = await probeHealth();
  if (!health) {
    startEmbeddedBackend();
    health = await waitForServerReady(25000);
  }

  if (!health) {
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    dialog.showErrorBox(
      'TrenchDesk',
      `Impossible de démarrer le serveur local sur le port ${PORT}.\nVérifiez les logs dans ${getUserDataDir()}.`
    );
    isQuitting = true;
    app.quit();
    return;
  }

  createTray();
  createMainWindow(!health.setupConfigured);
});

app.on('before-quit', () => {
  isQuitting = true;
  if (serverProc && !serverProc.killed) {
    try {
      serverProc.kill();
    } catch {
      // Ignore termination errors
    }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
