import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { APP_NAME } from '../../shared/constants/runtime.js';

// Only the regular entry point chooses a default. Smoke runners supply their own profiles.
export function configureDevelopmentProfile(app) {
  if (app.isPackaged || app.commandLine.getSwitchValue('user-data-dir')) return;

  const directory = path.join(app.getPath('appData'), `${APP_NAME} Dev`);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  app.setPath('userData', directory);
  app.setPath('sessionData', directory);
}
