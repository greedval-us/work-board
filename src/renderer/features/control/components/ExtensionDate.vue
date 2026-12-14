<script setup>
import { nextTick, shallowRef, useTemplateRef } from 'vue';
import { CalendarPlus } from 'lucide-vue-next';
import { formatDate } from '../../../../shared/registry.js';

const date = defineModel({ type: String, required: true });
const props = defineProps({ min: String });
const editing = shallowRef(false);
const input = useTemplateRef('input');

async function open() {
  editing.value = true;
  await nextTick();
  input.value?.focus();
}
</script>

<template>
  <input v-if="editing" ref="input" v-model="date" name="extendedUntil" type="date" :min="props.min || undefined" />
  <button v-else type="button" class="registry-button registry-extension-open"
    :aria-label="date ? `Открыть поле «Продлён до», ${formatDate(date)}` : 'Открыть поле «Продлён до»'" @click="open">
    <time v-if="date" :datetime="date">{{ formatDate(date) }}</time>
    <CalendarPlus v-else :size="15" aria-hidden="true" />
    Открыть
  </button>
</template>

<style scoped>
.registry-extension-open { flex-wrap: wrap; }
</style>
