import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import multer from 'multer';
import * as fs from 'fs';
import { authorize } from './auth';
import { GoogleDriveUploader } from './uploader';
import { config, UPLOADS_DIR, TEMP_DIR } from './config';
import { Logger, ensureDirectoryExists, cleanDirectory, ensureMp4Extension } from './utils';
import { CourseStructure, UploadStatus, VideoInfo } from './types';

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: config.clientUrl,
    methods: ['GET', 'POST']
  }
});

// Middleware
app.use(cors({ origin: config.clientUrl }));
app.use(express.json());

// Ensure uploads directory exists
ensureDirectoryExists(UPLOADS_DIR);

// Multer configuration for receiving JSON files
const upload = multer({
  dest: UPLOADS_DIR,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB max
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/json') {
      cb(null, true);
    } else {
      cb(new Error('Only JSON files are allowed'));
    }
  }
});

// Global upload state
let currentUpload: UploadStatus = {
  inProgress: false,
  totalVideos: 0,
  processedVideos: 0
};

// Health check route
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server is running' });
});

// Get upload status route
app.get('/api/upload/status', (req, res) => {
  res.json(currentUpload);
});

// Start upload route
app.post('/api/upload/start', upload.single('dataFile'), async (req, res) => {
  if (currentUpload.inProgress) {
    return res.status(400).json({ error: 'An upload is already in progress' });
  }

  if (!req.file) {
    return res.status(400).json({ error: 'No JSON file provided' });
  }

  // Get custom folder name from request (with fallback to default)
  const folderName = req.body.folderName?.trim() || config.rootFolderName;

  if (!folderName) {
    return res.status(400).json({ error: 'Folder name is required' });
  }

  try {
    // Read JSON file
    const dataPath = req.file.path;
    const data: CourseStructure = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

    // Validate data structure
    if (!data.chapters || !Array.isArray(data.chapters)) {
      fs.unlinkSync(dataPath);
      return res.status(400).json({ error: 'Invalid JSON structure' });
    }

    // Clean up uploaded file
    fs.unlinkSync(dataPath);

    // Mark upload as in progress
    currentUpload.inProgress = true;
    currentUpload.totalVideos = data.chapters.reduce(
      (total, chapter) => total + chapter.videos.length,
      0
    );
    currentUpload.processedVideos = 0;

    // Respond immediately
    res.json({
      success: true,
      message: 'Upload started',
      totalVideos: currentUpload.totalVideos,
      folderName: folderName
    });

    // Start upload process in background with custom folder name
    startUploadProcess(data, folderName);
  } catch (error) {
    currentUpload.inProgress = false;
    Logger.error('Failed to start upload', error);

    // Clean up file if it exists
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    res.status(500).json({ error: 'Failed to process file' });
  }
});

/**
 * Starts the upload process in background
 */
