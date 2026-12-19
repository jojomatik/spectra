import { getLocales } from "@jojomatik/nuxt-bundle";
import vuetifyOptions from "./vuetify-options";

export default defineNuxtConfig({
  extends: ["@jojomatik/nuxt-bundle"],
  app: {
    head: {
      title: "Spectra",
    },
  },
  runtimeConfig: {
    public: {
      gitRef: process.env.GIT_REF || "development",
      gitSha: process.env.GIT_SHA || "development",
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
});
