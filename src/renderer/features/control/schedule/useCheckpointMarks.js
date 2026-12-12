import { computed, shallowRef } from 'vue';
import { localDate } from '../../../../shared/dates.js';
import { setScheduleMark } from './controlScheduleDraft.js';

export function useCheckpointMarks(schedule, props) {
  const actualDateDrafts = shallowRef({});
  const editedHistoryDate = shallowRef('');
  const marksByDate = computed(() => new Map(schedule.value.marks.map(mark => [mark.date, mark])));

  function actualDateDraft(row) {
    const mark = marksByDate.value.get(row.date);
    return actualDateDrafts.value[row.date] ?? {
      date: mark?.actualDate ?? (mark ? row.date : props.today ?? localDate()),
      explicit: Boolean(mark?.actualDate || !mark),
    };
  }

  function updateActualDate(row, date) {
    if (props.disabled) return;
    actualDateDrafts.value = { ...actualDateDrafts.value, [row.date]: { date, explicit: true } };
    const mark = marksByDate.value.get(row.date);
    if (mark?.text) updateMark(row, mark.text);
  }

  function updateMark(row, text) {
    if (props.disabled) return;
    if (!row.scheduled) editedHistoryDate.value = row.date;
    const draft = actualDateDraft(row);
    actualDateDrafts.value = { ...actualDateDrafts.value, [row.date]: draft };
    schedule.value = setScheduleMark(schedule.value, row.date, text, draft.explicit ? draft.date : undefined);
  }

  function moveDraft(from, to, updated) {
    if (!actualDateDrafts.value[from]) return;
    const drafts = { ...actualDateDrafts.value };
    const actualDate = updated.marks.find(mark => mark.date === to)?.actualDate;
    drafts[to] = actualDate ? { date: actualDate, explicit: true } : drafts[from];
    delete drafts[from];
    actualDateDrafts.value = drafts;
  }

  return { marksByDate, editedHistoryDate, moveDraft, actualDateDraft, updateActualDate, updateMark };
}
