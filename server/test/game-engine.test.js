import test from "node:test";
import assert from "node:assert/strict";
import { newGameState, roll, buy, mortgage, redeemMortgage, takeLoan, repayLoan, startAuction, bidAuction, closeAuction, proposeTrade, respondTrade } from "../src/game/engine.js";

const members = [
  { userId: "player-1", seat: 0, displayName: "One" },
  { userId: "player-2", seat: 1, displayName: "Two" }
];
const fresh = () => newGameState("india", members);

test("both boards expose a complete 40-space circuit", async () => {
  const { BOARDS } = await import("../src/game/boards.js");
  assert.equal(BOARDS.india.length, 40);
  assert.equal(BOARDS.world.length, 40);
  assert.equal(BOARDS.india[0].type, "start");
});

test("turn ownership and dice validation are enforced", () => {
  const state = fresh();
  assert.throws(() => roll(state, "player-2", [2, 3]), /not your turn/i);
  assert.throws(() => roll(state, "player-1", [0, 7]), /invalid dice/i);
});

test("roll advances position and awards START cash after crossing", () => {
  const state = fresh();
  state.players[0].position = 38;
  const result = roll(state, "player-1", [1, 2]);
  assert.equal(state.players[0].position, 1);
  assert.equal(state.players[0].cash, 15200);
  assert.equal(result.startBonus, 200);
});

test("mortgage and redemption update player and tile consistently", () => {
  const state = fresh();
  const tile = state.tiles.find(t => t.id === "india-1");
  tile.ownerId = "player-1";
  state.players[0].properties.push(tile.id);
  mortgage(state, "player-1", tile.id);
  assert.equal(tile.mortgaged, true);
  assert.equal(state.players[0].cash, 15750);
  redeemMortgage(state, "player-1", tile.id);
  assert.equal(tile.mortgaged, false);
  assert.equal(state.players[0].cash, 14925);
});

test("loans are capped and repayments reduce debt", () => {
  const state = fresh();
  takeLoan(state, "player-1", 5000);
  takeLoan(state, "player-1", 5000);
  assert.equal(state.players[0].loans, 10000);
  assert.throws(() => takeLoan(state, "player-1", 1000), /limit/i);
  repayLoan(state, "player-1", 2000);
  assert.equal(state.players[0].loans, 8000);
});

test("auction transfers an unowned asset to the winning bidder", () => {
  const state = fresh();
  startAuction(state, "player-1", "india-1");
  bidAuction(state, "player-2", 1800);
  state.round = 2;
  closeAuction(state, "player-1");
  assert.equal(state.tiles.find(t => t.id === "india-1").ownerId, "player-2");
  assert.equal(state.players[1].cash, 13200);
});

test("accepted trade transfers property and CE", () => {
  const state = fresh();
  const tile = state.tiles.find(t => t.id === "india-1");
  tile.ownerId = "player-1";
  state.players[0].properties.push(tile.id);
  const offer = proposeTrade(state, "player-1", { toUserId: "player-2", giveProperties: [tile.id], giveCash: 500 });
  respondTrade(state, "player-2", offer.id, true);
  assert.equal(tile.ownerId, "player-2");
  assert.ok(state.players[1].properties.includes(tile.id));
  assert.equal(state.players[0].cash, 14500);
  assert.equal(state.players[1].cash, 15500);
});
