import { computed } from 'vue';
import { snapshotControlSchedule } from './recordDraft.js';

// Schedules contain plain objects and arrays. A frequency round trip can
// recreate an identical schedule with its properties in a different order.
function sameValue(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

export function useControlDraftChanges(getDraft) {
  const { controlSchedule, ...initial } = getDraft();
  const fields = Object.keys(initial);
  const initialSchedule = snapshotControlSchedule(controlSchedule);
  const scheduleChanged = computed(() => !sameValue(initialSchedule, getDraft().controlSchedule));
  const dirty = computed(() => {
    const draft = getDraft();
    return fields.some(field => initial[field] !== draft[field]) || scheduleChanged.value;
  });
  return { dirty, scheduleChanged };
}
