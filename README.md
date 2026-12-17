# CITY EMPIRE

A multiplayer property-trading strategy board game for Android and web, built with the MERN stack.

## Monorepo
- `client/` React + Vite game client
- `server/` Express + MongoDB API and Socket.IO realtime server

## Core rules
- India and World boards are separate 40-tile boards.
- Up to four players per room; offline play supports AI opponents.
- Dice, action cards, properties, business upgrades, trading, auctions, loans and net-worth scoring.
- Server-authoritative multiplayer state.
- Explicit quit creates an independent child room for the remaining players. The quitter's parent room is preserved. Branches never merge; each player resumes their latest active branch.
- Rooms expire after 30 days without valid gameplay activity.

## Development
1. Copy `server/.env.example` to `server/.env` and configure MongoDB/JWT.
2. Run `npm install` in `server` and `client`.
3. Start the API with `npm run dev` in `server`.
4. Start the client with `npm run dev` in `client`.

See `docs/GAME_DESIGN.md` and `docs/ROOM_BRANCHING.md` for implementation details.
