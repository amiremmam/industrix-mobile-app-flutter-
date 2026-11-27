FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY src ./src
COPY db ./db
COPY ../web /web
COPY ../admin /admin
COPY ../design-tokens.json /design-tokens.json
COPY ../industrx-professional-logo.png /industrx-professional-logo.png
ENV NODE_ENV=production PORT=4000 DATABASE_PATH=/data/industrix.db UPLOAD_DIR=/data/uploads
EXPOSE 4000
CMD ["sh", "-c", "node db/migrate.js && node db/seed.js && node src/server.js"]
