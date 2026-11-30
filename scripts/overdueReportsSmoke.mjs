import { startControlScenario } from './smoke/startControlScenario.mjs';
import { verifyOverdueReports } from './smoke/verifyOverdueReports.mjs';

startControlScenario({ name: 'overdue-reports', timeoutMs: 25_000, verify: verifyOverdueReports });
