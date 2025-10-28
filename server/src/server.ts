import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import multer from 'multer';
import * as fs from 'fs';
import * as path from 'path';
import { authorize } from './auth';
import { GoogleDriveUploader } from './uploader';

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: 'http://localhost:3000',
    methods: ['GET', 'POST']
  }
});

// Middleware
app.use(cors());
app.use(express.json());

// Multer pour recevoir les fichiers JSON
const upload = multer({ dest: 'uploads/' });

// État global de l'upload
let currentUpload: {
  inProgress: boolean;
  totalVideos: number;
  processedVideos: number;
} = {
  inProgress: false,
  totalVideos: 0,
  processedVideos: 0
};

// Route de santé
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server is running' });
});

// Route pour obtenir le statut de l'upload
app.get('/api/upload/status', (req, res) => {
  res.json(currentUpload);
});

// Route pour démarrer l'upload
app.post('/api/upload/start', upload.single('dataFile'), async (req, res) => {
  if (currentUpload.inProgress) {
    return res.status(400).json({ error: 'Un upload est déjà en cours' });
  }

  if (!req.file) {
    return res.status(400).json({ error: 'Aucun fichier JSON fourni' });
  }

  try {
    // Lire le fichier JSON
    const dataPath = req.file.path;
    const data = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

    // Nettoyer le fichier uploadé
    fs.unlinkSync(dataPath);

    // Marquer l'upload comme en cours
    currentUpload.inProgress = true;
    currentUpload.totalVideos = data.chapters.reduce(
      (total: number, chapter: any) => total + chapter.videos.length,
      0
    );
    currentUpload.processedVideos = 0;

    // Répondre immédiatement
    res.json({
      success: true,
      message: 'Upload démarré',
      totalVideos: currentUpload.totalVideos
    });

    // Démarrer l'upload en arrière-plan
    startUploadProcess(data);
  } catch (error) {
    currentUpload.inProgress = false;
    console.error('Erreur lors du démarrage de l\'upload:', error);
    res.status(500).json({ error: 'Erreur lors du traitement du fichier' });
  }
});

// Fonction pour démarrer le processus d'upload
async function startUploadProcess(data: any) {
  try {
    // Créer la liste de toutes les vidéos avec leur index
    const allVideos: Array<{ chapter: string; video: any; index: number }> = [];
    let videoIndex = 0;

    for (const chapter of data.chapters) {
      for (const video of chapter.videos) {
        allVideos.push({ chapter: chapter.name, video, index: videoIndex });
        videoIndex++;
      }
    }

    // Émettre l'événement de début avec la liste complète
    io.emit('upload:started', {
      totalVideos: currentUpload.totalVideos,
      videos: allVideos.map(v => ({
        index: v.index,
        name: v.video.title.endsWith('.mp4') ? v.video.title : `${v.video.title}.mp4`,
        chapter: v.chapter
      }))
    });

    // Authentifier avec Google Drive
    const auth = await authorize();
    const uploader = new GoogleDriveUploader(auth, io);

    // Créer le dossier racine
    const rootFolderName = 'AIDD Formation';
    const rootFolderId = await uploader.createFolder(rootFolderName);

    // Traiter chaque chapitre
    for (const chapter of data.chapters) {
      const chapterFolderId = await uploader.createFolder(chapter.name, rootFolderId);

      // Traiter chaque vidéo
      for (const video of chapter.videos) {
        try {
          const videoFileName = video.title.endsWith('.mp4')
            ? video.title
            : `${video.title}.mp4`;

          await uploader.processVideo(
            video.url,
            videoFileName,
            chapterFolderId,
            currentUpload.processedVideos
          );

          currentUpload.processedVideos++;
        } catch (error) {
          console.error(`Erreur avec la vidéo ${video.title}:`, error);
          io.emit('video:error', {
            videoIndex: currentUpload.processedVideos,
            videoName: video.title,
            error: 'Échec du traitement'
          });
          currentUpload.processedVideos++;
        }
      }
    }

    // Nettoyer
    uploader.cleanup();

    // Émettre l'événement de fin
    io.emit('upload:complete', {
      totalProcessed: currentUpload.processedVideos,
      driveLink: `https://drive.google.com/drive/folders/${rootFolderId}`
    });

    currentUpload.inProgress = false;
  } catch (error) {
    console.error('Erreur fatale lors de l\'upload:', error);
    io.emit('upload:error', { error: 'Erreur fatale lors de l\'upload' });
    currentUpload.inProgress = false;
  }
}

// Gestion des connexions Socket.io
io.on('connection', (socket) => {
  console.log('Client connecté:', socket.id);

  socket.on('disconnect', () => {
    console.log('Client déconnecté:', socket.id);
  });
});

// Démarrer le serveur
const PORT = process.env.PORT || 5000;
httpServer.listen(PORT, () => {
  console.log('╔════════════════════════════════════════╗');
  console.log('║   Google Drive Uploader Server        ║');
  console.log(`║   Port: ${PORT}                           ║`);
  console.log('╚════════════════════════════════════════╝\n');
  console.log(`🚀 Serveur démarré sur http://localhost:${PORT}`);
  console.log(`🔌 WebSocket prêt sur ws://localhost:${PORT}\n`);
});
