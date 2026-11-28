FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=5173 \
    CHECKOUT_DATA_DIR=/data/checkout

WORKDIR /app
RUN mkdir -p /data/checkout && chown -R node:node /data
COPY package.json server.js index.html postgame-ad.html ./
COPY server/ ./server/
COPY src/ ./src/
COPY assets/ ./assets/
RUN chmod -R u=rwX,go=rX /app

USER node
EXPOSE 5173
CMD ["node", "server.js"]
