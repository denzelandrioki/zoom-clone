# Быстрая настройка для продакшена

## Шаг 1: Установка зависимостей

```bash
npm install
```

Это установит новые зависимости для продакшена:
- `helmet` - безопасность HTTP заголовков
- `express-rate-limit` - защита от DDoS

## Шаг 2: Настройка переменных окружения

Скопируйте шаблон:

```bash
cp server/env.example server/.env
```

Обновите значения:

```bash
# Режим работы
NODE_ENV=production
PORT=5000

# Разрешенные источники для CORS (через запятую)
ALLOWED_ORIGINS=https://yourdomain.com,https://www.yourdomain.com

# Ограничения комнат
MAX_PARTICIPANTS_PER_ROOM=50
ROOM_TIMEOUT_MS=3600000

# PostgreSQL
PGHOST=localhost
PGPORT=5432
PGDATABASE=vidconf_db
PGUSER=vidconf
PGPASSWORD="super-secure-password"
PGSSL=false
```

**Важно:** замените домены и доступ к БД на реальные. Если пароль содержит символы `#`, `!`, `%` и т.п., возьмите его в кавычки. Подробнее см. `DATABASE_SETUP.md`.

## Шаг 3: Сборка клиента

```bash
cd client
npm install
npm run build
cd ..
```

## Шаг 4: Запуск

```bash
npm start
```

Или через PM2:

```bash
npm install -g pm2
pm2 start server/index.production.js --name zoom-clone
```

## Что изменилось в production версии?

✅ **Безопасность:**
- Правильная настройка CORS (белый список доменов)
- Helmet для безопасности заголовков
- Rate limiting (100 запросов за 15 минут)
- Валидация всех входных данных

✅ **Надежность:**
- Обработка ошибок
- Graceful shutdown
- Health check endpoint (`/health`)
- Автоматическая очистка неактивных комнат

✅ **Ограничения:**
- Максимальное количество участников в комнате
- Таймаут для неактивных комнат
- Валидация UUID формата

## Следующие шаги

1. **HTTPS:** Настройте SSL сертификат (см. `DEPLOYMENT.md`)
2. **База данных:** Замените хранение в памяти на БД
3. **Аутентификация:** Добавьте систему входа
4. **Мониторинг:** Настройте логирование и метрики

Подробнее см. `PRODUCTION_CHECKLIST.md` и `DEPLOYMENT.md`

