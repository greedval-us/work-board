import { Worker } from 'node:worker_threads';
import { localDate, REGISTRY_REPORT_LABELS, REGISTRY_REPORT_TYPE } from '../../shared/registry.js';
import { projectOverdueControls } from '../domain/overdueControls.js';
import { saveExportFile } from '../exports/saveExportFile.js';
import { appPath } from '../runtime/appPaths.js';
import { REGISTRY_REPORT } from '../exports/excel/workbookConfig.js';

// Electron 22 uses the CommonJS build, including in the legacy smoke tests.
const workerFile = typeof __WORK_BOARD_APP_ROOT__ === 'undefined'
  ? appPath('src/main/exports/excel/workbookWorker.js') : appPath('build/legacy/workbookWorker.cjs');

function generateWorkbook(rows, normalized, exportedAt, definition) {
  // Only serializable column definitions and the already validated snapshot cross the thread boundary.
  const { sheet, section, closedSection, columns, full, short, overdue } = definition;
  const report = { sheet, section, closedSection, columns, full, short, overdue };
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerFile, { workerData: { rows, normalized, exportedAt, report }, execArgv: [] });
    worker.once('message', ({ bytes, error }) => error ? reject(error) : resolve(bytes));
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
    // Snapshot all matching rows before the asynchronous native dialog.
    const rows = normalized.reportType === REGISTRY_REPORT_TYPE.OVERDUE
      ? projectOverdueControls(this.repository.overdueCandidates(today), today) : this.repository.all(normalized);
    const section = normalized.closed ? this.report.closedSection : this.report.sheet;
    const suffix = normalized.reportType === REGISTRY_REPORT_TYPE.FULL ? '' : REGISTRY_REPORT_LABELS[normalized.reportType].toLocaleLowerCase('ru-RU');
    const result = await saveExportFile(this.fileOptions, {
      title: suffix ? `Выгрузить ${suffix} в Excel` : this.report.dialogTitle,
      defaultName: `${section}${suffix ? ' — ' + suffix : ''} ${today}`,
      fileType: 'Книга Excel', extension: 'xlsx',
      createContents: () => generateWorkbook(rows, normalized, exportedAt, this.report),
      getDatabasePaths: () => [snapshotDatabasePath, this.database.filePath],
    });
    return { ...result, count: rows.length };
  }
}
