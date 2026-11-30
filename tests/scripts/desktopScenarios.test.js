import assert from 'node:assert/strict';
import test from 'node:test';
import { selectDesktopScenarios } from '../../scripts/lib/desktopScenarios.mjs';

const names = result => result.scenarios.map(scenario => scenario.name);

test('full desktop verification includes independent calendar and report scenarios on every platform', () => {
  assert.deepEqual(names(selectDesktopScenarios([], 'linux')), ['startup', 'registry', 'year-calendar', 'overdue-reports']);
  assert.deepEqual(names(selectDesktopScenarios([], 'win32')), ['startup', 'registry', 'year-calendar', 'overdue-reports', 'background']);
});

test('targeted desktop selection does not pull in earlier scenarios or background work', () => {
  const selected = selectDesktopScenarios(['--scenario', 'year-calendar', '--dev', '--scenario=overdue-reports', '--scenario=year-calendar'], 'win32');
  assert.equal(selected.dev, true);
  assert.deepEqual(names(selected), ['year-calendar', 'overdue-reports']);
  assert.deepEqual(selected.scenarios.map(scenario => scenario.entry), ['yearCalendarSmoke', 'overdueReportsSmoke']);
});

test('legacy background-only selection remains available with and without a dev server', () => {
  assert.deepEqual(names(selectDesktopScenarios(['--background-only', '--dev'], 'win32')), ['background']);
  assert.deepEqual(names(selectDesktopScenarios(['--background-only'], 'linux')), []);
});

test('invalid desktop selections fail before launching Electron', () => {
  for (const args of [['--scenario'], ['--scenario=unknown'], ['--scenario=../registrySmoke'], ['--unknown'], ['--background-only', '--scenario=registry']]) {
    assert.throws(() => selectDesktopScenarios(args, 'win32'));
  }
  assert.throws(() => selectDesktopScenarios(['--scenario=background'], 'linux'), /Windows/);
});
