import crypto from "node:crypto";
import mongoose from "mongoose";
import Room from "../models/Room.js";
import User from "../models/User.js";
import { newGameState, score } from "../game/engine.js";
const expires = () => new Date(Date.now() + Number(process.env.ROOM_TTL_DAYS || 30) * 86400000);
const code = () => crypto.randomBytes(3).toString("hex").toUpperCase();
const removePlayer = (state, userId) => {
  const leavingId = String(userId);
  const currentId = state.players[state.turnIndex % Math.max(state.players.length, 1)]?.userId;
  state.players = state.players.filter(p => String(p.userId) !== leavingId);
  state.tiles = state.tiles.map(t => t.ownerId === leavingId
    ? { ...t, ownerId: null, level: 0, mortgaged: false }
    : t);
  state.players.forEach(p => {
    p.properties = (p.properties || []).filter(id => state.tiles.some(t => t.id === id && t.ownerId === p.userId));
    p.businesses = (p.businesses || []).filter(b => state.tiles.some(t => t.id === b.tileId && t.ownerId === p.userId));
  });
  if (state.pendingAuction) {
    state.pendingAuction.bids = (state.pendingAuction.bids || []).filter(b => String(b.userId) !== leavingId);
    if (String(state.pendingAuction.highestBidder) === leavingId) {
      const best = state.pendingAuction.bids.reduce((top, bid) => bid.amount > (top?.amount || 0) ? bid : top, null);
      state.pendingAuction.highestBid = best?.amount || 0;
      state.pendingAuction.highestBidder = best?.userId || null;
    }
  }
  state.trades = (state.trades || []).filter(t => String(t.fromUserId) !== leavingId && String(t.toUserId) !== leavingId);
  const nextIndex = state.players.findIndex(p => String(p.userId) === String(currentId));
  state.turnIndex = nextIndex >= 0 ? nextIndex : 0;
  if (state.players.length <= 1) {
    state.phase = "finished";
    state.winnerId = state.players[0]?.userId || null;
  }
};
export async function createRoom({ board, mode, matchLength = "classic", user }) {
  const members = [{ userId: user._id, seat: 0, displayName: user.username, rating: user.rating, kind: "human" }];
  const room = new Room({ roomCode: code(), matchId: crypto.randomUUID(), board, mode, branchId: crypto.randomUUID(), members, matchLength, state: newGameState(board, members, matchLength), expiresAt: expires() });
  await room.save();
  return room;
}
export async function joinRoom(roomCode, user) {
  const room = await Room.findOne({ roomCode, status: { $in: ["waiting", "active"] }, expiresAt: { $gt: new Date() } });
  if (!room) throw Error("Room not found or expired");
  const existing = room.members.find(m => String(m.userId) === String(user._id));
  if (existing?.status === "active") return room;
  const active = room.members.filter(m => m.status === "active");
  if (active.length >= 4) throw Error("Room full");
  const seat = [0, 1, 2, 3].find(n => !active.some(m => m.seat === n));
  if (existing) { existing.status = "active"; existing.seat = seat; existing.displayName = user.username; }
  else room.members.push({ userId: user._id, seat, displayName: user.username, kind: "human", status: "active" });
  // Preserve the running match. A new/rejoining player is appended; existing balances,
  // ownership, turn and tile state are never reset by a room join.
  const statePlayer = room.state.players.find(p => String(p.userId) === String(user._id));
  if (!statePlayer) room.state.players.push(newGameState(room.board, [{ userId: user._id, displayName: user.username || "Player", rating: user.rating, seat }], room.matchLength).players[0]);
  if (room.state.players.length >= 2) room.state.phase = "playing";
  room.status = "active";
  room.lastActivityAt = new Date(); room.expiresAt = expires(); room.version++;
  // `state` is Mixed: tell Mongoose to persist nested player/phase mutations.
  room.markModified("state");
  await room.save();
  return room;
}
// Quitter keeps the parent branch; the survivors move to an independent child branch.
export async function quitAndClone(id, userId) {
  const session = await mongoose.startSession();
  let child = null;
  try {
    await session.withTransaction(async () => {
      const parent = await Room.findById(id).session(session);
      if (!parent) throw Error("Room not found");
      const active = parent.members.filter(m => m.status === "active");
      const quitter = active.find(m => String(m.userId) === String(userId));
      if (!quitter) throw Error("No active membership");
      const survivors = active.filter(m => String(m.userId) !== String(userId));
      parent.lastActivityAt = new Date(); parent.expiresAt = expires(); parent.version++;
      if (!survivors.length) { await parent.save({ session }); return; }
      const childState = JSON.parse(JSON.stringify(parent.state));
      for (const member of survivors) { member.status = "left"; removePlayer(parent.state, String(member.userId)); }
      removePlayer(childState, String(userId));
      parent.status = parent.state.phase === "finished" ? "finished" : "active";
      // `state` is Mixed; persist the parent branch's nested player/tile changes.
      parent.markModified("state");
      await parent.save({ session });
      child = new Room({
        roomCode: code(), matchId: parent.matchId, board: parent.board, mode: parent.mode, matchLength: parent.matchLength, status: childState.phase === "finished" ? "finished" : "active",
        parentRoomId: parent._id, branchId: crypto.randomUUID(), branchDepth: parent.branchDepth + 1,
        members: survivors.map(m => ({ userId: m.userId, seat: m.seat, displayName: m.displayName, kind: m.kind, status: "active" })),
        chat: parent.chat || [], state: childState, version: parent.version + 1, lastActivityAt: new Date(), expiresAt: expires(),
        history: [{ type: "branch_created", parentRoomId: parent._id, quitterId: String(userId) }]
      });
      await child.save({ session });
    });
    return child;
  } finally { await session.endSession(); }
}
export async function resumeRoom(userId) {
  return Room.findOne({ members: { $elemMatch: { userId, status: "active" } }, status: { $in: ["waiting", "active"] }, expiresAt: { $gt: new Date() } }).sort({ lastActivityAt: -1 });
}
export async function saveRoom(room, action) {
  const newlyFinished = room.state.phase === "finished" && room.status !== "finished";
  const expectedVersion = Number(room.version || 0);
  const nextVersion = expectedVersion + 1;
  const now = new Date();
  const nextExpiry = expires();
  const historyEntry = { action, version: nextVersion, at: now };

  // Compare-and-swap prevents two players from silently overwriting each other's
  // game actions when they submit against the same room version.
  const result = await Room.updateOne(
    { _id: room._id, version: expectedVersion },
    {
      $set: { state: room.state, status: room.state.phase === "finished" ? "finished" : "active", version: nextVersion, lastActivityAt: now, expiresAt: nextExpiry },
      $push: { history: { $each: [historyEntry], $slice: -200 } }
    }
  );

  if (result.modifiedCount !== 1) {
    const error = new Error("This room changed because another action was saved. Refresh the game and try again.");
    error.status = 409;
    throw error;
  }

  room.version = nextVersion;
  room.status = room.state.phase === "finished" ? "finished" : "active";
  room.lastActivityAt = now;
  room.expiresAt = nextExpiry;
  if (Array.isArray(room.history)) {
    room.history.push(historyEntry);
    if (room.history.length > 200) room.history = room.history.slice(-200);
  }
  if (newlyFinished) {
    const humans = room.members.filter(member => member.kind === "human");
    await Promise.all(humans.map(async member => {
      const user = await User.findById(member.userId).select("rating gamesPlayed gamesWon achievements");
      if (!user) return;
      const playerId = String(member.userId);
      const player = room.state.players.find(item => String(item.userId) === playerId);
      const opponents = room.state.players.filter(item => String(item.userId) !== playerId);
      const opponentRating = opponents.length
        ? opponents.reduce((sum, item) => sum + (Number(item.rating) || 1000), 0) / opponents.length
        : 1000;
      const rating = Number(user.rating) || 1000;
      const expected = 1 / (1 + Math.pow(10, (opponentRating - rating) / 400));
      const actual = String(room.state.winnerId) === playerId ? 1 : 0;
      const nextRating = Math.max(100, Math.round(rating + 24 * (actual - expected)));
      const netWorth = player ? score(player, room.state.tiles) : 0;
      const unlocked = [];
      if (!user.gamesPlayed) unlocked.push("first_match");
      if (actual && !user.gamesWon) unlocked.push("first_victory");
      if (netWorth >= 30000) unlocked.push("empire_builder");
      if ((player?.properties?.length || 0) >= 5) unlocked.push("property_collector");
      if (player && !player.loans && !player.pendingDebt) unlocked.push("debt_free");
      const update = {
        $set: { rating: nextRating },
        $inc: { gamesPlayed: 1, gamesWon: actual ? 1 : 0 }
      };
      if (unlocked.length) update.$addToSet = { achievements: { $each: unlocked } };
      await User.updateOne({ _id: member.userId }, update);
    }));
  }
  return room;
}
