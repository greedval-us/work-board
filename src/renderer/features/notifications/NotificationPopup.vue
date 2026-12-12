<script setup>
import { computed, useId } from 'vue';
import { ArrowUpRight, X } from 'lucide-vue-next';
import ActionIcon from '../../ui/ActionIcon.vue';
import { notificationKey, notificationTitle } from '../../../shared/notificationReference.js';
import { groupNotifications } from './notificationGroups.js';

const props = defineProps({
  items: { type: Array, required: true },
  today: { type: String, required: true },
});
const emit = defineEmits(['dismiss', 'show-list']);
const headingId = useId();
const TITLE_LIMIT = 2;
const summary = computed(() => groupNotifications(props.items, props.today)
  .map(group => `${group.title}: ${group.items.length}`).join(' · '));
</script>

<template>
  <section class="notification-popup" :aria-labelledby="headingId">
    <header>
      <span class="notification-popup-icon"><ActionIcon name="notify" :size="19" /></span>
      <h2 :id="headingId">Напоминания о сроках</h2>
      <button type="button" class="icon-button" aria-label="Закрыть напоминание" @click="emit('dismiss')">
        <X :size="16" aria-hidden="true" />
      </button>
    </header>
    <p class="notification-popup-summary" role="status">{{ summary }}</p>
    <ul class="notification-popup-titles">
      <li v-for="item in items.slice(0, TITLE_LIMIT)" :key="notificationKey(item)">{{ notificationTitle(item) }}</li>
    </ul>
    <footer class="notification-popup-footer">
      <p v-if="items.length > TITLE_LIMIT" class="notification-popup-more">И ещё {{ items.length - TITLE_LIMIT }}</p>
      <button type="button" class="notification-open-list" data-notification-action="show-list" @click="emit('show-list')">
        Открыть уведомления <ArrowUpRight :size="14" aria-hidden="true" />
      </button>
    </footer>
  </section>
</template>
