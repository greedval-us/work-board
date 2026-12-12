import { ENTITY_TYPES } from '../../shared/constants/entities.js';
import { IPC_CHANNELS as channels } from '../../shared/ipc/channels.js';

const extraWrites = {
  [ENTITY_TYPES.INSTRUCTIONS]: ['closeControl'],
  [ENTITY_TYPES.PLANS]: ['closeControl'],
  [ENTITY_TYPES.TASKS]: ['setOccurrenceCompleted', 'moveOccurrence'],
};

// Register and observe the same mutations, including the common methods of new record types.
export function recordWriteMethods(entity) {
  return ['create', 'update', 'remove', ...(extraWrites[entity] ?? [])];
}

export const RECORD_WRITE_CHANNELS = Object.freeze(Object.values(ENTITY_TYPES)
  .flatMap(entity => recordWriteMethods(entity).map(method => channels[entity][method])));

// Each of these handlers validates its payload and executes one synchronous write transaction.
const transactionWrites = new Set([
  ...RECORD_WRITE_CHANNELS, channels.notifications.acknowledge,
  channels.settings.setTheme, channels.settings.setAppearanceStyle, channels.settings.setTypography,
  channels.settings.setPlanningEnabled, channels.settings.setOffice, channels.settings.setExecutorContact,
  channels.settings.addRegistryOption, channels.settings.updateRegistryOption, channels.settings.removeRegistryOption,
]);

export function isTransactionWrite(channel) { return transactionWrites.has(channel); }
