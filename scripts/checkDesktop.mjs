import path from 'node:path';
import electron from 'electron';
import { DEV_SERVER } from '../src/shared/constants/runtime.js';
import { selectDesktopScenarios } from './lib/desktopScenarios.mjs';
import {
  PROJECT_ROOT as root, createElectronEnvironment, readProjectMetadata,
  runProcess, TemporaryDirectory, writeElectronEntry,
} from './lib/runtime.mjs';

async function runSmoke(entry, timeoutMs, devServerUrl) {
  const profile = new TemporaryDirectory(`work-board-${entry}-`);
  try {
    writeElectronEntry(profile.directory, readProjectMetadata(), path.join(root, 'scripts', `${entry}.mjs`));
    return await runProcess(electron, [profile.directory], {
      cwd: root, stdio: 'inherit', timeoutMs, label: entry,
      env: createElectronEnvironment({ overrides: { WORK_BOARD_SMOKE_USER_DATA: profile.directory }, devServerUrl }),
    });
  } finally { profile.remove(); }
}

let devServer;
try {
  const selection = selectDesktopScenarios(process.argv.slice(2));
  if (selection.dev) {
    const { createServer } = await import('vite');
    devServer = await createServer({ configFile: path.join(root, 'vite.config.js') });
    await devServer.listen();
  }
  for (const { name, entry, timeoutMs } of selection.scenarios) {
    console.log(`Starting desktop scenario: ${name}.`);
    process.exitCode = await runSmoke(entry, timeoutMs, devServer ? DEV_SERVER.URL : undefined);
    if (process.exitCode !== 0) break;
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await devServer?.close();
}
