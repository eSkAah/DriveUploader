import { google } from 'googleapis';
import * as fs from 'fs';
import * as path from 'path';
import youtubedl from 'youtube-dl-exec';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from '@ffmpeg-installer/ffmpeg';
import { Server } from 'socket.io';
import axios from 'axios';
import { config, TEMP_DIR } from './config';
import { Logger, safeDeleteFile, ensureDirectoryExists, formatBytes, calculateReduction, sanitizeFileName, ensureMp4Extension } from './utils';
import { VideoProgress } from './types';

// Configure ffmpeg
ffmpeg.setFfmpegPath(ffmpegPath.path);

export class GoogleDriveUploader {
  private drive: any;
  private tempDir: string;
  private io: Server;

  constructor(auth: any, io: Server) {
    this.drive = google.drive({ version: 'v3', auth });
    this.io = io;
    this.tempDir = TEMP_DIR;

    // Ensure temp directory exists
    ensureDirectoryExists(this.tempDir);
  }

  /**
   * Detects the type of video source
   */
  private detectVideoSource(url: string): 'youtube' | 'direct' | 'platform' {
    const urlLower = url.toLowerCase();

    // YouTube
    if (urlLower.includes('youtube.com') || urlLower.includes('youtu.be')) {
      return 'youtube';
    }

    // Direct video file links (MP4, MKV, AVI, etc.)
    if (
      urlLower.endsWith('.mp4') ||
      urlLower.endsWith('.mkv') ||
      urlLower.endsWith('.avi') ||
      urlLower.endsWith('.mov') ||
      urlLower.endsWith('.webm') ||
      urlLower.includes('.mp4?') || // MP4 with query params
      urlLower.includes('.mkv?') ||
      urlLower.includes('cloudfront.net') && urlLower.includes('.mp4')
    ) {
      return 'direct';
    }

    // Other platforms (Vimeo, Dailymotion, etc.) - let youtube-dl handle it
    return 'platform';
  }

  /**
   * Downloads a video from a direct HTTP/HTTPS link
   */
  private async downloadDirectVideo(
    videoUrl: string,
    outputPath: string,
    videoName: string,
    videoIndex: number
  ): Promise<string> {
    this.emitProgress(videoIndex, videoName, 'download', 0);
    Logger.info(`[${videoName}] Starting direct HTTP download from ${videoUrl}...`);
    Logger.info(`[${videoName}] Output path: ${outputPath}`);

    try {
      const response = await axios({
        method: 'GET',
        url: videoUrl,
        responseType: 'stream',
        timeout: 60000, // 60 seconds timeout
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      });

      const totalSize = parseInt(response.headers['content-length'] || '0', 10);
      let downloadedSize = 0;

      Logger.info(`[${videoName}] Total file size: ${formatBytes(totalSize)}`);

      const writer = fs.createWriteStream(outputPath);

      // Track download progress
      response.data.on('data', (chunk: Buffer) => {
        downloadedSize += chunk.length;
        if (totalSize > 0) {
          const progress = Math.min(Math.floor((downloadedSize / totalSize) * 100), 99);
          this.emitProgress(videoIndex, videoName, 'download', progress);
        }
      });

      // Pipe the response to file
      response.data.pipe(writer);

      // Wait for download to complete
      await new Promise<void>((resolve, reject) => {
        writer.on('finish', () => {
          Logger.info(`[${videoName}] Direct download completed`);
          resolve();
        });
        writer.on('error', (err) => {
          Logger.error(`[${videoName}] Write stream error`, err);
          reject(err);
        });
        response.data.on('error', (err: Error) => {
          Logger.error(`[${videoName}] Download stream error`, err);
          reject(err);
        });
      });

      // Verify file exists
      if (!fs.existsSync(outputPath)) {
        throw new Error(`Downloaded file not found: ${outputPath}`);
      }

      const fileSize = fs.statSync(outputPath).size;
      Logger.success(`[${videoName}] Direct download complete - Size: ${formatBytes(fileSize)}`);

      this.emitProgress(videoIndex, videoName, 'download', 100);
      return outputPath;
    } catch (error) {
      Logger.error(`[${videoName}] Direct download failed`, error);
      throw error;
    }
  }

