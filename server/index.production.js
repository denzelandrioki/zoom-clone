const path = require('path');
const dotenv = require('dotenv');

// Загружаем переменные окружения из server/.env (если файл есть)
dotenv.config({ path: path.resolve(__dirname, '.env') });
// Дополнительно пробуем подхватить общую .env из корня проекта
dotenv.config();

const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const { v4: uuidv4, validate: validateUUID } = require('uuid');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { validateRequest } = require('./middleware/validator');
const { createRoomBodySchema, roomIdParamSchema } = require('./validators/rooms');
const { schemas: socketSchemas, safeParse: safeParseSocketPayload } = require('./validators/socket');
const db = require('./db');

const app = express();
const server = http.createServer(app);

// Конфигурация из переменных окружения
const PORT = process.env.PORT || 5000;
const NODE_ENV = process.env.NODE_ENV || 'development';
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS 
  ? process.env.ALLOWED_ORIGINS.split(',')
  : (NODE_ENV === 'production' ? [] : ['http://localhost:3000']);

const MAX_PARTICIPANTS_PER_ROOM = parseInt(process.env.MAX_PARTICIPANTS_PER_ROOM || '50', 10);
const ROOM_TIMEOUT_MS = parseInt(process.env.ROOM_TIMEOUT_MS || '3600000', 10); // 1 час по умолчанию

// Безопасность
app.use(helmet({
  contentSecurityPolicy: false, // Отключаем для WebSocket
  crossOriginEmbedderPolicy: false
}));

// CORS с правильной конфигурацией
const corsOptions = {
  origin: function (origin, callback) {
    if (NODE_ENV === 'development' || !origin || ALLOWED_ORIGINS.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'OPTIONS']
};

app.use(cors(corsOptions));

// Rate limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 минут
  max: 100, // максимум 100 запросов с одного IP
  message: 'Слишком много запросов с этого IP, попробуйте позже.'
});

app.use('/api/', apiLimiter);
app.use(express.json({ limit: '10mb' }));

// Socket.io с правильной конфигурацией CORS
const io = socketIo(server, {
  cors: corsOptions,
  transports: ['websocket', 'polling'],
  pingTimeout: 60000,
  pingInterval: 25000
});

// Кэш активных комнат и участников (источник правды — БД)
const activeRooms = new Map();

const getRoomCache = (roomId) => activeRooms.get(roomId);

const setRoomCache = (roomId, roomData = {}) => {
  if (!activeRooms.has(roomId)) {
    activeRooms.set(roomId, {
      id: roomId,
      participants: new Map(),
      createdAt: roomData.createdAt || new Date(),
      lastActivity: roomData.lastActivity || new Date()
    });
  }
  return activeRooms.get(roomId);
};

const ensureRoomInCache = async (roomId) => {
  let cachedRoom = getRoomCache(roomId);
  if (cachedRoom) {
    return cachedRoom;
  }
  const roomFromDb = await db.getRoomById(roomId);
  if (!roomFromDb) {
    return null;
  }
  cachedRoom = setRoomCache(roomId, { createdAt: new Date(roomFromDb.created_at) });
  return cachedRoom;
};

// Очистка неактивных комнат
setInterval(() => {
  const now = Date.now();
  activeRooms.forEach((room, roomId) => {
    if (now - room.createdAt.getTime() > ROOM_TIMEOUT_MS && room.participants.size === 0) {
      activeRooms.delete(roomId);
      console.log(`Удалена неактивная комната: ${roomId}`);
    }
  });
}, 60000); // Проверка каждую минуту

// Валидация UUID
const isValidUUID = (str) => {
  return validateUUID(str);
};

// Валидация roomId
const sanitizeMetadata = (metadata = {}) =>
  JSON.parse(JSON.stringify(metadata));

// Обработка ошибок
const errorHandler = (err, req, res, next) => {
  console.error('Ошибка:', err);
  res.status(err.status || 500).json({
    error: NODE_ENV === 'production' 
      ? 'Internal server error' 
      : err.message
  });
};

// Health check endpoint
app.get('/health', async (req, res, next) => {
  try {
    const dbStats = await db.getRoomsStats();
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      roomsCache: activeRooms.size,
      totalParticipants: Array.from(activeRooms.values())
        .reduce((sum, room) => sum + room.participants.size, 0),
      totalRooms: dbStats?.total_rooms ?? 0
    });
  } catch (error) {
    next(error);
  }
});

// API для создания комнаты
app.post('/api/rooms', validateRequest({ body: createRoomBodySchema }), async (req, res, next) => {
  try {
    const roomId = uuidv4();
    const metadata = sanitizeMetadata(req.body.metadata);

    const room = await db.createRoom({
      id: roomId,
      metadata: Object.keys(metadata).length > 0 ? metadata : null
    });

    setRoomCache(roomId, { createdAt: new Date(room.created_at) });

    res.json({
      roomId: room.id,
      createdAt: room.created_at,
      metadata: room.metadata
    });
  } catch (error) {
    next(error);
  }
});

// API для получения информации о комнате
app.get('/api/rooms/:roomId', validateRequest({ params: roomIdParamSchema }), async (req, res, next) => {
  try {
    const room = await db.getRoomById(req.params.roomId);
    if (!room) {
      return res.status(404).json({ error: 'Room not found' });
    }
    const cachedRoom = getRoomCache(room.id);
    const participantCount = cachedRoom ? cachedRoom.participants.size : 0;
    res.json({
      id: room.id,
      participantCount,
      createdAt: room.created_at,
      endedAt: room.ended_at,
      metadata: room.metadata || {}
    });
  } catch (error) {
    next(error);
  }
});

