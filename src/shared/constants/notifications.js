// Both delivery modes periodically reread externally edited database records.
export const NOTIFICATION_CHECK_INTERVAL_MS = 60_000;

// These values are also prefixes of persisted receipt IDs.
export const NOTIFICATION_KIND = Object.freeze({
  INSTRUCTION: 'instruction', CHECKPOINT: 'checkpoint', TASK: 'task',
  PLAN: 'plan', PLAN_CHECKPOINT: 'planCheckpoint',
});

export const NOTIFICATION_KIND_LABELS = Object.freeze({
  [NOTIFICATION_KIND.INSTRUCTION]: 'Указание',
  [NOTIFICATION_KIND.CHECKPOINT]: 'Промежуточный контроль',
  [NOTIFICATION_KIND.TASK]: 'Задача',
  [NOTIFICATION_KIND.PLAN]: 'План',
  [NOTIFICATION_KIND.PLAN_CHECKPOINT]: 'Промежуточный контроль плана',
});
