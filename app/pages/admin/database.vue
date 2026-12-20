<template>
  <AppShell :title="$t('database.title')">
    <h1>{{ $t("database.title") }}</h1>
    <p class="subtitle">{{ $t("database.description") }}</p>
    <VAlert v-if="!isAdmin" type="warning" class="mt-4">
      {{ $t("database.denied") }}
    </VAlert>
    <template v-else>
      <VAlert v-if="failed" type="error" class="mt-4">
        {{ $t("database.error") }}
      </VAlert>
      <div class="controls">
        <VSelect
          v-model="selected"
          :items="tables"
          :label="$t('database.table')"
          :disabled="loading || !tables.length"
          hide-details
          density="compact"
        />
        <VBtn :disabled="loading" @click="load">
          {{ $t("database.refresh") }}
        </VBtn>
      </div>
      <div v-if="loading" role="status" class="mt-4">
        {{ $t("database.loading") }}
      </div>
      <VTable v-else-if="columns.length" class="mt-4">
        <thead>
          <tr>
            <th v-for="column in columns" :key="column">{{ column }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in rows" :key="index">
            <td v-for="column in columns" :key="column">
              {{ row[column] ?? "—" }}
            </td>
          </tr>
        </tbody>
      </VTable>
      <p v-if="!loading && columns.length && !rows.length" class="mt-4">
        {{ $t("database.empty") }}
      </p>
      <div v-if="selected" class="controls">
        <VBtn :disabled="loading || offset === 0" @click="changePage(-1)">
          {{ $t("database.previous") }}
        </VBtn>
        <span
          >{{ $t("database.page") }}
          {{ Math.floor(offset / pageSize) + 1 }}</span
        >
        <VBtn :disabled="loading || !hasMore" @click="changePage(1)">
          {{ $t("database.next") }}
        </VBtn>
      </div>
    </template>
  </AppShell>
</template>

<script setup lang="ts">
import type { SessionUser } from "~/lib/auth";

type ViewerResponse = {
  tables: string[];
  columns?: string[];
  rows?: Record<string, string | null>[];
  hasMore?: boolean;
};

const { t } = useI18n();
useHead({ title: () => t("database.title") });
useResponseHeader("Cache-Control").value = "no-store";
const user = useState<SessionUser | null>("session-user", () => null);
const isAdmin = computed(() => user.value?.role === "admin");
const tables = ref<string[]>([]);
const selected = ref<string | null>(null);
const columns = ref<string[]>([]);
const rows = ref<Record<string, string | null>[]>([]);
const pageSize = 25;
const offset = ref(0);
const hasMore = ref(false);
const loading = ref(false);
const failed = ref(false);

async function load() {
  if (!isAdmin.value || loading.value) return;
  loading.value = true;
  failed.value = false;
  let firstTable: string | undefined;
  try {
    const data = await $fetch<ViewerResponse>("/api/admin/database", {
      query: selected.value
        ? { table: selected.value, limit: pageSize, offset: offset.value }
        : {},
    });
    tables.value = data.tables;
    columns.value = data.columns ?? [];
    rows.value = data.rows ?? [];
    hasMore.value = data.hasMore ?? false;
    if (!selected.value) firstTable = tables.value[0];
  } catch {
    columns.value = [];
    rows.value = [];
    hasMore.value = false;
    failed.value = true;
  } finally {
    loading.value = false;
  }
  if (firstTable && !selected.value) selected.value = firstTable;
}

watch(selected, () => {
  offset.value = 0;
  void load();
});
function changePage(direction: number) {
  offset.value += direction * pageSize;
  void load();
}
onMounted(() => {
  if (isAdmin.value) void load();
});
</script>

<style scoped>
.controls {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 20px;
}
.controls :deep(.v-select) {
  max-width: 420px;
}
:deep(.v-table__wrapper) {
  overflow-x: auto;
}
td {
  overflow-wrap: anywhere;
  min-width: 100px;
}
</style>
