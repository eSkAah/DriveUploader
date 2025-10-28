import { google } from 'googleapis';
import * as fs from 'fs';
import * as path from 'path';
import youtubedl from 'youtube-dl-exec';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from '@ffmpeg-installer/ffmpeg';
import { Server } from 'socket.io';

// Configurer ffmpeg
ffmpeg.setFfmpegPath(ffmpegPath.path);

export class GoogleDriveUploader {
  private drive: any;
  private tempDir: string;
  private io: Server;

  constructor(auth: any, io: Server) {
    this.drive = google.drive({ version: 'v3', auth });
    this.io = io;
    this.tempDir = path.join(__dirname, '..', 'temp');

    // Créer le dossier temp s'il n'existe pas
    if (!fs.existsSync(this.tempDir)) {
      fs.mkdirSync(this.tempDir, { recursive: true });
    }
  }

  /**
   * Crée un dossier dans Google Drive
   */
  async createFolder(folderName: string, parentId?: string): Promise<string> {
    const fileMetadata = {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId && { parents: [parentId] })
    };

    try {
      const folder = await this.drive.files.create({
        requestBody: fileMetadata,
        fields: 'id'
      });

      console.log(`✓ Dossier créé: ${folderName}`);
      return folder.data.id;
    } catch (error) {
      console.error(`Erreur lors de la création du dossier ${folderName}:`, error);
      throw error;
    }
  }

  /**
   * Télécharge une vidéo depuis YouTube
   */
  private async downloadVideo(
    videoUrl: string,
    outputPath: string,
    videoName: string,
    videoIndex: number
  ): Promise<string> {
    this.io.emit('video:progress', {
      videoIndex,
      videoName,
      step: 'download',
      progress: 0
    });

    return new Promise((resolve, reject) => {
      const { spawn } = require('child_process');
      const { platform } = require('os');

      // Chemin de yt-dlp selon la plateforme
      const ytdlpPath = platform() === 'win32'
        ? `${process.env.APPDATA}\\Python\\Python313\\Scripts\\yt-dlp.exe`
        : 'yt-dlp';

      // Utiliser yt-dlp avec progression
      const ytdlp = spawn(ytdlpPath, [
        videoUrl,
        '-o', outputPath,
        '--format', 'best[ext=mp4]/best',
        '--no-playlist',
        '--no-check-certificates',
        '--progress',
        '--newline'
      ]);

      let currentProgress = 0;
      let outputBuffer = '';

      const parseProgress = (text: string) => {
        // Chercher les patterns de progression de yt-dlp
        // Exemples: "[download]  45.2% of 120.00MiB" ou "[download] 45.2%"
        const patterns = [
          /\[download\]\s+(\d+\.?\d*)%/,  // Pattern principal
          /(\d+\.?\d*)%\s+of/,              // Alternative
          /\s(\d+\.?\d*)%/                  // Fallback générique
        ];

        for (const pattern of patterns) {
          const match = text.match(pattern);
          if (match) {
            const progress = parseFloat(match[1]);
            if (!isNaN(progress) && progress >= 0 && progress <= 100) {
              if (progress > currentProgress || progress === 100) {
                currentProgress = Math.floor(progress);
                console.log(`[${videoName}] Download: ${currentProgress}%`);
                this.io.emit('video:progress', {
                  videoIndex,
                  videoName,
                  step: 'download',
                  progress: currentProgress
                });
                return true;
              }
            }
          }
        }
        return false;
      };

      ytdlp.stdout.on('data', (data: Buffer) => {
        const text = data.toString();
        outputBuffer += text;

        // Parser chaque ligne
        const lines = outputBuffer.split('\n');
        outputBuffer = lines.pop() || ''; // Garder la dernière ligne incomplète

        lines.forEach(line => {
          parseProgress(line);
        });
      });

      ytdlp.stderr.on('data', (data: Buffer) => {
        const text = data.toString();

        // yt-dlp envoie la progression principalement sur stderr
        const lines = text.split('\n');
        lines.forEach(line => {
          if (line.trim()) {
            console.log(`[yt-dlp] ${line}`);
            parseProgress(line);
          }
        });
      });

      ytdlp.on('close', (code: number) => {
        if (code === 0) {
          // Ne pas émettre 100% ici, la progression sera mise à jour automatiquement
          // quand on passera à l'étape suivante (compression)
          console.log(`[${videoName}] Téléchargement terminé`);
          resolve(outputPath);
        } else {
          reject(new Error(`yt-dlp exited avec le code ${code}`));
        }
      });

      ytdlp.on('error', (error: Error) => {
        console.error(`Erreur de téléchargement pour ${videoName}:`, error);
        reject(error);
      });
    });
  }

  /**
   * Compresse une vidéo pour réduire sa taille
   */
  private async compressVideo(
    inputPath: string,
    outputPath: string,
    videoName: string,
    videoIndex: number
  ): Promise<void> {
    const originalSize = fs.statSync(inputPath).size;

    return new Promise((resolve, reject) => {
      ffmpeg(inputPath)
        .output(outputPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .addOptions([
          '-crf 28',
          '-preset medium',
          '-movflags +faststart'
        ])
        .on('progress', (progress) => {
          if (progress.percent) {
            this.io.emit('video:progress', {
              videoIndex,
              videoName,
              step: 'compress',
              progress: Math.floor(progress.percent)
            });
          }
        })
        .on('end', () => {
          const compressedSize = fs.statSync(outputPath).size;
          const reduction = ((1 - compressedSize / originalSize) * 100).toFixed(1);

          console.log(`✓ Compression terminée: ${videoName} -${reduction}%`);

          this.io.emit('video:progress', {
            videoIndex,
            videoName,
            step: 'compress',
            progress: 100
          });

          resolve();
        })
        .on('error', (err) => {
          console.error(`Erreur de compression pour ${videoName}:`, err);
          reject(err);
        })
        .run();
    });
  }

  /**
   * Upload une vidéo vers Google Drive
   */
  private async uploadVideoToDrive(
    filePath: string,
    fileName: string,
    parentFolderId: string,
    videoIndex: number
  ): Promise<void> {
    const fileSize = fs.statSync(filePath).size;

    const fileMetadata = {
      name: fileName,
      parents: [parentFolderId],
      mimeType: 'video/mp4'
    };

    // Créer un stream pour suivre la progression
    let uploadedBytes = 0;
    const readStream = fs.createReadStream(filePath);

    readStream.on('data', (chunk) => {
      uploadedBytes += chunk.length;
      const percentage = Math.floor((uploadedBytes / fileSize) * 100);
      this.io.emit('video:progress', {
        videoIndex,
        videoName: fileName,
        step: 'upload',
        progress: percentage
      });
    });

    try {
      const file = await this.drive.files.create({
        requestBody: fileMetadata,
        media: { mimeType: 'video/mp4', body: fs.createReadStream(filePath) },
        fields: 'id, name, size'
      });

      this.io.emit('video:progress', {
        videoIndex,
        videoName: fileName,
        step: 'upload',
        progress: 100
      });

      const sizeInMB = (file.data.size / (1024 * 1024)).toFixed(2);
      console.log(`✓ Upload terminé: ${fileName} (${sizeInMB} MB)`);
    } catch (error) {
      console.error(`Erreur d'upload pour ${fileName}:`, error);
      throw error;
    }
  }

  /**
   * Traite une vidéo complète: téléchargement, compression, upload
   */
  async processVideo(
    videoUrl: string,
    fileName: string,
    parentFolderId: string,
    videoIndex: number
  ): Promise<void> {
    const tempFilePath = path.join(this.tempDir, fileName);
    const compressedFilePath = path.join(this.tempDir, `compressed_${fileName}`);

    try {
      // 1. Télécharger
      await this.downloadVideo(videoUrl, tempFilePath, fileName, videoIndex);

      // 2. Compresser
      await this.compressVideo(tempFilePath, compressedFilePath, fileName, videoIndex);

      // Calculer les tailles
      const originalSize = fs.statSync(tempFilePath).size;
      const compressedSize = fs.statSync(compressedFilePath).size;
      const reduction = ((1 - compressedSize / originalSize) * 100).toFixed(1);

      // 3. Uploader
      await this.uploadVideoToDrive(compressedFilePath, fileName, parentFolderId, videoIndex);

      // Émettre l'événement de complétion
      this.io.emit('video:complete', {
        videoIndex,
        videoName: fileName,
        originalSize: `${(originalSize / 1024 / 1024).toFixed(1)} MB`,
        compressedSize: `${(compressedSize / 1024 / 1024).toFixed(1)} MB`,
        reduction: `${reduction}%`
      });

      // 4. Nettoyer les fichiers temporaires
      if (fs.existsSync(tempFilePath)) {
        fs.unlinkSync(tempFilePath);
      }
      if (fs.existsSync(compressedFilePath)) {
        fs.unlinkSync(compressedFilePath);
      }
    } catch (error) {
      // Nettoyer en cas d'erreur
      if (fs.existsSync(tempFilePath)) {
        fs.unlinkSync(tempFilePath);
      }
      if (fs.existsSync(compressedFilePath)) {
        fs.unlinkSync(compressedFilePath);
      }
      throw error;
    }
  }

  /**
   * Nettoie le dossier temporaire
   */
  cleanup(): void {
    if (fs.existsSync(this.tempDir)) {
      const files = fs.readdirSync(this.tempDir);
      for (const file of files) {
        fs.unlinkSync(path.join(this.tempDir, file));
      }
      // Ne pas supprimer le dossier lui-même, juste le vider
    }
  }
}
