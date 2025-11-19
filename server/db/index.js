const { Pool } = require('pg');

// Конфигурация подключения к БД из переменных окружения
// Пример настроек для локальной разработки:
// PGHOST=localhost
// PGPORT=5432
// PGDATABASE=vidconf_db
// PGUSER=vidconf
// PGPASSWORD=...

const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  port: parseInt(process.env.PGPORT || '5432', 10),
  database: process.env.PGDATABASE || 'vidconf_db',
  user: process.env.PGUSER || 'vidconf',
  password: process.env.PGPASSWORD,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: parseInt(process.env.PGPOOL_MAX || '10', 10),
  idleTimeoutMillis: 30000
});

console.log('PGUSER=', process.env.PGUSER);
console.log('PGDATABASE=', process.env.PGDATABASE);
console.log('PGPASSWORD=', process.env.PGPASSWORD);

pool.on('error', (err) => {
  console.error('Неперехваченная ошибка в пуле PostgreSQL:', err);
});

async function query(text, params) {
  const start = Date.now();
  const res = await pool.query(text, params);
  const duration = Date.now() - start;
  if (process.env.NODE_ENV !== 'production') {
    console.log('PG query', { text, duration, rows: res.rowCount });
  }
  return res;
}

async function createRoom({ id, metadata }) {
  const result = await query(
    `INSERT INTO rooms (id, metadata)
     VALUES ($1, $2)
     RETURNING id, created_at, ended_at, metadata`,
    [id, metadata || null]
  );
  return result.rows[0];
}

async function getRoomById(id) {
  const result = await query(
    `SELECT id, created_at, ended_at, metadata
     FROM rooms
     WHERE id = $1`,
    [id]
  );
  return result.rows[0] || null;
}

async function getRoomsStats() {
  const result = await query(
    `SELECT COUNT(*)::INT AS total_rooms
     FROM rooms`
  );
  return result.rows[0];
}

module.exports = {
  pool,
  query,
  createRoom,
  getRoomById,
  getRoomsStats
};


