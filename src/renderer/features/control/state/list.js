import { computed, reactive, shallowRef } from 'vue';
import { emptyFilters, localDate, REGISTRY_DEFAULT_SORT, REGISTRY_PAGINATION } from '../../../../shared/registry.js';
import { errorMessage } from '../../../infrastructure/errorMessage.js';
import { createControlRead } from './read.js';

export function createControlList({ app, service, now, closed, ready, columns, messages }) {
  const draftFilters = reactive(emptyFilters());
  // Keep the requested criteria for retries. Only publish criteria together with their rows.
  let requested = {
    filters: emptyFilters(), sort: { ...REGISTRY_DEFAULT_SORT },
    page: REGISTRY_PAGINATION.DEFAULT_PAGE, pageSize: REGISTRY_PAGINATION.DEFAULT_SIZE,
  };
  const displayed = shallowRef({ criteria: requested, items: [], documentTypes: [], total: 0 });
  const appliedFilters = computed(() => displayed.value.criteria.filters);
  const sort = computed(() => displayed.value.criteria.sort);
  const page = computed(() => displayed.value.criteria.page);
  const pageSize = computed(() => displayed.value.criteria.pageSize);
  const items = computed(() => displayed.value.items);
  const documentTypes = computed(() => displayed.value.documentTypes);
  const total = computed(() => displayed.value.total);
  const today = shallowRef(localDate(now()));
  const loading = shallowRef(false);
  const listError = shallowRef('');
  const filterError = shallowRef('');
  const pages = (count, size) => Math.max(REGISTRY_PAGINATION.DEFAULT_PAGE, Math.ceil(count / size));
  const pageCount = computed(() => pages(total.value, pageSize.value));
  const hasAppliedFilters = computed(() => Object.values(appliedFilters.value).some(Boolean));
  const filtersChanged = computed(() => Object.keys(draftFilters).some(key => draftFilters[key] !== appliedFilters.value[key]));
  const requests = createControlRead(false);
  let loadedKey = null;

  function query(criteria) {
    const filters = { ...criteria.filters };
    const request = { filters, sort: { ...criteria.sort }, generation: app.database?.generation };
    if (closed) request.closed = true;
    if (filters.checkpoint) request.today = today.value;
    return request;
  }

  function snapshot() {
    const offset = (requested.page - REGISTRY_PAGINATION.DEFAULT_PAGE) * requested.pageSize;
    const request = { ...query(requested), offset, limit: requested.pageSize };
    return { request, key: JSON.stringify([request, app.revision]) };
  }

  function currentQuery() {
    if (loading.value || loadedKey !== snapshot().key) return null;
    return query(displayed.value.criteria);
  }

  function invalidateList() {
    requests.invalidate();
    loadedKey = null;
    loading.value = false;
  }

  function resetList({ databaseChanged = false } = {}) {
    requested = { ...displayed.value.criteria, page: REGISTRY_PAGINATION.DEFAULT_PAGE };
    if (databaseChanged) {
      requested.filters = emptyFilters();
      Object.assign(draftFilters, requested.filters);
      filterError.value = '';
    }
    displayed.value = { criteria: requested, items: [], documentTypes: [], total: 0 };
    listError.value = '';
  }

  function syncToday() {
    const date = localDate(now());
    if (date === today.value) return false;
    today.value = date;
    if (!requested.filters.checkpoint) return false;
    requested = { ...requested, page: REGISTRY_PAGINATION.DEFAULT_PAGE };
    invalidateList();
    return true;
  }

  function load() {
    if (!ready.value) {
      invalidateList();
      resetList();
      return Promise.resolve(false);
    }
    const criteria = requested;
    const { request, key } = snapshot();
    return requests.run(key, async isCurrent => {
      try {
        const result = await service.list(request);
        if (!isCurrent()) return false;
        const lastPage = pages(result.total, criteria.pageSize);
        if (criteria.page > lastPage) {
          requested = { ...criteria, page: lastPage };
          return refresh();
        }
        loadedKey = key;
        displayed.value = { criteria, items: result.items, documentTypes: result.documentTypes ?? [], total: result.total };
        return true;
      } catch (cause) {
        if (isCurrent()) {
          loadedKey = null;
          listError.value = errorMessage(cause, messages.loadError);
        }
        return false;
      } finally {
        if (isCurrent()) loading.value = false;
      }
    }, () => {
      loading.value = true;
      listError.value = '';
    });
  }

  function refresh() {
    syncToday();
    return load();
  }

  function updateToday({ refreshList = true } = {}) {
    return syncToday() && refreshList ? load() : Promise.resolve(false);
  }

  function ensureLoaded() {
    syncToday();
    if (ready.value && !loading.value && loadedKey === snapshot().key) return Promise.resolve(true);
    return load();
  }

  // A new user action after a failed read starts from what is still on screen.
  function currentCriteria() {
    return listError.value ? displayed.value.criteria : requested;
  }

  function applyFilters() {
    if (draftFilters.deadlineFrom && draftFilters.deadlineTo && draftFilters.deadlineFrom > draftFilters.deadlineTo) {
      filterError.value = 'Дата «с» не может быть позже даты «по».';
      return false;
    }
    filterError.value = '';
    const filters = Object.fromEntries(Object.entries(draftFilters).map(([key, value]) => [key, value.trim()]));
    Object.assign(draftFilters, filters);
    requested = { ...currentCriteria(), filters, page: REGISTRY_PAGINATION.DEFAULT_PAGE };
    return refresh();
  }

  function resetFilters() {
    Object.assign(draftFilters, emptyFilters());
    return applyFilters();
  }

  function changeSort(field) {
    if (!columns.some(column => column.key === field)) return false;
    const criteria = currentCriteria();
    const direction = criteria.sort.field === field && criteria.sort.direction === 'asc' ? 'desc' : 'asc';
    requested = { ...criteria, sort: { field, direction }, page: REGISTRY_PAGINATION.DEFAULT_PAGE };
    return refresh();
  }

  function setPage(value) {
    const next = Math.max(REGISTRY_PAGINATION.DEFAULT_PAGE, Math.min(pageCount.value, Math.trunc(Number(value)) || REGISTRY_PAGINATION.DEFAULT_PAGE));
    const criteria = currentCriteria();
    if (criteria.page === next) return false;
    requested = { ...criteria, page: next };
    return refresh();
  }

  function setPageSize(value) {
    if (!REGISTRY_PAGINATION.SIZES.includes(Number(value))) return false;
    requested = { ...currentCriteria(), pageSize: Number(value), page: REGISTRY_PAGINATION.DEFAULT_PAGE };
    return refresh();
  }

  return {
    currentQuery, invalidateList, resetList,
    draftFilters, appliedFilters, today, sort, page, pageSize, pageCount, items, documentTypes, total, loading,
    listError, filterError, hasAppliedFilters, filtersChanged, refresh, ensureLoaded, updateToday, applyFilters, resetFilters,
    changeSort, setPage, setPageSize,
  };
}
