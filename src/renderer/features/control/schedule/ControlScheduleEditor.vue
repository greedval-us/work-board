<script setup>
import { useId, useTemplateRef } from 'vue';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-vue-next';
import { CONTROL_MARK_LIMIT } from '../../../../shared/controlSchedule.js';
import { DATE_LIMITS } from '../../../../shared/constants/dates.js';
import { formatDate } from '../../../../shared/dates.js';
import { moveMonth } from '../../../ui/calendarDates.js';
import { useControlScheduleEditor } from './useControlScheduleEditor.js';
import ControlScheduleSettings from './ControlScheduleSettings.vue';

const props = defineProps({
  controlDate: { type: String, default: '' },
  deadline: { type: String, default: '' },
  selectedDate: { type: String, default: '' },
  today: String,
  disabled: Boolean,
  closed: Boolean,
});
const schedule = defineModel({ type: Object, required: true });
const section = useTemplateRef('section');
const sectionId = useId();
const { settings, periods, preview, marks, moves, focusSelectedDate } = useControlScheduleEditor(schedule, props, section);

defineExpose({ focusSelectedDate });
</script>

<template>
  <section ref="section" class="control-schedule" :aria-labelledby="sectionId">
    <h3 :id="sectionId">Промежуточный контроль</h3>
    <ControlScheduleSettings :schedule="schedule" :settings="settings" :periods="periods" :disabled="props.disabled"
      :control-date="props.controlDate" :deadline="props.deadline" @show-month="preview.showMonth" />

    <div v-if="preview.visible" class="control-schedule-preview">
      <div class="control-schedule-month">
        <h4>Контрольные даты</h4>
        <div class="control-schedule-navigation">
          <button type="button" class="registry-button" aria-label="Предыдущий месяц"
            :disabled="preview.month === DATE_LIMITS.MIN.slice(0, 7)" @click="preview.showMonth(moveMonth(preview.month, -1))"><ChevronLeft :size="16" aria-hidden="true" /></button>
          <label class="registry-field">
            <span class="registry-visually-hidden">Месяц контрольных дат</span>
            <input type="month" :value="preview.month" :min="DATE_LIMITS.MIN.slice(0, 7)" :max="DATE_LIMITS.MAX.slice(0, 7)" @change="preview.selectMonth" @keydown.enter.prevent />
          </label>
          <button type="button" class="registry-button" aria-label="Следующий месяц"
            :disabled="preview.month === DATE_LIMITS.MAX.slice(0, 7)" @click="preview.showMonth(moveMonth(preview.month, 1))"><ChevronRight :size="16" aria-hidden="true" /></button>
        </div>
      </div>
      <p v-if="!preview.rows.length" class="registry-help control-schedule-empty">В этом месяце нет контрольных дат.</p>
      <ul v-else class="control-schedule-list" aria-label="Контрольные даты выбранного месяца">
        <li v-for="row in preview.rows" :key="row.date" :data-checkpoint-date="row.date">
          <div class="control-schedule-row">
            <component :is="row.canOpen ? 'button' : 'div'" class="control-schedule-row-details"
              :type="row.canOpen ? 'button' : undefined" :aria-expanded="row.canOpen ? preview.openDate === row.date : undefined"
              @click="row.canOpen && preview.toggleMark(row.date)">
              <time :datetime="row.date">{{ formatDate(row.date) }}</time>
              <span class="registry-status" :class="row.status.tone && `registry-tone-${row.status.tone}`">{{ row.status.label }}</span>
              <span v-if="row.mark && !row.scheduled" class="registry-help">Вне текущего графика</span>
              <span v-if="row.originalDate" class="registry-help">Перенесено с {{ formatDate(row.originalDate) }}</span>
              <ChevronDown v-if="row.canOpen" class="control-schedule-chevron" :size="15" aria-hidden="true" />
            </component>
            <button v-if="row.configured" type="button" class="registry-button control-schedule-remove"
              :aria-label="`Убрать дату ${formatDate(row.date)} из графика`" :disabled="props.disabled" @click="settings.removeCustomDate(row.date)"><X :size="15" aria-hidden="true" /></button>
          </div>
          <div v-if="row.canOpen && preview.openDate === row.date" class="control-schedule-editor">
            <template v-if="row.movable">
              <div class="control-schedule-reschedule">
                <label class="registry-field">
                  <span>Плановая дата контроля</span>
                  <input name="control-planned-date" type="date" :value="moves.plannedDate" :readonly="props.disabled"
                    v-bind="moves.plannedDateBounds"
                    @input="moves.updatePlannedDate($event.target.value)" @keydown.enter.prevent="moves.moveCheckpoint(row)" />
                </label>
                <button type="button" class="registry-button control-schedule-move" :disabled="props.disabled || !moves.plannedDate || moves.plannedDate === row.date"
                  @click="moves.moveCheckpoint(row)">Перенести</button>
                <button v-if="row.originalDate" type="button" class="registry-button control-schedule-cancel-move" :disabled="props.disabled"
                  @click="moves.cancelMove(row)">Отменить перенос</button>
              </div>
              <p class="registry-help">Изменится только эта дата. Остальной график сохранится.</p>
              <p v-if="row.originalDate && !moves.inControlPeriod(row.originalDate)" class="registry-help">
                Исходная дата вне периода контроля. При отмене переноса отметка сохранится в истории.
              </p>
              <p v-if="moves.error" class="control-schedule-error" role="alert">{{ moves.error }}</p>
            </template>
            <label class="registry-field control-schedule-actual-date">
              <span>Фактическая дата исполнения</span>
              <input name="control-actual-date" type="date" :readonly="props.disabled" :required="Boolean(marks.byDate.get(row.date)?.text.trim())"
                :value="marks.actualDateDraft(row).date" :min="DATE_LIMITS.MIN" :max="DATE_LIMITS.MAX"
                @input="marks.updateActualDate(row, $event.target.value)" />
            </label>
            <label class="registry-field control-schedule-mark">
              <span>Отметка об исполнении</span>
              <textarea rows="2" :readonly="props.disabled" :maxlength="CONTROL_MARK_LIMIT" :value="marks.byDate.get(row.date)?.text ?? ''"
                :aria-label="`Отметка об исполнении за ${formatDate(row.date)}`" @input="marks.updateMark(row, $event.target.value)" />
            </label>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.control-schedule { display: grid; min-width: 0; gap: 9px; margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border); }
