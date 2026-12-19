<template>
  <div class="panel">
    <div class="panel-heading">
      <div>
        <h2>Build activity</h2>
        <div class="small muted" style="margin-top: 5px">
          Review and manage visual changes
        </div>
      </div>
      <button
        v-if="selected.length"
        class="button-primary"
        :disabled="busy"
        @click="approveSelected"
      >
        Approve selected ({{ selected.length }})
      </button>
    </div>
    <div v-if="message" class="error-message" role="alert" style="margin: 16px">
      {{ message }}
    </div>
    <div v-if="!builds.length" class="empty">
      No builds yet. Send your first build to start reviewing visual changes.
    </div>
    <div v-else class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                aria-label="Select all changed builds"
                :checked="allSelected"
                :disabled="!reviewable.length"
                @change="toggleAll"
              />
            </th>
            <th>Build</th>
            <th>Project</th>
            <th>Branch</th>
            <th>Status</th>
            <th>Created</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="build in builds" :key="build.id">
            <td>
              <input
                v-model="selected"
                type="checkbox"
                :value="build.id"
                :disabled="
                  !['changed', 'rejected'].includes(build.status) || busy
                "
                :aria-label="`Select build ${build.id}`"
              />
            </td>
            <td>
              <NuxtLink class="link" :to="localePath(`/builds/${build.id}`)">{{
                build.repository || "Build"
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
              <span class="status" :class="build.status">{{
                build.status
              }}</span>
            </td>
            <td class="muted">{{ formatDate(build.createdAt) }}</td>
            <td>
              <NuxtLink :to="localePath(`/builds/${build.id}`)" class="link"
                >Review →</NuxtLink
              >
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Build, Project } from "~/lib/auth";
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
  return props.projects.find((project) => project.id === id)?.name || "Project";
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
    message.value = `${failed.length} build${failed.length === 1 ? "" : "s"} could not be approved. Please try again.`;
  selected.value = failed;
  busy.value = false;
  emit("updated");
}
</script>
