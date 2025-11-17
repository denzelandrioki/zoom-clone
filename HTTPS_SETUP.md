# Решение проблемы доступа к камере/микрофону через IP адрес

## Проблема

При доступе к приложению через IP адрес (например, `http://10.180.106.18:3000`) браузер блокирует доступ к камере и микрофону, так как современные браузеры требуют **HTTPS** для работы с медиа-устройствами (кроме localhost).

## Решения

### Вариант 1: Использование флагов браузера (для разработки)

Это временное решение для тестирования. **Не используйте в продакшене!**

#### Chrome/Edge:
```bash
chrome.exe --unsafely-treat-insecure-origin-as-secure="http://10.180.106.18:3000" --user-data-dir="C:/temp/chrome-dev"
```

#### Firefox:
1. Откройте `about:config`
2. Найдите `media.getusermedia.insecure.enabled`
3. Установите значение `true`
4. Найдите `media.getusermedia.https_only`
5. Установите значение `false`

### Вариант 2: Настройка HTTPS (рекомендуется)

#### Использование самоподписанного сертификата

1. **Установите `mkcert`** (для создания локальных сертификатов):
   ```bash
   # Windows (через Chocolatey)
   choco install mkcert
   
   # Или скачайте с https://github.com/FiloSottile/mkcert/releases
   ```

2. **Создайте локальный CA**:
   ```bash
   mkcert -install
   ```

3. **Создайте сертификат для вашего IP**:
   ```bash
   mkcert 10.180.106.18 localhost 127.0.0.1
   ```
   Это создаст файлы `10.180.106.18+2.pem` и `10.180.106.18+2-key.pem`

4. **Настройте сервер для использования HTTPS**:

   Создайте файл `server/https-server.js`:
   ```javascript
   const express = require('express');
   const https = require('https');
   const fs = require('fs');
   const path = require('path');
   
   const app = express();
   
   // Загрузите сертификаты
   const options = {
     key: fs.readFileSync(path.join(__dirname, '../10.180.106.18+2-key.pem')),
     cert: fs.readFileSync(path.join(__dirname, '../10.180.106.18+2.pem'))
   };
   
   const httpsServer = https.createServer(options, app);
   
   // ... остальной код сервера ...
   
   const PORT = process.env.PORT || 5000;
   httpsServer.listen(PORT, () => {
     console.log(`HTTPS сервер запущен на порту ${PORT}`);
   });
   ```

5. **Настройте React для HTTPS**:
   
   Создайте файл `client/.env`:
   ```
   HTTPS=true
   SSL_CRT_FILE=../10.180.106.18+2.pem
   SSL_KEY_FILE=../10.180.106.18+2-key.pem
   ```

### Вариант 3: Использование ngrok (для тестирования)

1. Установите ngrok: https://ngrok.com/
2. Запустите туннель:
   ```bash
   ngrok http 3000
   ```
3. Используйте предоставленный HTTPS URL

### Вариант 4: Настройка через reverse proxy (nginx)

Пример конфигурации nginx с SSL:

```nginx
server {
    listen 443 ssl;
    server_name 10.180.106.18;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

## Автоматическое определение URL

Код был обновлен для автоматического определения URL на основе текущего хоста. Теперь:
- Если вы заходите через `http://10.180.106.18:3000`, API и Socket.io автоматически будут использовать `http://10.180.106.18:5000`
- Вы можете переопределить это через переменные окружения в `client/.env`

## Проверка

После настройки HTTPS:
1. Откройте `https://10.180.106.18:3000` (или ваш настроенный URL)
2. Примите предупреждение о самоподписанном сертификате (это нормально для разработки)
3. Разрешите доступ к камере/микрофону
4. Приложение должно работать корректно

## Важные замечания

- **Для продакшена** всегда используйте валидные SSL сертификаты (Let's Encrypt, Cloudflare и т.д.)
- Самоподписанные сертификаты работают только после установки CA в систему
- Флаги браузера для отключения проверки безопасности **не должны использоваться в продакшене**

