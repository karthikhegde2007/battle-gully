// Battle Gully server: static files + room relay (WebSocket) + tiny leaderboard.
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const DATA = path.join(__dirname, 'data', 'leaderboard.json');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.css': 'text/css' };

let board = {};
try { board = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch (e) { }
let dirty = false;
setInterval(() => { if (dirty) { dirty = false; try { fs.mkdirSync(path.dirname(DATA), { recursive: true }); fs.writeFileSync(DATA, JSON.stringify(board)); } catch (e) { } } }, 10000);
/* optional permanent leaderboard in Postgres (Neon): set DATABASE_URL on the host */
let pool = null;
if (process.env.DATABASE_URL) {
  try {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 3 });
    pool.query('CREATE TABLE IF NOT EXISTS leaderboard (name TEXT PRIMARY KEY, wins INTEGER NOT NULL DEFAULT 0)').catch(e => { console.log('DB init failed, using file:', e.message); pool = null; });
  } catch (e) { console.log('pg not installed, using file leaderboard'); pool = null; }
}
const clean = s => String(s || 'PLAYER').replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 12).toUpperCase() || 'PLAYER';

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/api/leaderboard' && pool) {
    pool.query('SELECT name, wins FROM leaderboard ORDER BY wins DESC LIMIT 20').then(r => { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(r.rows)); }).catch(() => { res.writeHead(500); res.end('[]'); });
    return;
  }
  if (url === '/api/leaderboard') {
    const rows = Object.entries(board).map(([name, wins]) => ({ name, wins })).sort((a, b) => b.wins - a.wins).slice(0, 20);
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(rows));
  }
  if (url === '/api/win' && req.method === 'POST') {
    let body = ''; req.on('data', c => { body += c; if (body.length > 1000) req.destroy(); });
    req.on('end', () => { try { const n = clean(JSON.parse(body).name); if (pool) { pool.query('INSERT INTO leaderboard(name, wins) VALUES($1, 1) ON CONFLICT (name) DO UPDATE SET wins = leaderboard.wins + 1', [n]).catch(() => { }); } else board[n] = (board[n] || 0) + 1; dirty = true; } catch (e) { } res.writeHead(204); res.end(); });
    return;
  }
  if (url === '/health') { res.writeHead(200); return res.end('ok'); }
  let f = url === '/' ? '/index.html' : url;
  const fp = path.normalize(path.join(PUB, f));
  if (!fp.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(fp, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream', 'cache-control': f === '/index.html' || f === '/sw.js' ? 'no-cache' : 'public, max-age=3600' });
    res.end(buf);
  });
});

/* ---- rooms ---- */
const rooms = new Map(); // code -> { host, guest }
let waiting = null; // quick-match queue (single slot)
const LET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const newCode = () => { for (let n = 0; n < 50; n++) { let c = ''; for (let i = 0; i < 4; i++) c += LET[Math.floor(Math.random() * LET.length)]; if (!rooms.has(c)) return c; } return null; };
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function leave(ws) {
  if (waiting === ws) waiting = null;
  const code = ws.room; if (!code) return; const r = rooms.get(code); ws.room = null; if (!r) return;
  const other = r.host === ws ? r.guest : r.host;
  if (r.host === ws) r.host = null; else r.guest = null;
  if (other) send(other, { t: 'peer', on: false });
  if (!r.host && !r.guest) rooms.delete(code);
  else if (!r.host && r.guest) { /* host gone: close the room */ send(r.guest, { t: 'peer', on: false }); }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
wss.on('connection', ws => {
  ws.alive = true; ws.room = null; ws.msgs = 0;
  ws.on('pong', () => ws.alive = true);
  const rl = setInterval(() => ws.msgs = 0, 1000);
  ws.on('message', raw => {
    if (++ws.msgs > 200) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.t === 'ping') return send(ws, { t: 'pong', ts: m.ts });
    if (m.t === 'create' && !ws.room) {
      const code = newCode(); if (!code) return send(ws, { t: 'err', m: 'Server busy' });
      rooms.set(code, { host: ws, guest: null }); ws.room = code; return send(ws, { t: 'created', code, role: 'host' });
    }
    if (m.t === 'join' && !ws.room) {
      const code = String(m.code || '').toUpperCase(), r = rooms.get(code);
      if (!r || !r.host) return send(ws, { t: 'err', m: 'Room ' + code + ' not found' });
      if (r.guest) return send(ws, { t: 'err', m: 'Room is full' });
      r.guest = ws; ws.room = code; send(ws, { t: 'joined', code, role: 'guest' }); send(ws, { t: 'peer', on: true }); send(r.host, { t: 'peer', on: true }); return;
    }
    if (m.t === 'quick' && !ws.room) {
      if (waiting && waiting !== ws && waiting.readyState === 1) {
        const a = waiting; waiting = null; const code = newCode();
        rooms.set(code, { host: a, guest: ws }); a.room = code; ws.room = code;
        send(a, { t: 'matched', code, role: 'host' }); send(ws, { t: 'matched', code, role: 'guest' });
        setTimeout(() => { send(a, { t: 'peer', on: true }); send(ws, { t: 'peer', on: true }); }, 150);
      } else { waiting = ws; }
      return;
    }
    if (m.t === 'r' && ws.room) {
      const r = rooms.get(ws.room); if (!r) return; const other = r.host === ws ? r.guest : r.host; if (other) send(other, { t: 'r', d: m.d });
    }
  });
  ws.on('close', () => { clearInterval(rl); leave(ws); });
  ws.on('error', () => { });
});
setInterval(() => { wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; try { ws.ping(); } catch (e) { } }); }, 25000);

server.listen(PORT, () => console.log('Battle Gully running on http://localhost:' + PORT));
