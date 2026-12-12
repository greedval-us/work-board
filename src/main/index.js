import { app, dialog, ipcMain, Menu, Notification, powerMonitor, shell, Tray } from 'electron';
import { LEGACY_ELECTRON } from '../shared/constants/runtime.js';
import { appPath } from './runtime/appPaths.js';
import { createWindow } from './desktop/createWindow.js';
import { configureDevelopmentProfile } from './desktop/developmentProfile.js';
import { startDesktopApplication } from './desktop/startDesktopApplication.js';
import { registerWindowsAppIdentity } from './desktop/windowsIdentity.js';
import log from './runtime/logger.js';

// The single-instance lock and database restoration both depend on userData.
configureDevelopmentProfile(app);
registerWindowsAppIdentity({ app });
const icon = appPath('build/renderer/icons/app.ico');
startDesktopApplication({
  app, dialog, ipcMain, createWindow, logger: log,
  createTray: () => new Tray(icon), buildMenu: template => Menu.buildFromTemplate(template),
  async createServices(options) {
    const { createApplicationServices } = await import('./createApplicationServices.js');
    return createApplicationServices({ ...options,
      openPath: filePath => shell.openPath(filePath),
      // Electron 22 cannot reliably remove an expired preview from Windows Action Center.
      hideLegacyNotificationPreviews: process.versions.electron.split('.')[0] === LEGACY_ELECTRON.version.split('.')[0],
      nativeNotifications: process.platform === 'win32' ? {
        createNotification: options => new Notification({ ...options, icon }),
        isSupported: () => Notification.isSupported(), powerMonitor,
      } : undefined,
    });
  },
});
