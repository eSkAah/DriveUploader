import { google } from 'googleapis';
import * as fs from 'fs';
import * as http from 'http';
import * as url from 'url';
import open from 'open';
import { config, SCOPES, AUTH_TIMEOUT_MS } from './config';
import { Logger } from './utils';

interface Credentials {
  installed?: {
    client_id: string;
    client_secret: string;
  };
  web?: {
    client_id: string;
    client_secret: string;
  };
}

/**
 * Creates an OAuth2 client and obtains authorization if necessary
 */
export async function authorize(): Promise<any> {
  const credentials = loadCredentials();

  if (!credentials) {
    displayCredentialsInstructions();
    process.exit(1);
  }

  const { client_secret, client_id } = credentials.installed || credentials.web!;
  const oAuth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    config.redirectUri
  );

  // Check if we already have a token
  if (fs.existsSync(config.tokenPath)) {
    try {
      const token = JSON.parse(fs.readFileSync(config.tokenPath, 'utf-8'));
      oAuth2Client.setCredentials(token);
      Logger.success('Existing authentication loaded');
      return oAuth2Client;
    } catch (error) {
      Logger.warning('Existing token is invalid, new authentication required');
    }
  }

  // Otherwise, get a new token
  return getNewToken(oAuth2Client);
}

/**
 * Load credentials from file
 */
function loadCredentials(): Credentials | null {
  try {
    const content = fs.readFileSync(config.credentialsPath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    Logger.error('credentials.json file not found!');
    return null;
  }
}

/**
 * Display instructions for obtaining credentials
 */
function displayCredentialsInstructions(): void {
  console.error('\n❌ credentials.json file not found!');
  console.error('\nPlease follow these steps:');
  console.error('1. Go to https://console.cloud.google.com/');
  console.error('2. Create a project and enable the Google Drive API');
  console.error('3. Create OAuth 2.0 credentials (Web application)');
  console.error('4. Download the JSON file and rename it to "credentials.json"');
  console.error('5. Place it in the server/ folder\n');
}

/**
 * Obtains a new token via OAuth flow with local server
 */
async function getNewToken(oAuth2Client: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const authUrl = oAuth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: SCOPES,
    });

    Logger.info('Google Drive authorization required...');
    console.log('\n📋 A browser will open automatically.');
    console.log('   If it doesn\'t, copy this URL into your browser:\n');
    console.log(authUrl + '\n');

    // Create a temporary local server to receive the callback
    const server = http.createServer(async (req, res) => {
      try {
        if (req.url && req.url.indexOf('/oauth2callback') > -1) {
          const qs = new url.URL(req.url, `http://localhost:${config.port}`).searchParams;
          const code = qs.get('code');

          if (!code) {
            res.end('❌ Error: authorization code not received');
            server.close();
            reject(new Error('Authorization code not received'));
            return;
          }

          res.end('✅ Authorization successful! You can close this window and return to the terminal.');

          // Exchange the code for tokens
          const { tokens } = await oAuth2Client.getToken(code);
          oAuth2Client.setCredentials(tokens);

          // Save the token
          fs.writeFileSync(config.tokenPath, JSON.stringify(tokens, null, 2));
          Logger.success('Token saved in token.json');
          Logger.success('Authentication successful!');

          server.close();
          resolve(oAuth2Client);
        }
      } catch (error) {
        Logger.error('Error during authentication', error);
        res.end('❌ Authentication error. Check the terminal.');
        server.close();
        reject(error);
      }
    });

    server.listen(3000, () => {
      Logger.info('Local server started on http://localhost:3000');

      // Open the browser automatically
      open(authUrl).catch(() => {
        Logger.warning('Could not open browser automatically. Please copy the URL manually.');
      });
    });

    // Timeout after 5 minutes
    setTimeout(() => {
      server.close();
      reject(new Error('Timeout: Authentication not completed after 5 minutes'));
    }, AUTH_TIMEOUT_MS);
  });
}
