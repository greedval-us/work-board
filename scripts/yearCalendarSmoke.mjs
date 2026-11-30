import { startControlScenario } from './smoke/startControlScenario.mjs';
import { verifyYearCalendars } from './smoke/verifyYearCalendars.mjs';

startControlScenario({ name: 'year-calendar', timeoutMs: 40_000,
  verify: (driver, fixture, generation) => verifyYearCalendars(driver, fixture.today, generation),
});
