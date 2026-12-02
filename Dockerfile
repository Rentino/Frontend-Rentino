# Build stage ---------------------------------------------------------------
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Next.js inlines NEXT_PUBLIC_* at build time, so it must be present here, not
# only at runtime. Override it for a real domain:
#   docker build --build-arg NEXT_PUBLIC_API_URL=https://api.example.com/api/v1 .
ARG NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

# Next 16 writes `.next/standalone` when this is set; the output contains its
# own trimmed node_modules and a server.js entrypoint.
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# Runtime stage -------------------------------------------------------------
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN groupadd --system --gid 1001 nodejs \
 && useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]
