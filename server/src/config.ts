import * as dotenv from 'dotenv';
import * as path from 'path';
import { Config } from './types';

dotenv.config();

export const config: Config = {
  port: parseInt(process.env.PORT || '5000', 10),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:3001',
  redirectUri: process.env.REDIRECT_URI || 'http://localhost:3000/oauth2callback',
  credentialsPath: path.join(__dirname, '..', process.env.CREDENTIALS_PATH || 'credentials.json'),
  tokenPath: path.join(__dirname, '..', process.env.TOKEN_PATH || 'token.json'),
  rootFolderName: process.env.ROOT_FOLDER_NAME || 'AIDD Formation',
  maxConcurrentUploads: parseInt(process.env.MAX_CONCURRENT_UPLOADS || '3', 10),
  enableCompression: (process.env.ENABLE_COMPRESSION || 'auto') as 'true' | 'false' | 'auto',
  compressionMinSizeMB: parseInt(process.env.COMPRESSION_MIN_SIZE_MB || '100', 10),
  compressionTimeoutMinutes: parseInt(process.env.COMPRESSION_TIMEOUT_MINUTES || '3', 10),
  compression: {
    crf: parseInt(process.env.COMPRESSION_CRF || '30', 10),
    preset: process.env.COMPRESSION_PRESET || 'ultrafast'
  }
};

export const SCOPES = ['https://www.googleapis.com/auth/drive'];
export const AUTH_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
export const TEMP_DIR = path.join(__dirname, '..', 'temp');
export const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
