import test from "node:test";
import assert from "node:assert/strict";
import { newGameState, roll, buy, build, mortgage, redeemMortgage, takeLoan, repayLoan, score, settleDebt, declareBankruptcy, finishTurn, startAuction, bidAuction, closeAuction, proposeTrade, respondTrade } from "../src/game/engine.js";

const setup = () => {
  const members = [
    { userId: "player-a", displayName: "A", seat: 0 },
    { userId: "player-b", displayName: "B", seat: 1 }
  ];
  return newGameState("india", members);
};

test("both boards contain exactly 40 unique ordered tiles", async () => {
  const { BOARDS } = await import("../src/game/boards.js");
  for (const key of ["india", "world"]) {
    assert.equal(BOARDS[key].length, 40);
    assert.deepEqual(BOARDS[key].map((tile, index) => tile.position), Array.from({ length: 40 }, (_, i) => i));
    assert.equal(new Set(BOARDS[key].map(tile => tile.id)).size, 40);
  }
});

test("new match starts each player with 15,000 CE and a clean turn", () => {
  const state = setup();
  assert.equal(state.players[0].cash, 15000);
  assert.equal(state.players[1].cash, 15000);
  assert.equal(state.turnIndex, 0);
  assert.equal(state.round, 1);
});

test("passing START awards exactly 200 CE", () => {
  const state = setup();
  const player = state.players[0];
  player.position = 39;
  const before = player.cash;
  roll(state, "player-a", [1, 1]);
  assert.equal(player.position, 1);
  assert.equal(player.cash, before + 200);
});

test("a player cannot roll twice in one turn", () => {
  const state = setup();
  roll(state, "player-a", [1, 2]);
  assert.throws(() => roll(state, "player-a", [2, 3]), /already rolled/);
});

test("only the active player can roll", () => {
  const state = setup();
  assert.throws(() => roll(state, "player-b", [1, 2]), /not your turn/i);
});

test("property purchase requires landing on the unowned property", () => {
  const state = setup();
  const player = state.players[0];
  player.position = 3;
  player.hasRolled = true;
  const tile = state.tiles[3];
  const before = player.cash;
  buy(state, "player-a", tile.id);
  assert.equal(tile.ownerId, "player-a");
  assert.equal(player.cash, before - tile.price);
  assert.ok(player.properties.includes(tile.id));
});

test("mortgage and redemption update cash and ownership consistently", () => {
  const state = setup();
  const player = state.players[0];
  const tile = state.tiles.find(t => t.type === "property");
  tile.ownerId = player.userId;
  player.properties.push(tile.id);
  const before = player.cash;
  mortgage(state, player.userId, tile.id);
  assert.equal(tile.mortgaged, true);
  assert.equal(player.cash, before + Math.floor(tile.price * 0.5));
  const afterMortgage = player.cash;
  redeemMortgage(state, player.userId, tile.id);
  assert.equal(tile.mortgaged, false);
  assert.equal(player.cash, afterMortgage - Math.ceil(tile.price * 0.55));
  assert.deepEqual(player.mortgage, []);
});

test("loan limits and repayments are enforced", () => {
  const state = setup();
  takeLoan(state, "player-a", 5000);
  takeLoan(state, "player-a", 5000);
  assert.equal(state.players[0].loans, 10000);
  assert.throws(() => takeLoan(state, "player-a", 1000), /limit/i);
  repayLoan(state, "player-a", 2500);
  assert.equal(state.players[0].loans, 7500);
  assert.throws(() => repayLoan(state, "player-a", 8000), /invalid/i);
});

test("net worth deducts debt and excludes mortgaged property value", () => {
  const state = setup();
  const player = state.players[0];
  const tile = state.tiles.find(t => t.type === "property");
  tile.ownerId = player.userId;
  player.properties.push(tile.id);
  player.loans = 1000;
  const expected = player.cash - 1000 + tile.price;
  assert.equal(score(player, state.tiles), expected);
  tile.mortgaged = true;
  assert.equal(score(player, state.tiles), player.cash - 1000);
});