async function startUploadProcess(data: CourseStructure, rootFolderName: string): Promise<void> {
  try {
    // Create list of all videos with their index
    const allVideos: VideoInfo[] = [];
    let videoIndex = 0;

    for (const chapter of data.chapters) {
      for (const video of chapter.videos) {
        allVideos.push({
          index: videoIndex,
          name: ensureMp4Extension(video.title),
          chapter: chapter.name,
          url: video.url
        });
        videoIndex++;
      }
    }

    // Emit start event with complete video list (all in waiting state initially)
    io.emit('upload:started', {
      totalVideos: currentUpload.totalVideos,
      videos: allVideos
    });

    // Emit waiting state for all videos
    for (const videoInfo of allVideos) {
      io.emit('video:progress', {
        videoIndex: videoInfo.index,
        videoName: videoInfo.name,
        step: 'waiting',
        progress: 0,
        showProgress: false
      });
    }

    Logger.info(`Starting upload process for ${currentUpload.totalVideos} videos`);
    Logger.info(`Root folder name: "${rootFolderName}"`);
    Logger.info(`Queue system: max ${config.maxConcurrentUploads} concurrent uploads`);

    // Clean temp directory before starting
    Logger.info('Cleaning temporary directory...');
    cleanDirectory(TEMP_DIR);

    // Authenticate with Google Drive
    const auth = await authorize();
    const uploader = new GoogleDriveUploader(auth, io);

    // Create root folder with custom name
    Logger.info(`Creating root folder: ${rootFolderName}`);
    const rootFolderId = await uploader.createFolder(rootFolderName);

    // Create all chapter folders first
    Logger.info('Creating chapter folders...');
    const chapterFolders = new Map<string, string>();
    for (const chapter of data.chapters) {
      const chapterFolderId = await uploader.createFolder(chapter.name, rootFolderId);
      chapterFolders.set(chapter.name, chapterFolderId);
      Logger.success(`  Chapter: ${chapter.name}`);
    }

    // Process videos with queue system (max N concurrent)
    Logger.info(`Starting QUEUE-BASED processing (max ${config.maxConcurrentUploads} concurrent)...`);

    let activeCount = 0;
    let currentIndex = 0;
    let completedCount = 0;
    const errors: string[] = [];
    const allPromises: Promise<void>[] = [];

    // Resolve when all videos are processed
    let resolveAll: (() => void) | undefined;
    const allVideosComplete = new Promise<void>((resolve) => {
      resolveAll = resolve;
    });

    // Process video function
    const processNextVideo = async (): Promise<void> => {
      if (currentIndex >= allVideos.length) {
        return;
      }

      const videoInfo = allVideos[currentIndex];
      currentIndex++;
      activeCount++;

      const videoNum = videoInfo.index + 1;
      Logger.info(`[Queue] Starting video ${videoNum}/${currentUpload.totalVideos}: ${videoInfo.name} (${activeCount} active)`);

      try {
        const chapterFolderId = chapterFolders.get(videoInfo.chapter);
        if (!chapterFolderId) {
          throw new Error(`Chapter folder not found: ${videoInfo.chapter}`);
        }

        await uploader.processVideo(
          videoInfo.url,
          videoInfo.name,
          chapterFolderId,
          videoInfo.index
        );

        currentUpload.processedVideos++;
        completedCount++;
        Logger.success(`[Video ${videoNum}/${currentUpload.totalVideos}] COMPLETE: ${videoInfo.name} (${currentUpload.processedVideos}/${currentUpload.totalVideos})`);
      } catch (error) {
        Logger.error(`[Video ${videoNum}/${currentUpload.totalVideos}] FAILED: ${videoInfo.name}`, error);
        io.emit('video:error', {
          videoIndex: videoInfo.index,
          videoName: videoInfo.name,
          error: 'Processing failed'
        });
        errors.push(videoInfo.name);
        currentUpload.processedVideos++;
        completedCount++;
      } finally {
        activeCount--;
        Logger.info(`[Queue] Finished video ${videoNum}. Active count: ${activeCount}, Completed: ${completedCount}/${allVideos.length}, Remaining: ${allVideos.length - currentIndex}`);

        // Start next video in queue if available
        if (currentIndex < allVideos.length) {
          const nextPromise = processNextVideo();
          allPromises.push(nextPromise);
        }

        // Check if all videos are complete
        if (completedCount === allVideos.length) {
          Logger.info(`[Queue] All ${allVideos.length} videos processed!`);
          if (resolveAll) {
            resolveAll();
          }
        }
      }
    };

    // Start initial batch (up to maxConcurrentUploads)
    const initialBatch = Math.min(config.maxConcurrentUploads, allVideos.length);
    Logger.info(`[Queue] Starting initial batch of ${initialBatch} videos...`);

    for (let i = 0; i < initialBatch; i++) {
      const promise = processNextVideo();
      allPromises.push(promise);
    }

    // Wait for all videos to complete
    await allVideosComplete;

    Logger.success(`ALL VIDEOS COMPLETE! (${currentUpload.processedVideos}/${currentUpload.totalVideos})`);

    // Clean up
    uploader.cleanup();
    cleanDirectory(UPLOADS_DIR);

    // Emit completion event
    io.emit('upload:complete', {
      totalProcessed: currentUpload.processedVideos,
      driveLink: `https://drive.google.com/drive/folders/${rootFolderId}`
    });

    currentUpload.inProgress = false;
  } catch (error) {
    Logger.error('Fatal error during upload', error);
    io.emit('upload:error', { error: 'Fatal error during upload' });
    currentUpload.inProgress = false;

    // Clean up on fatal error
    cleanDirectory(UPLOADS_DIR);
  }
}

// Socket.IO connection handling
io.on('connection', (socket) => {
  Logger.info(`Client connected: ${socket.id}`);

  socket.on('disconnect', () => {
    Logger.info(`Client disconnected: ${socket.id}`);
  });
});

// Start server
httpServer.listen(config.port, () => {
  console.log('╔════════════════════════════════════════╗');
  console.log('║   Google Drive Uploader Server        ║');
  console.log(`║   Port: ${config.port}                           ║`);
  console.log('╚════════════════════════════════════════╝\n');
  Logger.success(`Server started on http://localhost:${config.port}`);
  Logger.success(`WebSocket ready on ws://localhost:${config.port}`);
  Logger.info(`Client URL: ${config.clientUrl}\n`);
});
