# API overview
- POST /api/auth/register, POST /api/auth/login, GET /api/auth/me
- POST /api/rooms with board india|world and mode offline|online
- POST /api/rooms/:code/join
- GET /api/rooms/resume, GET /api/rooms/mine, GET /api/rooms/:id
- POST /api/rooms/:id/quit, POST /api/rooms/:id/ai-fill
- POST /api/game/:id/roll, /purchase, /business, /card, /end-turn
- GET /api/game/:id/score
- Socket.IO authenticated room:join emits room:state
All game routes require a Bearer JWT. Before production add strict request validation, action idempotency keys, expected-version concurrency and post-commit socket broadcasts.