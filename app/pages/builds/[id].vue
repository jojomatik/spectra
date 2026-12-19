<template>
  <AppShell title="Build review">
    <NuxtLink :to="localePath('/')" class="link small"
      >← Back to overview</NuxtLink
    >
    <div
      v-if="error"
      class="error-message"
      role="alert"
      style="margin-top: 20px"
    >
      Could not load this build. Please try again.
    </div>
    <template v-else-if="build">
      <div class="page-heading" style="margin-top: 20px">
        <div>
          <div class="eyebrow">Build review</div>
          <h1 style="margin-top: 8px">
            {{ build.repository || "Build" }}
            <span
              class="status"
              :class="build.status"
              style="vertical-align: middle; letter-spacing: 0"
              >{{ build.status }}</span
            >
          </h1>
          <p class="subtitle">
            {{ build.branch || "—" }}
            <span v-if="build.baseBranch">→ {{ build.baseBranch }}</span> ·
            <span class="mono">{{ build.commit?.slice(0, 8) || "—" }}</span> ·
            {{ build.createdAt?.slice(0, 10) }}
          </p>
        </div>
        <div class="review-actions">
          <button
            class="button-danger"
            :disabled="
              busy || build.status === 'rejected' || build.status === 'approved'
            "
            @click="reviewBuild('reject')"
          >
            Reject build
          </button>
          <button
            class="button-primary"
            :disabled="busy || build.status === 'approved'"
            @click="reviewBuild('approve')"
          >
            ✓ Approve build
          </button>
        </div>
      </div>
      <div v-if="actionError" class="error-message" role="alert">
        {{ actionError }}
      </div>
      <div class="review-layout">
        <div class="panel screenshot-list">
          <div class="panel-heading">
            <div>
              <h2>Screenshots</h2>
              <p class="subtitle">{{ screenshots.length }} captured</p>
            </div>
          </div>
          <div v-if="!screenshots.length" class="empty">
            No screenshots in this build.
          </div>
          <button
            v-for="shot in screenshots"
            :key="shot.id"
            class="screenshot-item"
            :class="{ active: selectedId === shot.id }"
            @click="selectShot(shot.id)"
          >
            <span class="shot-icon">▧</span
            ><span class="shot-details"
              ><strong>{{ shot.name }}</strong
              ><span class="small muted"
                >{{ shot.width }} × {{ shot.height }} ·
                {{ shot.diffPixels }} changed pixels ({{
                  formatPercentage(shot.diffPercentage)
                }})</span
              ></span
            ><span class="status" :class="shot.status">{{ shot.status }}</span>
          </button>
        </div>
        <div class="panel review-panel">
          <template v-if="selected">
            <div class="review-heading">
              <div>
                <h2>{{ selected.name }}</h2>
                <p class="subtitle">
                  {{ selected.width }} × {{ selected.height }} ·
                  {{ selected.diffPixels }} changed pixels ({{
                    formatPercentage(selected.diffPercentage)
                  }})
                </p>
              </div>
              <span class="status" :class="selected.status">{{
                selected.status
              }}</span>
            </div>
            <div class="shot-review">
              <span class="small muted"
                >Review:
                <span class="status" :class="selected.reviewStatus">{{
                  selected.reviewStatus
                }}</span></span
              >
              <div class="review-actions">
                <button
                  class="button-danger"
                  :disabled="
                    busy ||
                    selected.reviewStatus === 'rejected' ||
                    selected.reviewStatus === 'approved'
                  "
                  @click="reviewScreenshot('reject')"
                >
                  Reject
                </button>
                <button
                  class="button-secondary"
                  :disabled="busy || selected.reviewStatus === 'approved'"
                  @click="reviewScreenshot('approve')"
                >
                  Approve
                </button>
              </div>
            </div>
            <div class="toolbar">
              <div class="tabs" role="tablist" aria-label="Comparison view">
                <button
                  v-for="tab in tabs"
                  :key="tab.value"
                  role="tab"
                  :aria-selected="mode === tab.value"
                  :class="{ active: mode === tab.value }"
                  @click="mode = tab.value"
                >
                  {{ tab.label }}
                </button>
              </div>
              <label v-if="mode === 'overlay'" class="opacity-control"
                >Opacity
                <input
                  v-model.number="opacity"
                  type="range"
                  min="0"
                  max="100"
                  aria-label="Overlay opacity"
                />
                {{ opacity }}%</label
              >
            </div>
            <div v-if="mode === 'overlay'" class="image-area">
              <div
                v-if="
                  selected.status === 'added' || selected.status === 'removed'
                "
                class="image-message"
              >
                Both before and after images are needed for an overlay.
              </div>
              <div v-else class="overlay-images">
                <img
                  :src="imageUrl(selected.id, 'baseline')"
                  :alt="`${selected.name} baseline`"
                  @error="imageError = true"
                /><img
                  class="overlay-image"
                  :style="{ opacity: opacity / 100 }"
                  :src="imageUrl(selected.id, 'current')"
                  :alt="`${selected.name} current overlay`"
                  @error="imageError = true"
                />
              </div>
            </div>
            <div v-else class="image-area">
              <div
                v-if="mode === 'baseline' && selected.status === 'added'"
                class="image-message"
              >
                No baseline is available for this new screenshot.
              </div>
              <div
                v-else-if="mode === 'current' && selected.status === 'removed'"
                class="image-message"
              >
                This screenshot was removed from the current build.
              </div>
              <img
                v-else
                :key="`${selected.id}-${mode}-${imageVersion}`"
                :src="imageUrl(selected.id, mode)"
                :alt="`${selected.name} ${mode}`"
                @error="imageError = true"
              />
            </div>
            <div v-if="imageError" class="image-message" role="alert">
              This image is unavailable.
            </div>
          </template>
          <div v-else class="empty">Select a screenshot to review it.</div>
        </div>
      </div>
    </template>
  </AppShell>
