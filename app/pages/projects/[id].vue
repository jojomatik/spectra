<template>
  <AppShell title="Project">
    <NuxtLink :to="localePath('/projects')" class="link small"
      >← All projects</NuxtLink
    >
    <div class="page-heading" style="margin-top: 20px">
      <div>
        <div class="eyebrow">Project</div>
        <h1 style="margin-top: 8px">{{ project?.name || "Project" }}</h1>
        <p class="subtitle">
          Review visual changes and manage your project's builds.
        </p>
      </div>
      <NuxtLink
        v-if="isAdmin && project"
        :to="localePath('/settings')"
        class="button-secondary"
        >⚙ Project settings</NuxtLink
      >
    </div>
    <div v-if="error" class="error-message" role="alert">
      Could not load this project. Please try again.
    </div>
    <div v-else-if="!project" class="panel empty">
      Project not found or you do not have access.
    </div>
    <template v-else
      ><div class="section-title">
        <h2>Builds</h2>
        <span class="small muted">{{ builds.length }} total</span>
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
useHead({ title: "Project" });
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
