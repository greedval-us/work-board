import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  changeScheduleFirstDate, changeScheduleFrequency, changeScheduleOverride, removeScheduleCustomDate,
} from '../../src/renderer/features/control/schedule/controlScheduleDraft.js';

test('changing cadence keeps effective manual dates, explicit period dates and historical marks', () => {
  const marks = Object.freeze([{ date: '2026-01-15', text: 'Проверено' }]);
  const moves = Object.freeze([{ from: '2026-02-05', to: '2026-02-07' }, { from: '2026-04-15', to: '2026-04-17' }]);
  const previous = Object.freeze({
    frequency: 'monthly', firstDate: '2026-01-15', dayOfMonth: 15,
    customDates: Object.freeze(['2026-02-05', '2026-03-10', '2026-04-05']),
    periodDates: Object.freeze({ '2026-03-01': '2026-03-11', '2026-05-01': '' }), moves, marks,
  });

  assert.deepEqual(changeScheduleFrequency(previous, 'quarterly'), {
    frequency: 'quarterly', firstDate: '', customDates: ['2026-02-07', '2026-03-11'],
    periodDates: { '2026-04-01': '2026-04-05' }, marks,
  });
  assert.deepEqual(changeScheduleFrequency(previous, 'custom'), {
    frequency: 'custom', firstDate: '', customDates: ['2026-02-07', '2026-03-11', '2026-04-05'], marks,
  });
  assert.deepEqual(changeScheduleFrequency(previous, ''), { frequency: '', firstDate: '', customDates: [], marks });
});

test('changing the first date removes the blocked move and its predecessors while keeping an independent move', () => {
  const independent = { from: '2026-03-05', to: '2026-03-07' };
  const marks = Object.freeze([{ date: '2026-02-10', text: 'Проверено' }]);
  const previous = Object.freeze({
    frequency: 'monthly', firstDate: '2026-01-15', customDates: Object.freeze(['2026-02-03', '2026-02-04', independent.from]),
    moves: Object.freeze([
      { from: '2026-02-03', to: '2026-02-04' }, { from: '2026-02-04', to: '2026-02-10' },
      independent, { from: '2026-03-15', to: '2026-03-17' },
    ]), marks,
  });

  assert.deepEqual(changeScheduleFirstDate(previous, '2026-01-10'), {
    frequency: 'monthly', firstDate: '2026-01-10', customDates: ['2026-02-03', '2026-02-04', '2026-03-05'],
    moves: [independent], marks,
  });
});

test('clearing an equivalent recurrence override keeps the move while a different override clears it', () => {
  const moves = Object.freeze([{ from: '2026-02-15', to: '2026-02-17' }]);
  const previous = Object.freeze({ frequency: 'monthly', firstDate: '2026-01-15', dayOfMonth: 15, customDates: [], moves, marks: [] });

  assert.deepEqual(changeScheduleOverride(previous, 'dayOfMonth', undefined, 15), {
    schedule: { frequency: 'monthly', firstDate: '2026-01-15', customDates: [], moves, marks: [] }, anchorChanged: false,
  });
  assert.deepEqual(changeScheduleOverride(previous, 'dayOfMonth', 17, 15), {
    schedule: { frequency: 'monthly', firstDate: '2026-01-15', dayOfMonth: 17, customDates: [], marks: [] }, anchorChanged: true,
  });
});

test('removing a moved manual date keeps its historical mark and keeps the move when the origin still recurs', () => {
  const moves = Object.freeze([{ from: '2026-02-15', to: '2026-02-17' }]);
  const marks = Object.freeze([{ date: '2026-02-17', text: 'Проверено', actualDate: '2026-02-16' }]);
  const previous = Object.freeze({ frequency: 'custom', firstDate: '', customDates: ['2026-02-15'], moves, marks });

  assert.deepEqual(removeScheduleCustomDate(previous, '2026-02-17'), { frequency: 'custom', firstDate: '', customDates: [], marks });
  assert.deepEqual(removeScheduleCustomDate({ ...previous, frequency: 'monthly', firstDate: '2026-01-15' }, '2026-02-17'), {
    frequency: 'monthly', firstDate: '2026-01-15', customDates: [], moves, marks,
  });
});
