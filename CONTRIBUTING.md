# Contributing to SysDeck

Thank you for your interest in contributing to **SysDeck**!

## Project Structure

- `backend/` — Go HTTP/WebSocket server (`cmd/server`) and internal domain packages (`internal/auth`, `cmdexec`, `config`, `files`, `firewall`, `httputil`, `logs`, `metrics`, `network`, `pty`, `security`, `server`, `services`, `users`).
- `frontend/` — React + TypeScript + Vite + Tailwind CSS SPA (`src/pages`, `src/components`, `src/utils`).
- `deploy/` — Example PAM (`deploy/pam/sysdeck`) and `systemd` (`deploy/systemd/sysdeck.service`) configuration files.
- `run.sh` — Unified build and run script (builds frontend, syncs assets into `backend/cmd/server/ui_dist`, and builds `bin/sysdeck`).

## Development Setup

1. Install the prerequisites listed in [README.md](README.md) (`go`, `libpam` dev headers, `gcc`, `make`, and `bun` or `node`/`npm`).
2. Run frontend type-checking and build:
   ```bash
   cd frontend
   bun install
   bun run build
   ```
3. Run backend Go build/vet:
   ```bash
   cd backend
   go vet ./...
   go build ./cmd/server
   ```
4. Or build and run the full bundle from the repository root:
   ```bash
   ./run.sh
   ```

## Coding Guidelines

- **Go Backend:**
  - Execute system commands through `internal/cmdexec` with explicit timeouts.
  - Validate and sanitize all user-supplied names, paths, and unit fields before passing them to OS commands or writing files.
  - Protect administrative endpoints with `auth.RequireAdmin` and encode JSON responses with `internal/httputil`.
- **Frontend (React + TypeScript):**
  - Keep `tsc --noEmit` passing with zero errors under `strict: true`.
  - Clean up timers, event listeners, and `AbortController`s on unmount.
  - Handle `fetch` errors cleanly and surface actionable feedback to the user.
  - Keep page components modular by placing reusable modals and panels under `frontend/src/components/`.

## Pull Request Process

1. Fork the repository and create a feature branch from `main`.
2. Make sure both `bun run build` (frontend) and `go vet ./...` / `go build ./...` (backend) succeed cleanly.
3. Keep commit messages clear and concise.
4. Open a pull request describing what changed and why.
