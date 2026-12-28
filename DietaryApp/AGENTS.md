# DietaryApp (Expo, frontend)

Shared rules live in `../AGENTS.md`.

## Expo HAS CHANGED

Read the docs for the SDK version in `package.json` (currently https://docs.expo.dev/versions/v57.0.0/; v58 if the pending upgrade lands) before writing any code.

## Layout

- `domain/` pure logic, no React, no network — put logic and tests here.
- `data/` SQLite, testbench sync, scan client.
- `ui/` React Native screens and components.
- `ai/` assistant providers.

Tests: `npm test` (add new `*.test.mjs` files to the `test` script).
