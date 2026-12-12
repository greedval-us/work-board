import { Worker } from 'node:worker_threads';
import { localDate, REGISTRY_REPORT_LABELS, REGISTRY_REPORT_TYPE } from '../../shared/registry.js';
import { saveExportFile } from '../exports/saveExportFile.js';
import { appPath } from '../runtime/appPaths.js';
import { REGISTRY_REPORT } from '../exports/excel/workbookConfig.js';

// Electron 22 uses the CommonJS build, including in the legacy smoke tests.
const workerFile = typeof __WORK_BOARD_APP_ROOT__ === 'undefined'
  ? appPath('src/main/exports/excel/workbookWorker.js') : appPath('build/legacy/workbookWorker.cjs');

function workbookDefinition(definition) {
  // Only serializable column definitions and the already validated snapshot cross the thread boundary.
  const { sheet, section, closedSection, columns, full, short, overdue } = definition;
  return { sheet, section, closedSection, columns, full, short, overdue };
}

function runWorker(workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerFile, { workerData, execArgv: [] });
    worker.once('message', result => result.error ? reject(result.error) : resolve(result));
    worker.once('error', reject);
    worker.once('exit', code => reject(new Error(`Excel worker exited without a workbook (${code}).`)));
  });
}

export class ExcelExportService {
  constructor({ database, instructions, repository = instructions, report = REGISTRY_REPORT, ...fileOptions }) {
    Object.assign(this, { database, repository, report, fileOptions });
  }

  async export(request) {
    this.database.assertGeneration(request.generation);
    const normalized = this.report.normalize(request);
    const snapshotDatabasePath = this.database.filePath;
    const exportedAt = new Date();
    const today = localDate(exportedAt);
    if (normalized.filters.checkpoint && !normalized.today) normalized.today = today;
    // Consume the SQLite cursor before opening the dialog. Expansion and sorting belong to the worker.
    const snapshot = normalized.reportType === REGISTRY_REPORT_TYPE.OVERDUE
      ? { candidates: Array.from(this.repository.overdueCandidates(today), row => ({ ...row })), today }
      : { rows: this.repository.all(normalized) };
    let count = snapshot.rows?.length;
    const section = normalized.closed ? this.report.closedSection : this.report.sheet;
    const suffix = normalized.reportType === REGISTRY_REPORT_TYPE.FULL ? '' : REGISTRY_REPORT_LABELS[normalized.reportType].toLocaleLowerCase('ru-RU');
    const result = await saveExportFile(this.fileOptions, {
      title: suffix ? `Выгрузить ${suffix} в Excel` : this.report.dialogTitle,
      defaultName: `${section}${suffix ? ' — ' + suffix : ''} ${today}`,
      fileType: 'Книга Excel', extension: 'xlsx',
      createContents: async () => {
        const result = await runWorker({ ...snapshot, normalized, exportedAt, report: workbookDefinition(this.report) });
        count = result.count;
        return result.bytes;
      },
      getDatabasePaths: () => [snapshotDatabasePath, this.database.filePath],
    });
    if (result.cancelled && snapshot.candidates) count = (await runWorker({ ...snapshot, countOnly: true })).count;
    return { ...result, count };
  }
}
