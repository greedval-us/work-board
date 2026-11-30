import { DATE_LIMITS } from '../../shared/constants/dates.js';
import { iterateControlCheckpoints } from '../../shared/controlSchedule.js';
import { addCalendarDays, validateDate } from '../../shared/dates.js';

// Candidates contain an effective deadline and a serialized schedule, selected by the repository.
export function projectOverdueControls(candidates, today) {
  validateDate(today);
  if (today === DATE_LIMITS.MIN) return [];
  const through = addCalendarDays(today, -1);
  const rows = [];
  for (const { deadline, controlSchedule, ...record } of candidates) {
    if (deadline < today) rows.push({ ...record, dueDate: deadline, controlKind: 'deadline' });
    if (!controlSchedule) continue;
    const schedule = JSON.parse(controlSchedule);
    for (const checkpoint of iterateControlCheckpoints(schedule, { from: DATE_LIMITS.MIN, to: through, deadline })) {
      if (checkpoint.scheduled && !checkpoint.mark) rows.push({ ...record, dueDate: checkpoint.date, controlKind: 'checkpoint' });
    }
  }
  // Stable sort preserves the final deadline first when both controls coincide.
  return rows.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id);
}
