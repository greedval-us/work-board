<script setup>
import { computed, defineAsyncComponent, shallowRef, useTemplateRef } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { Archive, CalendarDays, Columns3, RefreshCw, SearchX, Table2 } from 'lucide-vue-next';
import ActionIcon from '../../ui/ActionIcon.vue';
import registryFolder from '../../assets/registry-folder.webp';
import { normalizeSearch } from '../../../shared/registry.js';
import { useAppStore } from '../../app/appStore.js';
import PageHeading from '../../ui/PageHeading.vue';
import ConfirmDialog from '../../ui/ConfirmDialog.vue';
import ExportOpenWarning from '../../ui/ExportOpenWarning.vue';
import { useDayClock } from '../../ui/useDayClock.js';
import ControlFilters from './components/ControlFilters.vue';
import ControlPagination from './components/ControlPagination.vue';
import ControlTable from './components/ControlTable.vue';
import { useControlEditor } from './useControlEditor.js';
import { useControlExportDialog } from './useControlExportDialog.js';
import './control.css';

const ControlYearCalendar = defineAsyncComponent(() => import('./year/ControlYearCalendar.vue'));
const props = defineProps({
  sectionTitle: { type: String, required: true }, closed: Boolean, yearCalendar: { type: Object, required: true },
  useWorkspace: { type: Function, required: true }, recordDialog: { type: Object, required: true },
  columns: { type: Array, required: true }, labels: { type: Object, required: true }, groupRows: Function,
});
const app = useAppStore();
const choosingDatabase = computed(() => app.loading || app.databaseSwitching || app.pendingOperations > 0);
const route = useRoute();
const confirmation = useTemplateRef('confirmation');
const wideColumns = shallowRef(false);
const workspace = props.useWorkspace();
const {
  draftFilters, appliedFilters, sort, page, pageSize, pageCount, items, documentTypes, total, loading,
  saving, deleting, closingControl, exporting, opening, listError, recordError, exportError, exportBlockedByList, filterError,
  formError, notice, unopenedExportPath, selected, selectedCheckpoint, ready, canMutate, today,
  hasAppliedFilters, filtersChanged, refresh, applyFilters, resetFilters, changeSort, updateToday,
  setPage, setPageSize, closeRecord, createRecord, openRecord, saveRecord, removeRecord, dismissActionErrors,
} = workspace;
const dialogContext = { app, route, workspace, labels: props.labels, confirmation };
const { displayedRecord, displayedKey, canEdit, canCloseFromList, closeControlFromList,
  closeControlFromCard, requestClose } = useControlEditor(dialogContext);
const { exportDisabled, chooseExportFormat } = useControlExportDialog(dialogContext);
const filterDocumentTypes = computed(() => {
  const labels = [...documentTypes.value, ...app.registryOptions.documentType, draftFilters.documentType];
  const distinct = new Map(labels.filter(Boolean).map(label => [normalizeSearch(label), label]));
  return [...distinct.values()].sort((left, right) => left.localeCompare(right, 'ru'));
});

useDayClock(() => updateToday(), { startOnMount: true, visibility: true, midnightGraceMs: 100 });

defineExpose({ requestClose });
</script>

