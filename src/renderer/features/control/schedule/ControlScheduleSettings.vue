<script setup>
import { useId } from 'vue';
import { CONTROL_FREQUENCIES, CONTROL_WEEKDAY_LABELS } from '../../../../shared/controlSchedule.js';
import { DATE_LIMITS } from '../../../../shared/constants/dates.js';
import { formatDate } from '../../../../shared/dates.js';
import { CALENDAR_MONTHS } from '../../../ui/calendarLabels.js';

const props = defineProps({
  schedule: { type: Object, required: true },
  settings: { type: Object, required: true },
  periods: { type: Object, required: true },
  controlDate: { type: String, default: '' },
  deadline: { type: String, default: '' },
  disabled: Boolean,
});
const emit = defineEmits(['show-month']);
const dayHelpId = useId();
</script>

<template>
  <fieldset class="control-schedule-fields" :disabled="props.disabled">
    <label class="registry-field">
      <span>Периодичность</span>
      <select name="control-frequency" :value="schedule.frequency" @change="settings.selectFrequency($event.target.value)">
        <option v-for="(label, value) in CONTROL_FREQUENCIES" :key="value" :value="value">{{ label }}</option>
      </select>
    </label>
    <div v-if="settings.recurring" class="control-schedule-periods">
      <p v-if="!periods.visiblePeriods.length" class="registry-help">Укажите дату постановки на контроль и срок исполнения.</p>
      <template v-else>
        <h4>Даты по периодам</h4>
        <div class="control-schedule-period-fields">
          <label v-for="period in periods.visiblePeriods" :key="period.start" class="registry-field">
            <span>{{ period.label }}</span>
            <input name="control-period-date" type="date" :data-control-period="period.start" :value="period.date"
              :min="period.min" :max="period.max" @input="periods.changePeriodDate(period, $event.target)" @keydown.enter.prevent />
            <span v-if="period.multiple" class="registry-help">Есть несколько дат. Выберите одну для этого периода.</span>
          </label>
        </div>
        <div v-if="periods.canShowEarlierPeriods || periods.canShowLaterPeriods" class="control-schedule-navigation" aria-label="Страницы периодов">
          <button type="button" class="registry-button" :disabled="!periods.canShowEarlierPeriods" @click="periods.changePeriodPage(-1)">Предыдущие периоды</button>
          <button type="button" class="registry-button" :disabled="!periods.canShowLaterPeriods" @click="periods.changePeriodPage(1)">Следующие периоды</button>
        </div>
      </template>
      <ul v-if="periods.outsidePeriods.length" class="control-schedule-outside-periods">
        <li v-for="[start, date] in periods.outsidePeriods" :key="start" class="control-schedule-warning">
          Дата {{ formatDate(date) }} вне периода контроля.
          <button type="button" class="registry-inline-action" @click="periods.clearOutsidePeriod(start)">Убрать дату</button>
        </li>
      </ul>
    </div>
    <details v-if="settings.legacyRecurrence" class="control-schedule-legacy" :open="settings.invalidFirstDate || undefined">
      <summary>Параметры сохранённого графика</summary>
      <div class="control-schedule-fields"
        :class="{ 'control-schedule-fields-with-day': settings.weekly || settings.dayOfMonthSupported, 'control-schedule-fields-yearly': settings.yearly }">
        <label class="registry-field">
          <span>{{ settings.weekly || settings.dayOfMonthSupported ? 'Дата начала графика *' : 'Первая дата контроля *' }}</span>
          <input name="control-first-date" type="date" required :value="schedule.firstDate"
            :min="props.controlDate || DATE_LIMITS.MIN" :max="props.deadline || DATE_LIMITS.MAX" @input="settings.selectFirstDate($event.target.value)" />
        </label>
        <label v-if="settings.dayOfMonthSupported" class="registry-field control-schedule-day-of-month">
          <span>День месяца</span>
          <input name="control-day-of-month" type="number" min="1" max="31" step="1" inputmode="numeric"
            :value="schedule.dayOfMonth ?? ''" placeholder="Автоматически" :aria-describedby="dayHelpId"
            @change="settings.selectDayOfMonth($event.currentTarget)" @keydown.enter.esc="settings.selectDayOfMonth($event.currentTarget)" />
        </label>
        <label v-if="settings.yearly" class="registry-field">
          <span>Месяц</span>
          <select name="control-month-of-year" :value="schedule.monthOfYear ?? ''" :aria-describedby="dayHelpId"
            @change="settings.selectMonthOfYear($event.target.value)">
            <option value="">Автоматически</option>
            <option v-for="(label, index) in CALENDAR_MONTHS" :key="label" :value="index + 1">{{ label }}</option>
          </select>
        </label>
        <label v-if="settings.weekly" class="registry-field">
          <span>День недели</span>
          <select name="control-day-of-week" :value="schedule.dayOfWeek ?? ''" :aria-describedby="dayHelpId"
            @change="settings.selectDayOfWeek($event.target.value)">
            <option value="">Автоматически</option>
            <option v-for="(label, day) in CONTROL_WEEKDAY_LABELS" :key="day" :value="day">{{ label }}</option>
          </select>
        </label>
        <p v-if="settings.weekly || settings.dayOfMonthSupported" :id="dayHelpId" class="registry-help control-schedule-day-help">
          <template v-if="settings.yearly">При автоматическом выборе день и месяц берутся из даты начала. В коротком месяце используется последний день.</template>
          <template v-else-if="settings.weekly">При автоматическом выборе используется день недели из даты начала.</template>
          <template v-else>Без числа берётся день из даты начала. В коротком месяце используется последний день месяца.</template>
        </p>
      </div>
    </details>
    <p v-if="settings.invalidFirstDate" class="control-schedule-warning control-schedule-day-help">Укажите дату начала сохранённого графика в пределах периода контроля.</p>
    <div v-if="settings.custom" class="control-schedule-custom">
      <label class="registry-field">
        <span>Дата контроля</span>
        <input :ref="settings.setCustomDateInput" name="control-custom-date" type="date" :value="settings.customDate"
          :min="props.controlDate || DATE_LIMITS.MIN" :max="props.deadline || DATE_LIMITS.MAX"
          @input="settings.selectCustomDate($event.target.value)" @keydown.enter.prevent="settings.addCustomDate" />
      </label>
      <button type="button" class="registry-button" :disabled="!settings.canAddDate" @click="settings.addCustomDate">Добавить дату</button>
    </div>
  </fieldset>
  <p v-if="settings.duplicateDate" class="registry-help" role="status">Эта дата уже в графике.</p>
  <p v-else-if="settings.custom && !settings.configuredDates.size" class="registry-help">Добавьте даты промежуточного контроля.</p>
  <p v-if="settings.invalidCheckpointDate" class="control-schedule-warning">
    Дата {{ formatDate(settings.invalidCheckpointDate) }} вне периода контроля.
    <button type="button" class="registry-inline-action" @click="emit('show-month', settings.invalidCheckpointDate.slice(0, 7))">Показать дату</button>
  </p>
