# One image for every Node service: api, worker and the migrate job differ only in their command.
# Node and pnpm repeat devEngines in package.json; `pnpm check:pins` fails CI when they drift.
FROM node:26.13.1-slim AS app
RUN npm install --global pnpm@12.23.0
WORKDIR /app
# The whole workspace, installed in place. Workspace packages export .ts source,
# and Node won't strip types under node_modules, so pnpm's symlinks must stay
# (no `pnpm deploy`, whose copies land inside node_modules).
COPY . .
RUN pnpm install --frozen-lockfile
ENV NODE_ENV=production
CMD ["node", "apps/api/src/main.ts"]

FROM app AS web-build
RUN pnpm --filter web build

FROM nginx:1.29-alpine AS web
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/apps/web/dist /usr/share/nginx/html
