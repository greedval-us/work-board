import { parseNotificationOccurrence } from '../../shared/notificationReference.js';

const LEGACY_KEY = 'notifications.receipts.v1';

// Run once inside the schema transaction. Keep the source intact if only
// part of it can be recovered. A storage failure must roll back the upgrade.
export function migrateNotificationReceipts(connection) {
  const row = connection.prepare('SELECT value FROM app_settings WHERE key = ?').get(LEGACY_KEY);
  if (!row) return;
  let receipts;
  try { receipts = JSON.parse(row.value); }
  catch (error) {
    if (error instanceof SyntaxError) return;
    throw error;
  }
  if (!Array.isArray(receipts)) return;

  const insert = connection.prepare(`INSERT INTO notification_receipts (id, occurrence, read, popup)
    VALUES (?, ?, ?, ?) ON CONFLICT(id, occurrence) DO UPDATE SET
      read = MAX(read, excluded.read), popup = MAX(popup, excluded.popup)`);
  let complete = true;
  for (const receipt of receipts) {
    if (typeof receipt?.id !== 'string' || !receipt.id.trim() || !parseNotificationOccurrence(receipt.occurrence)
      || typeof receipt.read !== 'boolean' || typeof receipt.popup !== 'boolean') {
      complete = false;
      continue;
    }
    insert.run(receipt.id, receipt.occurrence, Number(receipt.read), Number(receipt.popup));
  }
  if (complete) connection.prepare('DELETE FROM app_settings WHERE key = ?').run(LEGACY_KEY);
}
