# syntax=docker/dockerfile:1
# One image for both services: the web app (default command) and the worker.
ARG NODE=node:22-trixie-slim

FROM ${NODE} AS build
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN npm run build \
 && cp -r public .next/standalone/public \
 && cp -r .next/static .next/standalone/.next/static

# Backups use the same pg_dump as the database server. Only that and the libraries it needs are taken.
FROM postgres:17-trixie AS postgres
RUN mkdir -p /pg/bin /pg/lib \
 && cp /usr/lib/postgresql/17/bin/pg_dump /usr/lib/postgresql/17/bin/pg_restore /pg/bin/ \
 && ldd /pg/bin/* | awk '$3 ~ /^\// {print $3}' | sort -u | grep -vE '/(libc|libm|libdl|libpthread|librt|libresolv)\.so' | xargs -I{} cp -L {} /pg/lib/

FROM ${NODE}
LABEL org.opencontainers.image.title="Gamebound" org.opencontainers.image.source="https://github.com/masseruk/Gamebound"
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 DATA_DIR=/data WATCH_ROOT=/watch MIGRATIONS_DIR=/app/drizzle NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=postgres /pg /opt/pg
COPY --from=build /src/.next/standalone ./
COPY --from=build /src/dist ./dist
COPY drizzle ./drizzle
COPY docker/entrypoint.sh docker/pg docker/gamebound docker/healthy /usr/local/bin/
RUN chmod 755 /usr/local/bin/entrypoint.sh /usr/local/bin/pg /usr/local/bin/gamebound /usr/local/bin/healthy \
 && ln -s pg /usr/local/bin/pg_dump && ln -s pg /usr/local/bin/pg_restore \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && mkdir -p /data /watch && chown node:node /data
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["healthy"]
ENTRYPOINT ["entrypoint.sh"]
CMD ["app"]
