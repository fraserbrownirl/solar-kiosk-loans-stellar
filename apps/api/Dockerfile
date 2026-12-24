FROM node:24-alpine
WORKDIR /app
COPY . .
RUN npm ci --no-audit --no-fund && npm run build -w @solar/shared && npm run build -w @solar/api
ENV NODE_ENV=production
USER node
EXPOSE 3001
CMD ["npm", "run", "start", "-w", "@solar/api"]
