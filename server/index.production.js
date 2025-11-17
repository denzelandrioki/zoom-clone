const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const { v4: uuidv4, validate: validateUUID } = require('uuid');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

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

// Хранилище комнат и пользователей (в продакшене заменить на БД)
const rooms = new Map();

// Очистка неактивных комнат
setInterval(() => {
  const now = Date.now();
  rooms.forEach((room, roomId) => {
    if (now - room.createdAt.getTime() > ROOM_TIMEOUT_MS && room.participants.size === 0) {
      rooms.delete(roomId);
      console.log(`Удалена неактивная комната: ${roomId}`);
    }
  });
}, 60000); // Проверка каждую минуту

// Валидация UUID
const isValidUUID = (str) => {
  return validateUUID(str);
};

// Валидация roomId
const validateRoomId = (req, res, next) => {
  const { roomId } = req.params;
  if (!roomId || !isValidUUID(roomId)) {
    return res.status(400).json({ error: 'Invalid room ID format' });
  }
  next();
};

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
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    rooms: rooms.size,
    totalParticipants: Array.from(rooms.values())
      .reduce((sum, room) => sum + room.participants.size, 0)
  });
});

// API для создания комнаты
app.post('/api/rooms', (req, res, next) => {
  try {
    const roomId = uuidv4();
    rooms.set(roomId, {
      id: roomId,
      participants: new Map(),
      createdAt: new Date(),
      lastActivity: new Date()
    });
    res.json({ roomId });
  } catch (error) {
    next(error);
  }
});

// API для получения информации о комнате
app.get('/api/rooms/:roomId', validateRoomId, (req, res, next) => {
  try {
    const room = rooms.get(req.params.roomId);
    if (!room) {
      return res.status(404).json({ error: 'Room not found' });
    }
    res.json({
      id: room.id,
      participantCount: room.participants.size,
      createdAt: room.createdAt
    });
  } catch (error) {
    next(error);
  }
});

// WebSocket соединения для сигналинга WebRTC
io.on('connection', (socket) => {
  console.log('Пользователь подключен:', socket.id);

  // Присоединение к комнате
  socket.on('join-room', (roomId, userId) => {
    try {
      // Валидация
      if (!roomId || !isValidUUID(roomId)) {
        socket.emit('error', { message: 'Invalid room ID' });
        return;
      }

      if (!userId || typeof userId !== 'string' || userId.length > 100) {
        socket.emit('error', { message: 'Invalid user ID' });
        return;
      }

      socket.join(roomId);
      
      if (!rooms.has(roomId)) {
        rooms.set(roomId, {
          id: roomId,
          participants: new Map(),
          createdAt: new Date(),
          lastActivity: new Date()
        });
      }
      
      const room = rooms.get(roomId);
      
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
      if (!data || !data.target || !data.offer) {
        return;
      }
      socket.to(data.target).emit('offer', {
        offer: data.offer,
        sender: socket.id
      });
    } catch (error) {
      console.error('Ошибка при передаче offer:', error);
    }
  });

  // Передача WebRTC answer
  socket.on('answer', (data) => {
    try {
      if (!data || !data.target || !data.answer) {
        return;
      }
      socket.to(data.target).emit('answer', {
        answer: data.answer,
        sender: socket.id
      });
    } catch (error) {
      console.error('Ошибка при передаче answer:', error);
    }
  });

  // Передача ICE кандидатов
  socket.on('ice-candidate', (data) => {
    try {
      if (!data || !data.target || !data.candidate) {
        return;
      }
      socket.to(data.target).emit('ice-candidate', {
        candidate: data.candidate,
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
      
      if (rooms.has(roomId)) {
        const room = rooms.get(roomId);
        room.participants.delete(socket.id);
        room.lastActivity = new Date();
        
        // Уведомляем других участников
        socket.to(roomId).emit('user-left', { socketId: socket.id });
        
        // Удаляем комнату, если она пуста
        if (room.participants.size === 0) {
          // Не удаляем сразу, даем время на переподключение
          setTimeout(() => {
            if (rooms.has(roomId) && rooms.get(roomId).participants.size === 0) {
              rooms.delete(roomId);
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
    rooms.forEach((room, roomId) => {
      if (room.participants.has(socket.id)) {
        room.participants.delete(socket.id);
        room.lastActivity = new Date();
        socket.to(roomId).emit('user-left', { socketId: socket.id });
        
        if (room.participants.size === 0) {
          setTimeout(() => {
            if (rooms.has(roomId) && rooms.get(roomId).participants.size === 0) {
              rooms.delete(roomId);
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

