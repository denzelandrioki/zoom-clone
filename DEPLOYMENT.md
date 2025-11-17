# Руководство по развертыванию в продакшене

## Быстрый старт

### 1. Установка зависимостей

```bash
npm install --production
cd client && npm install && npm run build
```

### 2. Настройка переменных окружения

Скопируйте `.env.example` в `.env` и настройте:

```bash
cp server/.env.example server/.env
```

Отредактируйте `server/.env`:
- Установите `NODE_ENV=production`
- Настройте `ALLOWED_ORIGINS` с вашими доменами
- Настройте другие параметры

### 3. Установка дополнительных зависимостей для продакшена

```bash
npm install --save helmet express-rate-limit
```

### 4. Запуск

```bash
# Используйте production версию сервера
NODE_ENV=production node server/index.production.js

# Или через PM2
pm2 start server/index.production.js --name zoom-clone
```

## Настройка HTTPS

### Вариант 1: Nginx как reverse proxy (рекомендуется)

1. Установите Nginx
2. Настройте SSL сертификат (Let's Encrypt):

```bash
sudo certbot --nginx -d yourdomain.com
```

3. Конфигурация Nginx (`/etc/nginx/sites-available/zoom-clone`):

```nginx
server {
    listen 80;
    server_name yourdomain.com;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name yourdomain.com;

    ssl_certificate /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;

    # SSL настройки
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    # Проксирование на Node.js сервер
    location / {
        proxy_pass http://localhost:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        
        # Таймауты для WebSocket
        proxy_read_timeout 86400;
    }

    # Статические файлы React
    location /static {
        alias /path/to/client/build/static;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
```

### Вариант 2: Прямой HTTPS в Node.js

Используйте `https` модуль с сертификатами:

```javascript
const https = require('https');
const fs = require('fs');

const options = {
  key: fs.readFileSync('path/to/private-key.pem'),
  cert: fs.readFileSync('path/to/certificate.pem')
};

const server = https.createServer(options, app);
```

## Использование PM2 для управления процессом

```bash
# Установка PM2
npm install -g pm2

# Запуск
pm2 start server/index.production.js --name zoom-clone

# Автозапуск при перезагрузке
pm2 startup
pm2 save

# Мониторинг
pm2 monit

# Логи
pm2 logs zoom-clone
```

## Docker развертывание

Создайте `Dockerfile`:

```dockerfile
FROM node:18-alpine

WORKDIR /app

# Копируем package.json
COPY package*.json ./
COPY client/package*.json ./client/

# Устанавливаем зависимости
RUN npm install --production
RUN cd client && npm install && npm run build

# Копируем код
COPY . .

EXPOSE 5000

CMD ["node", "server/index.production.js"]
```

Запуск:

```bash
docker build -t zoom-clone .
docker run -d -p 5000:5000 --env-file server/.env zoom-clone
```

## Настройка TURN сервера

### Использование coturn

1. Установите coturn:

```bash
sudo apt-get install coturn
```

2. Настройте `/etc/turnserver.conf`:

```
listening-port=3478
tls-listening-port=5349
realm=yourdomain.com
server-name=yourdomain.com
user=turnuser:turnpassword
```

3. Обновите клиент для использования TURN сервера:

```javascript
const peer = new RTCPeerConnection({
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    {
      urls: 'turn:yourdomain.com:3478',
      username: 'turnuser',
      credential: 'turnpassword'
    }
  ]
});
```

## Мониторинг

### Health Check

Эндпоинт `/health` доступен для проверки состояния:

```bash
curl http://localhost:5000/health
```

### Логирование

Рекомендуется использовать структурированное логирование:

```bash
npm install winston
```

## Безопасность

1. ✅ Настроен CORS с белым списком доменов
2. ✅ Добавлен rate limiting
3. ✅ Используется helmet для безопасности заголовков
4. ✅ Валидация всех входных данных
5. ⚠️ Настроить firewall (открыть только необходимые порты)
6. ⚠️ Регулярно обновлять зависимости
7. ⚠️ Использовать секреты из переменных окружения

## Масштабирование

Для масштабирования на несколько серверов:

1. Используйте Redis для Socket.io адаптера
2. Настройте load balancer
3. Используйте SFU медиа-сервер вместо mesh topology

```bash
npm install @socket.io/redis-adapter redis
```

## Резервное копирование

Если используется база данных, настройте регулярные бэкапы:

```bash
# PostgreSQL
pg_dump -U user database_name > backup.sql

# MongoDB
mongodump --out /backup/path
```

