FROM node:22-bookworm-slim AS compilar
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
FROM node:22-bookworm-slim
# qpdf: validar, unir, extraer y proteger. Ghostscript: comprimir
RUN apt-get update && apt-get install -y --no-install-recommends qpdf ghostscript && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=compilar /app/node_modules ./node_modules
COPY --from=compilar /app/dist ./dist
RUN mkdir /almacen && chown node /almacen
USER node
ENV NODE_ENV=production
EXPOSE 3002
CMD ["node","dist/main.js"]
