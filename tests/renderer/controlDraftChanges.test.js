import assert from 'node:assert/strict';
import test from 'node:test';
import { ref } from 'vue';
import { useControlDraftChanges } from '../../src/renderer/features/control/useControlDraftChanges.js';
import { changeScheduleFrequency } from '../../src/renderer/features/control/schedule/controlScheduleDraft.js';
import { createInstructionDraft } from '../../src/renderer/features/registry/instructionDraft.js';
import { createPlanDraft } from '../../src/renderer/features/planning/planDraft.js';

for (const [name, draft, field] of [['instruction', createInstructionDraft, 'title'], ['plan', createPlanDraft, 'activity']]) {
  test(`${name} is clean again after switching a monthly schedule to custom dates and back`, () => {
    const form = ref(draft({ controlSchedule: {
      frequency: 'monthly', firstDate: '', customDates: [], marks: [{ date: '2026-12-15', text: 'Готово' }],
      periodDates: { '2026-12-01': '2026-12-15' },
    } }));
    const { dirty, scheduleChanged } = useControlDraftChanges(() => form.value);
    assert.equal(dirty.value, false);
    form.value.controlSchedule = changeScheduleFrequency(form.value.controlSchedule, 'custom');
    assert.equal(dirty.value, true);
    form.value.controlSchedule = changeScheduleFrequency(form.value.controlSchedule, 'monthly');
    assert.equal(dirty.value, false);
    assert.equal(scheduleChanged.value, false);
    form.value[field] = 'Правка';
    assert.equal(dirty.value, true);
    assert.equal(scheduleChanged.value, false);
    form.value[field] = '';
    form.value.controlSchedule.marks[0].text = 'Исправлено';
    assert.equal(scheduleChanged.value, true);
    assert.equal(dirty.value, true);
    form.value.controlSchedule.marks[0].text = 'Готово';
    assert.equal(dirty.value, false);
  });
}
