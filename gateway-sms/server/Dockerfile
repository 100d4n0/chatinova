FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server.js ./
RUN mkdir -p /data && chown -R node:node /app /data
USER node
ENV NODE_ENV=production PORT=8787 DATA_FILE=/data/messages.json
EXPOSE 8787
CMD ["node", "server.js"]
