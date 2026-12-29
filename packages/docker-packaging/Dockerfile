# Desk Queue image. Small on purpose: the service has no libraries, so there is nothing to install.
FROM node:24-alpine

ENV NODE_ENV=production \
    PORT=8080

WORKDIR /srv
COPY app/server.mjs ./server.mjs

# Run as the unprivileged "node" user that the base image already has.
USER node
EXPOSE 8080

# Healthy means GET /health answers 200 within 3 seconds, on whatever PORT the service uses.
HEALTHCHECK --interval=10s --timeout=3s --start-period=2s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Exec form, so node is process 1 and receives "docker stop" (SIGTERM) directly.
CMD ["node", "server.mjs"]
