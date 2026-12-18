import test from "node:test";
import assert from "node:assert/strict";
import { newGameState } from "../src/game/engine.js";
import { runAiTurn } from "../src/game/ai.js";

function setup(difficulty = "medium") {
  const state = newGameState("india", [
    { userId: "human", displayName: "Human", seat: 0 },
    { userId: "bot", displayName: "Atlas", seat: 1 }
  ]);
  const bot = state.players[1];
  bot.isAI = true;
  bot.aiDifficulty = difficulty;
  state.turnIndex = 1;
  // Keep this test focused on the AI turn lifecycle, not random card draws.
  state.tiles.filter(tile => tile.type === "card").forEach(tile => { tile.type = "rest"; });
  return state;
}

test("AI opponents execute a server-side turn and pass control to the next player", () => {
  const state = setup();
  const originalRandom = Math.random;
  try {
    Math.random = () => 0;
    const events = runAiTurn(state, "bot", "medium");
    assert.ok(events.some(event => event.type === "ai_turn_complete"));
    assert.equal(state.turnIndex, 0);
    assert.equal(state.players[1].hasRolled, false);
  } finally {
    Math.random = originalRandom;
  }
});

test("AI rejects unknown difficulty by safely using medium strategy", () => {
  const state = setup();
  const originalRandom = Math.random;
  try {
    Math.random = () => 0;
    const events = runAiTurn(state, "bot", "impossible");
    const complete = events.find(event => event.type === "ai_turn_complete");
    assert.equal(complete.difficulty, "medium");
  } finally {
    Math.random = originalRandom;
  }
});

test("AI cannot act for a human player or out of turn", () => {
  const state = setup();
  assert.throws(() => runAiTurn(state, "human", "easy"), /AI player is unavailable/);
  state.turnIndex = 0;
  assert.throws(() => runAiTurn(state, "bot", "easy"), /not the AI turn/);
});

test("Hard AI buys an affordable landing property while Easy AI may decline", () => {
  const runDifficulty = (difficulty) => {
    const state = setup(difficulty);
    const tile = state.tiles[2];
    tile.type = "property";
    tile.group = "test-group";
    tile.price = 1000;
    tile.rent = 120;
    const originalRandom = Math.random;
    const values = [0, 0, 0.99];
    try {
      Math.random = () => values.length ? values.shift() : 0.99;
      runAiTurn(state, "bot", difficulty);
    } finally {
      Math.random = originalRandom;
    }
    return tile.ownerId;
  };
  assert.equal(runDifficulty("easy"), undefined);
  assert.equal(runDifficulty("hard"), "bot");
});

test("AI resolves unpaid rent with a loan before ending its turn", () => {
  const state = setup("hard");
  const bot = state.players[1];
  const tile = state.tiles[2];
  tile.type = "property";
  tile.ownerId = "human";
  tile.price = 3000;
  tile.rent = 1200;
  bot.cash = 0;
  const originalRandom = Math.random;
  try {
    Math.random = () => 0;
    const events = runAiTurn(state, "bot", "hard");
    assert.ok(events.some(event => event.type === "ai_debt_settled"));
    assert.equal(bot.pendingDebt, null);
    assert.equal(bot.loans, 2000);
    assert.equal(state.turnIndex, 0);
  } finally {
    Math.random = originalRandom;
  }
});
