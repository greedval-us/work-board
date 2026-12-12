import { defineStore } from 'pinia';
import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import { useAppStore } from '../../../app/appStore.js';
import { createControlExport } from './export.js';
import { createControlList } from './list.js';
import { createControlRecords } from './records.js';

export function createControlStore({ storeId, app: suppliedApp, service, now = () => new Date(), closed = false, enabled = () => true, columns, persist, messages }) {
  return defineStore(storeId, () => {
    const app = suppliedApp ?? useAppStore();
    const ready = computed(() => Boolean(app.database?.ready && enabled(app)));
    const recordError = shallowRef('');
    const notice = shallowRef('');
    const unopenedExportPath = shallowRef(null);
    let active = true;
    let consumers = 0;
    let refreshQueued = false;

    const isCurrent = generation => active && ready.value && generation === app.database.generation;

    function showNotice(message, filePath = null) {
      notice.value = message;
      unopenedExportPath.value = filePath;
    }

    const { currentQuery, invalidateList, resetList, ...list } = createControlList({ app, service, now, closed, ready, columns, messages });
    const records = createControlRecords({ app, service, closed, ready, isCurrent, error: recordError, showNotice, persist, messages });
    const reports = createControlExport({ app, service, list, currentQuery, isCurrent, showNotice });
    const error = computed(() => list.listError.value || recordError.value || reports.exportError.value);

    function dismissActionErrors() {
      recordError.value = '';
      reports.exportError.value = '';
    }

    function acquire() {
      consumers++;
      void list.ensureLoaded();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        consumers--;
      };
    }

    function queueRefresh() {
      if (!consumers || refreshQueued) return;
      refreshQueued = true;
      queueMicrotask(() => {
        refreshQueued = false;
        if (active && consumers) void list.ensureLoaded();
      });
    }

    watch(() => app.workspaceLocked, locked => {
      if (!locked) queueRefresh();
      else if (list.loading.value) invalidateList();
    }, { flush: 'sync' });
    watch([() => app.database?.generation, ready, () => app.revision], ([generation, databaseReady], previous) => {
      invalidateList();
      records.cancelRecordRead();
      const databaseChanged = generation !== previous[0];
      if (databaseChanged || databaseReady !== previous[1]) {
        resetList({ databaseChanged });
        showNotice('');
        dismissActionErrors();
        records.clearMutationError();
      }
      queueRefresh();
    }, { flush: 'sync' });
    onScopeDispose(() => { active = false; });

    return { ...list, ...records, ...reports, acquire, ready, error, recordError, dismissActionErrors, notice, unopenedExportPath };
  });
}
