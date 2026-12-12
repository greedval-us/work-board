import { defineStore } from 'pinia';
import { computed, onScopeDispose, reactive, shallowRef, watch } from 'vue';
import { localDate } from '../../../shared/registry.js';
import { emptyAnalyticsFilters, normalizeAnalyticsFilters } from '../../../shared/analytics.js';
import { analyticsService, planningAnalyticsService } from './AnalyticsService.js';
import { errorMessage } from '../../infrastructure/errorMessage.js';
import { createRequestChannel } from '../../infrastructure/requestScope.js';
import { useAppStore } from '../../app/appStore.js';
import { ANALYTICS_PERIODS, applyAnalyticsPeriod, initialAnalyticsFilters } from './analyticsFilters.js';

export function createAnalyticsStore({ getApp = useAppStore, planning = false,
  service = planning ? planningAnalyticsService : analyticsService, initialDate = localDate } = {}) {
  return defineStore(planning ? 'planningAnalytics' : 'analytics', () => {
    const app = getApp();
    let day = initialDate();
    const activePeriod = shallowRef(planning ? ANALYTICS_PERIODS.ALL : ANALYTICS_PERIODS.MONTH);
    const initial = planning ? emptyAnalyticsFilters() : initialAnalyticsFilters(day);
    const draftFilters = reactive({ ...initial }); const appliedFilters = shallowRef({ ...initial });
    const data = shallowRef(null); const loading = shallowRef(false); const error = shallowRef(''); const filterError = shallowRef('');
    const executorOptions = shallowRef([]);
    const ready = computed(() => Boolean(app.database?.ready && (!planning || app.planningEnabled)));
    const filtersChanged = computed(() => JSON.stringify(draftFilters) !== JSON.stringify(appliedFilters.value));
    const requests = createRequestChannel();
    let loadedKey; let consumers = 0;
    let page = 1;
    const keyFor = () => JSON.stringify([app.database?.generation, app.revision, day, appliedFilters.value, page]);

    function syncDay() {
      const today = initialDate();
      if (day === today) return;
      day = today;
      // Manual ranges stay fixed. Advance a preset without overwriting an unfinished edit.
      if (!activePeriod.value) return;
      const previous = appliedFilters.value;
      const next = applyAnalyticsPeriod(previous, activePeriod.value, day);
      if (previous.from === draftFilters.from && previous.to === draftFilters.to) {
        Object.assign(draftFilters, { from: next.from, to: next.to });
      }
      appliedFilters.value = next;
    }

    function refreshDay() {
      if (initialDate() !== day) return refresh();
    }

    function prepareRefresh({ key, pending, force, keepData }) {
      const cached = loadedKey === key && data.value !== null;
      error.value = '';
      loading.value = force || pending || !cached;
      if (loading.value && !keepData && !(pending && cached)) data.value = null;
      return loading.value;
    }

    async function refresh({ force = false, keepData = false } = {}) {
      if (app.workspaceLocked) return false;
      syncDay();
      if (!ready.value) { requests.invalidate(); data.value = null; loading.value = false; return Promise.resolve(false); }
      const key = keyFor();
      const pending = requests.hasPending(key);
      const ticket = requests.issue(key);
      if (!prepareRefresh({ key, pending, force, keepData })) return true;
      const request = { filters: { ...appliedFilters.value }, generation: app.database.generation, page };
      const matchesSelection = () => ready.value && keyFor() === key;
      try {
        const published = await requests.run(key, async accepts => {
          if (!accepts() || !matchesSelection()) return false;
          const result = await service.summary(request);
          if (!result || !accepts() || !matchesSelection()) return false;
          const details = planning ? result.plans : result.instructions;
          if (details) page = details.page;
          loadedKey = keyFor();
          executorOptions.value = result.executorOptions ?? executorOptions.value;
          data.value = result;
          return true;
        });
        return published && ticket.isCurrent();
      } catch (cause) {
        if (ticket.isCurrent() && matchesSelection()) error.value = errorMessage(cause, 'Не удалось загрузить аналитику.');
        return false;
      } finally {
        // The accepted response can clamp the requested page and change the key.
        if (ticket.isCurrent()) loading.value = false;
      }
    }
    function applyFilters(period = null) {
      try {
        const filters = normalizeAnalyticsFilters(draftFilters); filterError.value = '';
        activePeriod.value = period;
        Object.assign(draftFilters, filters); appliedFilters.value = filters;
        page = 1;
        return refresh();
      } catch (cause) { filterError.value = errorMessage(cause); return Promise.resolve(false); }
    }
    function applyPeriod(period) {
      Object.assign(draftFilters, applyAnalyticsPeriod(draftFilters, period, initialDate()));
      return applyFilters(period);
    }
    function resetFilters() { Object.assign(draftFilters, emptyAnalyticsFilters()); return applyFilters(ANALYTICS_PERIODS.ALL); }
    function selectExecutor(key) {
      if (typeof key !== 'string') return Promise.resolve(false);
      draftFilters.executor = key;
      appliedFilters.value = { ...appliedFilters.value, executor: key };
      page = 1;
      return refresh();
    }
    function setPage(value) {
      if (!appliedFilters.value.executor || !Number.isSafeInteger(value) || value < 1) return Promise.resolve(false);
      page = value;
      return refresh({ keepData: true });
    }
    function acquire() { consumers++; void refresh(); let released = false; return () => { if (!released) { consumers--; released = true; } }; }

    function invalidateRead() {
      requests.invalidate();
      loadedKey = undefined;
      loading.value = false;
    }

    // A lock pauses reads without resetting the executor, page or draft.
    watch(() => app.workspaceLocked, locked => {
      if (locked && loading.value) invalidateRead();
      if (!locked && consumers) void refresh();
    }, { flush: 'sync' });
    watch([() => app.database?.generation, ready, () => app.revision], ([generation, databaseReady], [previousGeneration, previousReady]) => {
      invalidateRead();
      data.value = null;
      error.value = '';
      if (generation !== previousGeneration || databaseReady !== previousReady) {
        draftFilters.executor = '';
        appliedFilters.value = { ...appliedFilters.value, executor: '' };
        page = 1;
        executorOptions.value = [];
      }
      if (consumers > 0) void refresh();
    }, { flush: 'sync' });
    onScopeDispose(() => requests.dispose());
    return {
      draftFilters, appliedFilters, data, executorOptions, loading, error, filterError, ready, filtersChanged,
      activePeriod, refresh, refreshDay, applyPeriod, applyFilters, resetFilters, selectExecutor, setPage, acquire,
    };
  });
}
export const useAnalyticsStore = createAnalyticsStore();
export const usePlanningAnalyticsStore = createAnalyticsStore({ planning: true });
