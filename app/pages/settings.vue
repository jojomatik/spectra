<template>
  <AppShell title="Settings">
    <div class="page-heading">
      <div>
        <div class="eyebrow">Workspace</div>
        <h1 style="margin-top: 8px">Settings</h1>
        <p class="subtitle">
          {{
            isAdmin
              ? "Manage access to your visual testing projects."
              : "Contact an administrator to manage workspace access."
          }}
        </p>
      </div>
    </div>
    <div v-if="!isAdmin" class="panel empty">
      Workspace settings are available to administrators.
    </div>
    <template v-else>
      <div v-if="error || actionError" class="error-message" role="alert">
        {{ actionError || "Could not load projects. Please try again." }}
      </div>
      <div v-if="token" class="panel token-panel">
        <h2>New project token</h2>
        <p class="subtitle">Copy this token now. It will not be shown again.</p>
        <code class="token">{{ token }}</code><button
          class="button-secondary"
          @click="copyToken"
        >
          Copy token</button
        ><span v-if="copied" class="small muted"> Copied</span
        ><button
          class="button-secondary"
          style="margin-left: 8px"
          @click="token = ''"
        >
          Dismiss
        </button>
      </div>
      <div class="panel">
        <div class="panel-heading">
          <div>
            <h2>Project tokens</h2>
            <p class="subtitle">
              Tokens authenticate build uploads. Rotating a token invalidates
              the previous one.
            </p>
          </div>
        </div>
        <div v-if="!projects.length" class="empty">
          Create a project to manage its token.
        </div>
        <div v-for="project in projects" :key="project.id" class="setting-row">
          <div>
            <h3>{{ project.name }}</h3>
            <div class="small muted" style="margin-top: 5px">
              Project ID: <span class="mono">{{ project.id }}</span>
            </div>
          </div>
          <button
            class="button-secondary"
            :disabled="busy"
            @click="rotate(project)"
          >
            Rotate token
          </button>
        </div>
      </div>
      <AdminAccess :projects="projects" :projects-error="!!error" />
      <div class="panel github-panel">
        <div class="panel-heading">
          <div>
            <h2>GitHub App</h2>
            <p class="subtitle">Connect a GitHub App to your workspace.</p>
          </div>
          <span
            class="status"
            :class="github?.configured ? 'approved' : 'changed'"
            >{{ github?.configured ? "Connected" : "Not configured" }}</span
          >
        </div>
        <form class="github-form" @submit.prevent="saveGithub">
          <div v-if="githubError" class="error-message" role="alert">
            {{ githubError }}
          </div>
          <p
            v-if="githubSaved"
            class="small"
            style="color: #49a878; margin-bottom: 16px"
          >
            GitHub settings saved.
          </p>
          <div class="field">
            <label class="form-label" for="app-id">App ID</label
            ><input id="app-id" v-model="appId" class="text-input" required />
          </div>
          <div class="field">
            <label class="form-label" for="installation-id"
              >Installation ID</label
            ><input
              id="installation-id"
              v-model="installationId"
              class="text-input"
              required
            />
          </div>
          <div class="field">
            <label class="form-label" for="private-key"
              >Private key
              {{
                github?.configured ? "(leave blank to keep current key)" : ""
              }}</label
            ><textarea
              id="private-key"
              v-model="privateKey"
              class="text-input mono"
              rows="4"
              :required="!github?.configured"
              autocomplete="off"
            />
          </div>
          <h3>Project repositories</h3>
          <p class="subtitle" style="margin-bottom: 18px">
            Only bound repositories can receive checks. Leave a field empty to
            leave that project unbound.
          </p>
          <div v-for="project in projects" :key="project.id" class="field">
            <label class="form-label" :for="`binding-${project.id}`">{{
              project.name
            }}</label>
            <input
              :id="`binding-${project.id}`"
              v-model="bindings[project.id]"
              class="text-input"
              placeholder="owner/repository"
              pattern="[^/\s]+/[^/\s]+"
            />
          </div>
          <div style="display: flex; gap: 10px; flex-wrap: wrap">
            <button
              class="button-primary"
              :disabled="githubBusy || !!error || !!githubFetchError"
            >
              Save settings</button
            ><button
              v-if="github?.configured"
              type="button"
              class="button-danger"
              :disabled="githubBusy"
              @click="deleteGithub"
            >
              Disconnect
            </button>
          </div>
        </form>
      </div>
    </template>
  </AppShell>
</template>

<script setup lang="ts">
import AdminAccess from "~/components/AdminAccess.vue";
import type { Project, SessionUser } from "~/lib/auth";
useHead({ title: "Settings" });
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
const githubError = ref(
  githubFetchError.value ? "Could not load GitHub settings." : "",
);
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
  if (
    !confirm(
      `Rotate the token for ${project.name}? The current token will stop working.`,
    )
  )
    return;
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
    actionError.value = "Could not rotate token. Please try again.";
  } finally {
    busy.value = false;
  }
}
async function copyToken() {
  try {
    await navigator.clipboard.writeText(token.value);
    copied.value = true;
  } catch {
    actionError.value =
      "Could not copy the token. Select and copy it manually.";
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
    githubError.value =
      "Could not save GitHub settings. Check your values and server configuration.";
  } finally {
    githubBusy.value = false;
  }
}
async function deleteGithub() {
  if (!confirm("Disconnect the GitHub App?")) return;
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
    githubError.value = "Could not disconnect the GitHub App.";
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
