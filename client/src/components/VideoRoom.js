import React, { useEffect, useRef, useState } from 'react';
import io from 'socket.io-client';
import './VideoRoom.css';

// Компонент для отображения удаленного видео
function RemoteVideo({ socketId, stream }) {
  const videoRef = useRef(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      console.log('Установлен srcObject для видео элемента:', socketId);
    }
  }, [stream, socketId]);

  return (
    <div className="video-item remote">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className="video-element"
        onLoadedMetadata={() => {
          console.log('Видео загружено для:', socketId);
        }}
      />
      <div className="video-label">Участник {socketId.substring(0, 8)}</div>
    </div>
  );
}

// Автоматическое определение URL на основе текущего хоста
const getSocketUrl = () => {
  if (process.env.REACT_APP_SOCKET_URL) {
    return process.env.REACT_APP_SOCKET_URL;
  }
  // Если переменная окружения не задана, используем текущий хост с портом 5000
  const host = window.location.hostname;
  const protocol = window.location.protocol;
  return `${protocol}//${host}:5000`;
};

const SOCKET_URL = getSocketUrl();

function VideoRoom({ roomId, userId, onLeaveRoom }) {
  const [localStream, setLocalStream] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState(new Map());
  const [isVideoEnabled, setIsVideoEnabled] = useState(true);
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  
  const socketRef = useRef(null);
  const localVideoRef = useRef(null);
  const peersRef = useRef(new Map());
  const localStreamRef = useRef(null);
  const pendingConnectionsRef = useRef(new Set()); // Для отслеживания ожидающих соединений

  // Инициализация WebRTC
  useEffect(() => {
    const initializeMedia = async () => {
      try {
        // Проверка поддержки getUserMedia
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Ваш браузер не поддерживает доступ к камере/микрофону');
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true
        });
        
        localStreamRef.current = stream;
        setLocalStream(stream);
        
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      } catch (error) {
        console.error('Ошибка доступа к медиа:', error);
        
        let errorMessage = 'Не удалось получить доступ к камере/микрофону';
        
        if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
          errorMessage = 'Доступ к камере/микрофону запрещен. Разрешите доступ в настройках браузера.';
        } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
          errorMessage = 'Камера или микрофон не найдены. Проверьте подключение устройств.';
        } else if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
          errorMessage = 'Камера или микрофон уже используются другим приложением.';
        } else if (error.name === 'OverconstrainedError' || error.name === 'ConstraintNotSatisfiedError') {
          errorMessage = 'Требуемые настройки камеры/микрофона не поддерживаются.';
        } else if (error.name === 'SecurityError' || error.name === 'TypeError') {
          // Проверка на HTTPS
          if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
            errorMessage = 'Для доступа к камере/микрофону требуется HTTPS соединение. ' +
              'Текущий протокол: ' + window.location.protocol + '. ' +
              'Используйте HTTPS или запустите браузер с флагом --unsafely-treat-insecure-origin-as-secure="http://10.180.106.18:3000"';
          } else {
            errorMessage = 'Ошибка безопасности при доступе к медиа-устройствам: ' + error.message;
          }
        } else {
          errorMessage = 'Ошибка: ' + (error.message || error.name || 'Неизвестная ошибка');
        }
        
        alert(errorMessage);
      }
    };

    initializeMedia();

    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  // Функция для ожидания готовности локального потока
  const waitForLocalStream = (callback, maxAttempts = 10) => {
    let attempts = 0;
    const checkStream = () => {
      if (localStreamRef.current) {
        callback();
      } else if (attempts < maxAttempts) {
        attempts++;
        setTimeout(checkStream, 200);
      } else {
        console.warn('Локальный поток не готов после ожидания');
        // Все равно попробуем создать соединение
        callback();
      }
    };
    checkStream();
  };

  // Подключение к WebSocket
  useEffect(() => {
    socketRef.current = io(SOCKET_URL);

    socketRef.current.on('connect', () => {
      console.log('Подключено к серверу');
      socketRef.current.emit('join-room', roomId, userId);
    });

    socketRef.current.on('existing-users', async (users) => {
      console.log('Существующие пользователи:', users);
      // Ждем, пока локальный поток будет готов
      waitForLocalStream(() => {
        users.forEach(({ socketId }) => {
          if (!peersRef.current.has(socketId)) {
            createPeerConnection(socketId, true);
          }
        });
      });
    });

    socketRef.current.on('user-joined', ({ socketId }) => {
      console.log('Новый пользователь присоединился:', socketId);
      waitForLocalStream(() => {
        if (!peersRef.current.has(socketId)) {
          createPeerConnection(socketId, false);
        }
      });
    });

    socketRef.current.on('user-left', ({ socketId }) => {
      if (peersRef.current.has(socketId)) {
        peersRef.current.get(socketId).close();
        peersRef.current.delete(socketId);
        
        setRemoteStreams(prev => {
          const next = new Map(prev);
          next.delete(socketId);
          return next;
        });
      }
    });

    socketRef.current.on('offer', async ({ offer, sender }) => {
      console.log('Получен offer от:', sender);
      let peer = peersRef.current.get(sender);
      if (!peer) {
        peer = await createPeerConnection(sender, false);
      }
      try {
        await peer.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        socketRef.current.emit('answer', { answer, target: sender });
        console.log('Отправлен answer к:', sender);
      } catch (error) {
        console.error('Ошибка при обработке offer:', error);
      }
    });

    socketRef.current.on('answer', async ({ answer, sender }) => {
      console.log('Получен answer от:', sender);
      const peer = peersRef.current.get(sender);
      if (peer) {
        try {
          await peer.setRemoteDescription(new RTCSessionDescription(answer));
          console.log('Установлен remote description для:', sender);
        } catch (error) {
          console.error('Ошибка при установке remote description:', error);
        }
      } else {
        console.warn('Peer connection не найден для sender:', sender);
      }
    });

    socketRef.current.on('ice-candidate', async ({ candidate, sender }) => {
      const peer = peersRef.current.get(sender);
      if (peer && candidate) {
        try {
          await peer.addIceCandidate(new RTCIceCandidate(candidate));
          console.log('Добавлен ICE candidate от:', sender);
        } catch (error) {
          console.error('Ошибка при добавлении ICE candidate:', error);
        }
      }
    });

    return () => {
      socketRef.current.emit('leave-room', roomId);
      socketRef.current.disconnect();
      
      peersRef.current.forEach(peer => peer.close());
      peersRef.current.clear();
    };
  }, [roomId, userId]);

  const createPeerConnection = async (socketId, isInitiator) => {
    // Проверяем, не существует ли уже соединение
    if (peersRef.current.has(socketId)) {
      console.log('Peer connection уже существует для:', socketId);
      return peersRef.current.get(socketId);
    }

    console.log(`Создание peer connection для ${socketId}, инициатор: ${isInitiator}`);

    const peer = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
      ]
    });

    // Добавляем локальный поток, если он готов
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        peer.addTrack(track, localStreamRef.current);
        console.log(`Добавлен track ${track.kind} в peer connection для ${socketId}`);
      });
    } else {
      console.warn('Локальный поток еще не готов для', socketId);
    }

    // Обработка удаленного потока
    peer.ontrack = (event) => {
      console.log('Получен track от:', socketId, event);
      if (event.streams && event.streams.length > 0) {
        const remoteStream = event.streams[0];
        setRemoteStreams(prev => {
          const next = new Map(prev);
          next.set(socketId, remoteStream);
          console.log('Добавлен удаленный поток для:', socketId, 'Всего потоков:', next.size);
          return next;
        });
      }
    };

    // Обработка изменения состояния соединения
    peer.onconnectionstatechange = () => {
      console.log(`Состояние соединения для ${socketId}:`, peer.connectionState);
      if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') {
        console.warn(`Соединение с ${socketId} потеряно`);
      }
    };

    // Обработка ICE кандидатов
    peer.onicecandidate = (event) => {
      if (event.candidate) {
        socketRef.current.emit('ice-candidate', {
          candidate: event.candidate,
          target: socketId
        });
        console.log('Отправлен ICE candidate к:', socketId);
      } else {
        console.log('Все ICE candidates собраны для:', socketId);
      }
    };

    // Обработка ошибок ICE
    peer.oniceconnectionstatechange = () => {
      console.log(`ICE состояние для ${socketId}:`, peer.iceConnectionState);
    };

    peersRef.current.set(socketId, peer);

    // Создаем offer, если мы инициатор
    if (isInitiator) {
      try {
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        socketRef.current.emit('offer', { offer, target: socketId });
        console.log('Отправлен offer к:', socketId);
      } catch (error) {
        console.error('Ошибка при создании offer:', error);
      }
    }

    return peer;
  };

  const toggleVideo = () => {
    if (localStreamRef.current) {
      const videoTrack = localStreamRef.current.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !isVideoEnabled;
        setIsVideoEnabled(!isVideoEnabled);
      }
    }
  };

  const toggleAudio = () => {
    if (localStreamRef.current) {
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !isAudioEnabled;
        setIsAudioEnabled(!isAudioEnabled);
      }
    }
  };

  const toggleScreenShare = async () => {
    try {
      if (!isScreenSharing) {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true
        });
        
        const videoTrack = screenStream.getVideoTracks()[0];
        const sender = Array.from(peersRef.current.values())[0]?.getSenders()
          .find(s => s.track && s.track.kind === 'video');
        
        if (sender) {
          await sender.replaceTrack(videoTrack);
        }
        
        videoTrack.onended = () => {
          toggleScreenShare();
        };
        
        setIsScreenSharing(true);
      } else {
        const userStream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true
        });
        
        const videoTrack = userStream.getVideoTracks()[0];
        const sender = Array.from(peersRef.current.values())[0]?.getSenders()
          .find(s => s.track && s.track.kind === 'video');
        
        if (sender) {
          await sender.replaceTrack(videoTrack);
        }
        
        localStreamRef.current.getVideoTracks()[0].stop();
        localStreamRef.current.removeTrack(localStreamRef.current.getVideoTracks()[0]);
        localStreamRef.current.addTrack(videoTrack);
        
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
        
        setIsScreenSharing(false);
      }
    } catch (error) {
      console.error('Ошибка при переключении экрана:', error);
    }
  };

  const handleLeave = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => track.stop());
    }
    onLeaveRoom();
  };

  return (
    <div className="video-room">
      <div className="room-header">
        <h2>Комната: {roomId}</h2>
        <p>Участников: {Math.max(peersRef.current.size + 1, remoteStreams.size + 1)}</p>
      </div>
      
      <div className="video-container">
        <div className="video-grid">
          <div className="video-item local">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="video-element"
            />
            <div className="video-label">Вы ({userId})</div>
          </div>
          
          {Array.from(remoteStreams.entries()).map(([socketId, stream]) => (
            <RemoteVideo
              key={socketId}
              socketId={socketId}
              stream={stream}
            />
          ))}
        </div>
      </div>
      
      <div className="controls">
        <button
          className={`control-btn ${!isVideoEnabled ? 'disabled' : ''}`}
          onClick={toggleVideo}
          title={isVideoEnabled ? 'Выключить видео' : 'Включить видео'}
        >
          {isVideoEnabled ? '📹' : '📹🚫'}
        </button>
        
        <button
          className={`control-btn ${!isAudioEnabled ? 'disabled' : ''}`}
          onClick={toggleAudio}
          title={isAudioEnabled ? 'Выключить микрофон' : 'Включить микрофон'}
        >
          {isAudioEnabled ? '🎤' : '🎤🚫'}
        </button>
        
        <button
          className={`control-btn ${isScreenSharing ? 'active' : ''}`}
          onClick={toggleScreenShare}
          title="Поделиться экраном"
        >
          🖥️
        </button>
        
        <button
          className="control-btn leave"
          onClick={handleLeave}
          title="Покинуть комнату"
        >
          📞 Покинуть
        </button>
      </div>
    </div>
  );
}

export default VideoRoom;

