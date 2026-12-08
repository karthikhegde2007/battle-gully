# BATTLE GULLY - Cricket Brawl

An original cricket-themed online fighting game. Works on phone (landscape) and laptop.
Fight the CPU, run a 5-fight tournament, play 2 players on one keyboard, or play ONLINE with friends (room codes + Find Match).

## Run it on your laptop (2 minutes)
1. Install Node.js (v18+) from nodejs.org
2. In this folder:
       npm install
       npm start
3. Open http://localhost:3000
4. Same Wi-Fi friends can join with http://YOUR-LAPTOP-IP:3000 (find your IP with `ipconfig` / `ifconfig`).

## Put it online for free so friends anywhere can play
Any Node host works. Easiest: Render.com
1. Upload this folder to a GitHub repo.
2. Render -> New -> Web Service -> pick the repo.
   Build command: `npm install`   Start command: `npm start`   Plan: Free
3. Share the URL it gives you. Friends open it, one taps PLAY WITH FRIEND -> CREATE ROOM, the other joins with the 4-letter code
   (or opens the shared link which has ?room=CODE).
(Railway / Glitch / Fly.io / a VPS also work. WebSockets must be allowed - they are on all of these.)
Free hosts sleep when idle; the first load can take ~30 seconds.

## Controls
Keyboard: A/D or arrows move, W/Space jump, J swing, K kick, L pad (block), U run out (grab), I super, T taunt, Esc pause.
2 Players: P1 WASD + F G H R T, P2 arrows + K L ; O P.
Phone: left stick + on-screen buttons. Gamepad also works.

## Game rules in short
- Best of 3 rounds, 60s each. Swing your bat at a flying super-ball to smash it back!
- JOSH meter fills while fighting; at 100 press SUPER for your player's own cricket shot.
- Win coins, unlock Bouncer Bhai, Keeper Kaka, Umpire Uncle and Dadi DRS.

## Files
- server.js          Node server: serves the game, room relay (WebSocket), leaderboard (data/leaderboard.json)
- public/index.html  The whole game (single file, no build step needed)
- public/*           PWA manifest, icon, service worker (so phones can "Install app")

## Permanent global leaderboard (optional, Neon)
Render's free disk is wiped on restart. To keep the global ranking forever:
1. Create a free project on neon.tech and copy its connection string.
2. In Render > Environment, add `DATABASE_URL` = that connection string.
3. Redeploy. The server creates the `leaderboard` table itself. Without `DATABASE_URL` it falls back to a local file.
Player stats (matches, streaks, most used player...) are saved on each player's own device automatically.
