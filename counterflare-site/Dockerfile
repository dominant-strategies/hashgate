FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY api ./api
COPY public ./public
COPY src ./src
COPY vendor ./vendor
ENV HOST=0.0.0.0 PORT=8790
EXPOSE 8790
CMD ["node", "./src/server.mjs"]
