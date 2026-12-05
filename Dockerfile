FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production BIND_HOST=0.0.0.0
COPY package*.json ./
RUN npm ci --omit=dev && mkdir /data && chown node:node /data
COPY src ./src
COPY fixtures ./fixtures
COPY scripts/inspect.ts ./scripts/inspect.ts
COPY scripts/container-entrypoint.sh /usr/local/bin/datashadow-entrypoint
RUN chmod 755 /usr/local/bin/datashadow-entrypoint
ENTRYPOINT ["/usr/local/bin/datashadow-entrypoint"]
CMD ["node", "src/service.ts", "warehouse"]
