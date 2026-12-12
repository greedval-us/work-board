const path = require('node:path');
const base = require('./electron-builder.config.cjs');
const { LEGACY_ELECTRON } = require('./src/shared/constants/runtime.js');

module.exports = {
  ...base,
  electronVersion: LEGACY_ELECTRON.version,
  directories: {
    app: '.cache/legacy-win32/app',
    output: 'release/legacy-win32',
    buildResources: path.join(__dirname, 'src/public'),
  },
  files: [...base.files, 'build/legacy/*.cjs'],
  asarUnpack: ['node_modules/better-sqlite3/build/Release/*.node'],
  // prepareLegacyWindows installs the pinned ia32 prebuild.
  npmRebuild: false,
  win: { ...base.win, target: [{ target: 'nsis', arch: ['ia32'] }, { target: 'portable', arch: ['ia32'] }] },
  nsis: { ...base.nsis, artifactName: '${productName} Setup ${version}-win7-10-ia32.${ext}' },
  portable: { artifactName: '${productName} ${version}-win7-10-ia32.${ext}' },
};
