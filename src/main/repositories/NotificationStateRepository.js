import { notificationKey } from '../../shared/notificationReference.js';
import { mergeNotificationReceipts } from '../domain/notificationReceipts.js';

function receiptRows(connection) {
  const query = connection.prepare('SELECT id, occurrence, read, popup FROM notification_receipts');
  // Avoid allocating a driver-specific object per row on a cold scan.
  if (query.setReturnArrays) query.setReturnArrays(true);
  else if (query.raw) query.raw(); // better-sqlite3 on legacy Windows
  else return query.all().map(Object.values); // older node:sqlite
  return query.all();
}

function saveChanges(connection, previous, receipts) {
  let remove;
  for (const [key, { id, occurrence }] of previous) {
    if (receipts.has(key)) continue;
    remove ??= connection.prepare('DELETE FROM notification_receipts WHERE id = ? AND occurrence = ?');
    remove.run(id, occurrence);
  }
  let write;
  for (const [key, receipt] of receipts) {
    const saved = previous.get(key);
    if (saved && saved.read === receipt.read && saved.popup === receipt.popup) continue;
    write ??= connection.prepare(`INSERT INTO notification_receipts (id, occurrence, read, popup)
      VALUES (?, ?, ?, ?) ON CONFLICT(id, occurrence) DO UPDATE SET read = excluded.read, popup = excluded.popup`);
    write.run(receipt.id, receipt.occurrence, Number(receipt.read), Number(receipt.popup));
  }
}

export class NotificationStateRepository {
  #snapshot = null;

  constructor(database) { this.database = database; }

  #version() {
    const stamp = this.database.changeStamp;
    return stamp ? `${this.database.connectionState.generation}:${stamp.external}:${stamp.local}` : null;
  }

  list(today, loadCandidates) {
    // Sample before the scan. Any commit during the scan invalidates this result on the next call.
    const version = this.#version();
    if (version && this.#snapshot?.version === version && this.#snapshot.candidates.today === today) return this.#snapshot;
    const candidates = loadCandidates();
    const receipts = this.get(version);
    this.#snapshot = { version, candidates, receipts };
    return this.#snapshot;
  }

  get(version) {
    if (version && this.#snapshot?.version === version) return this.#snapshot.receipts;
    const receipts = new Map();
    for (const [id, occurrence, read, popup] of receiptRows(this.database.connection)) {
      const receipt = { id, occurrence, read: Boolean(read), popup: Boolean(popup) };
      receipts.set(notificationKey(receipt), receipt);
    }
    return receipts;
  }

  acknowledge(loadSnapshot, request, { onlyPendingPopups = false } = {}) {
    const result = this.database.transaction(() => {
      // Recheck the date and database stamp under the write lock. An external
      // change cannot invalidate an occurrence between selection and persistence.
      const { candidates, receipts: previous } = loadSnapshot();
      const { receipts, matched, newlyShown } = mergeNotificationReceipts(candidates, previous, request);
      const save = !onlyPendingPopups || newlyShown;
      if (save) saveChanges(this.database.connection, previous, receipts);
      // Capture the stamp under the write lock, but publish only after a successful commit.
      return { version: this.#version(), candidates, receipts: save ? receipts : previous, matched };
    });
    this.#snapshot = result;
    return result;
  }
}
