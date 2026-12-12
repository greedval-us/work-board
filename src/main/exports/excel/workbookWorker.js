import { parentPort, workerData } from 'node:worker_threads';
import { createControlWorkbook } from './ControlWorkbook.js';

// One report per worker. File selection, lock checks and publication stay in main.
async function generate() {
  const workbook = createControlWorkbook(workerData);
  const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
  parentPort.postMessage({ bytes }, [bytes.buffer]);
}

generate().catch(error => parentPort.postMessage({ error }));
