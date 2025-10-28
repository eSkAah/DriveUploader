import { google } from 'googleapis';
import * as fs from 'fs';
import * as path from 'path';
import { authorize } from './auth';
import youtubedl from 'youtube-dl-exec';
import * as cliProgress from 'cli-progress';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from '@ffmpeg-installer/ffmpeg';

interface Video {
  title: string;
  url: string;
}

interface Chapter {
  name: string;
  videos: Video[];
}

interface CourseStructure {
  chapters: Chapter[];
}

class GoogleDriveUploader {
  private drive: any;
  private auth: any;
  private tempDir: string;
  private multibar: cliProgress.MultiBar;

  constructor(auth: any) {
    this.auth = auth;
    this.drive = google.drive({ version: 'v3', auth });
    this.tempDir = path.join(__dirname, 'temp');

    // Configurer ffmpeg
    ffmpeg.setFfmpegPath(ffmpegPath.path);

    // Initialiser la multi-barre de progression
    this.multibar = new cliProgress.MultiBar({
      clearOnComplete: false,
      hideCursor: true,
      format: '{bar} | {percentage}% | {task} | {eta_formatted}'
    }, cliProgress.Presets.shades_classic);

    // Creer le dossier temp s'il n'existe pas
    if (!fs.existsSync(this.tempDir)) {
      fs.mkdirSync(this.tempDir);
    }
  }

