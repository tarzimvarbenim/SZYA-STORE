FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --chown=node:node . .
RUN mkdir -p /app/data /app/public/uploads && chown -R node:node /app/data /app/public/uploads
USER node
# Canli ortam varsayilandir. Zorunlu degiskenler (MONGODB_URI, SESSION_SECRET,
# PUBLIC_BASE_URL, COOKIE_SECURE=true, SZYA_UPLOAD_DIR ...) eksikse uygulama
# guvenlik geregi baslamaz. Yerel deneme icin: docker run -e NODE_ENV=development ...
ENV NODE_ENV=production SZYA_CONTAINER=1 PORT=5000 PAYTR_TEST_MODE=1
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||5000)+'/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
CMD ["node","server.js"]
