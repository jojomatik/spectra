<template>
  <AppShell :title="$t('ui.buildReview')">
    <NuxtLink :to="localePath('/')" class="link small"
      >← {{ $t("ui.backOverview") }}</NuxtLink
    >
    <v-alert
      v-if="error"
      type="error"
      variant="tonal"
      class="error-message"
      role="alert"
      style="margin-top: 20px"
    >
      {{ $t("ui.buildError") }}
    </v-alert>
    <template v-else-if="build">
      <div class="page-heading" style="margin-top: 20px">
        <div>
          <div class="eyebrow">{{ $t("ui.buildReview") }}</div>
          <h1 style="margin-top: 8px">
            {{ build.repository || $t("ui.build") }}
            <v-chip
              size="small"
              variant="flat"
              class="status"
              :class="build.status"
              style="vertical-align: middle; letter-spacing: 0"
              >{{ $t(`status.${build.status}`) }}</v-chip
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
          <v-btn
            variant="text"
            class="button-danger"
            :disabled="
              busy || build.status === 'rejected' || build.status === 'approved'
            "
            @click="reviewBuild('reject')"
          >
            {{ $t("ui.rejectBuild") }}
          </v-btn>
          <v-btn
            variant="text"
            class="button-primary"
            :disabled="busy || build.status === 'approved'"
            @click="reviewBuild('approve')"
          >
            ✓ {{ $t("ui.approveBuild") }}
          </v-btn>
        </div>
      </div>
      <v-alert
        v-if="actionError"
        type="error"
        variant="tonal"
        class="error-message"
        role="alert"
      >
        {{ actionError }}
      </v-alert>
      <div class="review-layout">
        <v-card variant="outlined" class="panel screenshot-list">
          <div class="panel-heading">
            <div>
              <h2>{{ $t("ui.screenshots") }}</h2>
              <p class="subtitle">
                {{ $t("ui.captured", { count: screenshots.length }) }}
              </p>
            </div>
          </div>
          <div v-if="!screenshots.length" class="empty">
            {{ $t("ui.noScreenshots") }}
          </div>
          <v-btn
            v-for="shot in screenshots"
            :key="shot.id"
            variant="text"
            class="screenshot-item"
            :class="{ active: selectedId === shot.id }"
            @click="selectShot(shot.id)"
          >
            <span class="shot-icon">▧</span
            ><span class="shot-details"
              ><strong>{{ shot.name }}</strong
              ><span class="small muted"
                >{{ shot.width }} × {{ shot.height }} ·
                {{
                  $t("ui.changedPixels", {
                    count: shot.diffPixels,
                    percentage: formatPercentage(shot.diffPercentage),
                  })
                }}</span
              ></span
            ><v-chip
              size="small"
              variant="flat"
              class="status"
              :class="shot.status"
              >{{ $t(`status.${shot.status}`) }}</v-chip
            >
          </v-btn>
        </v-card>
        <v-card variant="outlined" class="panel review-panel">
          <template v-if="selected">
            <div class="review-heading">
              <div>
                <h2>{{ selected.name }}</h2>
                <p class="subtitle">
                  {{ selected.width }} × {{ selected.height }} ·
                  {{
                    $t("ui.changedPixels", {
                      count: selected.diffPixels,
                      percentage: formatPercentage(selected.diffPercentage),
                    })
                  }}
                </p>
              </div>
              <v-chip
                size="small"
                variant="flat"
                class="status"
                :class="selected.status"
                >{{ $t(`status.${selected.status}`) }}</v-chip
              >
            </div>
            <div class="shot-review">
              <span class="small muted"
                >{{ $t("ui.review") }}:
                <v-chip
                  size="small"
                  variant="flat"
                  class="status"
                  :class="selected.reviewStatus"
                  >{{ $t(`status.${selected.reviewStatus}`) }}</v-chip
                ></span
              >
              <div class="review-actions">
                <v-btn
                  variant="text"
                  class="button-danger"
                  :disabled="
                    busy ||
                    selected.reviewStatus === 'rejected' ||
                    selected.reviewStatus === 'approved'
                  "
                  @click="reviewScreenshot('reject')"
                >
                  {{ $t("ui.reject") }}
                </v-btn>
                <v-btn
                  variant="text"
                  class="button-secondary"
                  :disabled="busy || selected.reviewStatus === 'approved'"
                  @click="reviewScreenshot('approve')"
                >
                  {{ $t("ui.approve") }}
                </v-btn>
              </div>
            </div>
            <div class="toolbar">
              <CPrimaryTabs
                v-model="mode"
                class="comparison-tabs"
                align-tabs="start"
                :show-arrows="false"
                :aria-label="$t('ui.comparisonView')"
              >
                <v-tab v-for="tab in tabs" :key="tab.value" :value="tab.value">
                  {{ tab.label }}
                </v-tab>
              </CPrimaryTabs>
              <div v-if="mode === 'overlay'" class="opacity-control">
                {{ $t("ui.opacity") }}
                <v-slider
                  v-model="opacity"
                  :min="0"
                  :max="100"
                  hide-details
                  :aria-label="$t('ui.overlayOpacity')"
                />
                {{ opacity }}%
              </div>
            </div>
            <div v-if="mode === 'overlay'" class="image-area">
              <div
                v-if="
                  selected.status === 'added' || selected.status === 'removed'
                "
                class="image-message"
              >
                {{ $t("ui.overlayUnavailable") }}
              </div>
              <div v-else class="overlay-images">
                <img
                  :src="imageUrl(selected.id, 'baseline')"
                  :alt="
                    $t('ui.imageAlt', {
                      name: selected.name,
                      view: $t('ui.before'),
                    })
                  "
                  @error="imageError = true"
                /><img
                  class="overlay-image"
                  :style="{ opacity: opacity / 100 }"
                  :src="imageUrl(selected.id, 'current')"
                  :alt="
                    $t('ui.imageAlt', {
                      name: selected.name,
                      view: $t('ui.overlay'),
                    })
                  "
                  @error="imageError = true"
                />
              </div>
            </div>
            <div v-else class="image-area">
              <div
                v-if="mode === 'baseline' && selected.status === 'added'"
                class="image-message"
              >
                {{ $t("ui.baselineUnavailable") }}
              </div>
              <div
                v-else-if="mode === 'current' && selected.status === 'removed'"
                class="image-message"
              >
                {{ $t("ui.currentUnavailable") }}
              </div>
              <img
                v-else
                :key="`${selected.id}-${mode}-${imageVersion}`"
                :src="imageUrl(selected.id, mode)"
                :alt="
                  $t('ui.imageAlt', {
                    name: selected.name,
                    view: $t(
                      mode === 'baseline'
                        ? 'ui.before'
                        : mode === 'current'
                          ? 'ui.after'
                          : 'ui.diff',
                    ),
                  })
                "
                @error="imageError = true"
              />
            </div>
            <div v-if="imageError" class="image-message" role="alert">
              {{ $t("ui.imageUnavailable") }}
            </div>
          </template>
          <div v-else class="empty">{{ $t("ui.selectScreenshot") }}</div>
        </v-card>
      </div>
    </template>
  </AppShell>
</template>

<script setup lang="ts">
import type { Build, Screenshot } from "~/lib/auth";
const { t } = useI18n();
useHead({ title: () => t("ui.buildReview") });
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
const tabs = computed(
  () =>
    [
      { value: "baseline", label: t("ui.before") },
      { value: "current", label: t("ui.after") },
      { value: "diff", label: t("ui.diff") },
      { value: "overlay", label: t("ui.overlay") },
    ] as const,
);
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
    action === "approve" ? t("ui.confirmApprove") : t("ui.confirmReject");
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
        ? t("ui.baselineApproveError")
        : t(
            action === "approve"
              ? "ui.approveBuildError"
              : "ui.rejectBuildError",
          );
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
        ? t("ui.baselineReviewError")
        : t(
            action === "approve" ? "ui.approveShotError" : "ui.rejectShotError",
          );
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
.comparison-tabs {
  flex: 1 1 260px;
  min-width: 0;
}
.opacity-control {
  display: flex;
  gap: 8px;
  align-items: center;
  color: #88899c;
  font-size: 12px;
}
.opacity-control .v-slider {
  width: 90px;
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
