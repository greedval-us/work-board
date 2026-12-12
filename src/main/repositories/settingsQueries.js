// Cold startup reads only these public settings, before loading the full repository.
export const APPEARANCE_KEYS = Object.freeze(['theme', 'appearanceStyle']);

export function readSettings(connection, keys) {
  const placeholders = keys.map(() => '?').join(', ');
  const rows = connection.prepare(`SELECT key, value FROM main.app_settings WHERE key IN (${placeholders})`).all(...keys);
  return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
}
