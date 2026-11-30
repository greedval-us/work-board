import assert from 'node:assert/strict';
import test from 'node:test';
import { projectOverdueControls } from '../../src/main/domain/overdueControls.js';

function freezeCandidates(records) {
  return Object.freeze(records.map(record => Object.freeze(record)));
}

test('overdue projection preserves report fields and sorts date, record id, then final deadline before checkpoint', () => {
  const candidates = freezeCandidates([
    { id: 3, instructionNumber: '003', title: 'Third', executor: 'B', deadline: '2026-11-09', controlSchedule: '' },
    { id: 1, instructionNumber: '001', title: 'First', executor: 'A', planItem: '01.2', activity: 'Review',
      deadline: '2026-11-09', controlSchedule: JSON.stringify({ frequency: 'custom', customDates: ['2026-11-08', '2026-11-09'] }) },
    { id: 2, instructionNumber: '002', title: 'Second', executor: 'C', deadline: '2026-11-08', controlSchedule: '' },
  ]);
  const rows = projectOverdueControls(candidates, '2026-11-10');
  assert.deepEqual(rows, [
    { id: 1, instructionNumber: '001', title: 'First', executor: 'A', planItem: '01.2', activity: 'Review', dueDate: '2026-11-08', controlKind: 'checkpoint' },
    { id: 2, instructionNumber: '002', title: 'Second', executor: 'C', dueDate: '2026-11-08', controlKind: 'deadline' },
    { id: 1, instructionNumber: '001', title: 'First', executor: 'A', planItem: '01.2', activity: 'Review', dueDate: '2026-11-09', controlKind: 'deadline' },
    { id: 1, instructionNumber: '001', title: 'First', executor: 'A', planItem: '01.2', activity: 'Review', dueDate: '2026-11-09', controlKind: 'checkpoint' },
    { id: 3, instructionNumber: '003', title: 'Third', executor: 'B', dueDate: '2026-11-09', controlKind: 'deadline' },
  ]);
  rows[0].title = 'Changed report';
  assert.equal(candidates[1].title, 'First');
});

test('overdue projection follows moved custom dates and excludes marks, current dates and future dates', () => {
  const candidates = freezeCandidates([
    { id: 1, deadline: '2026-11-19', controlSchedule: JSON.stringify({ frequency: 'custom',
      customDates: ['2026-11-02', '2026-11-03', '2026-11-07', '2026-11-08', '2026-11-10', '2026-11-11'],
      marks: [{ date: '2026-11-03', text: 'Done', actualDate: '2026-11-05' }],
      moves: [{ from: '2026-11-02', to: '2026-11-06' }, { from: '2026-11-07', to: '2026-11-11' }] }) },
    { id: 2, deadline: '2026-11-10', controlSchedule: '' },
    { id: 3, deadline: '2026-11-19', controlSchedule: JSON.stringify({ frequency: '',
      marks: [{ date: '2026-11-01', text: 'Historical mark' }] }) },
  ]);
  assert.deepEqual(projectOverdueControls(candidates, '2026-11-10'), [
    { id: 1, dueDate: '2026-11-06', controlKind: 'checkpoint' },
    { id: 1, dueDate: '2026-11-08', controlKind: 'checkpoint' },
  ]);
});

test('overdue projection bounds recurring checkpoints by the effective deadline and honors period overrides', () => {
  const candidates = freezeCandidates([
    { id: 1, deadline: '2026-11-03', controlSchedule: JSON.stringify({ frequency: 'daily', firstDate: '2026-11-01',
      periodDates: { '2026-11-02': '' } }) },
    { id: 2, deadline: '9999-12-31', controlSchedule: JSON.stringify({ frequency: 'daily', firstDate: '2026-11-08' }) },
  ]);
  assert.deepEqual(projectOverdueControls(candidates, '2026-11-10'), [
    { id: 1, dueDate: '2026-11-01', controlKind: 'checkpoint' },
    { id: 1, dueDate: '2026-11-03', controlKind: 'deadline' },
    { id: 1, dueDate: '2026-11-03', controlKind: 'checkpoint' },
    { id: 2, dueDate: '2026-11-08', controlKind: 'checkpoint' },
    { id: 2, dueDate: '2026-11-09', controlKind: 'checkpoint' },
  ]);
});

test('overdue projection consumes a single-pass candidate iterator and handles the earliest overdue date', () => {
  const candidate = Object.freeze({ id: 1, deadline: '0001-01-01', controlSchedule: JSON.stringify({
    frequency: 'daily', firstDate: '0001-01-01',
  }) });
  function* candidates() { yield candidate; }
  assert.deepEqual(projectOverdueControls(candidates(), '0001-01-02'), [
    { id: 1, dueDate: '0001-01-01', controlKind: 'deadline' },
    { id: 1, dueDate: '0001-01-01', controlKind: 'checkpoint' },
  ]);
});

test('minimum and invalid dates do not consume overdue candidates', () => {
  const candidates = Object.freeze({
    [Symbol.iterator]() { assert.fail('Candidates should not be consumed for this date'); },
  });
  assert.deepEqual(projectOverdueControls(candidates, '0001-01-01'), []);
  for (const today of ['2026-02-30', '0000-12-31', '10000-01-01', '', undefined]) {
    assert.throws(() => projectOverdueControls(candidates, today), { code: 'VALIDATION' });
  }
});