</template>

<script setup lang="ts">
import type { Build, Screenshot } from "~/lib/auth";
useHead({ title: "Build review" });
const route = useRoute();
const localePath = useLocalePath();
const id = computed(() => String(route.params.id));
const { data, error, refresh } = await useFetch<{
  build: Build;
  screenshots: Screenshot[];
}>(() => `/api/builds/${encodeURIComponent(id.value)}`);
const build = computed(() => data.value?.build);
const screenshots = computed(() => data.value?.screenshots || []);
const selectedId = ref(screenshots.value[0]?.id || "");
const selected = computed(() =>
  screenshots.value.find((shot) => shot.id === selectedId.value),
);
const mode = ref<"baseline" | "current" | "diff" | "overlay">("current");
const tabs = [
  { value: "baseline", label: "Before" },
  { value: "current", label: "After" },
  { value: "diff", label: "Diff" },
  { value: "overlay", label: "Overlay" },
] as const;
const opacity = ref(50);
const busy = ref(false);
const actionError = ref("");
const imageError = ref(false);
const imageVersion = ref(0);
watch([mode, selectedId], () => {
  imageError.value = false;
});
watch(screenshots, (shots) => {
  if (!shots.some((shot) => shot.id === selectedId.value))
    selectedId.value = shots[0]?.id || "";
});
function selectShot(shotId: string) {
  selectedId.value = shotId;
}
function formatPercentage(value: number) {
  if (!Number.isFinite(value)) return "—";
  if (value > 0 && value < 0.01) return "<0.01%";
  return `${value.toFixed(2)}%`;
}
function imageUrl(shotId: string, kind: "baseline" | "current" | "diff") {
  return `/api/screenshots/${encodeURIComponent(shotId)}/image?kind=${kind}&v=${imageVersion.value}`;
}
async function reviewBuild(action: "approve" | "reject") {
  const prompt =
    action === "approve"
      ? "Approve this build and accept its screenshots as the new baseline?"
      : "Reject this build?";
  if (!confirm(prompt)) return;
  busy.value = true;
  actionError.value = "";
  try {
    await $fetch(`/api/builds/${encodeURIComponent(id.value)}/${action}`, {
      method: "POST",
    });
    await refresh();
    imageVersion.value++;
  } catch (error: unknown) {
    const status = (error as { statusCode?: number }).statusCode;
    actionError.value =
      status === 409
        ? "The baseline has changed since this build was created. Run a new build before approving."
        : `Could not ${action} this build. Please try again.`;
  } finally {
    busy.value = false;
  }
}
async function reviewScreenshot(action: "approve" | "reject") {
  if (!selected.value) return;
  busy.value = true;
  actionError.value = "";
  try {
    await $fetch(
      `/api/screenshots/${encodeURIComponent(selected.value.id)}/${action}`,
      { method: "POST" },
    );
    await refresh();
    imageVersion.value++;
  } catch (error: unknown) {
    const status = (error as { statusCode?: number }).statusCode;
    actionError.value =
      status === 409
        ? "The baseline has changed since this build was created. Run a new build before reviewing."
        : `Could not ${action} this screenshot. Please try again.`;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.review-layout {
  display: grid;
  grid-template-columns: minmax(245px, 310px) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}
.screenshot-item {
  width: 100%;
  text-align: left;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 16px;
  border-bottom: 1px solid #f1f1f6;
}
.screenshot-item.active {
  background: #f7f5ff;
  border-left: 3px solid #8062e7;
  padding-left: 13px;
}
.shot-icon {
  flex: 0 0 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  background: #f0edff;
  color: #8062e7;
}
.shot-details {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.screenshot-item .status {
  font-size: 10px;
}
.review-heading {
  padding: 22px;
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
}
.review-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.shot-review {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 0 22px 18px;
}
.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  border-top: 1px solid #f0f0f5;
  border-bottom: 1px solid #f0f0f5;
  padding: 0 20px;
}
.tabs {
  display: flex;
  gap: 6px;
}
.tabs button {
  padding: 15px 11px 13px;
  color: #9899ac;
  font-size: 12px;
  font-weight: 700;
  border-bottom: 2px solid transparent;
}
.tabs button.active {
  color: #7658df;
  border-color: #7658df;
}
.opacity-control {
  display: flex;
  gap: 8px;
  align-items: center;
  color: #88899c;
  font-size: 12px;
}
.opacity-control input {
  width: 90px;
  accent-color: #7658df;
}
.image-area {
  min-height: 340px;
  padding: 24px;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  overflow: auto;
  background-color: #f8f8fc;
  background-image:
    linear-gradient(45deg, #f1f1f6 25%, transparent 25%),
    linear-gradient(-45deg, #f1f1f6 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #f1f1f6 75%),
    linear-gradient(-45deg, transparent 75%, #f1f1f6 75%);
  background-size: 20px 20px;
  background-position:
    0 0,
    0 10px,
    10px -10px,
    -10px 0;
}
.image-area img {
  display: block;
  max-width: 100%;
  height: auto;
}
.overlay-images {
  position: relative;
  max-width: 100%;
}
.overlay-image {
  position: absolute;
  top: 0;
  left: 0;
}
.image-message {
  padding: 20px;
  color: #8e8fa2;
  font-size: 13px;
  text-align: center;
}
@media (max-width: 1000px) {
  .review-layout {
    grid-template-columns: 1fr;
  }
}
</style>