  /**
   * Cree un dossier dans Google Drive
   */
  private async createFolder(folderName: string, parentId?: string): Promise<string> {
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

      console.log(`✓ Dossier cree: ${folderName}`);
      return folder.data.id;
    } catch (error) {
      console.error(`Erreur lors de la creation du dossier ${folderName}:`, error);
      throw error;
    }
  }

  /**
   * Telecharge une video depuis YouTube avec progression
   */
  private async downloadVideo(videoUrl: string, outputPath: string, videoName: string): Promise<string> {
    const bar = this.multibar.create(100, 0, { task: `Download: ${videoName}` });

    try {
      await youtubedl(videoUrl, {
        output: outputPath,
        format: 'best[ext=mp4]/best',
        noPlaylist: true,
        noCheckCertificates: true,
        noWarnings: true,
        preferFreeFormats: true,
        addHeader: ['referer:youtube.com', 'user-agent:Mozilla/5.0']
      });

      bar.update(100);
      bar.stop();
      return outputPath;
    } catch (error) {
      bar.stop();
      throw error;
    }
  }

  /**
   * Compresse une video pour reduire sa taille
   */
  private async compressVideo(inputPath: string, outputPath: string, videoName: string): Promise<void> {
    const bar = this.multibar.create(100, 0, { task: `Compress: ${videoName}` });

    return new Promise((resolve, reject) => {
      const originalSize = fs.statSync(inputPath).size;

      ffmpeg(inputPath)
        .output(outputPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .addOptions([
          '-crf 28',  // Qualite (18-28, plus eleve = plus compresse)
          '-preset medium',  // Vitesse de compression
          '-movflags +faststart'  // Optimisation pour streaming
        ])
        .on('progress', (progress) => {
          if (progress.percent) {
            bar.update(Math.floor(progress.percent));
          }
        })
        .on('end', () => {
          bar.update(100);
          bar.stop();

          const compressedSize = fs.statSync(outputPath).size;
          const reduction = ((1 - compressedSize / originalSize) * 100).toFixed(1);
          console.log(`✓ Compression termine: -${reduction}% (${(originalSize / 1024 / 1024).toFixed(1)}MB -> ${(compressedSize / 1024 / 1024).toFixed(1)}MB)`);

          resolve();
        })
        .on('error', (err) => {
          bar.stop();
          reject(err);
        })
        .run();
    });
  }

  /**
   * Upload une video MP4 vers Google Drive avec progression
   */
  private async uploadVideoToDrive(
    filePath: string,
    fileName: string,
    parentFolderId: string
  ): Promise<void> {
    const fileSize = fs.statSync(filePath).size;
    const bar = this.multibar.create(100, 0, { task: `Upload: ${fileName}` });

    const fileMetadata = {
      name: fileName,
      parents: [parentFolderId],
      mimeType: 'video/mp4'
    };

    const media = {
      mimeType: 'video/mp4',
      body: fs.createReadStream(filePath)
    };

    // Simuler la progression (Google Drive API ne fournit pas de progression native facilement)
    let uploadedBytes = 0;
    const readStream = fs.createReadStream(filePath);

    readStream.on('data', (chunk) => {
      uploadedBytes += chunk.length;
      const percentage = Math.floor((uploadedBytes / fileSize) * 100);
      bar.update(percentage);
    });

    try {
      const file = await this.drive.files.create({
        requestBody: fileMetadata,
        media: { mimeType: 'video/mp4', body: fs.createReadStream(filePath) },
        fields: 'id, name, size'
      });

      bar.update(100);
      bar.stop();

      const sizeInMB = (file.data.size / (1024 * 1024)).toFixed(2);
      console.log(`✓ Upload termine: ${fileName} (${sizeInMB} MB)`);
    } catch (error) {
      bar.stop();
      throw error;
    }
  }

  /**
   * Telecharge, compresse et upload une video avec progression
   */
  private async createVideoFile(
    fileName: string,
    videoUrl: string,
    parentFolderId: string
  ): Promise<void> {
    const tempFilePath = path.join(this.tempDir, fileName);
    const compressedFilePath = path.join(this.tempDir, `compressed_${fileName}`);

    try {
      // 1. Telecharger la video
      await this.downloadVideo(videoUrl, tempFilePath, fileName);

      // 2. Compresser la video
      await this.compressVideo(tempFilePath, compressedFilePath, fileName);

      // 3. Uploader vers Drive (version compresse)
      await this.uploadVideoToDrive(compressedFilePath, fileName, parentFolderId);

      // 4. Supprimer les fichiers temporaires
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
   * Compte le nombre total de videos
   */
  private countTotalVideos(data: CourseStructure): number {
    return data.chapters.reduce((total, chapter) => total + chapter.videos.length, 0);
  }

  /**
   * Cree toute la structure a partir du fichier JSON
   */
  async createStructureFromJson(jsonFilePath: string, rootFolderName?: string): Promise<void> {
    console.log('Chargement de la structure depuis:', jsonFilePath);

    const data: CourseStructure = JSON.parse(
      fs.readFileSync(jsonFilePath, 'utf-8')
    );

    const totalVideos = this.countTotalVideos(data);
    let processedVideos = 0;

    console.log(`\n📊 Total: ${totalVideos} videos a traiter\n`);

    let parentFolderId: string | undefined;

    // Creer le dossier parent si specifie
    if (rootFolderName) {
      console.log(`📁 Creation du dossier parent: ${rootFolderName}`);
      parentFolderId = await this.createFolder(rootFolderName);
    }

    console.log(`\n🚀 Demarrage du traitement...\n`);

    // Barre de progression globale
    const globalBar = this.multibar.create(totalVideos, 0, {
      task: 'Progression globale'
    });

    for (const chapter of data.chapters) {
      console.log(`\n📚 Chapitre: ${chapter.name}`);

      // Creer le dossier du chapitre
      const chapterFolderId = await this.createFolder(chapter.name, parentFolderId);

      // Telecharger et uploader les videos
      for (const video of chapter.videos) {
        const videoFileName = video.title.endsWith('.mp4')
          ? video.title
          : `${video.title}.mp4`;

        console.log(`\n🎥 [${processedVideos + 1}/${totalVideos}] ${videoFileName}`);

        try {
          await this.createVideoFile(videoFileName, video.url, chapterFolderId);
          processedVideos++;
          globalBar.update(processedVideos);
        } catch (error) {
          console.error(`⚠️  Erreur: impossible de traiter cette video`);
          processedVideos++;
          globalBar.update(processedVideos);
        }
      }
    }

    this.multibar.stop();

    console.log('\n\n✅ TERMINÉ ! Structure creee avec succes!');
    console.log(`📊 ${processedVideos}/${totalVideos} videos traitees`);

    if (parentFolderId) {
      console.log(`\n🔗 Lien vers le dossier: https://drive.google.com/drive/folders/${parentFolderId}\n`);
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
      fs.rmdirSync(this.tempDir);
    }
  }
}

// Point d'entree principal
async function main() {
  console.log('╔════════════════════════════════════════╗');
  console.log('║   Google Drive Uploader v2.0          ║');
  console.log('║   Telechargement + Upload automatique ║');
  console.log('╚════════════════════════════════════════╝\n');

  // Authentifier
  const auth = await authorize();

  // Creer l'uploader avec l'authentification
  const uploader = new GoogleDriveUploader(auth);

  try {
    // Chemin vers votre fichier JSON
    const jsonPath = path.join(__dirname, 'data.json');

    // Nom du dossier parent
    const rootFolderName = 'AIDD Formation';

    await uploader.createStructureFromJson(jsonPath, rootFolderName);
  } finally {
    // Nettoyer les fichiers temporaires
    uploader.cleanup();
  }
}

// Executer le script
main().catch(console.error);
