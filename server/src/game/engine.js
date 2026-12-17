import { BOARDS } from "./boards.js";
import { drawCard } from "./cards.js";

export const START_CASH = 15000;
const RENT_LEVELS = [1, 2, 4, 7, 10];
export const newGameState = (board, members) => ({
  board, turnIndex: 0, round: 1, bank: 1000000, lastDice: null,
  players: members.map(m => ({ userId: String(m.userId), name: m.displayName || "Player", seat: m.seat, cash: START_CASH, position: 0, properties: [], businesses: [], cards: [], taxShield: 0, bankrupt: false })),
  tiles: BOARDS[board].map(t => ({ ...t })), log: [], winnerId: null
});
export const rollDice = () => [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
const activePlayer = (state, userId) => {
  const p = state.players[state.turnIndex % state.players.length];
  if (!p || p.userId !== String(userId)) throw Error("It is not your turn");
  if (p.bankrupt) throw Error("This player is bankrupt");
  return p;
};
export function roll(state, userId, dice = rollDice()) {
  const p = activePlayer(state, userId);
  if (!Array.isArray(dice) || dice.length !== 2 || dice.some(n => !Number.isInteger(n) || n < 1 || n > 6)) throw Error("Invalid dice");
  if (p.hasRolled) throw Error("You have already rolled this turn");
  p.hasRolled = true;
  const total = dice[0] + dice[1], old = p.position;
  p.position = (old + total) % 40;
  if (p.position < old) { p.cash += 200; state.bank -= 200; }
  state.lastDice = dice;
  const t = state.tiles[p.position];
  const event = { type: "roll", userId: p.userId, dice, total, tile: t.name, position: p.position };
  if (["property", "transport"].includes(t.type) && t.ownerId && t.ownerId !== p.userId) {
    const rent = Math.round(t.rent * RENT_LEVELS[Math.min(t.level || 0, 4)] * (p.rentDiscount || 1));
    const owner = state.players.find(x => x.userId === t.ownerId);
    const paid = Math.min(p.cash, rent);
    p.cash -= paid;
    if (owner) owner.cash += paid; else state.bank += paid;
    event.rentPaid = paid;
  } else if (["property", "transport"].includes(t.type) && !t.ownerId) event.purchaseAvailable = true;
  if (t.type === "tax") {
    if (p.taxShield) p.taxShield--;
    else { const paid = Math.min(p.cash, t.amount); p.cash -= paid; state.bank += paid; event.taxPaid = paid; }
  }
  if (t.type === "card") { const c = drawCard(); p.cards.push(c); if (p.cards.length > 3) p.cards.shift(); event.card = c; }
  state.log.push(event);
  return event;
}
export function buy(state, userId, tileId) {
  const p = activePlayer(state, userId), t = state.tiles.find(x => x.id === tileId);
  if (!p.hasRolled) throw Error("Roll the dice before buying");
  if (!t || !["property", "transport"].includes(t.type) || t.ownerId || p.position !== t.position) throw Error("You can buy only an unowned city where you landed");
  if (p.cash < t.price) throw Error("Insufficient cash");
  p.cash -= t.price; state.bank += t.price; t.ownerId = p.userId; p.properties.push(t.id);
  state.log.push({ type: "purchase", userId: p.userId, tileId: t.id, price: t.price });
  return state;
}
export function build(state, userId, tileId, type = "hotel") {
  const p = activePlayer(state, userId), t = state.tiles.find(x => x.id === tileId);
  if (!p.hasRolled) throw Error("Roll the dice before building");
  if (!t || t.ownerId !== p.userId || !["property", "transport"].includes(t.type)) throw Error("You must own this city before building");
  const allowed = ["hotel", "mall", "factory", "airport", "port", "hospital", "entertainment"];
  if (!allowed.includes(type)) throw Error("Invalid business type");
  if ((t.level || 0) >= 4) throw Error("This city is fully developed");
  const cost = 1000 + (t.level || 0) * 1200;
  if (p.cash < cost) throw Error("Insufficient cash");
  p.cash -= cost; state.bank += cost; t.level = (t.level || 0) + 1;
  const existing = p.businesses.find(b => b.tileId === tileId);
  if (existing) { existing.level = t.level; existing.maintenance = 100 * t.level; existing.type = type; }
  else p.businesses.push({ tileId, type, level: t.level, maintenance: 100 * t.level });
  state.log.push({ type: "business", userId: p.userId, tileId, businessType: type, level: t.level, cost });
  return state;
}
export function playCard(state, userId, cardId) {
  const p = activePlayer(state, userId), i = p.cards.findIndex(c => c.id === cardId);
  if (i < 0) throw Error("Card not found");
  const [c] = p.cards.splice(i, 1);
  if (c.effect === "cash") { p.cash += c.value; state.bank -= c.value; }
  if (c.effect === "shield") p.taxShield++;
  if (c.effect === "extra") p.extraTurn = true;
  if (c.effect === "opponentTax") state.players.filter(x => x !== p && !x.bankrupt).forEach(x => { const paid = Math.min(x.cash, c.value); x.cash -= paid; p.cash += paid; });
  if (c.effect === "rent2") p.rentDiscount = 0.5;
  if (c.effect === "transport2") p.cash += 500;
  if (c.effect === "auction") p.auctionBonus = c.value;
  state.log.push({ type: "card", userId: p.userId, card: c.name });
  return state;
}
export function finishTurn(state, userId) {
  const p = activePlayer(state, userId);
  if (!p.hasRolled) throw Error("Roll the dice before ending your turn");
  p.businesses.forEach(b => { const fee = Math.min(p.cash, b.maintenance); p.cash -= fee; state.bank += fee; });
  if (p.cash <= 0) p.bankrupt = true;
  if (!p.extraTurn) {
    p.hasRolled = false;
    let next = state.turnIndex, checked = 0;
    do { next = (next + 1) % state.players.length; checked++; } while (state.players[next]?.bankrupt && checked < state.players.length);
    state.turnIndex = next;
  } else { p.extraTurn = false; p.hasRolled = false; }
  if (state.turnIndex === 0) state.round++;
  const alive = state.players.filter(x => !x.bankrupt);
  if (alive.length === 1) state.winnerId = alive[0].userId;
  return state;
}
export const score = (p, tiles) => p.cash + p.properties.reduce((n, id) => {
  const t = tiles.find(x => x.id === id);
  return n + (t?.price || 0) * (1 + (t?.level || 0) * .5);
}, 0);
