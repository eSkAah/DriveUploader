import { useState, useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import './App.css';

interface VideoProgress {
  videoIndex: number;
  videoName: string;
  step: 'waiting' | 'download' | 'compress' | 'upload';
  progress: number;
  showProgress: boolean; // true = progress bar, false = spinner only
}

interface VideoComplete {
  videoIndex: number;
  videoName: string;
  originalSize: string;
  compressedSize: string;
  reduction: string;
}

interface VideoInfo {
  index: number;
  name: string;
  chapter: string;
}

function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [totalVideos, setTotalVideos] = useState(0);
  const [allVideos, setAllVideos] = useState<VideoInfo[]>([]);
  const [videoProgress, setVideoProgress] = useState<Map<number, VideoProgress>>(new Map());
  const [completedVideos, setCompletedVideos] = useState<VideoComplete[]>([]);
  const [driveLink, setDriveLink] = useState('');
  const [folderName, setFolderName] = useState('AIDD Formation');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    console.log('🔌 Initialisation de la connexion Socket.io...');
    const newSocket = io('http://localhost:5000');

    newSocket.on('connect', () => {
      setConnected(true);
      console.log('✅ Connecté au serveur Socket.io');
    });

    newSocket.on('disconnect', () => {
      setConnected(false);
      console.log('❌ Déconnecté du serveur');
    });

    newSocket.on('connect_error', (error) => {
      console.error('❌ Erreur de connexion:', error);
    });

    newSocket.on('upload:started', (data: { totalVideos: number; videos: VideoInfo[] }) => {
      setTotalVideos(data.totalVideos);
      setAllVideos(data.videos);
      setUploading(true);

      const initialProgress = new Map<number, VideoProgress>();
      data.videos.forEach(v => {
        initialProgress.set(v.index, {
          videoIndex: v.index,
          videoName: v.name,
          step: 'download',
          progress: 0,
          showProgress: false
        });
      });
      setVideoProgress(initialProgress);
      setCompletedVideos([]);
      setDriveLink('');
    });

    newSocket.on('video:progress', (data: VideoProgress) => {
      setVideoProgress(prev => {
        const newMap = new Map(prev);
        newMap.set(data.videoIndex, data);
        return newMap;
      });
    });

    newSocket.on('video:complete', (data: VideoComplete) => {
      setCompletedVideos(prev => [...prev, data]);
    });

    newSocket.on('upload:complete', (data: { totalProcessed: number; driveLink: string }) => {
      setUploading(false);
      setDriveLink(data.driveLink);
    });

    newSocket.on('upload:error', (data: { error: string }) => {
      setUploading(false);
      alert('Erreur: ' + data.error);
    });

    setSocket(newSocket);

    return () => {
      newSocket.close();
    };
  }, []);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validation du nom du dossier
    if (!folderName.trim()) {
      alert('Veuillez entrer un nom de dossier');
      return;
    }

    const formData = new FormData();
    formData.append('dataFile', file);
    formData.append('folderName', folderName.trim());

    try {
      const response = await fetch('http://localhost:5000/api/upload/start', {
        method: 'POST',
        body: formData,
      });

      const result = await response.json();
      if (!result.success) {
        alert('Erreur: ' + result.error);
      }
    } catch (error) {
      console.error('Erreur:', error);
      alert('Erreur de communication avec le serveur');
    }
  };

  const getStepIcon = (step: string) => {
    switch (step) {
      case 'waiting': return '⏸️';
      case 'download': return '⬇️';
      case 'compress': return '🗜️';
      case 'upload': return '☁️';
      default: return '⏳';
    }
  };

  const getStepLabel = (step: string) => {
    switch (step) {
      case 'waiting': return 'En attente';
      case 'download': return 'Téléchargement';
      case 'compress': return 'Compression';
      case 'upload': return 'Upload Drive';
      default: return step;
    }
  };

  return (
    <div className="app">
      {/* Background gradients */}
      <div className="bg-gradient-1"></div>
      <div className="bg-gradient-2"></div>
      <div className="bg-gradient-3"></div>

      {/* Header */}
      <header className="header">
        <div className="header-content">
          <div className="logo">
            <div className="logo-icon">☁️</div>
            <h1 className="logo-text">Drive Uploader</h1>
          </div>
          <div className={`status-badge ${connected ? 'connected' : 'disconnected'}`}>
            <span className="status-dot"></span>
            <span className="status-text">{connected ? 'Connecté' : 'Déconnecté'}</span>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="main">
        {/* Upload card */}
        {!uploading && !driveLink && (
          <div className="glass-card upload-card">
            <div className="upload-icon">📁</div>
            <h2 className="card-title">Sélectionner vos vidéos</h2>
            <p className="card-subtitle">Chargez votre fichier data.json pour commencer</p>

            <div className="folder-input-container">
              <label htmlFor="folderName" className="folder-label">
                Nom du dossier parent
              </label>
              <input
                id="folderName"
                type="text"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                disabled={!connected}
                className="folder-input"
                placeholder="Ex: AIDD Formation"
              />
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleFileSelect}
              disabled={!connected}
              style={{ display: 'none' }}
            />

            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={!connected || !folderName.trim()}
              className="upload-button"
            >
              <span className="button-icon">+</span>
              <span className="button-text">
                {connected ? 'Choisir un fichier' : 'Connexion au serveur...'}
              </span>
            </button>
          </div>
        )}

        {/* Progress section */}
        {uploading && (
          <div className="progress-section">
            {/* Stats card */}
            <div className="glass-card stats-card">
              <div className="stat">
                <div className="stat-label">Total</div>
                <div className="stat-value">{totalVideos}</div>
              </div>
              <div className="stat-divider"></div>
              <div className="stat">
                <div className="stat-label">Complétées</div>
                <div className="stat-value completed">{completedVideos.length}</div>
              </div>
              <div className="stat-divider"></div>
              <div className="stat">
                <div className="stat-label">En cours</div>
                <div className="stat-value in-progress">
                  {totalVideos - completedVideos.length}
                </div>
              </div>
            </div>

            {/* Videos list */}
            <div className="videos-container">
              {Array.from(videoProgress.entries())
                .sort(([a], [b]) => a - b)
                .map(([index, progress]) => {
                  const isCompleted = completedVideos.some(v => v.videoIndex === index);
                  const completedInfo = completedVideos.find(v => v.videoIndex === index);

                  const isWaiting = progress.step === 'waiting';

                  return (
                    <div
                      key={index}
                      className={`glass-card video-card ${isCompleted ? 'completed' : ''} ${isWaiting ? 'waiting' : ''}`}
                    >
                      <div className="video-header">
                        <div className="video-info">
                          <div className="video-number">#{index + 1}</div>
                          <div className="video-details">
                            <div className="video-name">{progress.videoName}</div>
                            {!isCompleted && progress.step && (
                              <div className="video-step">
                                <span className="step-icon">{getStepIcon(progress.step)}</span>
                                <span className="step-text">{getStepLabel(progress.step)}</span>
                              </div>
                            )}
                          </div>
                        </div>
                        {isCompleted && (
                          <div className="video-status-badge success">
                            <span>✓</span>
                          </div>
                        )}
                        {isWaiting && (
                          <div className="video-status-badge waiting">
                            <span>⏸️</span>
                          </div>
                        )}
                      </div>

                      {!isCompleted && !isWaiting && (
                        <>
                          {/* Spinner pour download, Progress bar pour upload */}
                          {progress.showProgress ? (
                            <>
                              {/* Barre de progression (upload) */}
                              <div className="progress-bar-container">
                                <div
                                  className={`progress-bar ${progress.step}`}
                                  style={{ width: `${progress.progress}%` }}
                                ></div>
                              </div>
                              <div className="progress-info">
                                <span className="progress-text">{progress.progress}%</span>
                                <span className="progress-step-detail">
                                  {progress.step === 'compress' && progress.progress < 99 && 'Compression (ultrafast)...'}
                                  {progress.step === 'compress' && progress.progress === 99 && 'Finalisation compression...'}
                                  {progress.step === 'upload' && progress.progress < 99 && 'Upload vers Drive...'}
                                  {progress.step === 'upload' && progress.progress === 99 && 'Finalisation upload...'}
                                </span>
                              </div>
                            </>
                          ) : (
                            <>
                              {/* Spinner (download) */}
                              <div className="spinner-container">
                                <div className="spinner"></div>
                                <span className="spinner-text">
                                  {progress.step === 'download' && 'Téléchargement en cours...'}
                                </span>
                              </div>
                            </>
                          )}

                          {/* Mini indicateur des étapes */}
                          <div className="steps-indicator">
                            <div className={`step-dot ${progress.step === 'download' ? 'active' : 'done'}`}>
                              <span className="step-dot-label">1</span>
                            </div>
                            <div className="step-line"></div>
                            <div className={`step-dot ${progress.step === 'compress' ? 'active' : (progress.step === 'upload' ? 'done' : '')}`}>
                              <span className="step-dot-label">2</span>
                            </div>
                            <div className="step-line"></div>
                            <div className={`step-dot ${progress.step === 'upload' ? 'active' : ''}`}>
                              <span className="step-dot-label">3</span>
                            </div>
                          </div>
                        </>
                      )}

                      {isCompleted && completedInfo && (
                        <div className="completion-info">
                          <div className="compression-stat">
                            <span className="stat-icon">📦</span>
                            <span>{completedInfo.originalSize} → {completedInfo.compressedSize}</span>
                          </div>
                          <div className="compression-badge">
                            {completedInfo.reduction} réduit
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Success card */}
        {driveLink && (
          <div className="glass-card success-card">
            <div className="success-icon">🎉</div>
            <h2 className="success-title">Upload terminé !</h2>
            <p className="success-subtitle">
              {completedVideos.length} vidéo{completedVideos.length > 1 ? 's' : ''} uploadée{completedVideos.length > 1 ? 's' : ''} avec succès
            </p>
            <div className="success-actions">
              <a
                href={driveLink}
                target="_blank"
                rel="noopener noreferrer"
                className="drive-link-button"
              >
                <span className="button-icon">🔗</span>
                <span className="button-text">Ouvrir dans Google Drive</span>
              </a>
              <button
                onClick={() => {
                  setDriveLink('');
                  setUploading(false);
                  setTotalVideos(0);
                  setAllVideos([]);
                  setVideoProgress(new Map());
                  setCompletedVideos([]);
                  setFolderName('AIDD Formation');
                }}
                className="restart-button"
              >
                <span className="button-icon">↻</span>
                <span className="button-text">Nouvel upload</span>
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
