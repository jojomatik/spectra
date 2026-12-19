<template>
  <AppShell title="Overview">
    <div class="page-heading">
      <div>
        <div class="eyebrow">Your workspace</div>
        <h1 style="margin-top: 8px">Overview</h1>
        <p class="subtitle">
          Keep an eye on every visual change, all in one place.
        </p>
      </div>
      <NuxtLink :to="localePath('/projects')" class="button-secondary"
        >View projects <span>→</span></NuxtLink
      >
    </div>
    <div v-if="error" class="error-message" role="alert">
      Could not load your workspace. Please refresh and try again.
    </div>
    <template v-else>
      <div class="stats">
        <div class="panel stat">
          <div class="stat-icon purple">◫</div>
          <div>
            <div class="stat-label">Total projects</div>
            <div class="stat-value">{{ projects.length }}</div>
          </div>
        </div>
        <div class="panel stat">
          <div class="stat-icon orange">◷</div>
          <div>
            <div class="stat-label">Needs review</div>
            <div class="stat-value">{{ changedCount }}</div>
          </div>
        </div>
        <div class="panel stat">
          <div class="stat-icon green">✓</div>
          <div>
            <div class="stat-label">Approved builds</div>
            <div class="stat-value">{{ approvedCount }}</div>
          </div>
        </div>
      </div>
      <div class="section-title">
        <div>
          <h2>Recent builds</h2>
          <p class="subtitle">The latest activity across your projects.</p>
        </div>
        <span class="small muted">{{ builds.length }} total</span>
      </div>
      <BuildTable :builds="builds" :projects="projects" @updated="refresh" />
    </template>
  </AppShell>
</template>

<script setup lang="ts">
import type { Build, Project } from "~/lib/auth";
useHead({ title: "Overview" });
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
