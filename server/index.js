const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.use(cors());
app.use(express.json());

// Хранилище комнат и пользователей
const rooms = new Map();

// API для создания комнаты
app.post('/api/rooms', (req, res) => {
  const roomId = uuidv4();
  rooms.set(roomId, {
    id: roomId,
    participants: new Map(),
    createdAt: new Date()
  });
  res.json({ roomId });
});

// API для получения информации о комнате
app.get('/api/rooms/:roomId', (req, res) => {
  const room = rooms.get(req.params.roomId);
  if (!room) {
    return res.status(404).json({ error: 'Room not found' });
  }
  res.json({
    id: room.id,
    participantCount: room.participants.size
  });
});

// WebSocket соединения для сигналинга WebRTC
io.on('connection', (socket) => {
  console.log('Пользователь подключен:', socket.id);

  // Присоединение к комнате
  socket.on('join-room', (roomId, userId) => {
    socket.join(roomId);
    
    if (!rooms.has(roomId)) {
      rooms.set(roomId, {
        id: roomId,
        participants: new Map(),
        createdAt: new Date()
      });
    }
    
    const room = rooms.get(roomId);
    room.participants.set(socket.id, { userId, socketId: socket.id });
    
    // Уведомляем других участников о новом пользователе
    socket.to(roomId).emit('user-joined', { userId, socketId: socket.id });
    
    // Отправляем список существующих участников новому пользователю
    const existingUsers = Array.from(room.participants.values())
      .filter(p => p.socketId !== socket.id)
      .map(p => ({ userId: p.userId, socketId: p.socketId }));
    
    socket.emit('existing-users', existingUsers);
    
    console.log(`Пользователь ${userId} присоединился к комнате ${roomId}`);
  });

  // Передача WebRTC offer
  socket.on('offer', (data) => {
    socket.to(data.target).emit('offer', {
      offer: data.offer,
      sender: socket.id
    });
  });

  // Передача WebRTC answer
  socket.on('answer', (data) => {
    socket.to(data.target).emit('answer', {
      answer: data.answer,
      sender: socket.id
    });
  });

  // Передача ICE кандидатов
  socket.on('ice-candidate', (data) => {
    socket.to(data.target).emit('ice-candidate', {
      candidate: data.candidate,
      sender: socket.id
    });
  });

  // Отключение от комнаты
  socket.on('leave-room', (roomId) => {
    socket.leave(roomId);
    
    if (rooms.has(roomId)) {
      const room = rooms.get(roomId);
      room.participants.delete(socket.id);
      
      // Уведомляем других участников
      socket.to(roomId).emit('user-left', { socketId: socket.id });
      
      // Удаляем комнату, если она пуста
      if (room.participants.size === 0) {
        rooms.delete(roomId);
      }
    }
    
    console.log(`Пользователь ${socket.id} покинул комнату ${roomId}`);
  });

  // Отключение
  socket.on('disconnect', () => {
    console.log('Пользователь отключен:', socket.id);
    
    // Удаляем пользователя из всех комнат
    rooms.forEach((room, roomId) => {
      if (room.participants.has(socket.id)) {
        room.participants.delete(socket.id);
        socket.to(roomId).emit('user-left', { socketId: socket.id });
        
        if (room.participants.size === 0) {
          rooms.delete(roomId);
        }
      }
    });
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
});

