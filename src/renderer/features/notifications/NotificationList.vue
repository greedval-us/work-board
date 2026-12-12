<script setup>
import { computed } from 'vue';
import { ArrowUpRight } from 'lucide-vue-next';
import ActionIcon from '../../ui/ActionIcon.vue';
import { formatDate } from '../../../shared/dates.js';
import { notificationKey, notificationTitle } from '../../../shared/notificationReference.js';
import { groupNotifications, NOTIFICATION_GROUP_SIZE, UPCOMING_DEADLINES } from './notificationGroups.js';

const props = defineProps({
  panelId: { type: String, required: true },
  items: { type: Array, required: true },
  today: { type: String, required: true },
  loading: Boolean,
  error: String,
  busy: Boolean,
  openItem: { type: Function, required: true },
});
const visibleCounts = defineModel('visibleCounts', { type: Object, required: true });
const kinds = { instruction: 'Указание', task: 'Задача', checkpoint: 'Промежуточный контроль',
  plan: 'План', planCheckpoint: 'Промежуточный контроль плана' };
const groups = computed(() => groupNotifications(props.items, props.today).map(group => ({
  ...group, visible: group.items.slice(0, visibleCounts.value[group.key] ?? NOTIFICATION_GROUP_SIZE),
})));

function showMore(group) {
  visibleCounts.value = { ...visibleCounts.value, [group.key]: group.visible.length + NOTIFICATION_GROUP_SIZE };
}
</script>

<template>
  <div class="notification-panel-content">
    <p v-if="loading && !items.length" class="notification-empty" role="status">Загружаем уведомления…</p>
    <div v-else-if="!items.length && !error" class="notification-empty">
      <ActionIcon name="notify" :size="25" /><h3>Ближайших напоминаний нет</h3><p>Здесь появятся незавершённые записи со сроком {{ UPCOMING_DEADLINES.toLowerCase() }}, сегодня или ранее.</p>
    </div>
    <template v-else-if="items.length">
      <section v-for="group in groups" :key="group.key" class="notification-group" :aria-labelledby="`${panelId}-${group.key}`">
        <h3 :id="`${panelId}-${group.key}`">{{ group.title }}<span>{{ group.items.length }}</span></h3>
        <ul class="notification-list">
          <li v-for="item in group.visible" :key="notificationKey(item)" :class="{ 'notification-unread': item.unread }">
            <button type="button" class="notification-record" data-notification-action="open-item" :disabled="busy" @click="openItem(item)">
              <span class="notification-record-heading"><span>{{ kinds[item.kind] }}<template v-if="item.instructionNumber"> · № {{ item.instructionNumber }}</template></span><ArrowUpRight :size="14" aria-hidden="true" /></span>
              <strong>{{ notificationTitle(item) }}</strong>
              <span class="notification-record-meta"><span class="notification-urgency" :class="`notification-${group.key}`">{{ group.title }}</span><time :datetime="item.date">{{ formatDate(item.date) }}</time><span v-if="item.unread" class="notification-unread-label">Не прочитано</span></span>
            </button>
          </li>
        </ul>
        <button v-if="group.visible.length < group.items.length" type="button" class="notification-show-more" data-notification-action="show-more" @click="showMore(group)">Показать ещё · {{ group.visible.length }} из {{ group.items.length }}</button>
      </section>
    </template>
  </div>
</template>
