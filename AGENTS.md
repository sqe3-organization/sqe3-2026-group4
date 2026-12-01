# Instructions for AI coding agents

Follow the project conventions in [README.md](README.md) when changing code.

## TypeScript imports

- Use `@/` for modules under `src/`, `@tests/` for modules under `tests/`, and
  `@scripts/` for modules under `scripts/`.
- Prefer these aliases over relative paths for local TypeScript imports.
- Prefix Node.js built-in module imports with `node:`.
- Keep package imports unchanged.
- Keep relative imports in Vitest configuration bootstrap files. Vitest loads
  those files before its configured aliases are available.
- If an alias changes, update both `tsconfig.json` and `vitest.config.ts`.
