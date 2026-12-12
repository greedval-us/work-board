import { shallowRef, watch } from 'vue';
import { REGISTRY_REPORT_TYPE } from '../../../../shared/registry.js';
import { errorMessage } from '../../../infrastructure/errorMessage.js';

export function createControlExport({ app, service, list, currentQuery, isCurrent, showNotice }) {
  const exporting = shallowRef(false);
  const exportError = shallowRef('');
  const exportBlockedByList = shallowRef(false);
  watch(list.listError, () => { exportBlockedByList.value = false; }, { flush: 'sync' });

  function publishExport(result) {
    if (result.cancelled) {
      showNotice('Выгрузка отменена.');
      return false;
    }
    showNotice(`Выгружено записей: ${result.count}.`, result.opened === false ? result.filePath ?? '' : null);
    return true;
  }

  async function exportRecords(reportType = REGISTRY_REPORT_TYPE.FULL) {
    const generation = app.database?.generation;
    if (!isCurrent(generation) || exporting.value || app.databaseSwitching) return false;
    const overdue = reportType === REGISTRY_REPORT_TYPE.OVERDUE;
    if (!overdue && (list.loading.value || list.listError.value)) return false;
    exporting.value = true;
    exportError.value = '';
    showNotice('');
    try {
      // A checkpoint filter may need a fresh list after midnight. The overdue report is independent.
      if (!overdue && !await list.ensureLoaded()) {
        // The table may be hidden while exporting from the year calendar.
        if (isCurrent(generation)) exportBlockedByList.value = Boolean(list.listError.value);
        return false;
      }
      const request = overdue ? { generation } : currentQuery();
      if (!request || !isCurrent(generation) || app.databaseSwitching) return false;
      if (reportType !== REGISTRY_REPORT_TYPE.FULL) request.reportType = reportType;
      const result = await app.withOperation(() => service.export(request));
      return isCurrent(generation) && publishExport(result);
    } catch (cause) {
      if (isCurrent(generation)) exportError.value = errorMessage(cause, 'Не удалось выгрузить отчёт.');
      return false;
    } finally {
      exporting.value = false;
    }
  }

  return { exporting, exportError, exportBlockedByList, exportRecords };
}
