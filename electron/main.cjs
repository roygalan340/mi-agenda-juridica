// Electron main process for "Mi Agenda Jurídica".
// Serves the Vite production build (dist/) over http://localhost so that
// Firebase Auth, WebAuthn and crypto.subtle all run in a secure context,
// and Google sign-in popups work natively.
const { app, BrowserWindow, shell, session } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const DIST_DIR = path.join(__dirname, '..', 'dist');
const ICON_PATH = path.join(__dirname, '..', 'public', 'icons', 'icon-512.png');
const START_PORT = 3939;
const MAX_PORT_TRIES = 20;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

function sendFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  });
}

function createStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        let pathname = decodeURIComponent(url.pathname);
        if (pathname === '/') pathname = '/index.html';
        let filePath = path.normalize(path.join(DIST_DIR, pathname));
        // Prevent path traversal outside dist/
        if (!filePath.startsWith(DIST_DIR)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
          sendFile(res, filePath);
          return;
        }
        // SPA fallback: unknown routes serve index.html (e.g. /?llave=1..., #pase=)
        sendFile(res, path.join(DIST_DIR, 'index.html'));
      } catch {
        res.writeHead(500);
        res.end('Internal error');
      }
    });

    const tryPort = (port, remaining) => {
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && remaining > 0) {
          tryPort(port + 1, remaining - 1);
        } else {
          reject(err);
        }
      });
      server.listen(port, '127.0.0.1', () => resolve(server));
    };
    tryPort(START_PORT, MAX_PORT_TRIES);
  });
}

function createMainWindow(origin) {
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    autoHideMenuBar: true,
    backgroundColor: '#F6F7F9',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Persisted default session keeps Firebase browserLocalPersistence
      // (localStorage/IndexedDB) across app restarts.
    },
  });

  // window.open is used both by Firebase Auth popups (features include
  // "popup") and by regular external links. Firebase needs a real window so
  // window.opener postMessage works; everything else goes to the browser.
  win.webContents.setWindowOpenHandler(({ url, features }) => {
    const wantsPopup = /popup|width=|height=/i.test(features || '');
    try {
      const parsed = new URL(url);
      if (wantsPopup && parsed.protocol === 'https:') {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            autoHideMenuBar: true,
            width: 520,
            height: 720,
            webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
          },
        };
      }
    } catch {
      // fall through
    }
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  // Navigation guard: keep the app inside its own origin.
  win.webContents.on('will-navigate', (event, url) => {
    try {
      if (new URL(url).origin !== origin) {
        event.preventDefault();
        void shell.openExternal(url);
      }
    } catch {
      event.preventDefault();
    }
  });

  void win.loadURL(origin);
  return win;
}

let server = null;

app.whenReady().then(async () => {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    // eslint-disable-next-line no-console
    console.error(
      '[Mi Agenda Jurídica] No se encontró dist/index.html. Ejecuta "npm run build" antes de abrir la app.',
    );
    app.quit();
    return;
  }

  server = await createStaticServer();
  const address = server.address();
  const origin = `http://localhost:${address.port}`;

  // Required so navigator.credentials.get (WebAuthn / Windows Hello) works.
  try {
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
      const allowed = ['fullscreen', 'clipboard-read', 'clipboard-sanitized-write'];
      callback(allowed.includes(permission));
    });
  } catch {
    // Older Electron versions may not support this API.
  }

  createMainWindow(origin);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow(origin);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  if (server) server.close();
});
