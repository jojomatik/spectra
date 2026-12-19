<template>
  <AppShell :title="$t('ui.projects')">
    <div class="page-heading">
      <div>
        <div class="eyebrow">{{ $t("ui.yourWorkspace") }}</div>
        <h1 style="margin-top: 8px">{{ $t("ui.projects") }}</h1>
        <p class="subtitle">{{ $t("ui.projectsDesc") }}</p>
      </div>
      <v-btn
        v-if="isAdmin"
        variant="text"
        class="button-primary"
        @click="showForm = !showForm"
      >
        ＋ {{ $t("ui.newProject") }}
      </v-btn>
    </div>
    <v-alert
      v-if="error || actionError"
      type="error"
      variant="tonal"
      class="error-message"
      role="alert"
    >
      {{ actionError || $t("ui.loadProjectsError") }}
    </v-alert>
    <v-card
      v-if="isAdmin && showForm"
      tag="form"
      variant="outlined"
      class="panel create-form"
      @submit.prevent="createProject"
    >
      <h2>{{ $t("ui.createProjectTitle") }}</h2>
      <p class="subtitle">{{ $t("ui.createProjectDesc") }}</p>
      <div class="field" style="margin-top: 20px">
        <label for="project-name" class="form-label">{{
          $t("ui.projectName")
        }}</label><v-text-field
          id="project-name"
          v-model="name"
          variant="outlined"
          density="compact"
          hide-details
          required
          maxlength="200"
          :placeholder="$t('ui.projectPlaceholder')"
        />
      </div>
      <div style="display: flex; gap: 10px">
        <v-btn
          variant="text"
          type="submit"
          class="button-primary"
          :disabled="busy || !name.trim()"
        >
          {{ $t("ui.createProject") }}</v-btn><v-btn
          variant="text"
          type="button"
          class="button-secondary"
          @click="showForm = false"
        >
          {{ $t("ui.cancel") }}
        </v-btn>
      </div>
    </v-card>
    <v-card
      v-if="isAdmin && newToken"
      variant="outlined"
      class="panel token-panel"
      role="status"
    >
      <h2>{{ $t("ui.projectToken") }}</h2>
      <p class="subtitle">{{ $t("ui.tokenWarning") }}</p>
      <code class="token">{{ newToken }}</code><v-btn
        variant="text"
        class="button-secondary"
        @click="copyToken"
      >
        {{ $t("ui.copyToken") }}</v-btn
      ><span v-if="copied" class="small muted"> {{ $t("ui.copied") }}</span
      ><v-btn
        variant="text"
        class="button-secondary"
        style="margin-left: 8px"
        @click="newToken = ''"
      >
        {{ $t("ui.dismiss") }}
      </v-btn>
    </v-card>
    <div class="section-title">
      <div>
        <h2>{{ isAdmin ? $t("ui.allProjects") : $t("ui.yourProjects") }}</h2>
        <p class="subtitle">{{ $t("ui.selectProject") }}</p>
      </div>
      <span class="small muted">{{
        $t("ui.projectCount", { count: projects.length })
      }}</span>
    </div>
    <v-card
      v-if="!error && !projects.length"
      variant="outlined"
      class="panel empty"
    >
      {{ isAdmin ? $t("ui.noProjectsAdmin") : $t("ui.noProjectsUser") }}
    </v-card>
    <div v-else class="project-grid">
      <v-card
        v-for="project in projects"
        :key="project.id"
        :to="localePath(`/projects/${project.id}`)"
        variant="outlined"
        class="panel project-card"
      >
        <div class="project-top">
          <span class="project-icon">◫</span><span class="muted">↗</span>
        </div>
        <h3>{{ project.name }}</h3>
        <p class="small muted" style="margin-top: 7px">
          {{
            $t("ui.created", { date: project.createdAt?.slice(0, 10) || "—" })
          }}
        </p>
        <div class="project-footer">
          {{ $t("ui.viewProject") }} <span>→</span>
        </div>
      </v-card>
    </div>
  </AppShell>
</template>

<script setup lang="ts">
import type { Project, SessionUser } from "~/lib/auth";
const { t } = useI18n();
useHead({ title: () => t("ui.projects") });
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
    actionError.value = t("ui.createProjectError");
  } finally {
    busy.value = false;
  }
}
async function copyToken() {
  try {
    await navigator.clipboard.writeText(newToken.value);
    copied.value = true;
  } catch {
    actionError.value = t("ui.copyError");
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
