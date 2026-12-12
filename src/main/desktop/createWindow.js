import { app, BrowserWindow, Menu, nativeTheme } from 'electron';
import { appPath } from '../runtime/appPaths.js';
import { APP_NAME, DEV_SERVER } from '../../shared/constants/runtime.js';
import { WINDOW_OPTIONS } from './windowOptions.js';
import { readWindowAppearance } from './startupAppearance.js';

export function createWindow() {
  const window = new BrowserWindow({
    title: APP_NAME,
    icon: appPath('build/renderer/icons/app-256.png'),
    ...WINDOW_OPTIONS,
    webPreferences: {
      preload: appPath('build/preload/preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  window.webContents.session.setPermissionCheckHandler(() => false);

  const devUrl = !app.isPackaged && process.env.WORK_BOARD_DEV_SERVER_URL;
  if (devUrl && devUrl !== DEV_SERVER.URL) {
    window.destroy();
    throw new Error(`Недопустимый адрес Vite. Ожидается ${DEV_SERVER.URL}.`);
  }
  const loaded = readWindowAppearance(app.getPath('userData')).then(({ theme, appearanceStyle }) => {
    if (window.isDestroyed()) return;
    const dark = theme === 'system' ? nativeTheme.shouldUseDarkColors : theme === 'dark';
    window.setBackgroundColor(dark ? '#1c1d21' : '#f8f9fb');
    const query = { theme, style: appearanceStyle };
    if (devUrl) {
      const url = new URL(devUrl);
      url.search = new URLSearchParams(query).toString();
      return window.loadURL(url.href);
    }
    return window.loadFile(appPath('build/renderer/index.html'), { query });
  });
  if (devUrl && process.env.WORK_BOARD_DEVTOOLS === '1') window.webContents.openDevTools({ mode: 'detach' });
  return { window, loaded };
}
