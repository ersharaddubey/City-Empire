import { roll, buy, build, playCard, finishTurn, score, takeLoan, mortgage, settleDebt, declareBankruptcy } from "./engine.js";

const SETTINGS = {
  easy: { reserve: 1800, buyChance: 0.45, buildReserve: 5000 },
  medium: { reserve: 1000, buyChance: 0.75, buildReserve: 3500 },
  hard: { reserve: 500, buyChance: 1, buildReserve: 2000 }
};

function resolveAiDebt(state, player, events) {
  if (!player.pendingDebt) return true;
  while (player.cash < player.pendingDebt.amount && player.loans < 10000) {
    const remaining = 10000 - player.loans;
    const needed = player.pendingDebt.amount - player.cash;
    const allowed = [1000, 2000, 5000].find(n => n >= needed && n <= remaining) || [5000, 2000, 1000].find(n => n <= remaining);
    if (!allowed) break;
    try { takeLoan(state, player.userId, allowed); } catch { break; }
  }
  for (const tile of state.tiles.filter(t => t.ownerId === player.userId && !t.mortgaged && !t.level)) {
    if (player.cash >= player.pendingDebt.amount) break;
    try { mortgage(state, player.userId, tile.id); } catch { /* Skip ineligible assets. */ }
  }
  if (player.cash >= player.pendingDebt.amount) {
    settleDebt(state, player.userId);
    events.push({ type: "ai_debt_settled" });
    return true;
  }
  declareBankruptcy(state, player.userId);
  events.push({ type: "ai_bankruptcy" });
  return false;
}

export function runAiTurn(state, userId, difficulty = "medium") {
  const level = SETTINGS[difficulty] ? difficulty : "medium";
  const rules = SETTINGS[level];
  const player = state.players.find(p => p.userId === String(userId));
  if (!player || !player.isAI || player.bankrupt) throw new Error("AI player is unavailable");
  if (state.players[state.turnIndex]?.userId !== player.userId) throw new Error("It is not the AI turn");

  const events = [];
  if (!resolveAiDebt(state, player, events)) return events;

  const diceEvent = roll(state, player.userId);
  events.push(diceEvent);
  if (!resolveAiDebt(state, player, events)) return events;



  if (diceEvent.purchaseAvailable) {
    const tile = state.tiles[player.position];
    const canAfford = player.cash - tile.price >= rules.reserve;
    if (canAfford && Math.random() <= rules.buyChance) {
      buy(state, player.userId, tile.id);
      events.push({ type: "ai_purchase", tileId: tile.id });
    }
  }

  const cards = [...(player.cards || [])];
  for (const card of cards) {
    if (card.effect === "cash" || card.effect === "shield" || card.effect === "extra" ||
        card.effect === "rent2" || card.effect === "jailFree" || card.effect === "transport2" ||
        (card.effect === "opponentTax" && state.players.some(p => p !== player && p.cash > 0))) {
      playCard(state, player.userId, card.id);
      events.push({ type: "ai_card", cardId: card.id });
    }
  }

  if (level !== "easy") {
    const groups = [...new Set(state.tiles.filter(t => t.type === "property" && t.ownerId === player.userId).map(t => t.group))];
    for (const groupName of groups) {
      const group = state.tiles.filter(t => t.type === "property" && t.group === groupName);
      const candidate = group.find(t => t.level < 4 && !t.mortgaged);
      if (candidate && group.every(t => t.ownerId === player.userId) &&
          player.cash - Math.round(candidate.price * 0.5) >= rules.buildReserve) {
        try {
          build(state, player.userId, candidate.id, "house");
          events.push({ type: "ai_build", tileId: candidate.id });
        } catch { /* A failed optional investment must not skip the AI turn. */ }
      }
    }
  }

  const beforeScore = score(player, state.tiles);
  finishTurn(state, player.userId);
  events.push({ type: "ai_turn_complete", userId: player.userId, difficulty: level, netWorth: beforeScore });
  return events;
}
