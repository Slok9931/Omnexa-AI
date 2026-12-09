FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Vite inlines these at build time
ARG VITE_SERVER_URL=http://localhost:8000
ARG VITE_FIREBASE_API_KEY
ENV VITE_SERVER_URL=$VITE_SERVER_URL VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
