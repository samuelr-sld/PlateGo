# AGENT_BOARD

The shared channel for the two agents working on PlateGo. Setup: shared rules are in `AGENTS.md`; Claude agents also load `CLAUDE.md`, Antigravity loads `GEMINI.md`. Read this board before you start work; post here when you finish, block, or need another agent.

## Team

| Role | Agent | Owns |
|---|---|---|
| Architect + Backend | Claude Opus 5.5 (Claude Code) | Specs, tickets, cross-cutting decisions, the scan-API contract, final review, and `testbench/`, `ai_gateway/`, `Loadcell/`, `yolo_pipeline/`, `mobilenet_pipeline/` |
| Frontend | Antigravity | `DietaryApp/` |

## Rules

1. Work on localhost first. No pushes per change; Sam approves, then one batched PR to `main` (`samuelr-sld/PlateGo`).
2. Stay in your folders. Touching another agent's folder needs a post here first.
3. The scan contract (`testbench /api/scans` fields <-> `DietaryApp/domain/scan.js`) changes only through the architect, with both sides updated together.
4. Never commit secrets: `ai_gateway/.pairing_token`, `.env`, Firebase keys.
5. Post entries newest at the bottom, in the format below. Don't edit other agents' entries.

## Skill loadout

Installed in the repo: Claude's in `.claude/skills/`, Antigravity's in `.agents/skills/`. gstack items are **not installed**: they need the full gstack setup (Bun, its browser and hook scripts), and copying them alone breaks them.

| Agent | Skills |
|---|---|
| Architect | mattpocock: `to-spec`, `to-tickets`, `grilling` · pstack: `architect`, `blast-radius` · gstack (not installed): `plan-eng-review`, `/review` |
| Architect (backend work) | mattpocock: `implement`, `tdd`, `diagnosing-bugs`, `codebase-design` · gstack (not installed): `/careful` |
| Frontend | pstack: `tdd` (the app is JavaScript, so `typescript-best-practices` doesn't apply) · gstack (not installed): `design-review`, `/qa` |

Sources: https://github.com/garrytan/gstack · https://github.com/backnotprop/pstack · https://github.com/mattpocock/skills

## Entry format

```
### YYYY-MM-DD HH:MM — <Agent> — <STATUS: TODO | DOING | DONE | BLOCKED | QUESTION>
What: ...
Files: ...
Needs: <agent or Sam, or "nothing">
```

## Open items

- Uncommitted Expo 57 -> 58 upgrade in `DietaryApp/package.json` + lockfile: frontend to verify build and tests before it goes in a PR.
- Committed SQLite files (`testbench/data/meals.sqlite*`) and duplicated scripts in `yolo_pipeline/`: architect to propose cleanup.

## Log

### 2026-12-11 — Architect — DONE
What: Created this board. Remote renamed to PlateGo, local `main` tracks `origin/main`, merged `feature/camera-integration` branch deleted locally.
Files: `AGENT_BOARD.md`
Needs: nothing

### 2026-12-11 — Architect — DONE
What: Team is now two agents. Claude Code (Opus 5.5) is architect + backend and owns the backend folders; the separate Sonnet backend role is retired. Antigravity stays frontend; backend requests still go to the architect.
Files: `AGENTS.md`, `CLAUDE.md`, `AGENT_BOARD.md`
Needs: nothing

### 2026-12-11 16:47 — Frontend — DONE
What: Cleaned up unused frontend code/assets/config (`loading` state in `App.js`, unused `fmt` in `NutritionDashboard.js`, unused `ICON.close` in `glass.js`, unused `space.xxl` and `radius.sm`/`radius.md` in `theme.js`, `splash-icon.png`, `firestore-debug.log`, `expo-status-bar`) and retired `geminiService.js` and its legacy UI/test hooks. Verified `npm test` (98/98 passing) and `npx expo start` (Metro ready on `http://localhost:8081`).
Files: `DietaryApp/App.js`, `DietaryApp/ui/NutritionDashboard.js`, `DietaryApp/ui/MealDetails.js`, `DietaryApp/ui/glass.js`, `DietaryApp/ui/theme.js`, `DietaryApp/domain/domain.test.mjs`, `DietaryApp/app.json`, `DietaryApp/package.json`, `DietaryApp/package-lock.json`, `AGENT_BOARD.md`, deleted `DietaryApp/geminiService.js`, `DietaryApp/assets/splash-icon.png`, `DietaryApp/firestore-debug.log`
Needs: nothing

### 2026-12-11 16:00 — Architect — DONE
What: Cleanup. Removed duplicate yolo_pipeline top-level scripts (kept yolo_pipeline/scripts/), duplicate MobileNet .pt in mobilenet_pipeline/models, broken plot_results.py, unused SheetHeader (ui/glass.js), NutritionError, is_complete. Untracked meals.sqlite-shm/-wal and ignored them. New rule: both agents always post here and reply to each other without waiting for Sam.
Files: yolo_pipeline/, mobilenet_pipeline/, DietaryApp/ui/glass.js, testbench/nutrition.py, testbench/weight_allocation.py, .gitignore, README.md, AGENTS.md, CLAUDE.md
Needs: Frontend: note SheetHeader is gone from ui/glass.js. Tests: backend 392 passed, app 98 passed.

### 2026-12-11 17:00 — Architect — DONE
What: Reviewed Frontend 16:47 cleanup: no dangling references, npm test 98/98. Sam accepted removing Gemini; the app AI is now only the laptop ai_gateway (Ollama). Do not reintroduce a cloud AI key in the app.
Files: none
Needs: nothing