test("development requires ownership of the complete colour group", () => {
  const state = setup();
  const player = state.players[0];
  const group = state.tiles.filter(t => t.type === "property" && t.group === "heritage");
  group[0].ownerId = player.userId;
  player.properties.push(group[0].id);
  assert.throws(() => build(state, player.userId, group[0].id, "house"), /every city/i);
  for (const tile of group.slice(1)) { tile.ownerId = player.userId; player.properties.push(tile.id); }
  const before = player.cash;
  build(state, player.userId, group[0].id, "house");
  assert.equal(group[0].level, 1);
  assert.equal(player.cash, before - Math.round(group[0].price * 0.5));
});

test("drawn action cards wait in hand and are applied only once when played", async () => {
  const state = setup();
  const player = state.players[0];
  const originalRandom = Math.random;
  try {
    Math.random = () => 0;
    roll(state, player.userId, [1, 1]);
  } finally {
    Math.random = originalRandom;
  }
  assert.equal(player.cards.length, 1);
  assert.equal(player.rentBonus, undefined);
  const card = player.cards[0];
  const { playCard } = await import("../src/game/engine.js");
  playCard(state, player.userId, card.id);
  assert.equal(player.rentBonus, 2);
  assert.equal(player.cards.length, 0);
});

test("extra-turn card keeps the turn with the same player once", async () => {
  const state = setup();
  const player = state.players[0];
  player.cards.push({ id: "extra-1", name: "Extra Move", effect: "extra", value: 1 });
  const { playCard, finishTurn } = await import("../src/game/engine.js");
  playCard(state, player.userId, "extra-1");
  roll(state, player.userId, [1, 2]);
  finishTurn(state, player.userId);
  assert.equal(state.turnIndex, 0);
  assert.equal(player.extraTurn, false);
  assert.equal(player.hasRolled, false);
});

test("unpaid rent creates a debt that can be settled after borrowing", () => {
  const state = setup();
  const debtor = state.players[0];
  const creditor = state.players[1];
  const tile = state.tiles[2];
  tile.type = "property";
  tile.ownerId = creditor.userId;
  tile.price = 3000;
  tile.rent = 1200;
  debtor.cash = 0;
  const creditorBefore = creditor.cash;
  roll(state, debtor.userId, [1, 1]);
  assert.equal(debtor.pendingDebt.amount, 1200);
  assert.throws(() => settleDebt(state, debtor.userId), /Not enough CE/);
  takeLoan(state, debtor.userId, 2000);
  settleDebt(state, debtor.userId);
  assert.equal(debtor.pendingDebt, null);
  assert.equal(creditor.cash, creditorBefore + 1200);
  assert.equal(debtor.cash, 800);
});

test("bankruptcy transfers owned assets to the creditor and ends the debtor's play", () => {
  const state = setup();
  const debtor = state.players[0];
  const creditor = state.players[1];
  const tile = state.tiles[2];
  tile.type = "property";
  tile.ownerId = creditor.userId;
  tile.price = 3000;
  tile.rent = 1200;
  debtor.cash = 0;
  roll(state, debtor.userId, [1, 1]);
  const asset = state.tiles.find(t => t.type === "property" && t.id !== tile.id);
  asset.ownerId = debtor.userId;
  debtor.properties.push(asset.id);
  declareBankruptcy(state, debtor.userId);
  assert.equal(debtor.bankrupt, true);
  assert.equal(asset.ownerId, creditor.userId);
  assert.ok(creditor.properties.includes(asset.id));
  assert.equal(state.phase, "finished");
  assert.equal(state.winnerId, creditor.userId);
});

