const express = require('express');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = '127.0.0.1';
const ROOT = path.resolve(__dirname, '..');
const RAWG_BASE = 'https://api.rawg.io/api';
const REQUEST_TIMEOUT_MS = 12000;

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

function requireApiKey(_req, res, next) {
  if (!process.env.RAWG_API_KEY || !process.env.RAWG_API_KEY.trim()) {
    return res.status(503).json({ error: 'RAWG_API_KEY is missing. Add it to the project .env file and restart the server.' });
  }
  next();
}

async function rawgRequest(url, res) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const upstream = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'GAMEZONE_95-local/1.0' },
      signal: controller.signal
    });
    if (!upstream.ok) {
      const status = upstream.status === 404 ? 404 : 502;
      return res.status(status).json({ error: status === 404 ? 'Game not found.' : `RAWG request failed (${upstream.status}). Check your API key and RAWG service status.` });
    }
    const data = await upstream.json();
    return res.json(data);
  } catch (error) {
    const message = error.name === 'AbortError' ? 'RAWG request timed out.' : 'Could not connect to RAWG.';
    return res.status(502).json({ error: message });
  } finally {
    clearTimeout(timer);
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rawgConfigured: Boolean(process.env.RAWG_API_KEY && process.env.RAWG_API_KEY.trim()) });
});

app.get('/api/games', requireApiKey, (req, res) => {
  const params = new URLSearchParams();
  const dates = String(req.query.dates || '');
  if (dates && !/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(dates)) {
    return res.status(400).json({ error: 'Invalid dates parameter.' });
  }
  const ordering = String(req.query.ordering || 'released');
  if (!['released', '-released', 'name', '-name', 'added', '-added'].includes(ordering)) {
    return res.status(400).json({ error: 'Invalid ordering parameter.' });
  }
  const pageSize = Math.min(40, Math.max(1, Number.parseInt(req.query.page_size, 10) || 40));
  if (dates) params.set('dates', dates);
  params.set('ordering', ordering);
  params.set('page_size', String(pageSize));
  if (typeof req.query.search === 'string') params.set('search', req.query.search.slice(0, 100));
  params.set('key', process.env.RAWG_API_KEY.trim());
  return rawgRequest(`${RAWG_BASE}/games?${params.toString()}`, res);
});

app.get('/api/games/:id', requireApiKey, (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid game ID.' });
  const params = new URLSearchParams({ key: process.env.RAWG_API_KEY.trim() });
  return rawgRequest(`${RAWG_BASE}/games/${req.params.id}?${params.toString()}`, res);
});

// Serve the existing static frontend, but never expose dotfiles or server-side project files.
app.use((req, res, next) => {
  if (/^\/(?:\.env|server(?:\/|\.js)|package(?:-lock)?\.json|README_LOCAL_SETUP\.md)(?:$|\/)/i.test(req.path) || req.path.startsWith('/server/') || req.path.startsWith('/.git')) {
    return res.sendStatus(404);
  }
  next();
});
app.use(express.static(ROOT, { dotfiles: 'ignore', index: 'index.html', etag: true }));

app.listen(PORT, HOST, () => {
  console.log(`GAMEZONE_95 running at http://${HOST}:${PORT}`);
  if (!process.env.RAWG_API_KEY) console.warn('RAWG_API_KEY is not set. The dashboard will use sample data until .env is configured.');
});
