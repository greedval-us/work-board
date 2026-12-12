import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { DatabaseLocation } from '../../src/main/database/DatabaseLocation.js';
import { configureDevelopmentProfile } from '../../src/main/desktop/developmentProfile.js';
import { APP_NAME } from '../../src/shared/constants/runtime.js';

test('source launches share a persistent development profile without restoring the installed database', t => {
  const appData = mkdtempSync(path.join(tmpdir(), 'work-board-profile-'));
  t.after(() => rmSync(appData, { recursive: true, force: true }));
  const installed = path.join(appData, APP_NAME);
  const development = path.join(appData, `${APP_NAME} Dev`);
  const productionFile = path.join(appData, 'production.sqlite');
  const developmentFile = path.join(appData, 'test.sqlite');
  const restored = [];
  const database = { replace: ({ filePath }) => restored.push(filePath), getStatus() {} };
  const productionLocation = new DatabaseLocation({ userData: installed, database });
  productionLocation.save(productionFile);
  assert.equal(existsSync(development), false);

  function launch() {
    const paths = { appData, userData: installed, sessionData: installed };
    configureDevelopmentProfile({
      isPackaged: false, commandLine: { getSwitchValue: () => '' },
      getPath: name => paths[name],
      setPath(name, directory) {
        assert.ok(statSync(directory).isDirectory());
        paths[name] = directory;
      },
    });
    assert.equal(paths.userData, development);
    assert.equal(paths.sessionData, development);
    const location = new DatabaseLocation({ userData: paths.userData, database });
    location.restore();
    return location;
  }

  const location = launch();
  assert.deepEqual(restored, []);
  location.save(developmentFile);
  launch();
  productionLocation.restore();
  assert.deepEqual(restored, [developmentFile, productionFile]);
});

test('packaged applications and explicit Electron profiles keep their existing paths', () => {
  configureDevelopmentProfile({ isPackaged: true });
  configureDevelopmentProfile({
    isPackaged: false,
    commandLine: { getSwitchValue(name) {
      assert.equal(name, 'user-data-dir');
      return path.join(tmpdir(), 'custom profile');
    } },
  });
});
