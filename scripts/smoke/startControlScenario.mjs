import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { app, dialog, ipcMain } from 'electron';
import { createWindow } from '../../src/main/desktop/createWindow.js';
import { createApplicationServices } from '../../src/main/createApplicationServices.js';
import { startDesktopApplication } from '../../src/main/desktop/startDesktopApplication.js';
import log from '../../src/main/runtime/logger.js';
import { DesktopSmokeDriver } from '../lib/DesktopSmokeDriver.mjs';
import { PROJECT_ROOT } from '../lib/runtime.mjs';
import { createSmokeFixture } from './fixture.mjs';

// Each entry boots the real application against its own fresh profile and DB.
// Scenario-specific records are seeded by the verifier, without earlier smokes.
export function startControlScenario({ name, timeoutMs, verify }) {
  const userData = process.env.WORK_BOARD_SMOKE_USER_DATA;
  if (!userData) throw new Error('Run npm run test:desktop with --scenario.');
  app.setPath('userData', userData);
  const fixture = createSmokeFixture(userData, dialog);
  const output = process.env.WORK_BOARD_SMOKE_OUTPUT ?? path.join(PROJECT_ROOT, 'output');
  mkdirSync(output, { recursive: true });
  const timeout = setTimeout(() => { console.error(`${name} desktop smoke timed out.`); app.exit(1); }, timeoutMs);
  const trayUnavailable = new Error('Tray unavailable in isolated control scenario.');

  app.once('browser-window-created', (_event, window) => {
    const driver = new DesktopSmokeDriver(window, { output });
    driver.prepare();
    const shown = new Promise(resolve => window.once('show', resolve));
    window.webContents.once('did-finish-load', async () => {
      try {
        await shown;
        await driver.wait("document.querySelector('h1')?.textContent === 'Реестр контроля' && !document.querySelector('[aria-busy=true], #startup-screen')");
        window.webContents.debugger.attach('1.3');
        await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
        await driver.resizeDefault();
        assert.equal((await driver.api('database', 'getStatus')).ready, false);
        await driver.click('Создать базу', '.registry-setup button');
        await driver.wait("Boolean(document.querySelector('.registry-results'))");
        const { generation } = await driver.api('database', 'getStatus');
        await driver.navigate('/settings', 'Настройки');
        await driver.wait("document.querySelector('input[name=planning-enabled]')?.matches(':enabled')");
        await driver.js("document.querySelector('.planning-switch-track').click()");
        await driver.wait("document.querySelector('input[name=planning-enabled]')?.checked && document.querySelector('input[name=planning-enabled]').matches(':enabled') && Boolean(document.querySelector('nav a[href=\"#/planning-control\"]'))");
        await verify(driver, fixture, generation);
        assert.deepEqual(driver.errors, []);
        window.webContents.debugger.detach();
        clearTimeout(timeout);
        console.log(`${name} desktop smoke passed in an independent database.`);
        app.quit();
      } catch (error) {
        console.error(error);
        try { await driver.screenshot(`${name}-smoke-failure.png`); } catch {}
        clearTimeout(timeout);
        app.exit(1);
      }
    });
  });
  startDesktopApplication({ app, dialog, ipcMain, createWindow,
    createServices: options => createApplicationServices({ ...options, openPath: fixture.openPath }),
    createTray: () => { throw trayUnavailable; }, buildMenu: template => template,
    logger: { error: (...args) => { if (!args.includes(trayUnavailable)) log.error(...args); } },
  });
}
