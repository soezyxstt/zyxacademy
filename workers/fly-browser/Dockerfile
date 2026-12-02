FROM node:22-bookworm-slim

ENV NODE_ENV=production
ENV PORT=8080
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

WORKDIR /app

# Install Chromium system dependencies and print fonts used by Diktat templates
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    fonts-dejavu-core \
    fonts-liberation \
    fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --omit=dev \
    && npx playwright-core install chromium --with-deps \
    && rm -rf /var/lib/apt/lists/* /root/.npm

COPY server.mjs ./

# Run as a non-root user for container hardening
RUN chown -R node:node /app /ms-playwright
USER node

EXPOSE 8080

CMD ["node", "server.mjs"]
