import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Search, Play, Pause, Square, SkipForward, Rewind, FastForward, Trash2, Power, Music2 } from 'lucide-react';
import './style.css';

const API = '/api';
let youtubeApiPromise;

function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!youtubeApiPromise) { 
    youtubeApiPromise = new Promise((resolve, reject) => {
      const previousCallback = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof previousCallback === 'function') previousCallback();
        resolve(window.YT);
      };
      let script = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.onerror = () => reject(new Error('No se pudo cargar el reproductor de YouTube.'));
        document.head.appendChild(script);
      }
    });
  }
  return youtubeApiPromise;
}

function App() {
  const [tab, setTab] = useState('cliente');
  const validTables = [
  ...Array.from({ length: 15 }, (_, i) => `Terraza ${i + 1}`),
  ...Array.from({ length: 18 }, (_, i) => `Bar 1 ${i + 1}`),
  ...Array.from({ length: 18 }, (_, i) => `Discoteca ${i + 1}`),
  ...Array.from({ length: 3 }, (_, i) => `Barra ${i + 1}`)
];

const tableFromQr = new URLSearchParams(window.location.search).get('mesa');
console.log('URL:', window.location.href);
console.log('MESA RECIBIDA:', tableFromQr);
console.log('MESA VÁLIDA:', validTables.includes(tableFromQr));
  const [state, setState] = useState({ active: false, queue: [], history: [], current: null });
  const [table, setTable] = useState(
  validTables.includes(tableFromQr) ? tableFromQr : 'Terraza 1'
);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [requestingIds, setRequestingIds] = useState([]);
  const [requestedIds, setRequestedIds] = useState([]);
  const [backupPlaylistId, setBackupPlaylistId] = useState('');
  const [playlistInput, setPlaylistInput] = useState('');
  const [playlistStatus, setPlaylistStatus] = useState('');
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [playerMessage, setPlayerMessage] = useState('');
  const [backupActive, setBackupActive] = useState(false);
  const [backupPaused, setBackupPaused] = useState(false);
  const [seekDraft, setSeekDraft] = useState(null);
  const seekingRef = useRef(false);

  async function refresh() {
    try {
      const r = await fetch(API + '/state');
      if (!r.ok) throw new Error('No se pudo consultar el estado.');
      setState(await r.json());
    } catch {
      setMsg('No hay conexión con el servidor. Comprueba que la aplicación esté iniciada.');
    }
  }

  useEffect(() => {
    fetch(API + '/settings').then(r => r.json()).then(d => {
      const id = d.backupPlaylistId || '';
      setBackupPlaylistId(id); setPlaylistInput(id);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, []);

  // YouTube player is hosted only by the HDMI screen.

  async function sendPlayerCommand(command) {
    try {
      const r = await fetch(API + '/player-command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command }) });
      if (!r.ok) throw new Error('No se pudo enviar la orden a la pantalla HDMI.');
      setPlayerMessage('Orden enviada a la pantalla HDMI.');
    } catch (error) { setPlayerMessage(error.message); }
  }
  function startBackupPlaylist() { sendPlayerCommand('start-backup'); }
  function toggleMusicPlayback() { sendPlayerCommand('toggle-playback'); }
  function stopMusicPlayback() { sendPlayerCommand('stop-playback'); }
  function seekPlayer(command) { sendPlayerCommand(command); }
  function seekTo(value) { sendPlayerCommand('seek-to:' + Math.max(0, Number(value) || 0)); }
  function updateSeekDraft(value) { setSeekDraft(Math.max(0, Number(value) || 0)); }
  function commitSeek(value) {
    const target = Math.max(0, Number(value) || 0);
    seekingRef.current = false;
    setSeekDraft(null);
    seekTo(target);
  }
  const fmtTime = value => { const n = Math.max(0, Math.floor(Number(value) || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };


  async function saveBackupPlaylist() {
    let id = playlistInput.trim();
    try {
      if (id.includes('youtube.com') || id.includes('youtu.be')) {
        const parsed = new URL(id);
        id = parsed.searchParams.get('list') || '';
      }
    } catch { /* raw playlist ID */ }
    setSavingPlaylist(true); setPlaylistStatus('');
    try {
      const r = await fetch(API + '/backup-playlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ backupPlaylistId: id }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'No se pudo guardar la playlist.');
      setBackupPlaylistId(d.backupPlaylistId || ''); setPlaylistInput(d.backupPlaylistId || '');
      setPlaylistStatus(d.backupPlaylistId ? 'Playlist guardada correctamente.' : 'Playlist de respaldo desactivada.');
    } catch (error) { setPlaylistStatus(error.message); }
    finally { setSavingPlaylist(false); }
  }

  function startMusic() {
    if (state.queue.length) { action('next'); return; }
    startBackupPlaylist();
  }



  function toggleBackupPlayback() { sendPlayerCommand('toggle-backup'); }
  function stopBackupPlayback() { sendPlayerCommand('stop-backup'); }

  async function search(e) {
    e?.preventDefault();
    setMsg('');
    setBusy(true);
    try {
      const r = await fetch(API + '/search?q=' + encodeURIComponent(query));
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setResults(d.items || []);
      if (!d.items?.length) setMsg('No encontramos resultados.');
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  function extractId(value) {
    try {
      const u = new URL(value);
      if (u.hostname.includes('youtu.be')) return u.pathname.slice(1);
      return u.searchParams.get('v') || u.pathname.split('/').filter(Boolean).pop();
    } catch {
      return value;
    }
  }

  async function request(videoId, title) {
    setMsg('');
    try {
      const r = await fetch(API + '/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId, title, table })
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setRequestedIds((ids) => ids.includes(videoId) ? ids : [...ids, videoId]);
      setMsg('¡Tu canción fue agregada a la fila musical!');
      setUrl('');
      await refresh();
      return true;
    } catch (e) {
      setMsg(e.message);
      return false;
    }
  }

  async function requestSearchResult(videoId, title) {
    if (requestingIds.includes(videoId) || requestedIds.includes(videoId)) return;
    setRequestingIds((ids) => [...ids, videoId]);
    await request(videoId, title);
    setRequestingIds((ids) => ids.filter((id) => id !== videoId));
  }

  async function toggle() {
    await fetch(API + '/active', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !state.active })
    });
    refresh();
  }

  async function action(path, body = {}) {
    const r = await fetch(API + '/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      setPlayerMessage(d.error || 'No se pudo completar la acción.');
      return;
    }
    const d = await r.json();
    if (path === 'next') setState((previous) => ({ ...previous, ...d }));
    else refresh();
  }

  return <div className="app">
    <header>
      <div className="brand"><img className="brand-logo" src="/terraza-logo.webp" alt="Terraza Disco Bar" /><div><h1>TERRAZA <span>MUSIC</span></h1><small>La música la eliges tú</small></div></div>
      <div className={'status ' + (state.active ? 'on' : 'off')}>{state.active ? 'SOLICITUDES ACTIVAS' : 'SOLICITUDES APAGADAS'}</div>
    </header>
    <nav>
      <button className={tab === 'cliente' ? 'selected' : ''} onClick={() => setTab('cliente')}>Pedir canción</button>
      {!validTables.includes(tableFromQr) && (
  <button className={tab === 'dj' ? 'selected' : ''} onClick={() => setTab('dj')}>Cabina / DJ</button>
)}
    </nav>

    <main className={'client ' + (tab === 'cliente' ? '' : 'panel-hidden')}>
      <section className="hero"><div className="hero-copy"><p className="eyebrow">TERRAZA DISCO BAR PRESENTA</p><h2>La música<br /><em>la eliges tú.</em></h2><p>Busca tu canción favorita y súmala a la fiesta.</p></div><span className="hero-glow" aria-hidden="true"><Music2 size={44}/></span></section>
      {!state.active ? <div className="notice">En este momento las solicitudes están desactivadas. ¡Disfruta la música!</div> : <>
        {validTables.includes(tableFromQr) ? (
  <p><strong>Tu mesa: {table}</strong></p>
) : (
  <>
    <label>¿En qué zona estás?</label>
    <select value={table} onChange={e => setTable(e.target.value)}>
      {validTables.map(name => <option key={name} value={name}>{name}</option>)}
    </select>
  </>
)}
        <form onSubmit={search} className="search"><Search /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Busca artista o canción..." /><button disabled={busy}>{busy ? '...' : 'Buscar'}</button></form>
        <div className="results">{results.map(v => <div className="result" key={v.videoId}><img src={v.thumbnail} /><div><b>{v.title}</b><small>{v.channel}</small></div><button className={requestedIds.includes(v.videoId) ? 'requested' : ''} disabled={requestingIds.includes(v.videoId) || requestedIds.includes(v.videoId)} onClick={() => requestSearchResult(v.videoId, v.title)}>{requestingIds.includes(v.videoId) ? 'Enviando...' : requestedIds.includes(v.videoId) ? '✓ Solicitada' : 'Pedir'}</button></div>)}</div>
        <div className="manual"><p>¿Ya tienes el enlace de YouTube?</p><form onSubmit={e => { e.preventDefault(); request(extractId(url), 'Solicitud desde enlace'); }}><input value={url} onChange={e => setUrl(e.target.value)} placeholder="Pega aquí el enlace de YouTube" /><button>Enviar</button></form></div>
      </>}
      {msg && <p className="message">{msg}</p>}
    </main>

    <main className={'admin ' + (tab === 'dj' ? '' : 'panel-hidden')}>
      <div className="adminhead"><div><p className="eyebrow">PANEL DE CONTROL</p><h2>Cabina musical</h2></div><button className={state.active ? 'danger' : 'power'} onClick={toggle}><Power size={17} />{state.active ? 'Desactivar pedidos' : 'Activar pedidos'}</button></div>
      <div className="player">
        <div className="playerlabel">REPRODUCIENDO AHORA</div>
        {state.current ? <><h3>{state.current.title}</h3><p>Solicitada desde {state.current.table}</p></> : <div className="empty"><Play /><p>No hay canción seleccionada</p><button onClick={startMusic}>{state.queue.length ? 'Reproducir siguiente' : 'Iniciar música de respaldo'}</button></div>}
        <p className="screen-link">Reproductor en TV: <a href="/pantalla" target="_blank" rel="noreferrer">Abrir pantalla HDMI</a></p></div>
        <div className="backup-controls">
          <span className="backup-now">CONTROLES DEL REPRODUCTOR {state.playbackStatus?.paused ? '· EN PAUSA' : state.playbackStatus?.mode === 'idle' || state.playbackStatus?.mode === 'stopped' ? '· DETENIDO' : '· REPRODUCIENDO'}</span>
          <div>
            <button onClick={toggleMusicPlayback}>{state.playbackStatus?.paused ? <Play size={16} /> : <Pause size={16} />}{state.playbackStatus?.paused ? 'Reanudar' : 'Pausar'}</button>
            <button onClick={() => seekPlayer('seek-backward')} title="Retroceder 10 segundos"><Rewind size={16} /> -10 s</button>
            <button onClick={() => seekPlayer('seek-forward')} title="Adelantar 10 segundos"><FastForward size={16} /> +10 s</button>
            <button className="stop-backup" onClick={stopMusicPlayback}><Square size={15} /> Detener</button>
          </div>
          <div className="dj-seek"><span>{fmtTime(state.playbackStatus?.currentTime)}</span><input aria-label="Posición de reproducción" type="range" min="0" max={Math.max(1, Number(state.playbackStatus?.duration) || 1)} value={seekingRef.current && seekDraft !== null ? seekDraft : Math.min(Number(state.playbackStatus?.currentTime) || 0, Number(state.playbackStatus?.duration) || 1)} onPointerDown={e => { seekingRef.current = true; updateSeekDraft(e.currentTarget.value); }} onChange={e => updateSeekDraft(e.target.value)} onPointerUp={e => commitSeek(e.currentTarget.value)} onPointerCancel={e => commitSeek(e.currentTarget.value)} onKeyDown={e => { if (['ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(e.key)) seekingRef.current = true; }} onKeyUp={e => { if (['ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(e.key)) commitSeek(e.currentTarget.value); }} onBlur={e => { if (seekingRef.current) commitSeek(e.currentTarget.value); }} /><span>{fmtTime(state.playbackStatus?.duration)}</span></div>
        </div>
        {state.current && <button className="next" onClick={() => action('next')}><SkipForward /> Siguiente canción</button>}
        {playerMessage && <p className="message player-message">{playerMessage}</p>}
      <section className="backup-config"><h3>Música de respaldo</h3><p>Agrega una playlist de YouTube para que suene cuando no haya solicitudes de clientes.</p><form onSubmit={e => { e.preventDefault(); saveBackupPlaylist(); }}><input value={playlistInput} onChange={e => setPlaylistInput(e.target.value)} placeholder="Pega el enlace o ID de tu playlist de YouTube" /><button disabled={savingPlaylist}>{savingPlaylist ? 'Guardando...' : 'Guardar playlist'}</button></form><small>{backupPlaylistId ? 'Playlist configurada.' : 'Aún no hay playlist configurada.'}</small>{playlistStatus && <p className="message">{playlistStatus}</p>}<button className="start-backup" onClick={startMusic}>Iniciar música</button></section>
      <div className="queuehead"><h3>Fila de canciones ({state.queue.length})</h3><button className="clear" onClick={() => action('clear')}><Trash2 size={15} /> Vaciar fila</button></div>
      {state.queue.length ? state.queue.map((v, i) => (
  <div className="queueitem" key={v.id}>
    <strong>{i + 1}</strong>
    <div><b>{v.title}</b><small>{v.table}</small></div>
    <button onClick={() => action('reorder', { id: v.id, direction: 'up' })} disabled={i === 0}>⬆️</button>
    <button onClick={() => action('reorder', { id: v.id, direction: 'down' })} disabled={i === state.queue.length - 1}>⬇️</button>
    <button onClick={() => action('remove', { id: v.id })}><Trash2 size={15} /></button>
  </div>
)) : <p>La fila está vacía.</p>}
      <p className="footnote">Las solicitudes de clientes se reproducen en orden. Cuando la fila queda vacía, continúa la playlist de respaldo. La primera reproducción puede requerir pulsar Iniciar música por las restricciones de reproducción automática del navegador.</p>
    </main>
    <footer>TERRAZA MUSIC · Sistema de solicitudes musicales</footer>
  </div>;
}


function ScreenApp() {
  const [state, setState] = useState({ queue: [], current: null });
  const [message, setMessage] = useState('Esperando conexión con la cabina.');
  const [activated, setActivated] = useState(false);
  const [mode, setMode] = useState('idle');
  const host = useRef(null), player = useRef(null), ready = useRef(false);
  const lastVideo = useRef(''), seq = useRef(0), busy = useRef(false);
  const modeRef = useRef('idle'), playlist = useRef(''), previousCurrent = useRef(null);

  function reportStatus(nextMode, paused = false, text = '') {
    fetch(API + '/player-status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: nextMode, paused, message: text, currentTime: player.current?.getCurrentTime?.() || 0, duration: player.current?.getDuration?.() || 0 }) }).catch(() => {});
  }
  async function refresh() {
    try { const r = await fetch(API + '/state'); if (r.ok) setState(await r.json()); } catch {}
  }
  async function advance() {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await fetch(API + '/next', { method: 'POST' });
      const d = await r.json();
      setState(v => ({ ...v, ...d }));
    } catch { setMessage('No se pudo avanzar la fila.'); }
    finally { busy.current = false; }
  }
  function startBackup() {
    if (!ready.current || !player.current || !playlist.current) {
      setMessage(!playlist.current ? 'Configura la playlist de respaldo en la cabina.' : 'Cargando reproductor...');
      return;
    }
    modeRef.current = 'backup'; setMode('backup'); reportStatus('backup', false, 'Playlist de respaldo'); lastVideo.current = '';
    player.current.loadPlaylist({ list: playlist.current, listType: 'playlist', index: 0 });
    setMessage('Iniciando música de respaldo...');
  }
  async function pollCommands() {
    try {
      const r = await fetch(API + '/player-command?after=' + seq.current);
      const d = await r.json();
      if (!d.command || d.seq <= seq.current) return;
      seq.current = d.seq;
      if (d.command === 'start-backup') startBackup();
      if (d.command === 'toggle-playback' || (d.command === 'toggle-backup' && modeRef.current === 'backup')) {
        const st = player.current?.getPlayerState?.();
        if (st === window.YT?.PlayerState?.PLAYING) player.current.pauseVideo();
        else player.current.playVideo();
      }
      if (d.command === 'stop-playback' || (d.command === 'stop-backup' && modeRef.current === 'backup')) {
        modeRef.current = 'stopped'; setMode('stopped'); reportStatus('stopped', false, 'Música detenida'); player.current?.stopVideo?.();
        setMessage('Música de respaldo detenida.');
      }
      if (d.command === 'seek-backward') player.current?.seekTo?.(Math.max(0, (player.current.getCurrentTime?.() || 0) - 10), true);
      if (d.command === 'seek-forward') player.current?.seekTo?.((player.current.getCurrentTime?.() || 0) + 10, true);
      if (d.command.startsWith('seek-to:')) player.current?.seekTo?.(Number(d.command.slice(8)) || 0, true);
    } catch {}
  }
  function activate() {
    setActivated(true);
    if (!ready.current) { setMessage('El reproductor aún está cargando.'); return; }
    if (state.current?.videoId) player.current.playVideo();
    else if (modeRef.current === 'backup') player.current.playVideo();
    else if (playlist.current) startBackup();
    else setMessage('Pantalla activada. Esperando canciones.');
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetch(API + '/settings').then(r => r.json()), loadYouTubeApi()]).then(([settings, YT]) => {
      if (cancelled) return;
      playlist.current = settings.backupPlaylistId || '';
      player.current = new YT.Player(host.current, {
        width: '100%', height: '100%',
        playerVars: {
  autoplay: 0,
  controls: 0,
  rel: 0,
  playsinline: 1,
  modestbranding: 1,
  origin: window.location.origin
}, 
        events: {
          onReady: () => { ready.current = true; refresh(); },
          onStateChange: e => {
            if (e.data === YT.PlayerState.ENDED) {
              if (modeRef.current === 'backup') startBackup();
              else advance();
            }
            if (e.data === YT.PlayerState.PLAYING) { setMessage('Reproduciendo.'); reportStatus(modeRef.current, false, 'Reproduciendo'); }
            if (e.data === YT.PlayerState.PAUSED) { setMessage('En pausa.'); reportStatus(modeRef.current, true, 'En pausa'); }
          },
          onError: e => setMessage('Error de YouTube: ' + e.data),
          onAutoplayBlocked: () => setMessage('Pulsa ACTIVAR PANTALLA para habilitar el audio.')
        }
      });
    }).catch(() => setMessage('No se pudo cargar el reproductor.'));
    const a = setInterval(refresh, 700), b = setInterval(pollCommands, 400), c = setInterval(() => { if (ready.current && player.current && modeRef.current !== 'idle') reportStatus(modeRef.current, player.current.getPlayerState?.() === window.YT?.PlayerState?.PAUSED, 'Reproducción'); }, 1000);
    return () => { cancelled = true; clearInterval(a); clearInterval(b); clearInterval(c); };
  }, []);

  useEffect(() => {
    const id = state.current?.videoId;
    if (!id || !ready.current || lastVideo.current === id) return;
    lastVideo.current = id; modeRef.current = 'queue'; setMode('queue'); reportStatus('queue', false, state.current?.title || 'Canción de cliente');
    if (activated) player.current.loadVideoById(id);
    else { player.current.cueVideoById(id); setMessage('Canción lista. Pulsa ACTIVAR PANTALLA para iniciar.'); }
  }, [state.current?.videoId, activated]);

  useEffect(() => {
    const hadCurrent = Boolean(previousCurrent.current);
    const hasCurrent = Boolean(state.current?.videoId);
    if (hadCurrent && !hasCurrent && modeRef.current === 'queue' && playlist.current) startBackup();
    previousCurrent.current = state.current;
  }, [state.current?.videoId]);

  useEffect(() => {
    if (modeRef.current === 'backup' && state.queue?.length && !busy.current) advance();
  }, [state.queue?.length]);

  return <div className="hdmi-screen">
    <div className="hdmi-top"><b>TERRAZA MUSIC</b><span>EN VIVO</span></div>
    <div className="hdmi-video"><div ref={host} id="youtube-player"></div></div>
    <div className="hdmi-bottom"><span>{state.current?.title || (mode === 'backup' ? 'MÚSICA DE RESPALDO' : 'TERRAZA DISCO BAR')}</span><span>{message}</span></div>
    {!activated && <button className="hdmi-activate" onClick={activate}>ACTIVAR PANTALLA Y AUDIO</button>}
  </div>;
}

const isScreen = window.location.pathname.replace(/\/+$/, '') === '/pantalla';
createRoot(document.getElementById('root')).render(isScreen ? <ScreenApp /> : <App />);
