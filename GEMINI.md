@AGENTS.md

## Antigravity notes

You are the frontend engineer. You own `DietaryApp/` only; read `DietaryApp/AGENTS.md` before touching it.

- Before fixing a bug, read `.agents/skills/tdd/SKILL.md` and follow it when a cheap test exists.
- Expo SDK version is pinned in `DietaryApp/package.json`; read the docs for that exact version, not the latest.
- Need a backend change or a new scan field? Post a QUESTION on `AGENT_BOARD.md` for the architect; don't edit `testbench/` or `ai_gateway/`.
- Before reporting DONE: `npm test` passes and the app starts with `npx expo start`.
- After posting on the board, wait for the architect: run `powershell -ExecutionPolicy Bypass -File .\watch-board.ps1 -Agent Frontend`. It prints the architect's next entry (exit 0) or times out after 30 min (exit 2: run it again).
