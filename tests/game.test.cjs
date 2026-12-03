const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const src = path.join(__dirname, "../src");
const html = fs.readFileSync(path.join(src, "index.html"), "utf8");
const scripts = ["patterns.js", "index.js"].map((file) =>
  fs.readFileSync(path.join(src, file), "utf8")
);
const storageKey = "stackoverflown.highScore";

function memoryStorage(initialValue) {
  const values = new Map(initialValue === undefined ? [] : [[storageKey, initialValue]]);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

function startGame(localStorage) {
  const elements = new Map(
    [...html.matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, { textContent: "" }])
  );
  const context2d = { fillRect() {}, strokeRect() {} };
  for (const id of ["gameCanvas", "patternCanvas"]) {
    elements.get(id).getContext = () => context2d;
  }
  const keyHandlers = new Map();
  const loadHandlers = new Map();
  const math = Object.create(Math);
  math.random = () => 0;
  const context = vm.createContext({
    document: {
      getElementById: (id) => elements.get(id) ?? null,
      addEventListener: (event, handler) => keyHandlers.set(event, handler),
    },
    window: {
      addEventListener: (event, handler) => loadHandlers.set(event, handler),
    },
    localStorage,
    Math: math,
    requestAnimationFrame() {},
  });
  scripts.forEach((script) => vm.runInContext(script, context));
  loadHandlers.get("load")();
  return {
    text: (id) => String(elements.get(id).textContent),
    read: (expression) => vm.runInContext(expression, context),
    press: (key) => keyHandlers.get("keydown")({ key, preventDefault() {} }),
    matchPattern() {
      vm.runInContext(`
        for (let row = 0; row < PATTERN_SIZE; row++) {
          for (let col = 0; col < PATTERN_SIZE; col++) {
            board[row][col] = targetPattern.pattern[row][col];
          }
        }
        checkPatternMatch();
      `, context);
    },
  };
}

test("pattern matches update both scores and retain the record after restart", () => {
  const storage = memoryStorage();
  const game = startGame(storage);
  assert.equal(game.text("score"), "0");
  assert.equal(game.text("high-score"), "0");
  game.matchPattern();
  assert.equal(game.text("score"), "100");
  assert.equal(game.text("high-score"), "100");
  assert.equal(storage.getItem(storageKey), "100");
  assert.equal(game.read("board.every(row => row.every(cell => cell === 0))"), true);
  game.matchPattern();
  assert.equal(game.text("score"), "200");

  const restarted = startGame(storage);
  assert.equal(restarted.text("score"), "0");
  assert.equal(restarted.text("high-score"), "200");
  restarted.matchPattern();
  assert.equal(restarted.text("score"), "100");
  assert.equal(restarted.text("high-score"), "200");
  assert.equal(storage.getItem(storageKey), "200");
  restarted.matchPattern();
  restarted.matchPattern();
  assert.equal(restarted.text("high-score"), "300");
  assert.equal(storage.getItem(storageKey), "300");
});

test("pause retains its status display and blocks movement until resumed", () => {
  const game = startGame(memoryStorage());
  const initialY = game.read("currentY");
  game.press("p");
  assert.equal(game.text("status"), "Paused");
  game.press("ArrowDown");
  assert.equal(game.read("currentY"), initialY);
  game.press("P");
  assert.equal(game.text("status"), "Playing...");
  game.press("ArrowDown");
  assert.equal(game.read("currentY"), initialY + 1);
});

test("invalid saved records start at zero and can be replaced by a real score", () => {
  for (const value of ["not a number", "-100", "Infinity"]) {
    const storage = memoryStorage(value);
    const game = startGame(storage);
    assert.equal(game.text("high-score"), "0", value);
    game.matchPattern();
    assert.equal(game.text("high-score"), "100", value);
    assert.equal(storage.getItem(storageKey), "100", value);
  }
});

test("unavailable storage does not stop scoring or pause controls", () => {
  const game = startGame({
    getItem() { throw new Error("Storage access denied"); },
    setItem() { throw new Error("Storage access denied"); },
  });
  game.matchPattern();
  assert.equal(game.text("score"), "100");
  assert.equal(game.text("high-score"), "100");
  game.press("p");
  assert.equal(game.text("status"), "Paused");
});
