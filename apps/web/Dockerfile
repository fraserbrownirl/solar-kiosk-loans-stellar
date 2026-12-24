FROM node:24-alpine
WORKDIR /app
COPY . .
RUN npm ci --no-audit --no-fund && npm run build -w @solar/shared && npm run build -w @solar/web
ENV NODE_ENV=production
USER node
EXPOSE 5173
CMD ["npm", "run", "start", "-w", "@solar/web"]
