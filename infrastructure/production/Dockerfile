FROM node:24.22.3-alpine3.24@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS base
WORKDIR /server

FROM base AS workspace
RUN npm install -g pnpm@12.23.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY backend/package.json ./backend/
COPY storefront/package.json ./storefront/

FROM workspace AS api-build
RUN pnpm install --frozen-lockfile --filter @ecommerce-starter/backend...
WORKDIR /server/backend
COPY backend/medusa-config.ts backend/tsconfig.json ./
COPY backend/src ./src
ENV NODE_ENV=production URL_REDIRECTS_ENABLED=true
RUN node_modules/.bin/medusa build && test -f .medusa/server/public/admin/index.html

FROM base AS api
ENV NODE_ENV=production
COPY --from=api-build /server/node_modules /server/node_modules
WORKDIR /server/backend
COPY --from=api-build /server/backend/node_modules ./node_modules
COPY --from=api-build --chown=node:node /server/backend/.medusa/server ./
USER node
CMD ["/server/backend/node_modules/.bin/medusa","start"]

FROM workspace AS web-build
RUN pnpm install --frozen-lockfile --filter @ecommerce-starter/storefront...
WORKDIR /server/storefront
COPY storefront/tsconfig.json storefront/nuxt.config.ts storefront/eslint.config.mjs ./
COPY storefront/app ./app
COPY storefront/server ./server
COPY storefront/shared ./shared
COPY storefront/content ./content
COPY storefront/public ./public
RUN NODE_ENV=production node_modules/.bin/nuxt build

FROM base AS web
ENV NODE_ENV=production
WORKDIR /server/storefront
COPY --from=web-build /server/storefront/.output ./.output
COPY storefront/content ./content
USER node
CMD ["node",".output/server/index.mjs"]
