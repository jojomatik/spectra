<template>
  <AppShell :title="$t('ui.settings')">
    <div class="page-heading">
      <div>
        <div class="eyebrow">{{ $t("ui.workspace") }}</div>
        <h1 style="margin-top: 8px">{{ $t("ui.settings") }}</h1>
        <p class="subtitle">
          {{ isAdmin ? $t("ui.settingsAdminDesc") : $t("ui.settingsUserDesc") }}
        </p>
      </div>
    </div>
    <v-card v-if="!isAdmin" variant="outlined" class="panel empty">
      {{ $t("ui.adminOnly") }}
    </v-card>
    <template v-else>
      <v-alert
        v-if="error || actionError"
        type="error"
        variant="tonal"
        class="error-message"
        role="alert"
      >
        {{ actionError || $t("ui.loadProjectsError") }}
      </v-alert>
      <v-card v-if="token" variant="outlined" class="panel token-panel">
        <h2>{{ $t("ui.newToken") }}</h2>
        <p class="subtitle">{{ $t("ui.tokenWarning") }}</p>
        <code class="token">{{ token }}</code><v-btn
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
          @click="token = ''"
        >
          {{ $t("ui.dismiss") }}
        </v-btn>
      </v-card>
      <v-card variant="outlined" class="panel">
        <div class="panel-heading">
          <div>
            <h2>{{ $t("ui.projectTokens") }}</h2>
            <p class="subtitle">
              {{ $t("ui.tokenDesc") }}
            </p>
          </div>
        </div>
        <div v-if="!projects.length" class="empty">
          {{ $t("ui.createForToken") }}
        </div>
        <div v-for="project in projects" :key="project.id" class="setting-row">
          <div>
            <h3>{{ project.name }}</h3>
            <div class="small muted" style="margin-top: 5px">
              {{ $t("ui.projectId") }}
              <span class="mono">{{ project.id }}</span>
            </div>
          </div>
          <v-btn
            variant="text"
            class="button-secondary"
            :disabled="busy"
            @click="rotate(project)"
          >
            {{ $t("ui.rotateToken") }}
          </v-btn>
        </div>
      </v-card>
      <AdminAccess :projects="projects" :projects-error="!!error" />
      <v-card variant="outlined" class="panel github-panel">
        <div class="panel-heading">
          <div>
            <h2>{{ $t("ui.githubApp") }}</h2>
            <p class="subtitle">{{ $t("ui.githubDesc") }}</p>
          </div>
          <v-chip
            size="small"
            variant="flat"
            class="status"
            :class="github?.configured ? 'approved' : 'changed'"
            >{{
              github?.configured ? $t("ui.connected") : $t("ui.notConfigured")
            }}</v-chip
          >
        </div>
        <form class="github-form" @submit.prevent="saveGithub">
          <v-alert
            v-if="githubError"
            type="error"
            variant="tonal"
            class="error-message"
            role="alert"
          >
            {{ githubError }}
          </v-alert>
          <p
            v-if="githubSaved"
            class="small"
            style="color: #49a878; margin-bottom: 16px"
          >
            {{ $t("ui.githubSaved") }}
          </p>
          <div class="field">
            <label class="form-label" for="app-id">{{
              $t("ui.appId")
            }}</label><v-text-field
              id="app-id"
              v-model="appId"
              variant="outlined"
              density="compact"
              hide-details
              required
            />
          </div>
          <div class="field">
            <label class="form-label" for="installation-id">{{
              $t("ui.installationId")
            }}</label><v-text-field
              id="installation-id"
              v-model="installationId"
              variant="outlined"
              density="compact"
              hide-details
              required
            />
          </div>
          <div class="field">
            <label class="form-label" for="private-key"
              >{{ $t("ui.privateKey") }}
              {{ github?.configured ? $t("ui.keepKey") : "" }}</label
            ><v-textarea
              id="private-key"
              v-model="privateKey"
              variant="outlined"
              density="compact"
              hide-details
              class="mono"
              rows="4"
              :required="!github?.configured"
              autocomplete="off"
            />
          </div>
          <h3>{{ $t("ui.repositories") }}</h3>
          <p class="subtitle" style="margin-bottom: 18px">
            {{ $t("ui.repositoriesDesc") }}
          </p>
          <div v-for="project in projects" :key="project.id" class="field">
            <label class="form-label" :for="`binding-${project.id}`">{{
              project.name
            }}</label>
            <v-text-field
              :id="`binding-${project.id}`"
              v-model="bindings[project.id]"
              variant="outlined"
              density="compact"
              hide-details
              :placeholder="$t('ui.repositoryPlaceholder')"
              pattern="[^/\s]+/[^/\s]+"
            />
          </div>
          <div style="display: flex; gap: 10px; flex-wrap: wrap">
            <v-btn
              variant="text"
              type="submit"
              class="button-primary"
              :disabled="githubBusy || !!error || !!githubFetchError"
            >
              {{ $t("ui.saveSettings") }}</v-btn><v-btn
              v-if="github?.configured"
              variant="text"
              type="button"
              class="button-danger"
              :disabled="githubBusy"
              @click="deleteGithub"
            >
              {{ $t("ui.disconnect") }}
            </v-btn>
          </div>
        </form>
      </v-card>
    </template>
  </AppShell>
