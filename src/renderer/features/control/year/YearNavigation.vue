<script setup>
import { computed } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { MAX_YEAR, MIN_YEAR } from '../../../../shared/dates.js';

const props = defineProps({
  year: { type: Number, required: true },
  today: { type: String, required: true },
});
const emit = defineEmits(['change-year']);
const currentYear = computed(() => Number(props.today.slice(0, 4)));
</script>

<template>
  <div class="control-year-navigation" role="group" aria-label="Выбор года">
    <button type="button" class="registry-button" aria-label="Предыдущий год" title="Предыдущий год"
      :disabled="year <= MIN_YEAR" @click="emit('change-year', year - 1)"><ChevronLeft :size="16" aria-hidden="true" /></button>
    <button type="button" class="registry-button" @click="emit('change-year', currentYear)">Текущий год</button>
    <button type="button" class="registry-button" aria-label="Следующий год" title="Следующий год"
      :disabled="year >= MAX_YEAR" @click="emit('change-year', year + 1)"><ChevronRight :size="16" aria-hidden="true" /></button>
  </div>
</template>

<style scoped>
.control-year-navigation { display: flex; align-items: center; gap: 3px; }
.control-year-navigation .registry-button { min-height: 28px; padding: 3px 7px; }
</style>
