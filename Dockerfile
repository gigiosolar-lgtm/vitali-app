FROM node:24-alpine

WORKDIR /app

COPY package.json ./
COPY server.js db.js ./
COPY public ./public

ENV PORT=3030
EXPOSE 3030

CMD ["node", "server.js"]
