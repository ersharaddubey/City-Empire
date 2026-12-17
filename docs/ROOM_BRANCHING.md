# Automatic Room Cloning + Individual Resume
A room is an independent saved game branch. A child clone gets a complete state snapshot, new roomCode and new branchId. Parent and child documents are independent; branches never merge.

## Explicit quit
A temporary network loss is not a quit. Keep the seat reserved during reconnect grace (presence service is a follow-up). Explicit Leave invokes POST /api/rooms/:id/quit. In a MongoDB transaction, mark the quitter active only in the preserved parent branch and transfer all continuing players to a child branch. The child copies the same game snapshot. A later quit creates another child branch.

## Individual Resume
GET /api/rooms/resume chooses the latest active, non-expired room for that player. The quitter resumes their preserved parent. Survivors resume the child. If all four people later return, they are not merged. No branch reconciliation occurs.

## Expiry
Valid gameplay actions refresh lastActivityAt and expiresAt to 30 days. Opening the app must not reset expiry. MongoDB TTL removes expired room documents; production should archive match summaries separately first.

## Production hardening
MongoDB replica set required for transactions. Add safe-turn-boundary snapshots, actionId idempotency, optimistic version checks, reconnect grace, presence, socket broadcasts after committed actions, and branch-tree integration tests.