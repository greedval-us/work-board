import {
  occurrenceCompletion, occurrenceView, originalDateForMove, planOccurrenceUpdate, validateOccurrenceCompletion,
} from '../../domain/taskOccurrences.js';
import { movesAt, movesForTask } from './queries.js';

function removeMove(connection, id, originalDate) {
  connection.prepare('DELETE FROM calendar_task_moves WHERE task_id = ? AND original_date = ?').run(id, originalDate);
}

export function writeCompletion(connection, id, { date, completed }) {
  if (completed) {
    connection.prepare(`INSERT INTO calendar_task_completions (task_id, date) VALUES (?, ?)
      ON CONFLICT (task_id, date) DO UPDATE SET archived = 0 WHERE archived = 1`).run(id, date);
  } else {
    connection.prepare('DELETE FROM calendar_task_completions WHERE task_id = ? AND date = ? AND archived = 0').run(id, date);
  }
}

// Validate the entire change before writing any part of it in the caller's transaction.
export function prepareOccurrenceChanges(connection, existing, updated, occurrence) {
  const { id } = existing;
  const moves = existing.recurrence ? movesForTask(connection, id) : [];
  const plan = planOccurrenceUpdate(existing, updated, moves, occurrence);
  return { ...plan, archive: Boolean(existing.recurrence && !updated.recurrence) };
}

export function applyOccurrenceChanges(connection, id, { archive, removedMoves, completion }) {
  if (archive) {
    connection.prepare('UPDATE calendar_task_completions SET archived = 1 WHERE task_id = ? AND archived = 0').run(id);
  }
  for (const { originalDate } of removedMoves) removeMove(connection, id, originalDate);
  if (completion) writeCompletion(connection, id, completion);
}

export function updateOccurrence(connection, task, date, completed) {
  const requested = validateOccurrenceCompletion({ date, completed });
  const completion = occurrenceCompletion(task, movesAt(connection, task.id, date), requested);
  writeCompletion(connection, task.id, completion);
  return occurrenceView(task, date, completed, completion.date);
}

export function moveOccurrence(connection, task, from, to) {
  const { id } = task;
  const originalDate = originalDateForMove(task, movesAt(connection, id, from, to), from, to);
  if (from === to) return;
  if (to === originalDate) return removeMove(connection, id, originalDate);
  connection.prepare(`INSERT INTO calendar_task_moves (task_id, original_date, target_date) VALUES (?, ?, ?)
    ON CONFLICT (task_id, original_date) DO UPDATE SET target_date = excluded.target_date`).run(id, originalDate, to);
}
