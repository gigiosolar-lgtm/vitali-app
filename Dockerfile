FROM node:24-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --ignore-scripts

COPY server.js db.js voice_brain.js ./
COPY public ./public

ENV PORT=3030
EXPOSE 3030

CMD ["node", "server.js"]
