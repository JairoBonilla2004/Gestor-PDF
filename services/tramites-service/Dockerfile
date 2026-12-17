FROM node:22-bookworm-slim AS compilar
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=compilar /app/node_modules ./node_modules
COPY --from=compilar /app/dist ./dist
USER node
ENV NODE_ENV=production
EXPOSE 3001
CMD ["node","dist/main.js"]
