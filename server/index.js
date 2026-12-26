import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
dotenv.config();
const app = express();
app.use(cors()); app.use(express.json());
let active = false;
let queue = [];
let history = [];
let current = null;
let nextId = 1;
let playerCommand = null;
let playerCommandSeq = 0;
let playbackStatus = { mode: 'idle', paused: false, message: '', currentTime: 0, duration: 0 };
const settingsPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backup-playlist.json');
let backupPlaylistId = '';
try { backupPlaylistId = JSON.parse(await readFile(settingsPath, 'utf8')).backupPlaylistId || ''; } catch {}
app.get('/api/settings', (_req,res)=>res.json({backupPlaylistId}));
app.post('/api/backup-playlist', async (req,res)=>{
 const value=String(req.body.backupPlaylistId||'').trim();
 if(value && !/^[a-zA-Z0-9_-]{10,}$/.test(value)) return res.status(400).json({error:'ID de playlist no válido. Pega el enlace de una playlist de YouTube o su ID.'});
 backupPlaylistId=value;
 try { await writeFile(settingsPath, JSON.stringify({backupPlaylistId}, null, 2), 'utf8'); res.json({backupPlaylistId}); }
 catch { res.status(500).json({error:'No se pudo guardar la playlist en el servidor.'}); }
});
app.get('/api/state', (_req,res)=>res.json({active,queue,history,current,playbackStatus}));
app.post('/api/player-command',(req,res)=>{
 const allowed=['start-backup','toggle-backup','stop-backup','toggle-playback','stop-playback','seek-backward','seek-forward'];
 const command=String(req.body.command||'');
 const isSeekTo=/^seek-to:\d+(?:\.\d+)?$/.test(command);
 if(!allowed.includes(command) && !isSeekTo) return res.status(400).json({error:'Orden no válida.'});
 playerCommand={command,seq:++playerCommandSeq};
 res.json(playerCommand);
});
app.get('/api/player-command',(req,res)=>{
 const after=Number(req.query.after||0);
 res.json(playerCommand && playerCommand.seq>after ? playerCommand : {});
});
app.post('/api/player-status',(req,res)=>{
 const mode=String(req.body.mode||'idle');
 if(!['idle','queue','backup','stopped'].includes(mode)) return res.status(400).json({error:'Estado no válido.'});
 playbackStatus={mode,paused:Boolean(req.body.paused),message:String(req.body.message||'').slice(0,160),currentTime:Math.max(0,Number(req.body.currentTime)||0),duration:Math.max(0,Number(req.body.duration)||0)};
 res.json(playbackStatus);
});
app.post('/api/active',(req,res)=>{active=Boolean(req.body.active);res.json({active});});
app.post('/api/requests',(req,res)=>{
 if(!active) return res.status(403).json({error:'Las solicitudes están desactivadas.'});
 const {videoId,title,table}=req.body;
 if(!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return res.status(400).json({error:'Video de YouTube no válido.'});
 const mesa = String(table || 'Sin mesa').slice(0,40);
if (queue.filter(x => x.table === mesa).length >= 3) {
  return res.status(429).json({error:'Tu mesa ya tiene 3 canciones pendientes. Espera a que suene una.'});
}
 const item={id:nextId++,videoId,title:String(title||'Video de YouTube').slice(0,120),table:String(table||'Sin mesa').slice(0,40),requestedAt:new Date().toISOString()};
 queue.push(item);res.status(201).json(item);
});
app.post('/api/next',(_req,res)=>{if(current) history.unshift({...current,playedAt:new Date().toISOString()});current=queue.shift()||null;res.json({current,queue});});
app.post('/api/remove',(req,res)=>{queue=queue.filter(x=>x.id!==Number(req.body.id));res.json({queue});});
app.post('/api/reorder', (req, res) => {
  const { id, direction } = req.body;
  const index = queue.findIndex(x => x.id === Number(id));

  if (index === -1) return res.status(404).json({ error: 'Canción no encontrada' });

  const newIndex = direction === 'up' ? index - 1 : index + 1;

  if (newIndex < 0 || newIndex >= queue.length) return res.json({ queue });

  [queue[index], queue[newIndex]] = [queue[newIndex], queue[index]];

  res.json({ queue });
});
app.post('/api/clear',(_req,res)=>{queue=[];res.json({queue});});
// Caché compartida de búsquedas de YouTube
const SEARCH_CACHE_TTL = 12 * 60 * 60 * 1000; // 12 horas
const SEARCH_CACHE_MAX = 300;

const youtubeSearchCache = new Map();
const youtubeSearchInFlight = new Map();

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim().replace(/\s+/g, ' ');

  if (!q) return res.json({ items: [] });

  if (!process.env.YOUTUBE_API_KEY) {
    return res.status(503).json({
      error: 'Falta configurar la clave de YouTube Data API.'
    });
  }

  const cacheKey = q.toLowerCase();
  let requestPromise;

  // 1. Consultar caché
  const cached = youtubeSearchCache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
  console.log('CACHE HIT:', q);
  return res.json({ items: cached.items });
}

  if (cached) {
    youtubeSearchCache.delete(cacheKey);
  }

  try {
    // 2. Reutilizar una búsqueda idéntica que esté en curso
    requestPromise = youtubeSearchInFlight.get(cacheKey);

    if (!requestPromise) {
      requestPromise = (async () => {
        const url = new URL(
          'https://www.googleapis.com/youtube/v3/search'
        );

        url.search = new URLSearchParams({
          part: 'snippet',
          type: 'video',
          maxResults: '8',
          q,
          key: process.env.YOUTUBE_API_KEY
        });

        const response = await fetch(url);
        const data = await response.json();

        if (!response.ok) {
          const error = new Error(
            data.error?.message || 'Error buscando en YouTube.'
          );
          error.status = response.status;
          throw error;
        }

        const items = (data.items || []).map(v => ({
          videoId: v.id.videoId,
          title: v.snippet.title,
          channel: v.snippet.channelTitle,
          thumbnail: v.snippet.thumbnails?.medium?.url
        }));

        // 3. Guardar resultados durante 12 horas
        if (
          !youtubeSearchCache.has(cacheKey) &&
          youtubeSearchCache.size >= SEARCH_CACHE_MAX
        ) {
          const oldestKey = youtubeSearchCache.keys().next().value;
          if (oldestKey) youtubeSearchCache.delete(oldestKey);
        }

        youtubeSearchCache.set(cacheKey, {
          items,
          expiresAt: Date.now() + SEARCH_CACHE_TTL
        });

        return items;
      })();

      youtubeSearchInFlight.set(cacheKey, requestPromise);
    }

    const items = await requestPromise;
    return res.json({ items });

  } catch (error) {
    return res.status(error.status || 500).json({
      error: error.message || 'No se pudo consultar YouTube.'
    });

  } finally {
    if (
      youtubeSearchInFlight.get(cacheKey) === requestPromise
    ) {
      youtubeSearchInFlight.delete(cacheKey);
    }
  }
});
const clientDistPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../client/dist'
);

app.use(express.static(clientDistPath));

app.get('*', (req, res) => {
  res.sendFile(path.join(clientDistPath, 'index.html'));
});
app.listen(process.env.PORT||3001,()=>console.log(`TERRAZA MUSIC API lista en http://localhost:${process.env.PORT||3001}`));