// WebSocket соединения для сигналинга WebRTC
io.on('connection', (socket) => {
  console.log('Пользователь подключен:', socket.id);

  // Присоединение к комнате
  socket.on('join-room', async (roomId, userId) => {
    try {
      const payloadValidation = safeParseSocketPayload(socketSchemas.joinRoom, { roomId, userId });
      if (!payloadValidation.success) {
        socket.emit('error', { message: payloadValidation.message });
        return;
      }

      const roomFromCache = await ensureRoomInCache(roomId);
      if (!roomFromCache) {
        socket.emit('error', { message: 'Room not found' });
        return;
      }

      socket.join(roomId);
      
      const room = roomFromCache;
      
      // Проверка лимита участников
      if (room.participants.size >= MAX_PARTICIPANTS_PER_ROOM) {
        socket.emit('error', { message: 'Room is full' });
        socket.leave(roomId);
        return;
      }

      room.participants.set(socket.id, { userId, socketId: socket.id });
      room.lastActivity = new Date();
      
      // Уведомляем других участников о новом пользователе
      socket.to(roomId).emit('user-joined', { userId, socketId: socket.id });
      
      // Отправляем список существующих участников новому пользователю
      const existingUsers = Array.from(room.participants.values())
        .filter(p => p.socketId !== socket.id)
        .map(p => ({ userId: p.userId, socketId: p.socketId }));
      
      socket.emit('existing-users', existingUsers);
      
      console.log(`Пользователь ${userId} присоединился к комнате ${roomId}`);
    } catch (error) {
      console.error('Ошибка при присоединении к комнате:', error);
      socket.emit('error', { message: 'Failed to join room' });
    }
  });

  // Передача WebRTC offer
  socket.on('offer', (data) => {
    try {
      const payloadValidation = safeParseSocketPayload(socketSchemas.offer, data);
      if (!payloadValidation.success) {
        socket.emit('error', { message: payloadValidation.message });
        return;
      }
      const { target, offer } = payloadValidation.data;
      socket.to(target).emit('offer', {
        offer,
        sender: socket.id
      });
    } catch (error) {
      console.error('Ошибка при передаче offer:', error);
    }
  });

  // Передача WebRTC answer
  socket.on('answer', (data) => {
    try {
      const payloadValidation = safeParseSocketPayload(socketSchemas.answer, data);
      if (!payloadValidation.success) {
        socket.emit('error', { message: payloadValidation.message });
        return;
      }
      const { target, answer } = payloadValidation.data;
      socket.to(target).emit('answer', {
        answer,
        sender: socket.id
      });
    } catch (error) {
      console.error('Ошибка при передаче answer:', error);
    }
  });

  // Передача ICE кандидатов
  socket.on('ice-candidate', (data) => {
    try {
      const payloadValidation = safeParseSocketPayload(socketSchemas.ice, data);
      if (!payloadValidation.success) {
        socket.emit('error', { message: payloadValidation.message });
        return;
      }
      const { target, candidate } = payloadValidation.data;
      socket.to(target).emit('ice-candidate', {
        candidate,
        sender: socket.id
      });
    } catch (error) {
      console.error('Ошибка при передаче ICE candidate:', error);
    }
  });

  // Отключение от комнаты
  socket.on('leave-room', (roomId) => {
    try {
      socket.leave(roomId);
      
      if (activeRooms.has(roomId)) {
        const room = activeRooms.get(roomId);
        room.participants.delete(socket.id);
        room.lastActivity = new Date();
        
        // Уведомляем других участников
        socket.to(roomId).emit('user-left', { socketId: socket.id });
        
        // Удаляем комнату, если она пуста
        if (room.participants.size === 0) {
          // Не удаляем сразу, даем время на переподключение
          setTimeout(() => {
            if (activeRooms.has(roomId) && activeRooms.get(roomId).participants.size === 0) {
              activeRooms.delete(roomId);
            }
          }, 5000);
        }
      }
      
      console.log(`Пользователь ${socket.id} покинул комнату ${roomId}`);
    } catch (error) {
      console.error('Ошибка при выходе из комнаты:', error);
    }
  });

  // Обработка ошибок
  socket.on('error', (error) => {
    console.error('Socket error:', error);
  });

  // Отключение
  socket.on('disconnect', (reason) => {
    console.log('Пользователь отключен:', socket.id, 'Причина:', reason);
    
    // Удаляем пользователя из всех комнат
    activeRooms.forEach((room, roomId) => {
      if (room.participants.has(socket.id)) {
        room.participants.delete(socket.id);
        room.lastActivity = new Date();
        socket.to(roomId).emit('user-left', { socketId: socket.id });
        
        if (room.participants.size === 0) {
          setTimeout(() => {
            if (activeRooms.has(roomId) && activeRooms.get(roomId).participants.size === 0) {
              activeRooms.delete(roomId);
            }
          }, 5000);
        }
      }
    });
  });
});

// Обработка ошибок
app.use(errorHandler);

// Graceful shutdown
const gracefulShutdown = () => {
  console.log('Получен сигнал завершения, закрываем сервер...');
  server.close(() => {
    console.log('HTTP сервер закрыт');
    io.close(() => {
      console.log('Socket.io сервер закрыт');
      process.exit(0);
    });
  });

  // Принудительное завершение через 10 секунд
  setTimeout(() => {
    console.error('Принудительное завершение');
    process.exit(1);
  }, 10000);
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

server.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
  console.log(`Режим: ${NODE_ENV}`);
  console.log(`Разрешенные источники: ${ALLOWED_ORIGINS.join(', ') || 'все (development)'}`);
});