</template>

<style scoped>
.control-schedule-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr)); gap: 8px 10px; min-width: 0; border: 0; margin: 0; padding: 0; }
.control-schedule-fields-with-day { grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); }
.control-schedule-fields-yearly { grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr)); }
.control-schedule-day-of-month input { max-width: 10rem; }
.control-schedule-day-help { grid-column: 1 / -1; }
.control-schedule-custom { display: flex; align-items: end; flex-wrap: wrap; gap: 8px; min-width: 0; }
.control-schedule-custom label { flex: 1 1 130px; }
.control-schedule-periods, .control-schedule-legacy { grid-column: 1 / -1; min-width: 0; }
.control-schedule-periods { display: grid; gap: 8px; }
.control-schedule-period-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 125px), 1fr)); gap: 6px 8px; }
.control-schedule-period-fields .registry-help { font-weight: 400; }
.control-schedule-periods .control-schedule-navigation { flex-wrap: wrap; }
.control-schedule-outside-periods { margin: 0; padding: 0; list-style: none; }
.control-schedule-legacy summary { margin-bottom: 8px; cursor: pointer; color: var(--muted); font-size: calc(12px + var(--app-font-offset)); }
.control-schedule-custom .registry-button { min-height: 33px; }
.control-schedule-warning { color: var(--registry-warning); font-size: calc(12px + var(--app-font-offset)); }
</style>
