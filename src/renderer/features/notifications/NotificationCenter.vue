<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useId, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { isNavigationFailure, useRouter } from 'vue-router';
import { CheckCheck, RefreshCw, X } from 'lucide-vue-next';
import ActionIcon from '../../ui/ActionIcon.vue';
import { isPlanNotification } from '../../../shared/notificationReference.js';
import NotificationList from './NotificationList.vue';
import NotificationPopup from './NotificationPopup.vue';
import { notificationLocation } from './notificationLocation.js';
import { useAppStore } from '../../app/appStore.js';
import { useNotifications } from './useNotifications.js';
import { errorMessage } from '../../infrastructure/errorMessage.js';

const app = useAppStore();
const store = useNotifications();
const { items, today, unreadCount, loading, error, saving, popup } = storeToRefs(store);
const router = useRouter();
const center = useTemplateRef('center');
const bell = useTemplateRef('bell');
const panel = useTemplateRef('panel');
const panelId = useId();
const headingId = useId();
const open = shallowRef(false);
const navigating = shallowRef(false);
const actionError = shallowRef('');
let pendingSystemOpen = false;
const visibleCounts = shallowRef({});
const BADGE_LIMIT = 99;
const disabled = computed(() => !app.database?.ready || app.databaseSwitching || app.workspaceLocked);
const busy = computed(() => disabled.value || saving.value || navigating.value);
const badge = computed(() => unreadCount.value > BADGE_LIMIT ? `${BADGE_LIMIT}+` : String(unreadCount.value));
const bellLabel = computed(() => `${unreadCount.value ? `Уведомления: непрочитанных ${unreadCount.value}` : 'Уведомления'}${error.value || actionError.value ? '. Не удалось обновить уведомления' : ''}`);
const popupItems = computed(() => popup.value?.items ?? []);
const popupVisible = computed(() => !disabled.value && !open.value && popupItems.value.length > 0);
let navigationSequence = 0;

async function acknowledgePopup() {
  if (!popup.value || disabled.value) return;
  const generation = app.database?.generation;
  try { await store.dismissPopup(); }
  catch (cause) {
    if (generation === app.database?.generation) actionError.value = errorMessage(cause, 'Не удалось закрыть напоминание. Повторите попытку.');
  }
}

async function showPanel() {
  if (disabled.value) return;
  open.value = true;
  actionError.value = '';
  if (popup.value) void acknowledgePopup();
  await nextTick();
  if (open.value) panel.value?.focus();
}

function closePanel(restoreFocus = false) {
  if (!open.value) return;
  open.value = false;
  if (restoreFocus) nextTick(() => {
    if (!disabled.value && !document.activeElement?.closest?.('dialog[open]')) bell.value?.focus();
  });
}

function togglePanel() { return open.value ? closePanel(true) : showPanel(); }

async function openSystemPanel() {
  await nextTick();
  if (!pendingSystemOpen || disabled.value || document.querySelector?.('dialog[open]')) return;
  pendingSystemOpen = false;
  await showPanel();
}
watch(() => store.openRequest, () => { pendingSystemOpen = true; void openSystemPanel(); });

function closeIfOutside(event) {
  if (open.value && !center.value?.contains(event.target)) closePanel(false);
}

function escapePanel(event) {
  if (!open.value || event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  closePanel(true);
}

async function openItem(item) {
  if (busy.value || (isPlanNotification(item.kind) && !app.planningEnabled)) return;
  const generation = app.database?.generation;
  const notification = `${Date.now()}-${++navigationSequence}`;
  const target = notificationLocation(item, notification);
  if (!target) {
    actionError.value = 'Неизвестный тип уведомления.';
    return;
  }
  navigating.value = true;
  actionError.value = '';
  try {
    const result = await router.push(target);
    if (result === false || isNavigationFailure(result) || generation !== app.database?.generation) return;
    closePanel(false);
    await store.markRead(item);
  } catch (cause) {
    if (generation === app.database?.generation) actionError.value = errorMessage(cause, 'Не удалось открыть запись. Повторите попытку.');
  } finally { navigating.value = false; }
}

async function markAllRead() {
  if (busy.value) return;
  const generation = app.database?.generation;
  actionError.value = '';
  try { await store.markAllRead(); }
  catch (cause) {
    if (generation === app.database?.generation) actionError.value = errorMessage(cause, 'Не удалось отметить уведомления прочитанными.');
  }
}

watch([() => app.database?.generation, disabled], () => {
  closePanel(false);
  pendingSystemOpen = false;
  actionError.value = '';
  visibleCounts.value = {};
}, { flush: 'sync' });
onMounted(() => {
  document.addEventListener('pointerdown', closeIfOutside);
  document.addEventListener('focusin', closeIfOutside);
  document.addEventListener('keydown', escapePanel);
  document.addEventListener('close', openSystemPanel, true);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeIfOutside);
  document.removeEventListener('focusin', closeIfOutside);
  document.removeEventListener('keydown', escapePanel);
  document.removeEventListener('close', openSystemPanel, true);
});
</script>

<template>
  <div ref="center" class="notification-center">
    <button ref="bell" type="button" class="icon-button notification-bell" data-notification-action="toggle"
      :disabled="disabled" :aria-label="bellLabel" :title="bellLabel" :aria-expanded="open" :aria-controls="panelId"
      aria-haspopup="dialog" @click="togglePanel">
      <ActionIcon name="notify" :size="18" />
      <span v-if="unreadCount" class="notification-count" aria-hidden="true">{{ badge }}</span>
      <span v-if="error || actionError" class="notification-error-indicator" aria-hidden="true">!</span>
    </button>

    <section v-if="open" :id="panelId" ref="panel" class="notification-panel" data-notification-action="panel"
      role="dialog" :aria-labelledby="headingId" :aria-busy="loading || saving" tabindex="-1">
      <header class="notification-panel-heading">
        <div><h2 :id="headingId">Уведомления</h2><p>Сроки и промежуточный контроль</p></div>
        <button type="button" class="icon-button" aria-label="Закрыть уведомления" @click="closePanel(true)"><X :size="18" aria-hidden="true" /></button>
      </header>
      <div class="notification-panel-actions">
        <span>{{ unreadCount ? `Непрочитанных: ${unreadCount}` : 'Всё прочитано' }}</span>
        <button type="button" class="notification-text-button" :disabled="busy || !unreadCount" @click="markAllRead">
          <CheckCheck :size="15" aria-hidden="true" />Прочитать все
        </button>
      </div>
      <div v-if="error || actionError" class="notification-error" role="alert">
        <p>{{ error || actionError }}</p>
        <button v-if="error" type="button" class="notification-text-button" :disabled="loading || busy" @click="store.refresh()"><RefreshCw :size="14" aria-hidden="true" />Повторить</button>
      </div>
      <NotificationList v-model:visible-counts="visibleCounts" :panel-id="panelId" :items="items" :today="today"
        :loading="loading" :error="error" :busy="busy" :open-item="openItem" />
    </section>

    <NotificationPopup v-if="popupVisible" :items="popupItems" :today="today"
      @dismiss="acknowledgePopup" @show-list="showPanel" />
  </div>
</template>
