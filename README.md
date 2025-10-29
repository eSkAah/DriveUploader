# Google Drive Uploader

A modern web application for automatically downloading YouTube videos, compressing them, and uploading to Google Drive with real-time progress tracking.

## Features

- 🎥 Download videos from YouTube
- 🗜️ Automatic video compression (H.264/AAC)
- ☁️ Upload to Google Drive with folder structure
- 📊 Real-time progress tracking via WebSocket
- 🎨 Modern, beautiful UI with glassmorphism design
- 🔄 Parallel processing with configurable concurrency
- ⚡ Optimized for performance and reliability

## Architecture

- **Backend**: Node.js + Express + Socket.IO
- **Frontend**: React + TypeScript + Vite
- **Video Processing**: FFmpeg + youtube-dl-exec
- **Cloud Storage**: Google Drive API

## Project Structure

```
GoogleDriveUploader/
├── server/                 # Backend server
│   ├── src/
│   │   ├── server.ts      # Express + Socket.IO server
│   │   ├── uploader.ts    # Video processing logic
│   │   ├── auth.ts        # Google OAuth authentication
│   │   ├── config.ts      # Configuration management
│   │   ├── types.ts       # TypeScript type definitions
│   │   └── utils.ts       # Utility functions
│   ├── .env               # Environment variables
│   ├── .env.example       # Environment template
│   ├── credentials.json   # Google OAuth credentials
│   └── package.json
│
└── client/                # Frontend application
    ├── src/
    │   ├── App.tsx        # Main React component
    │   ├── index.tsx      # Entry point
    │   └── App.css        # Styles
    └── package.json
```

## Setup

### Prerequisites

- Node.js 18+ and npm
- Google Cloud Project with Drive API enabled
- FFmpeg (automatically installed via @ffmpeg-installer/ffmpeg)

### 1. Google Cloud Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select existing one
3. Enable the **Google Drive API**
4. Create OAuth 2.0 credentials:
   - Application type: **Web application**
   - Authorized redirect URIs: `http://localhost:3000/oauth2callback`
5. Download credentials and save as `server/credentials.json`

### 2. Backend Setup

```bash
cd server
npm install
cp .env.example .env
# Edit .env if needed
npm run dev
```

The server will start on `http://localhost:5000`

### 3. Frontend Setup

```bash
cd client
npm install
npm run dev
```

The client will start on `http://localhost:3001`

## Configuration

Edit `server/.env` to customize:

```env
PORT=5000                          # Server port
CLIENT_URL=http://localhost:3001   # Frontend URL for CORS
REDIRECT_URI=http://localhost:3000/oauth2callback
ROOT_FOLDER_NAME=AIDD Formation    # Root folder name in Drive
MAX_CONCURRENT_UPLOADS=3           # Max parallel video processing

# Intelligent Compression Settings
ENABLE_COMPRESSION=auto            # auto | true | false (default: auto)
COMPRESSION_MIN_SIZE_MB=50         # Compress only if file > 50 MB (in auto mode)
COMPRESSION_CRF=28                 # Video quality (18-28, lower = better)
COMPRESSION_PRESET=veryfast        # Speed: ultrafast | veryfast | fast | medium | slow
```

### Compression Modes

**`auto` (Recommended)** - Smart compression based on file size
- Files < 50 MB → Upload directly (fast)
- Files ≥ 50 MB → Compress then upload (saves storage)
- Optimizes both speed and storage

**`true`** - Always compress all videos
- Best for limited storage (15 GB Drive)
- Slower but maximum space savings

**`false`** - Never compress
- Fastest processing
- Requires more storage space

### Preset Performance

| Preset | Speed | File Size | Time (350MB) |
|--------|-------|-----------|--------------|
| ultrafast | ⚡⚡⚡⚡⚡ | Larger | 2-4 min |
| veryfast | ⚡⚡⚡⚡ | Medium | 3-7 min ⭐ |
| fast | ⚡⚡⚡ | Smaller | 5-10 min |
| medium | ⚡⚡ | Smallest | 15-30 min |

## Usage

1. Start both server and client
2. Open `http://localhost:3001` in your browser
3. Prepare a `data.json` file with this structure:

```json
{
  "chapters": [
    {
      "name": "Chapter 1 - Introduction",
      "videos": [
        {
          "title": "01 - Welcome",
          "url": "https://www.youtube.com/watch?v=..."
        }
      ]
    }
  ]
}
```

4. Upload the JSON file via the web interface
5. Watch real-time progress for each video:
   - ⬇️ Download from YouTube
   - 🗜️ Compression with FFmpeg
   - ☁️ Upload to Google Drive

## API Endpoints

### GET /api/health
Health check endpoint.

### GET /api/upload/status
Get current upload status.

### POST /api/upload/start
Start upload process with JSON file.

## WebSocket Events

### Client → Server
- `connect` - Client connection
- `disconnect` - Client disconnection

### Server → Client
- `upload:started` - Upload process started
- `video:progress` - Video processing progress
- `video:complete` - Video completed
- `video:error` - Video processing error
- `upload:complete` - All videos completed
- `upload:error` - Fatal error

## Code Quality

This codebase follows professional best practices:

- ✅ Strong TypeScript typing (no `any` types)
- ✅ Centralized configuration management
- ✅ Structured error handling and logging
- ✅ Resource cleanup and memory management
- ✅ Concurrency control to prevent overload
- ✅ Input validation and sanitization
- ✅ Modular, maintainable architecture
- ✅ Clear documentation and comments

## Performance Optimizations

- Parallel video processing with configurable concurrency
- Automatic cleanup of temporary files
- Efficient streaming for large file uploads
- Progressive video compression with H.264
- FastStart flag for web-optimized MP4 files

## Troubleshooting

### Authentication Issues
- Delete `server/token.json` and restart server
- Verify redirect URI matches Google Console exactly
- Check credentials.json is valid JSON

### Video Download Fails
- Verify YouTube URL is accessible
- Some videos may require authentication
- Check network connectivity

### Compilation Errors
- Run `npm install` in both server and client
- Ensure Node.js version is 18+
- Clear node_modules and reinstall if needed

## License

ISC

## Author

Optimized by a Senior Developer with 20 years of experience
