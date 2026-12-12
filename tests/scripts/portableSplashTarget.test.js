import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { configurePortableSplash, themedPortableScript } from '../../scripts/portableSplashTarget.mjs';
import { preparePortableSplash } from '../../scripts/lib/nativePortableSplash.mjs';
import { APP_NAME, STARTUP_APPEARANCE_FILE } from '../../src/shared/constants/runtime.js';
import { APP_APPEARANCE_STYLES } from '../../src/shared/constants/settings.js';

test('the generated portable splash uses the same application name and appearance file as Electron', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'work-board-splash-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const variants = {};
  for (const style of Object.keys(APP_APPEARANCE_STYLES)) {
    for (const mode of ['light', 'dark']) variants[`${style}-${mode}`] = { x: 1, y: 2, width: 10, height: 4 };
  }
  writeFileSync(path.join(directory, 'layout.json'), JSON.stringify({ width: 32, height: 32, variants }));
  const script = readFileSync(await preparePortableSplash(directory), 'utf8');
  assert.ok(script.includes(`!define WB_APP_NAME "${APP_NAME}"`));
  assert.ok(script.includes(`!define WB_APPEARANCE_FILE "${STARTUP_APPEARANCE_FILE}"`));
  assert.ok(script.includes('$APPDATA\\${WB_APP_NAME}\\${WB_APPEARANCE_FILE}'));
  assert.ok(script.includes('w "${WB_APP_NAME}"'));
});

test('the installed NSIS portable template keeps its extraction, launch and cleanup around the themed splash', () => {
  const require = createRequire(import.meta.url);
  const builder = path.dirname(require.resolve('app-builder-lib/package.json'));
  const template = readFileSync(path.join(builder, 'templates/nsis/portable.nsi'), 'utf8');
  const script = themedPortableScript(template);
  assert.doesNotMatch(script, /BgImage::/);
  assert.match(script, /Call ShowWorkBoardSplash[\s\S]+!insertmacro extractEmbeddedAppPackage[\s\S]+Call CloseWorkBoardSplash[\s\S]+ExecWait/);
  assert.match(script, /SetErrorLevel \$0[\s\S]+RMDir \/r \$INSTDIR/);
  assert.throws(() => themedPortableScript(template.replace('BgImage::Redraw', 'changed')), /Unexpected electron-builder/);
});

test('only the portable compiler receives the splash hook and it is attached once', () => {
  const compile = () => {};
  const setup = { name: 'nsis', executeMakensis: compile };
  const portable = { name: 'portable', executeMakensis: compile };
  configurePortableSplash(setup);
  configurePortableSplash(portable);
  assert.equal(setup.executeMakensis, compile);
  const hooked = portable.executeMakensis;
  assert.notEqual(hooked, compile);
  configurePortableSplash(portable);
  assert.equal(portable.executeMakensis, hooked);
});
