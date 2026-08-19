FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY index.js ./
ENV NODE_ENV=production
EXPOSE 8090
CMD ["node", "index.js"]
