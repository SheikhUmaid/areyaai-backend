FROM node:22-alpine




COPY package*.json ./

RUN npm i

COPY . .

EXPOSE 3000


CMD [ "npm", "run", "prod" ]

