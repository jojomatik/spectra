FROM node:26.15.0-bookworm-slim AS build
WORKDIR /app
RUN npm install --global --ignore-scripts yarn@1.22.22
COPY package.json yarn.lock ./
COPY capture ./capture
RUN yarn install --frozen-lockfile --non-interactive
COPY . .
ARG GIT_SHA=development
ARG GIT_REF=development
ENV GIT_SHA=$GIT_SHA GIT_REF=$GIT_REF
RUN yarn build

FROM node:26.15.0-bookworm-slim
ARG GIT_SHA=development
ARG GIT_REF=development
LABEL org.opencontainers.image.revision=$GIT_SHA \
      org.opencontainers.image.ref.name=$GIT_REF \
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
