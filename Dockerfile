FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir promptImages && chown node:node promptImages
COPY . .
USER node
EXPOSE 5000
CMD ["npm", "start"]
