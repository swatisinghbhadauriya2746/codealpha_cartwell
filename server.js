import express from 'express';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';
import { uploadProductImage } from './middleware/upload.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const publicDir = path.resolve(__dirname, 'public');
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');

app.set('trust proxy', 1);

// Render health check endpoint.
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.use(
  helmet({
    frameguard: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://www.gstatic.com', 'https://apis.google.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
        connectSrc: [
          "'self'",
          'https://www.gstatic.com',
          'https://*.googleapis.com',
          'wss://*.googleapis.com',
          'https://*.firebaseapp.com',
          'https://*.firebaseio.com',
          'https://*.cloudfunctions.net',
          'wss://*.firebaseio.com',
          'https://apis.google.com',
          'https://accounts.google.com',
        ],
        frameSrc: ["'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com'],
        frameAncestors: ["'self'", 'https://*.google.com', 'https://*.aistudio.google.com', 'https://*.run.app'],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  })
);

app.get('/firebase-applet-config.json', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.sendFile(firebaseConfigPath);
});

app.use(
  express.static(publicDir, {
    extensions: ['html'],
    setHeaders(res, filePath) {
      if (/\.html$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (/\.(js|css)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
      } else if (/\.(jpg|jpeg|png|webp|svg|ico|woff2)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }
    },
  })
);

app.post('/api/upload', uploadProductImage.single('image'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please select an image file to upload.' });
  }
  return res.json({ url: `/uploads/${req.file.filename}` });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.get('/admin', (_req, res) => {
  res.redirect('/admin/dashboard.html');
});

app.use((_req, res) => {
  res.status(404).sendFile(path.join(publicDir, '404.html'));
});

app.use((err, _req, res, _next) => {
  const status = err.status || (err.message?.includes('Only JPG') ? 400 : 500);
  res.status(status).json({ error: err.message || 'Unexpected server error.' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Cartwell server running on http://0.0.0.0:${PORT}`);
});

export default app;
