const { APP_USER_MODEL_ID } = require('./src/main/desktop/windowsIdentity.js');
const { APP_NAME } = require('./src/shared/constants/runtime.js');

module.exports = {
  appId: APP_USER_MODEL_ID,
  productName: APP_NAME,
  asar: true,
  directories: { output: 'release', buildResources: 'src/public' },
  files: ['build/preload/**', 'build/renderer/**', 'src/main/**', 'src/shared/**', 'package.json'],
  // Resource editing uses pure JavaScript; the legacy winCodeSign archive
  // contains macOS symlinks that require extra privileges to unpack on Windows.
  afterPack: async (context) => {
    if (context.electronPlatformName === 'win32') {
      const { editWindowsResources } = await import('./scripts/windowsResources.mjs');
      editWindowsResources(context);
      const portable = context.targets.find(target => target.name === 'portable');
      if (portable) {
        const { configurePortableSplash } = await import('./scripts/portableSplashTarget.mjs');
        configurePortableSplash(portable);
      }
    }
  },
  win: { target: ['nsis', 'portable'], icon: 'src/public/icons/app.ico', signAndEditExecutable: false },
  mac: { icon: 'src/public/icons/app.icns' },
  linux: { icon: 'src/public/icons/app-512.png' },
  nsis: {
    oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true,
    createStartMenuShortcut: true,
    installerIcon: 'src/public/icons/app.ico', uninstallerIcon: 'src/public/icons/app.ico',
  },
};
