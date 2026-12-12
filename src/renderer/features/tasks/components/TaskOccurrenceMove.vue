<script setup>
import { computed, shallowRef } from 'vue';
import { DATE_LIMITS } from '../../../../shared/constants/dates.js';
import { formatDate } from '../../../../shared/dates.js';

const props = defineProps({
  occurrenceDate: { type: String, required: true },
  originalDate: String,
  busy: Boolean,
  dirty: Boolean,
});
const emit = defineEmits(['move']);
const moveDate = shallowRef(props.occurrenceDate);
const moveDisabled = computed(() => props.busy || props.dirty);
const canMove = computed(() => !moveDisabled.value && moveDate.value && moveDate.value !== props.occurrenceDate);

function requestMove() {
  if (canMove.value) emit('move', moveDate.value);
}
</script>

<template>
  <section class="calendar-occurrence-move" aria-labelledby="calendar-occurrence-move-title">
    <h3 id="calendar-occurrence-move-title">Перенос одного повторения</h3>
    <p class="calendar-recurrence-help">
      Текущая дата — <time :datetime="occurrenceDate">{{ formatDate(occurrenceDate) }}</time>.
      <template v-if="originalDate"> По графику — <time :datetime="originalDate">{{ formatDate(originalDate) }}</time>.</template>
    </p>
    <div class="calendar-custom-date">
      <label class="calendar-field">Новая дата повторения
        <input v-model="moveDate" name="task-move-date" type="date" :min="DATE_LIMITS.MIN" :max="DATE_LIMITS.MAX"
          :disabled="moveDisabled" :aria-describedby="dirty ? 'calendar-move-dirty-help' : undefined" @keydown.enter.prevent="requestMove" />
      </label>
      <button type="button" class="calendar-button calendar-move-occurrence-button" :disabled="!canMove" @click="requestMove">Перенести</button>
    </div>
    <p v-if="dirty" id="calendar-move-dirty-help" class="calendar-recurrence-help">Сохраните изменения карточки, чтобы перенести повторение.</p>
  </section>
</template>
