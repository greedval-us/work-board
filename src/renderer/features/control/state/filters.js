import { computed, reactive, shallowRef } from 'vue';
import { emptyFilters } from '../../../../shared/registry.js';

export function createControlFilters(appliedFilters, apply) {
  const draftFilters = reactive(emptyFilters());
  const filterError = shallowRef('');
  const hasAppliedFilters = computed(() => Object.values(appliedFilters.value).some(Boolean));
  const filtersChanged = computed(() => Object.keys(draftFilters).some(key => draftFilters[key] !== appliedFilters.value[key]));

  function clearDraft() {
    const filters = emptyFilters();
    Object.assign(draftFilters, filters);
    filterError.value = '';
    return filters;
  }

  function applyFilters() {
    if (draftFilters.deadlineFrom && draftFilters.deadlineTo && draftFilters.deadlineFrom > draftFilters.deadlineTo) {
      filterError.value = 'Дата «с» не может быть позже даты «по».';
      return false;
    }
    filterError.value = '';
    const filters = Object.fromEntries(Object.entries(draftFilters).map(([key, value]) => [key, value.trim()]));
    Object.assign(draftFilters, filters);
    return apply(filters);
  }

  function resetFilters() {
    return apply(clearDraft());
  }

  return { clearDraft, draftFilters, filterError, hasAppliedFilters, filtersChanged, applyFilters, resetFilters };
}
