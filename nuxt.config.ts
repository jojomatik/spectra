import { getLocales } from "@jojomatik/nuxt-bundle";
import vuetifyOptions from "./vuetify-options";

export default defineNuxtConfig({
  extends: ["@jojomatik/nuxt-bundle"],
  app: {
    head: {
      title: "Spectra",
    },
  },
  site: {
    url:
      process.env.NUXT_PUBLIC_SITE_URL ??
      process.env.SPECTRA_PUBLIC_ORIGIN ??
      "https://spectra.example.com",
    description: "A self-hosted visual regression testing platform.",
  },
  seo: { automaticTwitterTags: false },
  sitemap: { zeroPrerender: true },
  image: { provider: "none" },
  ogImage: { enabled: false },
  licenseModule: {
    allowedLicenses: [
      "MIT",
      "Apache-2.0",
      "BSD-2-Clause",
      "BSD-3-Clause",
      "0BSD",
      "OFL-1.1",
      "ISC",
    ],
  },
  runtimeConfig: {
    public: {
      gitRef: process.env.GIT_REF ?? "",
      gitSha:
        process.env.GIT_SHA ??
        (process.env.NODE_ENV !== "production" ? "development" : ""),
    },
  },
  faviconModule: {
    enabled: true,
  },
  i18n: {
    locales: getLocales(),
    defaultLocale: "en",
    restructureDir: ".",
    langDir: "locales",
  },
  vuetify: {
    vuetifyOptions,
    // Nuxt 4.6+ ships a built-in `useLayout` which collides with Vuetify's.
    moduleOptions: { prefixComposables: ["useLayout"] },
  },
  modules: ["./modules/db-viewer/module"],
  dbViewer: {
    adapter: "~~/server/db/db_viewer_adapter",
    apiBase: "/api/admin/database",
    defaultItemsPerPage: 25,
    pageSizes: [25, 50],
    route: "/admin/database",
    schemas: ["public", "auth"],
    restrictedTables: [
      "auth.*",
      "spectra_github_settings",
      "spectra_login_attempts",
    ],
  },
});
