FROM node:24-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/sky-monitor-sdk/package.json packages/sky-monitor-sdk/package.json
RUN npm ci

COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM node:24-alpine AS runtime

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    SERVE_STATIC=true \
    STATIC_DIR=dist

WORKDIR /app
COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages/sky-monitor-sdk ./packages/sky-monitor-sdk
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/server-dist ./server-dist
RUN mkdir -p /app/data && chown -R node:node /app/data

USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/health/live >/dev/null || exit 1

CMD ["node", "server-dist/index.js"]