<template>
  <section class="page registry-page">
    <div class="registry-workspace">
      <div class="registry-toolbar">
        <PageHeading :title="sectionTitle" />
        <div v-if="ready" class="registry-actions">
          <button ref="exportButton" class="registry-button" type="button" aria-haspopup="dialog" :disabled="exportDisabled" @click="chooseExportFormat"><ActionIcon name="export" :size="15" />{{ exporting ? 'Выгрузка…' : 'Выгрузить Excel' }}</button>
          <button v-if="!props.closed" class="registry-button registry-button-primary" type="button" :disabled="!canMutate" @click="createRecord"><ActionIcon name="create" :size="16" />{{ labels.add }}</button>
        </div>
      </div>
      <div v-if="ready" class="control-views">
        <slot name="views" />
        <div class="control-scope-switch" role="group" aria-label="Представление контроля">
          <button type="button" class="registry-inline-action" :aria-pressed="!yearCalendar.visible" @click="yearCalendar.show(false)"><Table2 :size="15" aria-hidden="true" />Таблица</button>
          <button type="button" class="registry-inline-action" :aria-pressed="yearCalendar.visible" @click="yearCalendar.show(true)"><CalendarDays :size="15" aria-hidden="true" />Годовой календарь</button>
        </div>
      </div>
      <div v-if="!ready" class="registry-no-database">
        <section class="registry-setup" aria-labelledby="registry-setup-title">
          <div class="registry-setup-visual">
            <img class="registry-setup-art" :src="registryFolder" alt="" draggable="false" />
          </div>
          <div class="registry-setup-content">
            <h2 id="registry-setup-title">Выберите базу данных</h2>
            <p>{{ app.database?.message || 'Создайте базу данных или откройте существующий файл.' }}</p>
            <RouterLink v-if="app.database?.message" class="registry-setup-link" to="/settings">Настройки хранилища</RouterLink>
          </div>
          <div class="registry-setup-footer">
            <p v-if="app.databaseSwitching" class="registry-setup-note" role="status">Выбор базы данных…</p>
            <div class="registry-actions">
              <button class="registry-button registry-button-primary" type="button" :disabled="choosingDatabase" @click="app.selectDatabase('create')">
                <ActionIcon name="create" :size="16" />Создать базу
              </button>
              <button class="registry-button" type="button" :disabled="choosingDatabase" @click="app.selectDatabase('open')">
                <ActionIcon name="open" :size="16" />Открыть базу
              </button>
            </div>
          </div>
        </section>
      </div>
      <template v-else>
        <section class="registry-results" :aria-label="sectionTitle">
          <div v-if="!yearCalendar.visible" class="registry-results-heading">
            <h2 ref="resultsHeading" tabindex="-1">{{ hasAppliedFilters ? labels.found : labels.count }} <span class="registry-count">{{ total }}</span></h2>
            <ControlFilters :all-label="labels.all" :filters="draftFilters" :applied-filters="appliedFilters" :document-types="filterDocumentTypes" :closed="props.closed" :disabled="app.databaseSwitching" :changed="filtersChanged" :error="filterError" @update="({ field, value }) => draftFilters[field] = value" @apply="applyFilters" @reset="resetFilters" />
            <button v-if="items.length" type="button" class="registry-inline-action registry-column-toggle" :aria-pressed="wideColumns" :aria-label="wideColumns ? 'Уместить столбцы в ширину окна' : 'Показать все столбцы в полной ширине'" :title="wideColumns ? 'Уместить столбцы в ширину окна' : 'Показать все столбцы в полной ширине'" @click="wideColumns = !wideColumns"><Columns3 :size="15" aria-hidden="true" /><span>{{ wideColumns ? 'По ширине окна' : 'Все столбцы' }}</span></button>
          </div>
          <div v-if="listError && (!yearCalendar.visible || exportBlockedByList)" class="registry-status-slot registry-error-banner" role="alert">
            <span :title="listError">{{ listError }}</span>
            <button type="button" class="registry-inline-action" :disabled="loading" @click="refresh"><RefreshCw :size="12" aria-hidden="true" />Повторить</button>
          </div>
          <div v-if="recordError || exportError" class="registry-status-slot registry-error-banner" role="alert">
            <span v-if="recordError" :title="recordError">{{ recordError }}</span>
            <span v-if="exportError" :title="exportError">{{ exportError }}</span>
            <button type="button" class="registry-inline-action" @click="dismissActionErrors">Закрыть</button>
          </div>
          <div v-else-if="!yearCalendar.visible && loading || opening" class="registry-status-slot">
            <span class="registry-help" role="status">{{ loading ? 'Загрузка…' : 'Открытие карточки…' }}</span>
          </div>
          <div v-else-if="notice && unopenedExportPath === null" class="registry-status-slot">
            <p class="registry-notice" role="status">{{ notice }}</p>
          </div>
          <ExportOpenWarning v-if="unopenedExportPath !== null" :message="`${notice} Файл сохранён.`" :file-path="unopenedExportPath" />
          <ControlYearCalendar v-if="yearCalendar.visible" :year="yearCalendar.year" :events="yearCalendar.events" :today="today"
            :planning="yearCalendar.planning" :closed="props.closed" :loading="yearCalendar.loading" :error="yearCalendar.error"
            @change-year="yearCalendar.selectYear" @retry="yearCalendar.retry" @open-record="openRecord" />
          <ControlTable v-else-if="items.length" :columns="columns" :group-rows="groupRows" :items="items" :sort="sort" :loading="loading" :wide="wideColumns" :today="today"
            :closed="props.closed" :section-title="sectionTitle" :can-close-control="canCloseFromList"
            @sort="changeSort" @open="openRecord" @close-control="closeControlFromList">
            <template #after-title="row"><slot name="after-title" v-bind="row" /></template>
          </ControlTable>
          <div v-else-if="loading" class="registry-empty registry-empty-results" role="status"><RefreshCw :size="28" class="registry-loading-icon" aria-hidden="true" /><h2>Загрузка…</h2></div>
          <div v-else class="registry-empty registry-empty-results">
            <span v-if="listError || hasAppliedFilters || props.closed" class="registry-empty-symbol"><component :is="listError ? RefreshCw : hasAppliedFilters ? SearchX : Archive" :size="26" :stroke-width="1.6" aria-hidden="true" /></span>
            <img v-else-if="app.appearanceStyle === 'standard'" class="registry-empty-art" :src="registryFolder" alt="" draggable="false" />
            <span v-else class="registry-empty-art registry-theme-art" aria-hidden="true" />
            <h2>{{ listError ? labels.unavailable : hasAppliedFilters ? labels.noResults : props.closed ? labels.emptyClosed : labels.empty }}</h2>
            <p>{{ listError ? 'Повторите загрузку списка.' : hasAppliedFilters ? 'Измените условия фильтров или сбросьте их.' : props.closed ? labels.closedHelp : labels.emptyHelp }}</p>
            <button v-if="listError" type="button" class="registry-button" @click="refresh">Повторить загрузку</button>
            <button v-else-if="hasAppliedFilters" type="button" class="registry-button" @click="resetFilters">Сбросить фильтры</button>
            <button v-else-if="!props.closed" type="button" class="registry-button registry-button-primary" :disabled="!canMutate" @click="createRecord">{{ labels.add }}</button>
          </div>
          <ControlPagination v-if="total && !yearCalendar.visible" :unit="labels.pageUnit" :page="page" :page-size="pageSize" :page-count="pageCount" :total="total" :disabled="loading || app.databaseSwitching" @page="setPage" @page-size="setPageSize" />
        </section>
      </template>
      <component :is="recordDialog" v-if="displayedRecord" :key="displayedKey" ref="editor" :record="displayedRecord" :selected-checkpoint="selectedCheckpoint"
        :saving="saving" :deleting="deleting" :closing-control="closingControl" :error="formError" :closing="!selected"
        :can-edit="canEdit"
        :save-record="saveRecord" :delete-record="removeRecord" :close-control="props.closed ? null : closeControlFromCard" @close="closeRecord" />
      <ConfirmDialog ref="confirmation" />
    </div>
  </section>
</template>