.control-schedule h3 { margin: 0; font-size: calc(14px + var(--app-font-offset)); font-weight: 625; letter-spacing: -.025em; }
.control-schedule :deep(h4) { font-size: calc(12px + var(--app-font-offset)); font-weight: 600; }
.control-schedule-month, .control-schedule-row, .control-schedule-row-details { display: flex; align-items: center; gap: 8px; min-width: 0; }
.control-schedule-preview { min-width: 0; }
.control-schedule-month { justify-content: space-between; flex-wrap: wrap; margin-bottom: 8px; }
.control-schedule :deep(.control-schedule-navigation) { display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }
.control-schedule :deep(.control-schedule-navigation .registry-button),
.control-schedule :deep(.control-schedule-navigation input) { min-height: 29px; padding: 3px 6px; }
.control-schedule-empty { padding-block: 8px; }
.control-schedule-list { margin: 0; padding: 0; overflow: hidden; list-style: none; border: 1px solid var(--border); border-radius: 10px; background: var(--panel); }
.control-schedule-list li + li { border-top: 1px solid var(--border); }
.control-schedule-row { gap: 0; }
.control-schedule-row-details { flex: 1; flex-wrap: wrap; padding: 9px 10px; min-height: 36px; border: 0; color: var(--text); background: transparent; text-align: left; font-size: calc(12px + var(--app-font-offset)); }
.control-schedule-row-details time { font-variant-numeric: tabular-nums; }
button.control-schedule-row-details:hover, button.control-schedule-row-details[aria-expanded='true'] { background: var(--raised); }
button.control-schedule-row-details:focus-visible { outline-offset: -3px; }
.control-schedule-chevron { margin-left: auto; color: var(--muted); transition: transform var(--motion-fast) var(--motion-ease-out); }
[aria-expanded='true'] .control-schedule-chevron { transform: rotate(180deg); }
.control-schedule-row .control-schedule-remove { min-height: 32px; padding: 5px 7px; margin-right: 4px; border-color: transparent; color: var(--muted); }
.control-schedule-editor { display: grid; gap: 8px; padding: 10px 12px 12px; border-top: 1px solid var(--border); background: var(--grouped); animation: checkpoint-editor-enter var(--motion-page-enter) var(--motion-ease-out); }
@keyframes checkpoint-editor-enter {
  from { opacity: 0; transform: translateY(-3px); }
  to { opacity: 1; transform: none; }
}
.control-schedule-reschedule { display: flex; align-items: end; flex-wrap: wrap; gap: 8px; }
.control-schedule-reschedule .registry-field { flex: 1 1 190px; }
.control-schedule-reschedule .registry-button { min-height: 33px; }
.control-schedule-actual-date { max-width: 280px; }
.control-schedule-error { color: var(--error); font-size: calc(12px + var(--app-font-offset)); }
.control-schedule-mark textarea { min-height: 65px; }
</style>
