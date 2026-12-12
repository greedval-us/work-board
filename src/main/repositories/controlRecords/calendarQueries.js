import { DATE_LIMITS } from '../../../shared/constants/dates.js';
import { EFFECTIVE_INSTRUCTION_DEADLINE_SQL as deadline } from '../../database/instructionDeadline.js';
import { withControlSchedule } from './row.js';

// Historical marks survive a change to either bound and the closing of a record.
const SCHEDULE_IN_RANGE = `control_schedule <> '' AND (
  (closed_at IS NULL AND control_date <= $to AND ${deadline} >= $from)
  OR EXISTS (SELECT 1 FROM json_each(NULLIF(control_schedule, ''), '$.marks') AS mark
    WHERE json_extract(mark.value, '$.date') BETWEEN $from AND $to)
)`;
export const CONTROL_IN_RANGE_SQL = `(${deadline} BETWEEN $from AND $to OR (${SCHEDULE_IN_RANGE}))`;

export function deadlineCounts(connection, { table }, { from, to }) {
  return connection.prepare(`SELECT ${deadline} AS date, status, COUNT(*) AS total FROM ${table}
    WHERE closed_at IS NULL AND ${deadline} BETWEEN $from AND $to
    GROUP BY ${deadline}, status`).iterate({ from, to });
}

export function schedulesForCounts(connection, { table }, { from, to }) {
  return connection.prepare(`SELECT status, ${deadline} AS deadline, control_schedule AS controlSchedule
    FROM ${table} WHERE closed_at IS NULL AND ${SCHEDULE_IN_RANGE}`).iterate({ from, to });
}

export function scheduledForCalendar(connection, { table, extraColumns }, { from = DATE_LIMITS.MIN, to = DATE_LIMITS.MAX } = {}) {
  const columns = ['id, title, instruction_number AS instructionNumber, executor, status, deadline',
    'extended_until AS extendedUntil, control_schedule AS controlSchedule, created_at AS createdAt', extraColumns]
    .filter(Boolean).join(', ');
  return connection.prepare(`SELECT ${columns} FROM ${table}
    WHERE closed_at IS NULL AND ${SCHEDULE_IN_RANGE} ORDER BY id`)
    .all({ from, to }).map(withControlSchedule);
}

export function calendarRecords(connection, { table, extraColumns }, { from, to, closed }) {
  return connection.prepare(`SELECT id, title, instruction_number AS instructionNumber, executor, status,
    ${extraColumns ? extraColumns + ',' : ''} ${deadline} AS deadline, control_schedule AS controlSchedule
    FROM ${table} WHERE closed_at IS ${closed ? 'NOT NULL' : 'NULL'} AND ${CONTROL_IN_RANGE_SQL}`).iterate({ from, to });
}
