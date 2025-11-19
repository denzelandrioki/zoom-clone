# Настройка базы данных

Используем PostgreSQL в качестве источника данных для комнат и истории.

## 1. Переменные окружения

Пример файла `server/env.example`:

```
NODE_ENV=development
PORT=5000
ALLOWED_ORIGINS=http://localhost:3000
MAX_PARTICIPANTS_PER_ROOM=50
ROOM_TIMEOUT_MS=3600000

PGHOST=localhost
PGPORT=5432
PGDATABASE=vidconf_db
PGUSER=vidconf
PGPASSWORD="your-secure-password"
PGSSL=false
PGPOOL_MAX=10
```

Скопируйте его и переименуйте:

```bash
cp server/env.example server/.env
```

Настройте значения под ваш сервер/БД. Если пароль содержит символы `#`, `!`, `%` и т.д., возьмите его в кавычки (как в примере). В продакшене используйте безопасные пароли и включайте SSL при необходимости.

## 2. Миграции

SQL миграции лежат в `server/db/migrations`. Первичная миграция `001_init.sql` создаёт таблицы:

- `rooms` — хранение комнат и метаданных
- `room_participants` — история участников (на будущее)

Запустить миграцию можно командой:

```bash
psql -h <host> -p <port> -U <user> -d <database> -f server/db/migrations/001_init.sql
```

Для вашей тестовой базы это будет:

```bash
psql -h localhost -p 5432 -U vidconf -d vidconf_db -f server/db/migrations/001_init.sql
```

> ⚠️ Убедитесь, что переменная `PGPASSWORD` (или `.pgpass`) задана, чтобы не вводить пароль каждый раз.

## 3. Проверка подключения

После запуска миграций и настройки `.env`:

```bash
cd server
cp env.example .env # если ещё не сделали
npm start            # или npm run server:prod
```

При старте сервер выведет разрешённые источники и подключится к PostgreSQL. Для проверки используйте:

```bash
curl http://localhost:5000/health
```

Ожидаемый ответ:

```json
{
  "status": "ok",
  "roomsCache": 0,
  "totalParticipants": 0,
  "totalRooms": 0
}
```

## 4. Создание комнаты

```bash
curl -X POST http://localhost:5000/api/rooms
```

Ответ содержит `roomId`, после чего комнату можно получить:

```bash
curl http://localhost:5000/api/rooms/<roomId>
```

## 5. Отладка

- Проверяйте логи сервера (`npm start` или `pm2 logs`)
- Для просмотра записей в БД:

```sql
SELECT * FROM rooms ORDER BY created_at DESC;
```

## 6. План развития

- Добавить миграции для хранения истории участников (`room_participants`)
- Сохранение времени завершения (`ended_at`)
- Миграции для дополнительных сущностей (пользователи и т.д.)


