<script setup>
import { onBeforeRouteUpdate, useRoute } from 'vue-router';
import { CalendarDays, RefreshCw } from 'lucide-vue-next';
import ActionIcon from '../../ui/ActionIcon.vue';
import PageHeading from '../../ui/PageHeading.vue';
import MonthCalendar from './components/MonthCalendar.vue';
import CalendarDayLists from './components/CalendarDayLists.vue';
import TaskDialog from '../tasks/components/TaskDialog.vue';
import { useTaskDialogSession } from '../tasks/useTaskDialogSession.js';
import { useCalendar } from './useCalendar.js';
import { useCalendarTaskRoute } from './useCalendarTaskRoute.js';
import { useAppStore } from '../../app/appStore.js';
import './calendar.css';

const app = useAppStore();
const route = useRoute();
const calendar = useCalendar();
const {
  today, month, selectedDate, grid, instructions, tasks, checkpoints, plans, planCheckpoints, ready,
  monthLoading, dayLoading, monthError, dayError, taskError, busyTaskId,
} = calendar;
const session = useTaskDialogSession({
  app,
  newDate: () => selectedDate.value,
  onLocalAction: () => taskNavigation.cancelPending(),
  onMovedDate: calendar.selectDate,
});
const { editing, editor, newTask, editTask, closeTask } = session;
const taskNavigation = useCalendarTaskRoute({ app, route, calendar, session });
const { error: navigationError, loading: openingTask } = taskNavigation;

onBeforeRouteUpdate(taskNavigation.guardRouteUpdate);
</script>

<template>
  <section class="page calendar-page">
    <div class="calendar-page-heading">
      <PageHeading title="Календарь и задачи" />
      <button v-if="ready" class="calendar-button calendar-button-primary" :disabled="app.databaseSwitching" @click="newTask">
        <ActionIcon name="create" :size="17" /> Новая задача
      </button>
    </div>

    <div v-if="!ready" class="calendar-no-database">
      <span class="empty-icon"><CalendarDays :size="36" aria-hidden="true" /></span>
      <h2>Выберите базу данных</h2>
      <p>{{ app.database?.message || 'Создайте новую базу или откройте существующую, чтобы видеть сроки и сохранять задачи.' }}</p>
      <RouterLink class="calendar-button calendar-button-primary" :to="{ name: 'Settings' }">Открыть настройки</RouterLink>
    </div>

    <template v-else>
      <p v-if="openingTask" role="status">Открытие задачи…</p>
      <div v-if="monthError" class="calendar-alert" role="alert">
        <p>{{ monthError }}</p>
        <button class="calendar-button" @click="calendar.fetchMonth"><RefreshCw :size="15" aria-hidden="true" /> Повторить</button>
      </div>
      <div class="calendar-layout">
        <MonthCalendar
          :month="month" :days="grid" :selected-date="selectedDate" :today="today" :loading="monthLoading" :planning-enabled="app.planningEnabled"
          @change-month="calendar.changeMonth" @select-date="calendar.selectDate" @today="calendar.goToday"
        />
        <CalendarDayLists
          :date="selectedDate" :instructions="instructions" :tasks="tasks" :checkpoints="checkpoints" :today="today" :loading="dayLoading"
          :plans="plans" :plan-checkpoints="planCheckpoints"
          :error="dayError" :task-error="navigationError || taskError" :busy-task-id="busyTaskId" :disabled="app.databaseSwitching"
          @new-task="newTask" @open-task="editTask" @toggle-task="calendar.toggleTask" @retry="calendar.fetchDay"
        />
      </div>
    </template>

    <TaskDialog
      v-if="editing" :key="`${editing.generation}:${editing.task?.id ?? 'new'}:${editing.date}`" ref="editor" :task="editing.task" :date="editing.date" :generation="editing.generation"
      :save-task="calendar.saveTask" :remove-task="calendar.removeTask" :move-task-occurrence="calendar.moveTaskOccurrence" @close="closeTask"
    />
  </section>
</template>
