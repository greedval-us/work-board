import { parentPort, workerData } from 'node:worker_threads';
import { setImmediate } from 'node:timers/promises';
import { countOverdueControls, projectOverdueControls } from '../../domain/overdueControls.js';
import { requireFromApp } from '../../runtime/appPaths.js';
import { prepareControlWorkbook } from './ControlWorkbook.js';

const ROWS_PER_BATCH = 512;

// One report per worker. File selection, lock checks and publication stay in main.
async function generate({ candidates, today, countOnly, ...options }) {
  if (countOnly) {
    parentPort.postMessage({ count: countOverdueControls(candidates, today) });
    return;
  }
  if (candidates) options.rows = projectOverdueControls(candidates, today);
  const { WorkbookWriter } = requireFromApp('exceljs').stream.xlsx;
  const workbook = new WorkbookWriter({ useStyles: true, useSharedStrings: false });
  const writeRow = prepareControlWorkbook(workbook, options);
  const count = options.rows.length;
  for (let index = 0; index < count; index++) {
    writeRow(options.rows[index]);
    // Let the ZIP compressor drain committed rows instead of queuing the entire worksheet XML.
    if ((index + 1) % ROWS_PER_BATCH === 0) await setImmediate();
  }
  await workbook.commit();
  // Small XLSX buffers can share a Node pool that Electron refuses to transfer.
  const bytes = new Uint8Array(workbook.stream.read());
  parentPort.postMessage({ bytes, count }, [bytes.buffer]);
}

generate(workerData).catch(error => parentPort.postMessage({ error }));
