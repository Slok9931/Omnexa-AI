# One image definition for every backend service:
#   docker build -f server/Dockerfile --build-arg SERVICE=gateway -t omnexa-gateway server
# SERVICE is the workspace folder: gateway | services/auth | services/chat | services/agent
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY gateway/package.json gateway/
COPY services/auth/package.json services/auth/
COPY services/chat/package.json services/chat/
COPY services/agent/package.json services/agent/
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-alpine
ARG SERVICE
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY shared ./shared
COPY gateway ./gateway
COPY services ./services
WORKDIR /app/${SERVICE}
USER node
CMD ["node", "index.js"]