test("Quick match ends after ten completed rounds and ranks by net worth", () => {
  const state = newGameState("india", [
    { userId: "player-a", displayName: "A", seat: 0 },
    { userId: "player-b", displayName: "B", seat: 1 }
  ], "quick");
  state.round = 10;
  state.turnIndex = 1;
  state.players[0].cash = 18000;
  state.players[1].cash = 15000;
  state.players[1].hasRolled = true;
  finishTurn(state, "player-b");
  assert.equal(state.phase, "finished");
  assert.equal(state.winnerId, "player-a");
  assert.equal(state.finalStandings[0].rank, 1);
  assert.equal(state.finalStandings[0].netWorth, 18000);
});

test("Classic and Empire modes retain their configured round limits", () => {
  const classic = newGameState("india", [{userId:"a",displayName:"A",seat:0}], "classic");
  const empire = newGameState("world", [{userId:"b",displayName:"B",seat:0}], "empire");
  assert.equal(classic.maxRounds, 25);
  assert.equal(empire.maxRounds, 50);
});

test("auction remains open for a full round and applies the auction advantage card", async () => {
  const state = setup();
  const bidder = state.players[0];
  const tile = state.tiles.find(t => t.type === "property");
  bidder.auctionBonus = 0.1;
  startAuction(state, bidder.userId, tile.id);
  bidAuction(state, bidder.userId, 2000);
  assert.throws(() => closeAuction(state, bidder.userId), /still open/);
  state.round = 2;
  assert.throws(() => bidAuction(state, state.players[1].userId, 2500), /closed for new bids/);
  const before = bidder.cash;
  closeAuction(state, bidder.userId);
  assert.equal(tile.ownerId, bidder.userId);
  assert.equal(bidder.cash, before - 1800);
  assert.equal(bidder.auctionBonus, 0);
  assert.equal(state.pendingAuction, null);
});

test("a property reserved in an auction cannot also be purchased directly", () => {
  const state = setup();
  const player = state.players[0];
  const tile = state.tiles[1];
  player.position = tile.position;
  player.hasRolled = true;
  startAuction(state, player.userId, tile.id);
  assert.throws(() => buy(state, player.userId, tile.id), /under auction/);
});

test("a room waits for a second player before accepting dice rolls", () => {
  const waiting = newGameState("india", [{ userId: "solo", displayName: "Solo", seat: 0 }]);
  assert.equal(waiting.phase, "waiting");
  assert.throws(() => roll(waiting, "solo", [1, 2]), /another player/i);
  const ready = newGameState("india", [
    { userId: "solo", displayName: "Solo", seat: 0 },
    { userId: "friend", displayName: "Friend", seat: 1 }
  ]);
  assert.equal(ready.phase, "playing");
});

test("accepted trades transfer cash and property in both directions", () => {
  const state = setup();
  const a = state.players[0], b = state.players[1];
  const cityA = state.tiles.find(t => t.type === "property");
  const cityB = state.tiles.filter(t => t.type === "property")[1];
  cityA.ownerId = a.userId; a.properties.push(cityA.id);
  cityB.ownerId = b.userId; b.properties.push(cityB.id);
  const aCash = a.cash, bCash = b.cash;
  const offer = proposeTrade(state, a.userId, {
    toUserId: b.userId, giveProperties: [cityA.id], takeProperties: [cityB.id],
    giveCash: 1000, takeCash: 500
  });
  assert.equal(offer.status, "pending");
  respondTrade(state, b.userId, offer.id, true);
  assert.equal(cityA.ownerId, b.userId);
  assert.equal(cityB.ownerId, a.userId);
  assert.equal(a.cash, aCash - 500);
  assert.equal(b.cash, bCash + 500);
  assert.ok(a.properties.includes(cityB.id));
  assert.ok(b.properties.includes(cityA.id));
});

test("trade acceptance fails safely if offered property ownership has changed", () => {
  const state = setup();
  const a = state.players[0], b = state.players[1];
  const city = state.tiles.find(t => t.type === "property");
  city.ownerId = a.userId; a.properties.push(city.id);
  const offer = proposeTrade(state, a.userId, { toUserId: b.userId, giveProperties: [city.id] });
  city.ownerId = null;
  assert.throws(() => respondTrade(state, b.userId, offer.id, true), /ownership changed/);
  assert.equal(offer.status, "pending");
});

