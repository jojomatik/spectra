<template>
  <v-card variant="outlined" class="panel">
    <div class="panel-heading">
      <div>
        <h2>{{ $t("ui.buildActivity") }}</h2>
        <div class="small muted" style="margin-top: 5px">
          {{ $t("ui.buildActivityDesc") }}
        </div>
      </div>
      <v-btn
        v-if="selected.length"
        variant="text"
        class="button-primary"
        :disabled="busy"
        @click="approveSelected"
      >
        {{ $t("ui.approveSelected", { count: selected.length }) }}
      </v-btn>
    </div>
    <v-alert
      v-if="message"
      type="error"
      variant="tonal"
      class="error-message"
      role="alert"
      style="margin: 16px"
    >
      {{ message }}
    </v-alert>
    <div v-if="!builds.length" class="empty">
      {{ $t("ui.noBuilds") }}
    </div>
    <div v-else class="table-wrap">
      <v-table>
        <thead>
          <tr>
            <th>
              <v-checkbox
                density="compact"
                hide-details
                :aria-label="$t('ui.selectAll')"
                :model-value="allSelected"
                :disabled="!reviewable.length"
                @update:model-value="toggleAll"
              />
            </th>
            <th>{{ $t("ui.build") }}</th>
            <th>{{ $t("ui.project") }}</th>
            <th>{{ $t("ui.branch") }}</th>
            <th>{{ $t("ui.status") }}</th>
            <th>{{ $t("ui.createdColumn") }}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="build in builds" :key="build.id">
            <td>
              <v-checkbox
                v-model="selected"
                density="compact"
                hide-details
                :value="build.id"
                :disabled="
                  !['changed', 'rejected'].includes(build.status) || busy
                "
                :aria-label="$t('ui.selectBuild', { id: build.id })"
              />
            </td>
            <td>
              <NuxtLink class="link" :to="localePath(`/builds/${build.id}`)">{{
                build.repository || $t("ui.build")
              }}</NuxtLink>
              <div class="small muted mono" style="margin-top: 4px">
                {{ build.commit?.slice(0, 8) || "—" }}
              </div>
            </td>
            <td>{{ projectName(build.projectId) }}</td>
            <td>
              {{ build.branch || "—" }}
              <span v-if="build.baseBranch" class="muted"
                >→ {{ build.baseBranch }}</span
              >
            </td>
            <td>
              <v-chip
                size="small"
                variant="flat"
                class="status"
                :class="build.status"
                >{{ $t(`status.${build.status}`) }}</v-chip
              >
            </td>
            <td class="muted">{{ formatDate(build.createdAt) }}</td>
            <td>
              <NuxtLink :to="localePath(`/builds/${build.id}`)" class="link"
                >{{ $t("ui.review") }} →</NuxtLink
              >
            </td>
          </tr>
        </tbody>
      </v-table>
    </div>
  </v-card>
</template>

<script setup lang="ts">
import type { Build, Project } from "~/lib/auth";
const { t } = useI18n();
const props = defineProps<{ builds: Build[]; projects: Project[] }>();
const emit = defineEmits<{ (e: "updated"): void }>();
const localePath = useLocalePath();
const selected = ref<string[]>([]);
const busy = ref(false);
const message = ref("");
const reviewable = computed(() =>
  props.builds.filter((build) =>
    ["changed", "rejected"].includes(build.status),
  ),
);
const allSelected = computed(
  () =>
    reviewable.value.length > 0 &&
    reviewable.value.every((build) => selected.value.includes(build.id)),
);
watch(
  () => props.builds,
  () => {
    selected.value = selected.value.filter((id) =>
      reviewable.value.some((build) => build.id === id),
    );
  },
);
function projectName(id: string) {
  return (
    props.projects.find((project) => project.id === id)?.name || t("ui.project")
  );
}
function formatDate(value: string) {
  return value ? value.slice(0, 10) : "—";
}
function toggleAll() {
  selected.value = allSelected.value
    ? []
    : reviewable.value.map((build) => build.id);
}
async function approveSelected() {
  busy.value = true;
  message.value = "";
  const results = await Promise.allSettled(
    selected.value.map((id) =>
      $fetch(`/api/builds/${encodeURIComponent(id)}/approve`, {
        method: "POST",
      }),
    ),
  );
  const failed = selected.value.filter(
    (_, index) => results[index]?.status === "rejected",
  );
  if (failed.length)
    message.value = t("ui.approvalFailed", { count: failed.length });
  selected.value = failed;
  busy.value = false;
  emit("updated");
}
</script>
