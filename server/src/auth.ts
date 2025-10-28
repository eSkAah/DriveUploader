import { google } from 'googleapis';
import * as fs from 'fs';
import * as path from 'path';
import * as http from 'http';
import * as url from 'url';
import open from 'open';

const SCOPES = ['https://www.googleapis.com/auth/drive'];
const TOKEN_PATH = path.join(__dirname, '..', 'token.json');
const CREDENTIALS_PATH = path.join(__dirname, '..', 'credentials.json');
const REDIRECT_URI = 'http://localhost:3000/oauth2callback';

/**
 * Crée un client OAuth2 et obtient l'autorisation si nécessaire
 */
export async function authorize(): Promise<any> {
  // Charger les credentials
  let credentials;
  try {
    const content = fs.readFileSync(CREDENTIALS_PATH, 'utf-8');
    credentials = JSON.parse(content);
  } catch (error) {
    console.error('\n❌ Fichier credentials.json non trouvé!');
    console.error('\nVeuillez suivre ces étapes:');
    console.error('1. Allez sur https://console.cloud.google.com/');
    console.error('2. Créez un projet et activez l\'API Google Drive');
    console.error('3. Créez des credentials OAuth 2.0 (Web application)');
    console.error('4. Téléchargez le fichier JSON et renommez-le en "credentials.json"');
    console.error('5. Placez-le dans le dossier server/\n');
    process.exit(1);
  }

  const { client_secret, client_id } = credentials.installed || credentials.web;
  const oAuth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    REDIRECT_URI
  );

  // Vérifier si on a déjà un token
  if (fs.existsSync(TOKEN_PATH)) {
    try {
      const token = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf-8'));
      oAuth2Client.setCredentials(token);
      console.log('✅ Authentification existante chargée\n');
      return oAuth2Client;
    } catch (error) {
      console.log('⚠️  Token existant invalide, nouvelle authentification nécessaire\n');
    }
  }

  // Sinon, obtenir un nouveau token
  return getNewToken(oAuth2Client);
}

/**
 * Obtient un nouveau token via le flux OAuth avec serveur local
 */
async function getNewToken(oAuth2Client: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const authUrl = oAuth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: SCOPES,
    });

    console.log('🔐 Autorisation Google Drive nécessaire...\n');
    console.log('📋 Un navigateur va s\'ouvrir automatiquement.');
    console.log('   Si ce n\'est pas le cas, copiez cette URL dans votre navigateur:\n');
    console.log(authUrl + '\n');

    // Créer un serveur local temporaire pour recevoir le callback
    const server = http.createServer(async (req, res) => {
      try {
        if (req.url && req.url.indexOf('/oauth2callback') > -1) {
          const qs = new url.URL(req.url, 'http://localhost:3000').searchParams;
          const code = qs.get('code');

          if (!code) {
            res.end('❌ Erreur: code d\'autorisation non reçu');
            server.close();
            reject(new Error('Code d\'autorisation non reçu'));
            return;
          }

          res.end('✅ Autorisation réussie! Vous pouvez fermer cette fenêtre et retourner au terminal.');

          // Échanger le code contre des tokens
          const { tokens } = await oAuth2Client.getToken(code);
          oAuth2Client.setCredentials(tokens);

          // Sauvegarder le token
          fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
          console.log('\n✅ Token sauvegardé dans token.json');
          console.log('✅ Authentification réussie!\n');

          server.close();
          resolve(oAuth2Client);
        }
      } catch (error) {
        console.error('\n❌ Erreur lors de l\'authentification:', error);
        res.end('❌ Erreur lors de l\'authentification. Vérifiez le terminal.');
        server.close();
        reject(error);
      }
    });

    server.listen(3000, () => {
      console.log('🌐 Serveur local démarré sur http://localhost:3000\n');
      // Ouvrir le navigateur automatiquement
      open(authUrl).catch(() => {
        console.log('⚠️  Impossible d\'ouvrir le navigateur automatiquement.');
        console.log('   Veuillez copier l\'URL ci-dessus manuellement.\n');
      });
    });

    // Timeout après 5 minutes
    setTimeout(() => {
      server.close();
      reject(new Error('Timeout: Authentification non complétée après 5 minutes'));
    }, 5 * 60 * 1000);
  });
}