test("trade offers reject negative cash and empty exchanges", () => {
  const state = setup();
  assert.throws(() => proposeTrade(state, "player-a", { toUserId: "player-b", giveCash: -100 }), /non-negative/);
  assert.throws(() => proposeTrade(state, "player-a", { toUserId: "player-b" }), /must include/);
});

test("bank charges five percent loan interest after each completed round", () => {
  const state = setup();
  const borrower = state.players[0];
  const other = state.players[1];
  borrower.loans = 1000;
  borrower.cash = 1000;
  other.hasRolled = true;
  state.turnIndex = 1;
  const bankBefore = state.bank;
  finishTurn(state, other.userId);
  assert.equal(state.round, 2);
  assert.equal(borrower.cash, 950);
  assert.equal(state.bank, bankBefore + 50);
  assert.equal(state.lastInterestRound, 2);
});

test("unpaid loan interest blocks the next roll until resolved", () => {
  const state = setup();
  const borrower = state.players[0];
  const other = state.players[1];
  borrower.loans = 1000;
  borrower.cash = 10;
  other.hasRolled = true;
  state.turnIndex = 1;
  finishTurn(state, other.userId);
  assert.equal(borrower.pendingDebt.amount, 40);
  assert.throws(() => roll(state, borrower.userId, [1, 2]), /outstanding debt/);
  takeLoan(state, borrower.userId, 1000);
  settleDebt(state, borrower.userId);
  assert.equal(borrower.pendingDebt, null);
  assert.equal(borrower.cash, 960);
});

test("net worth subtracts unpaid debt as well as outstanding loans", () => {
  const state = setup();
  const player = state.players[0];
  player.loans = 1000;
  player.pendingDebt = { amount: 250, creditorId: null, reason: "loan_interest" };
  assert.equal(score(player, state.tiles), player.cash - 1250);
});

test("unpaid business maintenance becomes a debt that must be resolved", () => {
  const state = setup();
  const player = state.players[0];
  player.cash = 100;
  player.businesses = [{ tileId: "business-1", level: 2, maintenance: 200 }];
  player.hasRolled = true;
  finishTurn(state, player.userId);
  assert.equal(player.cash, 0);
  assert.equal(player.pendingDebt.amount, 100);
  assert.equal(player.pendingDebt.reason, "maintenance");
  state.players[1].hasRolled = true;
  finishTurn(state, state.players[1].userId);
  assert.throws(() => roll(state, player.userId, [1, 2]), /outstanding debt/);
});

test("extra-turn cards cannot create an endless consecutive-turn loop", async () => {
  const state = setup();
  const player = state.players[0];
  player.cards.push(
    { id: "extra-one", name: "Extra One", effect: "extra", value: 1 },
    { id: "extra-two", name: "Extra Two", effect: "extra", value: 1 }
  );
  const { playCard } = await import("../src/game/engine.js");
  playCard(state, player.userId, "extra-one");
  roll(state, player.userId, [1, 2]);
  finishTurn(state, player.userId);
  assert.equal(state.turnIndex, 0);
  assert.equal(player.extraTurnUsed, true);
  playCard(state, player.userId, "extra-two");
  roll(state, player.userId, [1, 2]);
  finishTurn(state, player.userId);
  assert.equal(state.turnIndex, 1);
  assert.equal(player.extraTurnUsed, false);
  assert.equal(player.extraTurn, false);
});

test("landing exactly on START awards one 200 CE bonus, not two", () => {
  const state = setup();
  const player = state.players[0];
  player.position = 38;
  const before = player.cash;
  const event = roll(state, player.userId, [1, 1]);
  assert.equal(player.position, 0);
  assert.equal(player.cash, before + 200);
  assert.equal(event.startBonus, 200);
  assert.equal(event.landedOnStart, true);
});
