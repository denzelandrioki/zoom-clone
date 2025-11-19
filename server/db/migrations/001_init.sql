-- Инициализация схемы для видеоконференций

CREATE TABLE IF NOT EXISTS rooms (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  -- Дополнительные метаданные (например, название комнаты, создатель и т.п.)
  metadata JSONB
);

-- История участников комнат (на будущее)
CREATE TABLE IF NOT EXISTS room_participants (
  id BIGSERIAL PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  socket_id TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_room_participants_room_id ON room_participants(room_id);


