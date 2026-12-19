<template>
  <AppShell :title="$t('ui.project')">
    <NuxtLink :to="localePath('/projects')" class="link small"
      >← {{ $t("ui.allProjects") }}</NuxtLink
    >
    <div class="page-heading" style="margin-top: 20px">
      <div>
        <div class="eyebrow">{{ $t("ui.project") }}</div>
        <h1 style="margin-top: 8px">{{ project?.name || $t("ui.project") }}</h1>
        <p class="subtitle">
          {{ $t("ui.projectDesc") }}
        </p>
      </div>
      <v-btn
        v-if="isAdmin && project"
        variant="text"
        :to="localePath('/settings')"
        class="button-secondary"
        >⚙ {{ $t("ui.projectSettings") }}</v-btn
      >
    </div>
    <v-alert
      v-if="error"
      type="error"
      variant="tonal"
      class="error-message"
      role="alert"
    >
      {{ $t("ui.projectError") }}
    </v-alert>
    <v-card v-else-if="!project" variant="outlined" class="panel empty">
      {{ $t("ui.projectMissing") }}
    </v-card>
    <template v-else
      ><div class="section-title">
        <h2>{{ $t("ui.builds") }}</h2>
        <span class="small muted">{{
          $t("ui.total", { count: builds.length })
        }}</span>
      </div>
      <BuildTable
        :builds="builds"
        :projects="projects"
        @updated="refreshBuilds"
    /></template>
  </AppShell>
</template>

<script setup lang="ts">
import type { Build, Project, SessionUser } from "~/lib/auth";
const { t } = useI18n();
useHead({ title: () => t("ui.project") });
const route = useRoute();
const localePath = useLocalePath();
const user = useState<SessionUser | null>("session-user", () => null);
const isAdmin = computed(() => user.value?.role === "admin");
const { data: projectData, error: projectError } = await useFetch<{
  projects: Project[];
}>("/api/projects");
const {
  data: buildData,
  error: buildError,
  refresh: refreshBuilds,
} = await useFetch<{ builds: Build[] }>("/api/builds");
const projects = computed(() => projectData.value?.projects || []);
const project = computed(() =>
  projects.value.find((item) => item.id === route.params.id),
);
const builds = computed(() =>
  (buildData.value?.builds || []).filter(
    (item) => item.projectId === route.params.id,
  ),
);
const error = computed(() => projectError.value || buildError.value);
</script>

<style scoped>
.section-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 34px 0 18px;
}
</style>
