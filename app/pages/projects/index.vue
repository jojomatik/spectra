<template>
  <AppShell title="Projects">
    <div class="page-heading">
      <div>
        <div class="eyebrow">Your workspace</div>
        <h1 style="margin-top: 8px">Projects</h1>
        <p class="subtitle">All your visual testing projects in one place.</p>
      </div>
      <button
        v-if="isAdmin"
        class="button-primary"
        @click="showForm = !showForm"
      >
        ＋ New project
      </button>
    </div>
    <div v-if="error || actionError" class="error-message" role="alert">
      {{ actionError || "Could not load projects. Please try again." }}
    </div>
    <form
      v-if="isAdmin && showForm"
      class="panel create-form"
      @submit.prevent="createProject"
    >
      <h2>Create a project</h2>
      <p class="subtitle">Give your project a name to get started.</p>
      <div class="field" style="margin-top: 20px">
        <label for="project-name" class="form-label">Project name</label
        ><input
          id="project-name"
          v-model="name"
          class="text-input"
          required
          maxlength="200"
          placeholder="e.g. Website"
        />
      </div>
      <div style="display: flex; gap: 10px">
        <button class="button-primary" :disabled="busy || !name.trim()">
          Create project</button
        ><button
          type="button"
          class="button-secondary"
          @click="showForm = false"
        >
          Cancel
        </button>
      </div>
    </form>
    <div v-if="isAdmin && newToken" class="panel token-panel" role="status">
      <h2>Your project token</h2>
      <p class="subtitle">Copy this token now. It will not be shown again.</p>
      <code class="token">{{ newToken }}</code><button
        class="button-secondary"
        @click="copyToken"
      >
        Copy token</button
      ><span v-if="copied" class="small muted"> Copied</span
      ><button
        class="button-secondary"
        style="margin-left: 8px"
        @click="newToken = ''"
      >
        Dismiss
      </button>
    </div>
    <div class="section-title">
      <div>
        <h2>{{ isAdmin ? "All projects" : "Your projects" }}</h2>
        <p class="subtitle">Select a project to see its builds.</p>
      </div>
      <span class="small muted">{{ projects.length }} projects</span>
    </div>
    <div v-if="!error && !projects.length" class="panel empty">
      {{
        isAdmin
          ? "No projects yet. Create one to get started."
          : "No projects are available to you yet."
      }}
    </div>
    <div v-else class="project-grid">
      <NuxtLink
        v-for="project in projects"
        :key="project.id"
        :to="localePath(`/projects/${project.id}`)"
        class="panel project-card"
      >
        <div class="project-top">
          <span class="project-icon">◫</span><span class="muted">↗</span>
        </div>
        <h3>{{ project.name }}</h3>
        <p class="small muted" style="margin-top: 7px">
          Created {{ project.createdAt?.slice(0, 10) || "—" }}
        </p>
        <div class="project-footer">View project <span>→</span></div>
      </NuxtLink>
    </div>
  </AppShell>
</template>

<script setup lang="ts">
import type { Project, SessionUser } from "~/lib/auth";
useHead({ title: "Projects" });
const localePath = useLocalePath();
const user = useState<SessionUser | null>("session-user", () => null);
const isAdmin = computed(() => user.value?.role === "admin");
const { data, error, refresh } = await useFetch<{ projects: Project[] }>(
  "/api/projects",
);
const projects = computed(() => data.value?.projects || []);
const showForm = ref(false);
const name = ref("");
const newToken = ref("");
const copied = ref(false);
const actionError = ref("");
const busy = ref(false);
async function createProject() {
  busy.value = true;
  actionError.value = "";
  newToken.value = "";
  try {
    const result = await $fetch<{ project: Project; token: string }>(
      "/api/projects",
      { method: "POST", body: { name: name.value.trim() } },
    );
    newToken.value = result.token;
    name.value = "";
    showForm.value = false;
    copied.value = false;
    await refresh();
  } catch {
    actionError.value = "Could not create project. Please try again.";
  } finally {
    busy.value = false;
  }
}
async function copyToken() {
  try {
    await navigator.clipboard.writeText(newToken.value);
    copied.value = true;
  } catch {
    actionError.value =
      "Could not copy the token. Select and copy it manually.";
  }
}
</script>

<style scoped>
.create-form,
.token-panel {
  padding: 24px;
  margin-bottom: 25px;
}
.token {
  display: block;
  overflow-wrap: anywhere;
  padding: 14px;
  margin: 16px 0;
  background: #f7f6fc;
  border-radius: 8px;
}
.section-title {
  display: flex;
  justify-content: space-between;
  align-items: end;
  margin: 35px 0 18px;
}
.project-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 18px;
}
.project-card {
  padding: 22px;
  transition:
    border-color 0.2s,
    transform 0.2s;
}
.project-card:hover {
  border-color: #c9bbfa;
  transform: translateY(-2px);
}
.project-top {
  display: flex;
  align-items: start;
  justify-content: space-between;
  margin-bottom: 22px;
}
.project-icon {
  width: 42px;
  height: 42px;
  border-radius: 10px;
  background: #f0edff;
  color: #7658df;
  display: grid;
  place-items: center;
  font-size: 22px;
}
.project-footer {
  border-top: 1px solid #f1f1f6;
  margin-top: 24px;
  padding-top: 16px;
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: #7658df;
  font-weight: 700;
}
</style>
