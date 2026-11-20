# OpenCode Imagen Agent Instructions

## Architecture

OpenCode Imagen is a single-package, Effect-first OpenCode V2 plugin. Source
code lives in `src/`; tests live in `test/`; compiled npm output lives in
`dist/`.

Keep the plugin boundary thin:

- Decode tool input with Effect Schema.
- Resolve OpenCode's active OpenAI integration through the public V2 plugin
  context. Never read OpenCode credential files directly.
- Keep Codex HTTP protocol mechanics in the Codex adapter.
- Keep output-path and file-writing policy in the image store.
- Return typed Effect failures from application and adapter code.
- Run Effects only at the OpenCode tool and RPC boundaries.

The plugin also registers the `imagen.generate` RPC (`src/rpc.ts`). The Claude
Code plugin in `claude/` runs `src/claude/mcp.ts`, bundled to
`claude/dist/mcp.js`. That stdio MCP server calls the RPC through
`opencode api` and never handles OpenAI credentials. The OpenCode tool and the
RPC share `src/generate.ts`. The MCP server writes logs to stderr because
stdout carries the MCP protocol. The npm package excludes `src/claude/`.

The package targets OpenCode V2 `2.3.0`. Its `effect` version must match the
version used by `@opencode/plugin`; update the SDK and Effect-family packages
together. OpenCode supplies the host Effect runtime and rejects unsupported
subpaths from plugin dependencies. Import individual platform adapters rather
than the platform barrel so unused adapters do not enter the plugin module graph.

## Commands

- `bun install` installs dependencies and Lefthook.
- `bun run typecheck` runs strict TypeScript and Effect language checks.
- `bun run lint` runs Oxlint and the Effect plugin rules.
- `bun run test` runs Vitest and `@effect/vitest` tests.
- `bun run format` formats supported files with dprint.
- `bun run build:claude` bundles the Claude Code MCP server.
- `bun run check` runs typechecking, linting, tests, format verification, the
  publish build, and the Claude Code bundle.

## Completion Gate

Do not consider a change complete unless these pass:

- `bun run check`
- `npm pack --dry-run`

After changing SDK or Effect dependencies, reload the plugin in OpenCode and run
`bun run test:server`. It checks the real server's plugin status without generating
images; set `IMAGEN_TEST_DIRECTORY` to check a location other than this repository.
