FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY server/package*.json ./server/
RUN npm ci --prefix server

COPY client/package*.json ./client/
RUN npm ci --prefix client

COPY server/prisma ./server/prisma
RUN ./server/node_modules/.bin/prisma generate --schema=server/prisma/schema.prisma

COPY server/tsconfig.json ./server/
COPY server/src ./server/src
COPY client ./client

RUN npm --prefix server run build \
  && npm --prefix client run build \
  && rm -rf client/node_modules server/.pgdata server/.pgdata-test

ENV NODE_ENV=production
EXPOSE 4000

CMD ["sh", "-c", "./server/node_modules/.bin/prisma migrate deploy --schema=server/prisma/schema.prisma && node server/dist/index.js"]
