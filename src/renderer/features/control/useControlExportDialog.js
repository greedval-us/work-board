import { computed, nextTick, onBeforeUnmount, useTemplateRef } from 'vue';
import { REGISTRY_REPORT_LABELS, REGISTRY_REPORT_TYPE } from '../../../shared/registry.js';

export function useControlExportDialog({ app, route, workspace, confirmation }) {
  const { ready, loading, exporting, listError, exportRecords } = workspace;
  const exportButton = useTemplateRef('exportButton');
  const exportDisabled = computed(() => !ready.value || loading.value || exporting.value || app.databaseSwitching);
  let disposed = false;
  onBeforeUnmount(() => { disposed = true; });

  async function chooseExportFormat() {
    if (exportDisabled.value) return;
    const generation = app.database?.generation;
    const path = route.fullPath;
    const isCurrent = () => !disposed && route.fullPath === path && app.database?.generation === generation;
    const overdue = REGISTRY_REPORT_TYPE.OVERDUE;
    const help = listError.value
      ? 'Для полного и краткого отчётов откройте вкладку «Таблица» и повторите загрузку списка.'
      : 'Полный и краткий отчёты учитывают применённые фильтры.';
    const choice = await confirmation.value.ask({ title: 'Формат отчёта Excel',
      message: `${help} Для отчёта «Просроченные контроли» проверяются все открытые записи раздела.`,
      choices: listError.value ? { [overdue]: REGISTRY_REPORT_LABELS[overdue] } : REGISTRY_REPORT_LABELS });
    if (choice === 'cancel' || !isCurrent()) return;
    await exportRecords(choice);
    await nextTick();
    if (isCurrent() && document.activeElement === document.body) exportButton.value?.focus({ preventScroll: true });
  }

  return { exportDisabled, chooseExportFormat };
}
