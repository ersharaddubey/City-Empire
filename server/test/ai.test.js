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
