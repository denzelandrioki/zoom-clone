import React, { useState } from 'react';
import axios from 'axios';
import './HomePage.css';

// Автоматическое определение URL на основе текущего хоста
const getApiUrl = () => {
  if (process.env.REACT_APP_API_URL) {
    return process.env.REACT_APP_API_URL;
  }
  // Если переменная окружения не задана, используем текущий хост с портом 5000
  const host = window.location.hostname;
  const protocol = window.location.protocol;
  return `${protocol}//${host}:5000`;
};

const API_URL = getApiUrl();

function HomePage({ userId, onJoinRoom }) {
  const [roomIdInput, setRoomIdInput] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const handleCreateRoom = async () => {
    setIsCreating(true);
    try {
      const response = await axios.post(`${API_URL}/api/rooms`);
      onJoinRoom(response.data.roomId);
    } catch (error) {
      console.error('Ошибка при создании комнаты:', error);
      alert('Не удалось создать комнату');
    } finally {
      setIsCreating(false);
    }
  };

  const handleJoinExistingRoom = () => {
    if (roomIdInput.trim()) {
      onJoinRoom(roomIdInput.trim());
    } else {
      alert('Введите ID комнаты');
    }
  };

  return (
    <div className="home-page">
      <div className="home-container">
        <h1 className="home-title">Видеоконференции</h1>
        <p className="home-subtitle">Создайте или присоединитесь к видеовстрече</p>
        
        <div className="home-actions">
          <button 
            className="btn btn-primary" 
            onClick={handleCreateRoom}
            disabled={isCreating}
          >
            {isCreating ? 'Создание...' : 'Создать новую комнату'}
          </button>
          
          <div className="divider">
            <span>или</span>
          </div>
          
          <div className="join-section">
            <input
              type="text"
              className="room-input"
              placeholder="Введите ID комнаты"
              value={roomIdInput}
              onChange={(e) => setRoomIdInput(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handleJoinExistingRoom()}
            />
            <button 
              className="btn btn-secondary" 
              onClick={handleJoinExistingRoom}
            >
              Присоединиться
            </button>
          </div>
        </div>
        
        <div className="user-info">
          <p>Ваш ID: <strong>{userId}</strong></p>
        </div>
      </div>
    </div>
  );
}

export default HomePage;

