FROM node:26.15.0@sha256:dbb2466ce9312874d6fb2e7424c0b85a11ba3da17d1c322d0760c78c47d031ff AS build
WORKDIR /app
RUN npm install --global --ignore-scripts yarn@1.22.22
COPY package.json yarn.lock ./
COPY capture ./capture
COPY nuxt.config.ts tsconfig.json vuetify-options.ts ./
COPY locales ./locales/
COPY modules ./modules/
RUN yarn install --frozen-lockfile --prefer-offline
COPY . .
ARG git_sha=development
ARG git_ref=
ARG NUXT_PUBLIC_SITE_URL=https://spectra.example.com
ENV GIT_SHA=$git_sha GIT_REF=$git_ref
ENV NUXT_PUBLIC_SITE_URL=$NUXT_PUBLIC_SITE_URL
RUN yarn build

FROM node:26.15.0-alpine@sha256:df75aada7d777a1df91caffb68473c444bd6c9704280d878e6d66b4f638a58d3
ARG git_sha=development
ARG git_ref=
LABEL org.opencontainers.image.revision=$git_sha \
      org.opencontainers.image.ref.name=$git_ref \
      org.opencontainers.image.source="https://github.com/jojomatik/spectra"
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/.output ./.output
COPY --from=build --chown=node:node /app/database ./database
RUN mkdir -p /app/.data/spectra && chown -R node:node /app/.data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"
CMD ["node", ".output/server/index.mjs"]
