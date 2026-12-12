import { DATE_LIMITS } from '../../../shared/constants/dates.js';
import { INSTRUCTION_STATUS } from '../../../shared/constants/registry.js';
import { validateDate } from '../../../shared/dates.js';
import { EFFECTIVE_INSTRUCTION_DEADLINE_SQL as deadline } from '../../database/instructionDeadline.js';

export function overdueCandidates(connection, { table, extraColumns }, today) {
  validateDate(today);
  if (today === DATE_LIMITS.MIN) return [];
  return connection.prepare(`SELECT id, instruction_number AS instructionNumber, title, executor,
    ${extraColumns ? extraColumns + ',' : ''} ${deadline} AS deadline, control_schedule AS controlSchedule
    FROM ${table} WHERE closed_at IS NULL AND status <> ?
    AND (${deadline} < ? OR control_schedule <> '')`).iterate(INSTRUCTION_STATUS.COMPLETED, today);
}

export function notificationCandidates(connection, { table, notificationColumns }, horizon) {
  validateDate(horizon);
  const rows = connection.prepare(`SELECT id, instruction_number AS instructionNumber, title, created_at AS createdAt,
    ${notificationColumns ? notificationColumns + ',' : ''} ${deadline} AS deadline, control_schedule AS controlSchedule
    FROM ${table} WHERE closed_at IS NULL AND status <> ?
    AND (${deadline} <= ? OR (control_schedule <> '' AND control_date <= ?))`)
    .iterate(INSTRUCTION_STATUS.COMPLETED, horizon, horizon);
  const deadlines = [];
  const schedules = [];
  for (const row of rows) {
    if (row.controlSchedule) {
      row.controlSchedule = JSON.parse(row.controlSchedule);
      schedules.push(row);
    }
    if (row.deadline <= horizon) deadlines.push(row);
  }
  return { deadlines, schedules };
}
