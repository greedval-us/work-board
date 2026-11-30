export const DESKTOP_SCENARIOS = Object.freeze([
  { name: 'startup', entry: 'startupThemesSmoke', timeoutMs: 50_000 },
  { name: 'registry', entry: 'registrySmoke', timeoutMs: 90_000 },
  { name: 'year-calendar', entry: 'yearCalendarSmoke', timeoutMs: 45_000 },
  { name: 'overdue-reports', entry: 'overdueReportsSmoke', timeoutMs: 30_000 },
  { name: 'background', entry: 'backgroundSmoke', timeoutMs: 45_000, windowsOnly: true },
].map(Object.freeze));

export function selectDesktopScenarios(args, platform = process.platform) {
  const requested = [];
  let dev = false;
  let backgroundOnly = false;
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--dev') dev = true;
    else if (argument === '--background-only') backgroundOnly = true;
    else if (argument === '--scenario') {
      const name = args[++index];
      if (!name || name.startsWith('--')) throw new Error('--scenario requires a scenario name.');
      requested.push(name);
    } else if (argument.startsWith('--scenario=')) requested.push(argument.slice('--scenario='.length));
    else throw new Error(`Unknown desktop smoke option: ${argument}`);
  }
  if (backgroundOnly && requested.length) throw new Error('Choose --background-only or --scenario, not both.');
  const available = DESKTOP_SCENARIOS.filter(scenario => !scenario.windowsOnly || platform === 'win32');
  if (backgroundOnly) return { dev, scenarios: available.filter(scenario => scenario.name === 'background') };
  if (!requested.length) return { dev, scenarios: available };
  const scenarios = [...new Set(requested)].map(name => {
    const scenario = DESKTOP_SCENARIOS.find(candidate => candidate.name === name);
    if (!scenario) throw new Error(`Unknown desktop scenario: ${name}. Choose ${DESKTOP_SCENARIOS.map(item => item.name).join(', ')}.`);
    if (scenario.windowsOnly && platform !== 'win32') throw new Error(`${name} requires Windows.`);
    return scenario;
  });
  return { dev, scenarios };
}
