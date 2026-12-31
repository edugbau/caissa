# Security Policy

## Supported Versions

Security fixes are provided on the latest commit of the `main` branch.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via GitHub's security advisory flow:

- [Report a vulnerability on GitHub](https://github.com/edugbau/caissa/security/advisories/new)

Include steps to reproduce, impact, and any relevant configuration (browser, OS, Node.js version, AI provider or local CLI bridge).

## Security Model & Boundaries

cAIssa is designed as a **local-first** chess analysis studio:

- **Private LAN & loopback boundaries**: `npm run dev` binds to `0.0.0.0` so devices on the same LAN can connect while still restricting `/api/*` to private RFC 1918 / Tailscale / loopback same-origin requests (public internet IPs and cross-site requests are always rejected with `403`). `npm run dev:local` and `npm run preview` bind strictly to `127.0.0.1` (`CAISSA_HOST` overrides the bind address).
- **Safe CLI execution**: The local CLI bridge (`server/localCliPlugin.ts`) only spawns allowlisted CLIs (`agy`, `claude`, `codex`, `gemini`) with `shell: false`, isolated in `os.tmpdir()`, with strict input bounds and child cleanup on disconnect.
- **Notebook isolation**: The local Mistake Notebook (`server/notebookPlugin.ts`) only reads and writes inside `~/.caissa/notebook/` (or `CAISSA_NOTEBOOK_DIR`), with path-traversal protection. It never touches personal Obsidian vaults or arbitrary filesystem paths.
- **Endpoint & proxy hardening**: Custom AI base URLs are validated against SSRF patterns (`src/ai/aiCoach.ts`), Chess.com URL imports (`server/chessComProxyPlugin.ts`) strictly allowlist `chess.com` game hosts, and `index.html` ships with an explicit Content Security Policy.
- **Credentials**: BYOK API keys stay in browser `localStorage` and are sent only to the provider endpoint you configure; never commit `.env` files or secrets to the repository.
