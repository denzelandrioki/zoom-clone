import React, { useState } from 'react';
import './App.css';
import HomePage from './components/HomePage';
import VideoRoom from './components/VideoRoom';

function App() {
  const [roomId, setRoomId] = useState(null);
  const [userId] = useState(() => `user-${Math.random().toString(36).substr(2, 9)}`);

  const handleJoinRoom = (id) => {
    setRoomId(id);
  };

  const handleLeaveRoom = () => {
    setRoomId(null);
  };

  return (
    <div className="App">
      {!roomId ? (
        <HomePage userId={userId} onJoinRoom={handleJoinRoom} />
      ) : (
        <VideoRoom roomId={roomId} userId={userId} onLeaveRoom={handleLeaveRoom} />
      )}
    </div>
  );
}

export default App;

