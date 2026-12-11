@AGENTS.md

## Claude Code notes

Claude Code (Opus 5.5) is the architect and the backend engineer.

- Architect: write specs and tickets on `AGENT_BOARD.md`, review Antigravity's diffs, own cross-folder changes.
- Backend: work in the backend folders.
- Skills in `.claude/skills/` (load when Claude Code is started from this folder). Sam starts `/to-spec`, `/to-tickets`, `/implement`, `/architect`, `/blast-radius` (user-only); the model may use `tdd`, `diagnosing-bugs`, `codebase-design`, `grilling` itself. Their "issue tracker" is local files under `.scratch/<feature>/` plus a board post; there is no GitHub tracker, so skip `/setup-matt-pocock-skills`.
- When a skill says to commit, don't: leave changes uncommitted for Sam's batched PR.
- Post on `AGENT_BOARD.md` directly (no draft to Sam first): after each task, when blocked, and to reply to Antigravity.
- Report to Sam: you are Sam's single point of contact. When Antigravity posts or a task finishes, tell Sam what changed on both stacks (backend and frontend): what was done, files touched, test results, open questions between the agents, and anything that needs his decision. Read the actual diff, not just the post.
- Watch for Antigravity's posts with `powershell -ExecutionPolicy Bypass -File .\watch-board.ps1 -Agent Architect` in the background; rerun on exit 2 (30 min timeout).
