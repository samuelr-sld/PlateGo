# PlateGo — shared agent instructions

Load-cell + camera food tracker: an ESP32 scale and a laptop camera scan a plate, YOLO segments the food, MobileNet classifies it, USDA data gives the nutrients, and the Expo app logs the meal.

## Team and ownership

The two agents talk only through `AGENT_BOARD.md`, without waiting on Sam. Read it before starting. Always post there when you start, finish, block, or need the other agent, and answer the other agent's QUESTIONs there. No approval is needed to post; Sam's approval is still needed to push or open a PR.

| Role | Agent | Owns |
|---|---|---|
| Architect + Backend | Claude Opus 5.5 | Specs, tickets, the scan contract, final review, and `testbench/`, `ai_gateway/`, `Loadcell/`, `yolo_pipeline/`, `mobilenet_pipeline/` |
| Frontend | Antigravity | `DietaryApp/` (see `DietaryApp/AGENTS.md`) |

Edit outside your folders only after posting on the board.

## Hard rules

- Localhost first. Never push or open a PR without Sam's approval; work ships as one batched PR to `main`.
- Address the user as "Boss".
- Never commit secrets: `ai_gateway/.pairing_token`, `.env`, API keys.
- Don't commit `venv/`, `node_modules/`, datasets, `runs/`, or new `.sqlite` files.
- The scan contract (`testbench /api/scans` fields <-> `DietaryApp/domain/scan.js`) changes only via the architect, both sides in the same change.
- Run the tests for what you touched before reporting DONE, and paste failures honestly.

## Commands (run from repo root, Windows)

| What | Command |
|---|---|
| Testbench tests (fast) | `.\venv\Scripts\python.exe -m pytest -c testbench/pytest.ini testbench/tests -m "not live"` |
| Testbench tests (all, loads models) | `.\venv\Scripts\python.exe -m pytest -c testbench/pytest.ini testbench/tests` |
| Gateway tests | `.\venv\Scripts\python.exe -m pytest ai_gateway -q` |
| App tests | `cd DietaryApp; npm test` |
| App sync tests (Firestore emulator) | `cd DietaryApp; npm run test:emulator` |
| App dev server | `cd DietaryApp; npx expo start` |

Ports: testbench scan API `8000`, AI gateway `8100`, phone and laptop on the same Wi-Fi.

## Coding principles (Karpathy guidelines)

Bias toward caution over speed; for trivial tasks, use judgment.

1. **Think before coding.** State assumptions. If a request has several readings, list them instead of picking silently. If a simpler approach exists, say so. When confused, name what's unclear and ask (on the board or to Sam).
2. **Simplicity first.** Minimum code that solves the problem: no unrequested features, no abstractions for single-use code, no speculative config, no handling for impossible cases. If 200 lines could be 50, rewrite it. Reuse what's in the repo before adding code or dependencies.
3. **Surgical changes.** Touch only what the task needs. Don't reformat, refactor or "improve" adjacent code; match existing style. Remove only the imports/code your change made unused; mention unrelated dead code, don't delete it. Every changed line should trace to the request.
4. **Goal-driven execution.** Turn tasks into checkable goals ("write a failing test, then make it pass"; "tests pass before and after a refactor"). For multi-step work, state a short plan: `step -> verify: check`. Loop until verified.

Source: https://github.com/multica-ai/andrej-karpathy-skills
