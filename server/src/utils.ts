import * as fs from 'fs';

/**
 * Logger utility with consistent formatting
 */
export class Logger {
  static info(message: string, ...args: any[]): void {
    console.log(`[INFO] ${message}`, ...args);
  }

  static error(message: string, error?: any): void {
    console.error(`[ERROR] ${message}`, error || '');
  }

  static success(message: string, ...args: any[]): void {
    console.log(`[SUCCESS] ✓ ${message}`, ...args);
  }

  static warning(message: string, ...args: any[]): void {
    console.warn(`[WARNING] ⚠️ ${message}`, ...args);
  }

  static debug(message: string, ...args: any[]): void {
    if (process.env.NODE_ENV === 'development') {
      console.log(`[DEBUG] ${message}`, ...args);
    }
  }
}

/**
 * Safely delete a file if it exists
 */
export function safeDeleteFile(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      Logger.debug(`Deleted file: ${filePath}`);
    }
  } catch (error) {
    Logger.error(`Failed to delete file: ${filePath}`, error);
  }
}

/**
 * Ensure a directory exists, create if not
 */
export function ensureDirectoryExists(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
    Logger.debug(`Created directory: ${dirPath}`);
  }
}

/**
 * Clean all files in a directory
 */
export function cleanDirectory(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    return;
  }

  try {
    const files = fs.readdirSync(dirPath);
    for (const file of files) {
      safeDeleteFile(`${dirPath}/${file}`);
    }
    Logger.success(`Cleaned directory: ${dirPath}`);
  } catch (error) {
    Logger.error(`Failed to clean directory: ${dirPath}`, error);
  }
}

/**
 * Format bytes to human readable size
 */
export function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

/**
 * Calculate compression reduction percentage
 */
export function calculateReduction(originalSize: number, compressedSize: number): string {
  const reduction = ((1 - compressedSize / originalSize) * 100);
  return `${reduction.toFixed(1)}%`;
}

/**
 * Sanitize filename for safe file system operations
 */
export function sanitizeFileName(fileName: string): string {
  return fileName.replace(/[<>:"/\\|?*]/g, '_');
}

/**
 * Add .mp4 extension if not present
 */
export function ensureMp4Extension(fileName: string): string {
  return fileName.endsWith('.mp4') ? fileName : `${fileName}.mp4`;
}
