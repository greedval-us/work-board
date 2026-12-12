import { DATE_LIMITS } from '../../shared/constants/dates.js';
import { iterateControlCheckpoints } from '../../shared/controlSchedule.js';
import { addCalendarDays, validateDate } from '../../shared/dates.js';

// Candidates contain an effective deadline and a serialized schedule, selected by the repository.
function* overdueRows(candidates, today) {
  validateDate(today);
  if (today === DATE_LIMITS.MIN) return;
  const through = addCalendarDays(today, -1);
  for (const { deadline, controlSchedule, ...record } of candidates) {
    if (deadline < today) yield { ...record, dueDate: deadline, controlKind: 'deadline' };
    if (!controlSchedule) continue;
    const schedule = JSON.parse(controlSchedule);
    for (const checkpoint of iterateControlCheckpoints(schedule, { from: DATE_LIMITS.MIN, to: through, deadline })) {
      if (checkpoint.scheduled && !checkpoint.mark) yield { ...record, dueDate: checkpoint.date, controlKind: 'checkpoint' };
    }
  }
}

// A cancelled export still reports its row count, without allocating or sorting a report.
export function countOverdueControls(candidates, today) {
  const rows = overdueRows(candidates, today);
  let count = 0;
  while (!rows.next().done) count++;
  return count;
}

export function projectOverdueControls(candidates, today) {
  // Stable sort preserves the final deadline first when both controls coincide.
  return [...overdueRows(candidates, today)].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id);
}