</template>

<script setup lang="ts">
import AdminAccess from "~/components/AdminAccess.vue";
import type { Project, SessionUser } from "~/lib/auth";
const { t } = useI18n();
useHead({ title: () => t("ui.settings") });
const user = useState<SessionUser | null>("session-user", () => null);
const isAdmin = computed(() => user.value?.role === "admin");
const { data, error } = await useFetch<{ projects: Project[] }>(
  "/api/projects",
  { immediate: isAdmin.value },
);
const {
  data: github,
  error: githubFetchError,
  refresh: refreshGithub,
} = await useFetch<{
  configured: boolean;
  appId?: string;
  installationId?: string;
  bindings?: { projectId: string; repository: string }[];
}>("/api/github/settings", { immediate: isAdmin.value });
const projects = computed(() => data.value?.projects || []);
const token = ref("");
const copied = ref(false);
const busy = ref(false);
const actionError = ref("");
const githubError = ref(githubFetchError.value ? t("ui.githubLoadError") : "");
const githubSaved = ref(false);
const githubBusy = ref(false);
const appId = ref(github.value?.appId || "");
const installationId = ref(github.value?.installationId || "");
const privateKey = ref("");
const bindings = ref<Record<string, string>>(
  Object.fromEntries(
    (github.value?.bindings || []).map((binding) => [
      binding.projectId,
      binding.repository,
    ]),
  ),
);
async function rotate(project: Project) {
  if (!confirm(t("ui.confirmRotate", { name: project.name }))) return;
  busy.value = true;
  actionError.value = "";
  token.value = "";
  try {
    const result = await $fetch<{ token: string }>(
      `/api/projects/${encodeURIComponent(project.id)}/token`,
      { method: "POST" },
    );
    token.value = result.token;
    copied.value = false;
  } catch {
    actionError.value = t("ui.rotateError");
  } finally {
    busy.value = false;
  }
}
async function copyToken() {
  try {
    await navigator.clipboard.writeText(token.value);
    copied.value = true;
  } catch {
    actionError.value = t("ui.copyError");
  }
}
async function saveGithub() {
  githubBusy.value = true;
  githubError.value = "";
  githubSaved.value = false;
  try {
    await $fetch("/api/github/settings", {
      method: "PUT",
      body: {
        appId: appId.value.trim(),
        installationId: installationId.value.trim(),
        ...(privateKey.value ? { privateKey: privateKey.value } : {}),
        bindings: projects.value
          .map((project) => ({
            projectId: project.id,
            repository: (bindings.value[project.id] || "").trim(),
          }))
          .filter((binding) => binding.repository),
      },
    });
    privateKey.value = "";
    await refreshGithub();
    githubSaved.value = true;
  } catch {
    githubError.value = t("ui.githubSaveError");
  } finally {
    githubBusy.value = false;
  }
}
async function deleteGithub() {
  if (!confirm(t("ui.confirmDisconnect"))) return;
  githubBusy.value = true;
  githubError.value = "";
  githubSaved.value = false;
  try {
    await $fetch("/api/github/settings", { method: "DELETE" });
    privateKey.value = "";
    appId.value = "";
    installationId.value = "";
    bindings.value = {};
    await refreshGithub();
  } catch {
    githubError.value = t("ui.githubDisconnectError");
  } finally {
    githubBusy.value = false;
  }
}
</script>

<style scoped>
.setting-row {
  display: flex;
  gap: 20px;
  justify-content: space-between;
  align-items: center;
  padding: 22px;
  border-top: 1px solid #f1f1f6;
}
.token-panel {
  padding: 24px;
  margin-bottom: 24px;
}
.token {
  display: block;
  overflow-wrap: anywhere;
  padding: 14px;
  margin: 16px 0;
  background: #f7f6fc;
  border-radius: 8px;
}
.github-panel {
  margin-top: 24px;
}
.github-form {
  max-width: 700px;
  padding: 24px;
}
</style>
