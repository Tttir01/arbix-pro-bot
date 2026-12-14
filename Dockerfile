# Dockerfile استاندارد بین‌المللی مخصوص استقرار در Koyeb.com و Render.com
FROM node:22-alpine

WORKDIR /app
RUN chown node:node /app
USER node
ENV NEXT_TELEMETRY_DISABLED=1
ENV TZ=Asia/Tehran

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --legacy-peer-deps

COPY --chown=node:node . .
# Dummy build-time URL (overridden at runtime by Render/Koyeb DATABASE_URL env var)
ENV DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/app_db"
RUN npm run build \
  && npm prune --omit=dev --legacy-peer-deps \
  && npm cache clean --force

EXPOSE 3000
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Tables auto-migrate on startup via src/lib/auto-migrate.ts
CMD ["npm", "run", "start"]
