# CITY EMPIRE

A multiplayer property-trading strategy board game for Android and web, built with the MERN stack.

## Monorepo
- `client/` React + Vite game client
- `server/` Express + MongoDB API and Socket.IO realtime server

## Core rules
- India and World boards are separate 40-tile boards.
- Up to four human/AI participants in online rooms; Easy, Medium and Hard AI opponents are available. True offline play is not yet implemented.
- Dice, playable action cards, properties, business upgrades, trading, timed auctions, loans with 5% round-based interest, mortgages, debt settlement, maintenance arrears and bankruptcy.
- Quick (10-round), Classic (25-round) and Empire (50-round) match formats with net-worth standings.
- Global ELO-style leaderboard with completed matches and wins recorded for human players.
- Persisted multiplayer room chat with emoji reactions.
- Recent match history and achievement badges for match milestones.
- Server-authoritative multiplayer state.
- Explicit quit creates an independent child room for the remaining players. The quitter's parent room is preserved. Branches never merge; each player resumes their latest active branch.
- Rooms expire after 30 days without valid gameplay activity.

## Development
1. Copy `server/.env.example` to `server/.env` and configure MongoDB/JWT.
2. Run `npm install` in `server` and `client`.
3. Start the API with `npm run dev` in `server`.
4. Start the client with `npm run dev` in `client`.

See `docs/GAME_DESIGN.md` and `docs/ROOM_BRANCHING.md` for implementation details.
