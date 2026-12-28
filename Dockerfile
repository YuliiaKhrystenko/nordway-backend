FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.js ./
COPY src ./src
ARG VITE_WEBSITE_URL=http://localhost:3001
ENV VITE_WEBSITE_URL=$VITE_WEBSITE_URL
RUN npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --from=build /app/dist ./dist
COPY server ./server
COPY scripts ./scripts
COPY seed ./seed
RUN mkdir -p /app/.data && chown node:node /app/.data
USER node
ENV HOST=0.0.0.0 PORT=1337 CMS_DATA_DIR=/app/.data
EXPOSE 1337
CMD ["node", "scripts/docker-start.mjs"]