  /**
   * Creates a folder in Google Drive
   */
  async createFolder(folderName: string, parentId?: string): Promise<string> {
    const fileMetadata: any = {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    };

    if (parentId) {
      fileMetadata.parents = [parentId];
    }

    try {
      const folder = await this.drive.files.create({
        requestBody: fileMetadata,
        fields: 'id'
      });

      Logger.success(`Folder created: ${folderName}`);
      return folder.data.id;
    } catch (error) {
      Logger.error(`Failed to create folder: ${folderName}`, error);
      throw error;
    }
  }

  /**
   * Downloads a video using youtube-dl (for YouTube and other platforms)
   */
  private async downloadWithYoutubeDl(
    videoUrl: string,
    outputPath: string,
    videoName: string,
    videoIndex: number
  ): Promise<string> {
    this.emitProgress(videoIndex, videoName, 'download', 0);
    Logger.info(`[${videoName}] Starting youtube-dl download from ${videoUrl}...`);
    Logger.info(`[${videoName}] Output path: ${outputPath}`);

    try {
      await youtubedl(videoUrl, {
        output: outputPath,
        format: 'best[ext=mp4]/best',
        noPlaylist: true,
        noCheckCertificates: true,
        noPart: true, // Disable .part files (correct option name)
      });

      Logger.info(`[${videoName}] Youtube-dl completed, verifying file...`);

      // Wait for file to be fully written and unlocked
      let retries = 0;
      const maxRetries = 30; // 15 seconds max
      while (retries < maxRetries) {
        if (fs.existsSync(outputPath)) {
          try {
            // Try to open the file to check if it's not locked
            const fd = fs.openSync(outputPath, 'r');
            fs.closeSync(fd);
            Logger.info(`[${videoName}] File verified and accessible`);
            break; // File exists and is not locked
          } catch (err) {
            // File is still locked, wait a bit
            Logger.info(`[${videoName}] File still locked, waiting... (${retries + 1}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, 500));
            retries++;
          }
        } else {
          // File doesn't exist yet, wait
          Logger.info(`[${videoName}] File not found yet, waiting... (${retries + 1}/${maxRetries})`);
          await new Promise(resolve => setTimeout(resolve, 500));
          retries++;
        }
      }

      // Verify the file exists at the expected location
      if (!fs.existsSync(outputPath)) {
        throw new Error(`File not found at expected location after ${maxRetries} retries: ${outputPath}`);
      }

      const fileSize = fs.statSync(outputPath).size;
      Logger.success(`[${videoName}] Download complete - Size: ${formatBytes(fileSize)}`);

      this.emitProgress(videoIndex, videoName, 'download', 100);
      return outputPath;
    } catch (error) {
      Logger.error(`[${videoName}] Download failed`, error);
      throw error;
    }
  }

  /**
   * Universal video downloader - automatically detects source type and uses appropriate method
   */
  private async downloadVideo(
    videoUrl: string,
    outputPath: string,
    videoName: string,
    videoIndex: number
  ): Promise<string> {
    const sourceType = this.detectVideoSource(videoUrl);
    Logger.info(`[${videoName}] Detected source type: ${sourceType.toUpperCase()}`);

    switch (sourceType) {
      case 'direct':
        Logger.info(`[${videoName}] Using direct HTTP download`);
        return await this.downloadDirectVideo(videoUrl, outputPath, videoName, videoIndex);

      case 'youtube':
        Logger.info(`[${videoName}] Using youtube-dl for YouTube`);
        return await this.downloadWithYoutubeDl(videoUrl, outputPath, videoName, videoIndex);

      case 'platform':
        Logger.info(`[${videoName}] Using youtube-dl for external platform`);
        return await this.downloadWithYoutubeDl(videoUrl, outputPath, videoName, videoIndex);

      default:
        throw new Error(`Unknown source type: ${sourceType}`);
    }
  }

  /**
   * Compresses a video to reduce its size (with timeout protection)
   */
  private async compressVideo(
    inputPath: string,
    outputPath: string,
    videoName: string,
    videoIndex: number
  ): Promise<void> {
    const timeoutMs = config.compressionTimeoutMinutes * 60 * 1000;

    return Promise.race([
      this.compressVideoInternal(inputPath, outputPath, videoName, videoIndex),
      new Promise<void>((_, reject) =>
        setTimeout(() => reject(new Error('COMPRESSION_TIMEOUT')), timeoutMs)
      )
    ]);
  }

  /**
   * Internal compression method
   */
  private async compressVideoInternal(
    inputPath: string,
    outputPath: string,
    videoName: string,
    videoIndex: number
  ): Promise<void> {
    // Verify input file exists
    if (!fs.existsSync(inputPath)) {
      throw new Error(`Input file not found for compression: ${inputPath}`);
    }

    const originalSize = fs.statSync(inputPath).size;
    Logger.info(`[${videoName}] Input file size: ${formatBytes(originalSize)}`);
    Logger.info(`[${videoName}] Input path: ${inputPath}`);
    Logger.info(`[${videoName}] Output path: ${outputPath}`);

    // Immediately emit compression start (0%)
    this.emitProgress(videoIndex, videoName, 'compress', 0);
    Logger.info(`[${videoName}] Starting compression with FFmpeg...`);
    Logger.info(`[${videoName}] FFmpeg settings: CRF=${config.compression.crf}, Preset=${config.compression.preset}`);

    return new Promise((resolve, reject) => {
      let progressInterval: NodeJS.Timeout | null = null;
      let lastProgress = 0;
      let videoDuration = 0;

      const ffmpegCommand = ffmpeg(inputPath)
        .output(outputPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .addOptions([
          `-crf ${config.compression.crf}`,
          `-preset ${config.compression.preset}`,
          '-movflags +faststart'
        ])
        .on('start', (commandLine) => {
          Logger.info(`[${videoName}] FFmpeg command: ${commandLine}`);

          // Start polling file size for progress estimation (fallback method)
          progressInterval = setInterval(() => {
            if (fs.existsSync(outputPath)) {
              try {
                const currentSize = fs.statSync(outputPath).size;
                // Estimate progress based on file size (rough estimate: 60% of original)
                const estimatedFinalSize = originalSize * 0.6;
                const estimatedProgress = Math.min(Math.floor((currentSize / estimatedFinalSize) * 100), 99);

                if (estimatedProgress > lastProgress) {
                  lastProgress = estimatedProgress;
                  this.emitProgress(videoIndex, videoName, 'compress', estimatedProgress);
                  Logger.info(`[${videoName}] Compression progress (estimated): ${estimatedProgress}%`);
                }
              } catch (err) {
                // File might be locked, ignore
              }
            }
          }, 2000); // Check every 2 seconds
        })
        .on('codecData', (data) => {
          // Get video duration for better progress calculation
          if (data.duration) {
            videoDuration = this.parseDuration(data.duration);
            Logger.info(`[${videoName}] Video duration: ${data.duration} (${videoDuration}s)`);
          }
        })
        .on('progress', (progress) => {
          // This event sometimes works on Windows, so we keep it
          if (progress.percent) {
            const cappedProgress = Math.min(Math.floor(progress.percent), 99);
            if (cappedProgress > lastProgress) {
              lastProgress = cappedProgress;
              this.emitProgress(videoIndex, videoName, 'compress', cappedProgress);
              Logger.info(`[${videoName}] Compression progress (FFmpeg): ${cappedProgress}%`);
            }
          } else if (progress.timemark && videoDuration > 0) {
            // Calculate progress from timemark
            const currentTime = this.parseDuration(progress.timemark);
            const calculatedProgress = Math.min(Math.floor((currentTime / videoDuration) * 100), 99);
            if (calculatedProgress > lastProgress) {
              lastProgress = calculatedProgress;
              this.emitProgress(videoIndex, videoName, 'compress', calculatedProgress);
              Logger.info(`[${videoName}] Compression progress (timemark): ${calculatedProgress}%`);
            }
          }
        })
        .on('end', () => {
          if (progressInterval) {
            clearInterval(progressInterval);
          }

          Logger.info(`[${videoName}] FFmpeg finished, verifying output file...`);

          if (!fs.existsSync(outputPath)) {
            reject(new Error(`Compression completed but output file not found: ${outputPath}`));
            return;
          }

          const compressedSize = fs.statSync(outputPath).size;
          const reduction = calculateReduction(originalSize, compressedSize);

          Logger.success(`[${videoName}] Compression complete - Original: ${formatBytes(originalSize)}, Compressed: ${formatBytes(compressedSize)}, Reduction: ${reduction}`);
          this.emitProgress(videoIndex, videoName, 'compress', 100);
          resolve();
        })
        .on('error', (err, stdout, stderr) => {
          if (progressInterval) {
            clearInterval(progressInterval);
          }

          Logger.error(`[${videoName}] FFmpeg error:`, err);
          if (stderr) {
            Logger.error(`[${videoName}] FFmpeg stderr:`, stderr);
          }
          reject(err);
        });

      ffmpegCommand.run();
    });
  }

  /**
   * Parse duration string to seconds
   */
  private parseDuration(duration: string): number {
    const parts = duration.split(':');
    if (parts.length === 3) {
      const hours = parseInt(parts[0], 10);
      const minutes = parseInt(parts[1], 10);
      const seconds = parseFloat(parts[2]);
      return hours * 3600 + minutes * 60 + seconds;
    }
    return 0;
  }

  /**
   * Uploads a video to Google Drive
   */
  private async uploadVideoToDrive(
    filePath: string,
    fileName: string,
    parentFolderId: string,
    videoIndex: number
  ): Promise<void> {
    // Verify file exists before upload
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found for upload: ${filePath}`);
    }

    const fileSize = fs.statSync(filePath).size;
    Logger.info(`[${fileName}] File to upload: ${filePath}`);
    Logger.info(`[${fileName}] File size: ${formatBytes(fileSize)}`);
    Logger.info(`[${fileName}] Target folder ID: ${parentFolderId}`);

    // Immediately emit upload start (0%)
    this.emitProgress(videoIndex, fileName, 'upload', 0);
    Logger.info(`[${fileName}] Starting upload to Google Drive...`);

    const fileMetadata = {
      name: fileName,
      parents: [parentFolderId],
      mimeType: 'video/mp4'
    };

    let progressInterval: NodeJS.Timeout | null = null;

    try {
      Logger.info(`[${fileName}] Creating file stream...`);

      // Create a progress tracking stream
      let uploadedBytes = 0;
      const progressStream = new (require('stream').Transform)({
        transform(chunk: any, encoding: any, callback: any) {
          uploadedBytes += chunk.length;
          const percentage = Math.min(Math.floor((uploadedBytes / fileSize) * 100), 99);
          this.push(chunk);
          callback();
        }
      });

      // Update progress every second
      progressInterval = setInterval(() => {
        const percentage = Math.min(Math.floor((uploadedBytes / fileSize) * 100), 99);
        this.emitProgress(videoIndex, fileName, 'upload', percentage);
        Logger.info(`[${fileName}] Upload progress: ${percentage}% (${formatBytes(uploadedBytes)} / ${formatBytes(fileSize)})`);
      }, 1000);

      const fileStream = fs.createReadStream(filePath);
      const trackedStream = fileStream.pipe(progressStream);

      const file = await this.drive.files.create({
        requestBody: fileMetadata,
        media: {
          mimeType: 'video/mp4',
          body: trackedStream
        },
        fields: 'id, name, size, webViewLink, webContentLink'
      });

      if (progressInterval) {
        clearInterval(progressInterval);
      }

      Logger.info(`[${fileName}] Upload API call completed`);
      this.emitProgress(videoIndex, fileName, 'upload', 100);

      const uploadedSize = formatBytes(file.data.size);
      const fileId = file.data.id;
      const viewLink = `https://drive.google.com/file/d/${fileId}/view`;

      Logger.success(`[${fileName}] ✅ Upload complete!`);
      Logger.info(`[${fileName}] File ID: ${fileId}`);
      Logger.info(`[${fileName}] Size: ${uploadedSize}`);
      Logger.info(`[${fileName}] View link: ${viewLink}`);
    } catch (error) {
      if (progressInterval) {
        clearInterval(progressInterval);
      }
      Logger.error(`[${fileName}] Upload failed`, error);
      throw error;
    }
  }

  /**
   * Processes a complete video: download, compress, upload
   */
  async processVideo(
    videoUrl: string,
    fileName: string,
    parentFolderId: string,
    videoIndex: number
  ): Promise<void> {
    const sanitizedName = sanitizeFileName(ensureMp4Extension(fileName));
    // Add video index to temp filenames to avoid conflicts with duplicate names
    const tempFilePath = path.join(this.tempDir, `video_${videoIndex}_${sanitizedName}`);
    const compressedFilePath = path.join(this.tempDir, `video_${videoIndex}_compressed_${sanitizedName}`);

    Logger.info(`\n${'='.repeat(60)}`);
    Logger.info(`📹 PROCESSING VIDEO ${videoIndex + 1}`);
    Logger.info(`   Name: ${sanitizedName}`);
    Logger.info(`   URL: ${videoUrl}`);
    Logger.info(`   Target folder: ${parentFolderId}`);
    Logger.info(`${'='.repeat(60)}\n`);

    try {
      // 1. Download
      const totalSteps = 3; // Download, (éventuellement Compress), Upload
      Logger.info(`[${sanitizedName}] 📥 STEP 1/${totalSteps}: Downloading video...`);
      await this.downloadVideo(videoUrl, tempFilePath, sanitizedName, videoIndex);
      Logger.success(`[${sanitizedName}] ✓ STEP 1 COMPLETED: Download successful`);

      // Verify downloaded file
      if (!fs.existsSync(tempFilePath)) {
        throw new Error(`Downloaded file not found: ${tempFilePath}`);
      }

      const originalSize = fs.statSync(tempFilePath).size;
      const originalSizeMB = originalSize / (1024 * 1024);
      Logger.info(`[${sanitizedName}] Downloaded file size: ${formatBytes(originalSize)} (${originalSizeMB.toFixed(1)} MB)`);

      let fileToUpload = tempFilePath;
      let finalSize = originalSize;
      let reduction = '0%';
      let currentStep = 2;

      // 2. Compression intelligente
      let shouldCompress = false;

      if (config.enableCompression === 'true') {
        shouldCompress = true;
      } else if (config.enableCompression === 'auto') {
        shouldCompress = originalSizeMB >= config.compressionMinSizeMB;
        Logger.info(`[${sanitizedName}] 🧠 Compression: AUTO mode (threshold: ${config.compressionMinSizeMB} MB)`);

        if (shouldCompress) {
          Logger.info(`[${sanitizedName}] ✅ Decision: COMPRESS (${originalSizeMB.toFixed(1)} MB > ${config.compressionMinSizeMB} MB)`);
        } else {
          Logger.info(`[${sanitizedName}] ⏩ Decision: SKIP compression (${originalSizeMB.toFixed(1)} MB < ${config.compressionMinSizeMB} MB)`);
        }
      }

      if (shouldCompress) {
        Logger.info(`[${sanitizedName}] 🗜️  STEP 2/${totalSteps}: Compressing (ultrafast, max ${config.compressionTimeoutMinutes} min)...`);
        Logger.info(`[${sanitizedName}] Settings: CRF=${config.compression.crf}, Preset=${config.compression.preset}`);

        try {
          await this.compressVideo(tempFilePath, compressedFilePath, sanitizedName, videoIndex);

          // Verify compressed file
          if (fs.existsSync(compressedFilePath)) {
            finalSize = fs.statSync(compressedFilePath).size;
            reduction = calculateReduction(originalSize, finalSize);
            fileToUpload = compressedFilePath;

            Logger.success(`[${sanitizedName}] ✓ STEP 2 COMPLETED: Compression successful`);
            Logger.info(`[${sanitizedName}] Result: ${formatBytes(originalSize)} → ${formatBytes(finalSize)} (${reduction} saved)`);
          } else {
            Logger.error(`[${sanitizedName}] ⚠️  Compressed file not found, uploading original`);
          }
        } catch (error: any) {
          if (error.message === 'COMPRESSION_TIMEOUT') {
            Logger.error(`[${sanitizedName}] ⏱️  Compression timeout (> ${config.compressionTimeoutMinutes} min)`);
            Logger.info(`[${sanitizedName}] ⏩ Fallback: Uploading original file without compression`);
          } else {
            Logger.error(`[${sanitizedName}] ⚠️  Compression failed:`, error);
            Logger.info(`[${sanitizedName}] ⏩ Fallback: Uploading original file`);
          }
          // Continue with original file
        }
        currentStep = 3;
      } else {
        Logger.info(`[${sanitizedName}] ⏩ STEP 2: Compression skipped (file under threshold)`);
        currentStep = 2;
      }

      // 3. Upload
      Logger.info(`[${sanitizedName}] ☁️  STEP ${currentStep}/${totalSteps}: Uploading to Google Drive...`);
      await this.uploadVideoToDrive(fileToUpload, sanitizedName, parentFolderId, videoIndex);
      Logger.success(`[${sanitizedName}] ✓ STEP ${currentStep} COMPLETED: Upload successful`);

      // Emit completion event
      this.io.emit('video:complete', {
        videoIndex,
        videoName: sanitizedName,
        originalSize: formatBytes(originalSize),
        compressedSize: formatBytes(finalSize),
        reduction
      });

      Logger.success(`[${sanitizedName}] ✅ ALL STEPS COMPLETED SUCCESSFULLY`);
      Logger.info(`[${sanitizedName}] Video is now available on Google Drive\n`);

      // 4. Clean up temporary files
      Logger.info(`[${sanitizedName}] 🧹 Cleaning up temporary files...`);
      safeDeleteFile(tempFilePath);
      if (shouldCompress && fs.existsSync(compressedFilePath)) {
        safeDeleteFile(compressedFilePath);
      }
      Logger.success(`[${sanitizedName}] Cleanup complete`);
    } catch (error) {
      Logger.error(`[${sanitizedName}] ❌ PROCESS FAILED:`, error);
      // Clean up on error
      Logger.info(`[${sanitizedName}] Cleaning up after error...`);
      safeDeleteFile(tempFilePath);
      safeDeleteFile(compressedFilePath);
      throw error;
    }
  }

  /**
   * Emits progress event via Socket.IO
   */
  private emitProgress(
    videoIndex: number,
    videoName: string,
    step: 'download' | 'compress' | 'upload',
    progress: number,
    showProgress?: boolean
  ): void {
    // Determine if we should show progress bar or spinner
    // download = spinner only (unreliable progress)
    // compress/upload = progress bar
    const shouldShowProgress = showProgress !== undefined
      ? showProgress
      : step !== 'download';

    const progressData: VideoProgress = {
      videoIndex,
      videoName,
      step,
      progress,
      showProgress: shouldShowProgress
    };
    this.io.emit('video:progress', progressData);
  }

  /**
   * Cleans the temporary directory
   */
  cleanup(): void {
    if (fs.existsSync(this.tempDir)) {
      try {
        const files = fs.readdirSync(this.tempDir);
        for (const file of files) {
          safeDeleteFile(path.join(this.tempDir, file));
        }
        Logger.success('Temporary directory cleaned');
      } catch (error) {
        Logger.error('Failed to clean temporary directory', error);
      }
    }
  }
}
