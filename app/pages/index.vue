<template>
  <AppShell :title="$t('ui.overview')">
    <div class="page-heading">
      <div>
        <div class="eyebrow">{{ $t("ui.yourWorkspace") }}</div>
        <h1 style="margin-top: 8px">{{ $t("ui.overview") }}</h1>
        <p class="subtitle">
          {{ $t("ui.overviewDesc") }}
        </p>
      </div>
      <v-btn
        variant="text"
        :to="localePath('/projects')"
        class="button-secondary"
      >
        {{ $t("ui.viewProjects") }} <span>→</span>
      </v-btn>
    </div>
    <v-alert
      v-if="error"
      type="error"
      variant="tonal"
      class="error-message"
      role="alert"
    >
      {{ $t("ui.workspaceError") }}
    </v-alert>
    <template v-else>
      <div class="stats">
        <v-card variant="outlined" class="panel stat">
          <div class="stat-icon purple">◫</div>
          <div>
            <div class="stat-label">{{ $t("ui.totalProjects") }}</div>
            <div class="stat-value">{{ projects.length }}</div>
          </div>
        </v-card>
        <v-card variant="outlined" class="panel stat">
          <div class="stat-icon orange">◷</div>
          <div>
            <div class="stat-label">{{ $t("ui.needsReview") }}</div>
            <div class="stat-value">{{ changedCount }}</div>
          </div>
        </v-card>
        <v-card variant="outlined" class="panel stat">
          <div class="stat-icon green">✓</div>
          <div>
            <div class="stat-label">{{ $t("ui.approvedBuilds") }}</div>
            <div class="stat-value">{{ approvedCount }}</div>
          </div>
        </v-card>
      </div>
      <div class="section-title">
        <div>
          <h2>{{ $t("ui.recentBuilds") }}</h2>
          <p class="subtitle">{{ $t("ui.recentDesc") }}</p>
        </div>
        <span class="small muted">{{
          $t("ui.total", { count: builds.length })
        }}</span>
      </div>
      <BuildTable :builds="builds" :projects="projects" @updated="refresh" />
    </template>
  </AppShell>
</template>

<script setup lang="ts">
import type { Build, Project } from "~/lib/auth";
const { t } = useI18n();
useHead({ title: () => t("ui.overview") });
const localePath = useLocalePath();
const {
  data: projectData,
  error: projectError,
  refresh: refreshProjects,
} = await useFetch<{ projects: Project[] }>("/api/projects");
const {
  data: buildData,
  error: buildError,
  refresh: refreshBuilds,
} = await useFetch<{ builds: Build[] }>("/api/builds");
const projects = computed(() => projectData.value?.projects || []);
const builds = computed(() => buildData.value?.builds || []);
const error = computed(() => projectError.value || buildError.value);
const changedCount = computed(
  () =>
    builds.value.filter((build) =>
      ["changed", "rejected"].includes(build.status),
    ).length,
);
const approvedCount = computed(
  () => builds.value.filter((build) => build.status === "approved").length,
);
async function refresh() {
  await Promise.all([refreshProjects(), refreshBuilds()]);
}
</script>

<style scoped>
.stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px;
  margin-bottom: 38px;
}
.stat {
  padding: 23px;
  display: flex;
  gap: 16px;
  align-items: center;
}
.stat-icon {
  width: 46px;
  height: 46px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  font-size: 23px;
}
.purple {
  background: #f0edff;
  color: #8062e7;
}
.orange {
  background: #fff3e4;
  color: #e4a247;
}
.green {
  background: #eaf8f1;
  color: #57b386;
}
.stat-label {
  color: #999aac;
  font-size: 12px;
  font-weight: 600;
}
.stat-value {
  font-family: Manrope, sans-serif;
  font-size: 24px;
  font-weight: 800;
}
.section-title {
  display: flex;
  align-items: end;
  justify-content: space-between;
  margin-bottom: 18px;
}
@media (max-width: 760px) {
  .stats {
    grid-template-columns: 1fr;
    gap: 10px;
  }
}
</style>
