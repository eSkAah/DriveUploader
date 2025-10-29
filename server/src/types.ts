export interface Video {
  title: string;
  url: string;
}

export interface Chapter {
  name: string;
  videos: Video[];
}

export interface CourseStructure {
  chapters: Chapter[];
}

export interface UploadStatus {
  inProgress: boolean;
  totalVideos: number;
  processedVideos: number;
}

export interface VideoProgress {
  videoIndex: number;
  videoName: string;
  step: 'waiting' | 'download' | 'compress' | 'upload';
  progress: number;
  showProgress: boolean; // true = progress bar, false = spinner only
}

export interface VideoComplete {
  videoIndex: number;
  videoName: string;
  originalSize: string;
  compressedSize: string;
  reduction: string;
}

export interface VideoInfo {
  index: number;
  name: string;
  chapter: string;
  url: string;
}

export interface Config {
  port: number;
  clientUrl: string;
  redirectUri: string;
  credentialsPath: string;
  tokenPath: string;
  rootFolderName: string;
  maxConcurrentUploads: number;
  enableCompression: 'true' | 'false' | 'auto';
  compressionMinSizeMB: number;
  compressionTimeoutMinutes: number;
  compression: {
    crf: number;
    preset: string;
  };
}
