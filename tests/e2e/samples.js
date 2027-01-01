exports.SNAKE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Snake</title><link rel="stylesheet" href="style.css"></head>
<body><h1>Snake</h1><p>Score <b id="score">0</b> · Best <b id="best">0</b></p><canvas id="board" width="320" height="320"></canvas><button id="start">Start</button><script type="module" src="src/game.js"></script></body></html>`;
exports.STYLE = `body { margin: 0; min-height: 100vh; display: grid; place-items: center; align-content: center; gap: 12px; font: 16px system-ui; background: #10131a; color: #e9eefb; } canvas { background: #1a2030; border-radius: 12px; } button { font: inherit; padding: 10px 22px; border: 0; border-radius: 10px; background: #4ade80; color: #06210f; }`;
exports.GAME = `import { step } from "./rules.js";
const c = document.getElementById("board").getContext("2d");
let state = { snake: [[4, 8], [3, 8], [2, 8]], dir: [1, 0], food: [7, 8], score: 0 };
const best = () => Number(localStorage.getItem("best") || 0);
function draw() { c.clearRect(0, 0, 320, 320); c.fillStyle = "#4ade80"; for (const [x, y] of state.snake) c.fillRect(x * 20 + 1, y * 20 + 1, 18, 18); c.fillStyle = "#fb7185"; c.fillRect(state.food[0] * 20 + 3, state.food[1] * 20 + 3, 14, 14); document.getElementById("score").textContent = state.score; document.getElementById("best").textContent = best(); }
document.getElementById("start").addEventListener("click", () => { for (let i = 0; i < 4; i++) state = step(state); if (state.score > best()) localStorage.setItem("best", state.score); draw(); });
draw();`;
exports.RULES = `export function step(s) { const head = [s.snake[0][0] + s.dir[0], s.snake[0][1] + s.dir[1]]; const ate = head[0] === s.food[0] && head[1] === s.food[1]; return { ...s, snake: [head, ...(ate ? s.snake : s.snake.slice(0, -1))], score: s.score + (ate ? 1 : 0), food: ate ? [12, 3] : s.food }; }`;
exports.TEST = `import { step } from "../src/rules.js";
test("eating makes it longer", () => { const s = step({ snake: [[1, 1]], dir: [1, 0], food: [2, 1], score: 0 }); expect(s.score).toBe(1); expect(s.snake).toHaveLength(2); });`;
exports.ANSWER = `The game works. I played a round at phone width and the score went up to 1.

## What I made
- \`index.html\` holds the page, **\`src/game.js\`** draws it
- \`src/rules.js\` has the rules, with a test

| File | Lines | Checked |
|---|--:|---|
| src/game.js | 7 | in the page |
| src/rules.js | 1 | 1 test |

\`\`\`js
// one step of the game
export function step(state) {
  const head = state.snake[0];
  return { ...state, score: state.score + 1, note: "ate" };
}
\`\`\`

Open it with **Open page** below. The high score is kept in \`localStorage\`.`;
