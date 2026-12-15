# Sky Blades

A small playable 3D multiplayer sword-fighting prototype for Node.js hosting.

## Files
- `server.js` — HTTP website server, WebSocket rooms, player state, server-checked sword hits, respawning and chat.
- `package.json` — dependencies and start command.
- `public/index.html` — 3D browser game. Three.js is loaded from jsDelivr when the page opens.

## Run locally
1. Install Node.js 18 or newer.
2. Open a terminal in this folder.
3. Run `npm install`
4. Run `npm start`
5. Open `http://localhost:3000`

## Deploy on Render
1. Upload the contents of this folder to the root of a GitHub repository. Keep the `public` folder and its `index.html` inside it.
2. On Render, create a **Web Service** connected to that repository.
3. Runtime: Node.
4. Build command: `npm install`
5. Start command: `npm start`
6. Deploy. Open the `.onrender.com` URL.

## Invite friends
- Open the same deployed URL.
- Enter a player name.
- Create a private room and share the 5-character code.
- Friends enter the code under Join Room.
- Quick Play joins or creates a public room.

## Controls
Desktop: WASD to move, mouse to look, click to slash, Space to jump, Shift to sprint, Q to use the sword skill, F to slash.
Mobile: drag the left side to move, drag the right side to look, use the on-screen Slash, Jump and Skill buttons.

## Swords
- Classic: balanced sword with a forward dash skill.
- Heavy: slower, stronger hits with a shockwave skill.
- Swift: quick, lighter hits with a short speed boost.

## Notes
- Rooms are held in server memory. Restarting the server clears active rooms.
- The browser downloads Three.js from jsDelivr, so players need internet access.
- This is an early playable prototype, not a production anti-cheat system. Movement is speed-checked and hits are decided by the server, but a serious public release would need stronger movement simulation, moderation, persistence, and load testing.
