FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production BIND_HOST=0.0.0.0
COPY package*.json ./
RUN npm ci --omit=dev && mkdir /data && chown node:node /data
COPY src ./src
COPY fixtures ./fixtures
COPY scripts/inspect.ts ./scripts/inspect.ts
USER node
