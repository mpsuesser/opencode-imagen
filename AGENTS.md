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
- Run Effects only at the OpenCode tool boundary.

The package targets the current OpenCode V2 `next` SDK. Its `effect` version
must match the version used by `@opencode-ai/plugin`; update them together.

## Commands

- `bun install` installs dependencies and Lefthook.
- `bun run typecheck` runs strict TypeScript and Effect language checks.
- `bun run lint` runs Oxlint and the Effect plugin rules.
- `bun run test` runs Vitest and `@effect/vitest` tests.
- `bun run format` formats supported files with dprint.
- `bun run check` runs typechecking, linting, tests, format verification, and
  the publish build.

## Completion Gate

Do not consider a change complete unless these pass:

- `bun run check`
- `npm pack --dry-run`
