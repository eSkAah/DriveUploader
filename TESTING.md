# 🧪 Phase de Test - Google Drive Upload

## 📋 Objectif

Tester le workflow de base **sans compression** pour vérifier que :
1. ✅ Les vidéos se téléchargent correctement
2. ✅ Les vidéos s'uploadent sur Google Drive
3. ✅ Les vidéos sont **visibles et lisibles** sur Drive
4. ✅ La structure de dossiers est correcte

---

## ⚙️ Configuration Actuelle

```env
ENABLE_COMPRESSION=false  ← Compression désactivée pour les tests
```

**Workflow simplifié :**
```
1. Download → Spinner + logs
2. Upload   → Barre de progression + logs
```

---

## 🚀 Comment tester

### 1. Démarrer le serveur

```bash
cd server
npm run dev
```

### 2. Démarrer le client

```bash
cd client
npm run dev
```

### 3. Accéder à l'interface

Ouvrir : `http://localhost:3001`

### 4. Uploader le fichier de test

Utiliser : `samples/test-simple.json`

```json
{
  "chapters": [
    {
      "name": "Test Upload",
      "videos": [
        {
          "title": "01 - Test Video",
          "url": "https://www.youtube.com/watch?v=dPssew6ZmmA"
        }
      ]
    }
  ]
}
```

---

## 📊 Ce que vous devriez voir

### Dans les logs du serveur :

```bash
============================================================
📹 PROCESSING VIDEO 1
   Name: 01 - Test Video.mp4
   URL: https://www.youtube.com/watch?v=dPssew6ZmmA
   Target folder: 1UJeHVG_9QVb7GFEAhLtuOjo0FNt0AS70
============================================================

[01 - Test Video.mp4] 📥 STEP 1/2: Downloading video...
[01 - Test Video.mp4] Detected source type: YOUTUBE
[01 - Test Video.mp4] Using youtube-dl for YouTube
[01 - Test Video.mp4] Download complete - Size: 348.7 MB
[01 - Test Video.mp4] ✓ STEP 1/2 COMPLETED: Download successful

[01 - Test Video.mp4] ☁️  STEP 2/2: Uploading to Google Drive...
[01 - Test Video.mp4] Compression: DISABLED (testing phase)
[01 - Test Video.mp4] Upload progress: 25% (87.2 MB / 348.7 MB)
[01 - Test Video.mp4] Upload progress: 50% (174.4 MB / 348.7 MB)
[01 - Test Video.mp4] Upload progress: 75% (261.5 MB / 348.7 MB)
[01 - Test Video.mp4] ✅ Upload complete!
[01 - Test Video.mp4] File ID: abc123xyz
[01 - Test Video.mp4] Size: 348.7 MB
[01 - Test Video.mp4] View link: https://drive.google.com/file/d/abc123xyz/view

[01 - Test Video.mp4] ✅ ALL STEPS COMPLETED SUCCESSFULLY
[01 - Test Video.mp4] Video is now available on Google Drive
```

### Sur le frontend :

- ✅ Connexion Socket.IO établie
- ✅ Vidéo en cours de traitement
- ✅ Progression visible en temps réel
- ✅ Message de succès avec lien Drive

---

## ✅ Checklist de validation

### 1. Vérifier sur Google Drive

1. Aller sur [Google Drive](https://drive.google.com)
2. Chercher le dossier : **"AIDD Formation"**
3. Ouvrir le sous-dossier : **"Test Upload"**
4. Vérifier que la vidéo **"01 - Test Video.mp4"** est présente

### 2. Tester la lecture

1. **Cliquer** sur la vidéo dans Drive
2. Vérifier que la **prévisualisation** s'affiche
3. Vérifier que la vidéo **se lance correctement**
4. Vérifier que le **son fonctionne**
5. Vérifier qu'on peut **télécharger** la vidéo

### 3. Vérifier les informations

Dans Drive, clic droit > Détails :
- ✅ Type : Vidéo MP4
- ✅ Taille : ~348 MB (sans compression)
- ✅ Propriétaire : Votre compte
- ✅ Modifié : Date/heure récente

---

## 🔍 Vérifications supplémentaires

### Test avec lien direct (CloudFront)

Modifier `test-simple.json` :

```json
{
  "chapters": [
    {
      "name": "Test Direct Link",
      "videos": [
        {
          "title": "02 - Direct MP4",
          "url": "https://d1yei2z3i6k35z.cloudfront.net/3432899/67860bceb5f32_1-3TypesdoutilsIA.mp4"
        }
      ]
    }
  ]
}
```

Devrait afficher :
```
[02 - Direct MP4.mp4] Detected source type: DIRECT
[02 - Direct MP4.mp4] Using direct HTTP download
```

---

## ❌ Problèmes possibles

### Vidéo non lisible sur Drive

**Cause possible :** Codec incompatible

**Solution :** Activer la compression plus tard avec :
```env
ENABLE_COMPRESSION=true
```

### Upload très lent

**Normal** pour grosses vidéos sans compression.

**Temps estimés :**
- 100 MB : ~3-5 min
- 350 MB : ~10-15 min
- 500 MB : ~15-25 min

### Erreur "Quota exceeded"

Vous avez dépassé les 15 GB de Drive.

**Solutions :**
1. Supprimer anciennes vidéos
2. Activer la compression : `ENABLE_COMPRESSION=auto`

---

## 📝 Notes

Une fois que vous avez vérifié que :
- ✅ Les vidéos s'uploadent correctement
- ✅ Les vidéos sont lisibles sur Drive
- ✅ La structure de dossiers est correcte

Vous pourrez **activer la compression** dans `.env` :

```env
ENABLE_COMPRESSION=auto
COMPRESSION_MIN_SIZE_MB=50
```

---

## 🎯 Prochaines étapes (après validation)

1. ✅ Tester avec plusieurs vidéos
2. ✅ Tester avec différentes sources (YouTube, liens directs)
3. ✅ Activer la compression intelligente
4. ✅ Optimiser les performances
