import {
  addTypeTemplate,
  defineNuxtModule,
  resolvePath,
} from "@nuxt/kit";

interface DbViewerOptions {
  apiBase: string;
  adapter: string;
  enabled: boolean;
  defaultItemsPerPage: number;
  pageSizes: number[];
  restrictedTables: string[];
  route: string;
  schemas: string[];
}

declare module "@nuxt/schema" {
  interface PublicRuntimeConfig {
    dbViewer: boolean;
    dbViewerOptions: Pick<
      DbViewerOptions,
      "apiBase" | "route" | "pageSizes" | "defaultItemsPerPage"
    >;
  }
}

export default defineNuxtModule<DbViewerOptions>({
  meta: {
    name: "spectra-db-viewer",
    configKey: "dbViewer",
  },
  defaults: {
    adapter: "~~/server/db/db_viewer_adapter",
    enabled: process.env.NODE_ENV !== "production",
    apiBase: "/api/admin/database",
    defaultItemsPerPage: 25,
    pageSizes: [25, 50],
    restrictedTables: [],
    schemas: ["public"],
    route: "/admin/database",
  },
  setup: async (options, nuxt) => {
    const adapterPath = await resolvePath(options.adapter);
    nuxt.options.runtimeConfig.public.dbViewer = options.enabled;
    nuxt.options.runtimeConfig.public.dbViewerOptions = {
      apiBase: options.apiBase,
      route: options.route,
      pageSizes: options.pageSizes,
      defaultItemsPerPage: options.defaultItemsPerPage,
    };
    nuxt.options.runtimeConfig.dbViewer = {
      maxItemsPerPage: Math.max(...options.pageSizes),
      restrictedTables: options.restrictedTables,
      schemas: options.schemas,
    };
    nuxt.hook("nitro:config", (config) => {
      config.alias ||= {};
      config.alias["#db-viewer-adapter"] = adapterPath;
    });
    addTypeTemplate(
      {
        filename: "types/db-viewer-adapter.d.ts",
        getContents: () =>
          `declare module "#db-viewer-adapter" {
  const adapter: typeof import(${JSON.stringify(adapterPath)}).default;
  export default adapter;
}
`,
      },
      { nitro: true, nuxt: true },
    );
  },
});
