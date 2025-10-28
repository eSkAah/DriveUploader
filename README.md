# Google Drive Uploader - Application Web

Application complète pour télécharger, compresser et uploader des vidéos vers Google Drive avec interface web.

## Architecture

```
GoogleDriveUploader/
├── server/                 # Backend Express + Socket.io
│   ├── src/
│   │   ├── server.ts      # Serveur Express principal
│   │   ├── uploader.ts    # Logique d'upload
│   │   └── auth.ts        # Authentification Google
│   ├── credentials.json   # Credentials Google OAuth
│   ├── token.json         # Token d'authentification
│   └── package.json
├── client/                 # Frontend React
│   ├── src/
│   │   ├── App.tsx
│   │   └── components/
│   └── package.json
└── data.json              # Configuration des vidéos à uploader
```

## Fonctionnalités

### Version Minimale (Phase 1) ✅
- [x] Backend Express avec API REST
- [x] Upload vers Google Drive
- [x] Compression vidéo avec ffmpeg
- [x] WebSocket pour progression en temps réel
- [ ] Interface web basique

### Version Complète (Phase 2)
- [ ] Interface React moderne
- [ ] Barres de progression par vidéo
- [ ] Gestion de queue d'uploads
- [ ] Statistiques en temps réel
- [ ] Drag & drop de fichiers JSON

## Installation

### Backend

```bash
cd server
npm install
```

### Frontend

```bash
cd client
npm install
```

## Configuration Google Drive

1. Créez un projet sur https://console.cloud.google.com/
2. Activez l'API Google Drive
3. Créez des credentials OAuth 2.0 (Web application)
4. Ajoutez `http://localhost:3000/oauth2callback` dans les redirect URIs
5. Téléchargez le fichier JSON et placez-le dans `server/credentials.json`

## Utilisation

### 1. Démarrer le backend

```bash
cd server
npm run dev
```

Le serveur démarre sur `http://localhost:5000`

### 2. Démarrer le frontend

```bash
cd client
npm start
```

L'interface web s'ouvre sur `http://localhost:3000`

### 3. Uploader des vidéos

1. Chargez votre fichier `data.json` via l'interface
2. Cliquez sur "Démarrer l'upload"
3. Suivez la progression en temps réel

## Format du fichier data.json

```json
{
  "chapters": [
    {
      "name": "Chapitre 1 - Introduction",
      "videos": [
        {
          "title": "01 - Bienvenue",
          "url": "https://www.youtube.com/watch?v=VIDEO_ID"
        }
      ]
    }
  ]
}
```

## API Endpoints

### Backend (Port 5000)

- `POST /api/upload/start` - Démarre l'upload
- `GET /api/upload/status` - Statut de l'upload en cours
- `WebSocket /socket.io` - Updates en temps réel

## Technologies

- **Backend**: Node.js, Express, Socket.io, TypeScript
- **Frontend**: React, TypeScript, Socket.io-client
- **Upload**: Google Drive API
- **Compression**: ffmpeg
- **Download**: youtube-dl-exec

## Progression Temps Réel

Les événements WebSocket émis :

```javascript
// Upload démarré
socket.emit('upload:started', { totalVideos: 4 })

// Progression d'une vidéo
socket.emit('video:progress', {
  videoIndex: 1,
  videoName: '01 - Bienvenue.mp4',
  step: 'download', // download | compress | upload
  progress: 45 // 0-100
})

// Vidéo terminée
socket.emit('video:complete', {
  videoIndex: 1,
  originalSize: '120MB',
  compressedSize: '48MB',
  reduction: '60%'
})

// Tout terminé
socket.emit('upload:complete', {
  totalProcessed: 4,
  driveLink: 'https://drive.google.com/...'
})
```

## Prochaines étapes

1. ✅ Backend fonctionnel
2. 🔄 Interface React (en cours)
3. ⏳ Tests et optimisations
