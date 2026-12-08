# Kanati LMS as a container, for any host that runs one (docs/install.md, "A Node.js server or container").
#
# The base image is pinned by its version and its digest, so every build starts from exactly the same image. To move
# to a newer Node.js 24 release, change both together: the digest is shown beside the tag on Docker Hub, or by
# `docker buildx imagetools inspect node:<tag>`.
ARG NODE_IMAGE=node:24.22.3-alpine3.24@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5

# 1. Build the site, with the tools that needs.
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# 2. Only what the site needs to run: no build tools, test tools or install scripts.
FROM ${NODE_IMAGE} AS production-dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --ignore-scripts && npm cache clean --force

# 3. The image that runs: the built site, its database changes and the commands to look after it, as a user that
#    cannot change any of them.
FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY package.json package-lock.json server.js ./
COPY --from=build /app/build ./build
# The database changes, for `npm run db:migrate`, and the commands it and `npm run doctor`, `npm run admin:create`
# and `npm run check:reset` use, with the few files of the site those commands and server.js read.
COPY drizzle ./drizzle
COPY scripts/migrate.ts scripts/network.ts scripts/doctor.ts scripts/create-admin.ts scripts/reset-sign-in-check.ts scripts/db-account.ts scripts/tls-check.ts ./scripts/
COPY app/server/readiness.ts app/server/log.ts app/server/crypto.server.ts app/server/person-index.ts ./app/server/
COPY app/config/demo-visitors.ts app/config/email-address.ts ./app/config/
COPY server/hardening.ts server/database-pool.ts server/database-account.ts server/tls-probe.ts server/logging.ts ./server/
# The one folder the site writes to, when it keeps files on this server's disk (STORAGE_PROVIDER=disk).
RUN mkdir -p /app/storage && chown node:node /app/storage
USER node
EXPOSE 3000
# The site answers only over HTTPS (TLS_CERT_FILE and TLS_KEY_FILE). This check stays inside the container, where the
# certificate's own name does not apply, so it does not check the name; the host's proxy and visitors do.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD node -e "require('node:https').get({host:'127.0.0.1',port:process.env.PORT||3000,path:'/health',rejectUnauthorized:false},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
# Node itself rather than npm, so it receives the host's signal to stop and can finish what it is doing.
CMD ["node", "server.js"]
