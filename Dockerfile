# Agenda Clínica: imagem única para a API e para o worker (o comando muda no docker compose).
# Build em estágios: a imagem final não leva TypeScript, testes nem dependências de desenvolvimento.

# ---- Estágio 1: dependências (camada reaproveitada enquanto o package-lock não muda) ----
FROM node:22-alpine AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- Estágio 2: compilação TypeScript -> JavaScript ----
FROM dependencias AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ---- Estágio 3: execução ----
FROM node:22-alpine AS execucao
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
COPY docs/api/openapi.yaml ./docs/api/openapi.yaml

# Usuário sem privilégios, que já existe na imagem oficial do Node.
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
