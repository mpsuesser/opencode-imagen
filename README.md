# OpenCode Imagen

Generate and edit images with OpenAI GPT Image 2.5 Flare from any OpenCode V2 agent.
The plugin reuses OpenCode's existing ChatGPT/Codex OAuth connection, so it
does not require a separate OpenAI API key.

## Requirements

- OpenCode V2 `0.0.0-next-17444` or a compatible release
- An active OpenAI ChatGPT/Codex OAuth connection in OpenCode
- A ChatGPT plan with Codex and image-generation access

OpenCode's newer **Sign in with ChatGPT** (`chatgpt-token-sharing`) method
authenticates successfully but currently rejects the `image_generation` tool
with `subscription_sharing_unsupported_capability`. Reconnecting that same
method does not grant image access. Legacy Codex OAuth uses a different endpoint;
its image access still depends on the account. API-key generation is not currently
implemented by this plugin.

OpenCode's V2 plugin API is currently beta. This package pins the matching
OpenCode SDK and Effect versions and will publish compatibility updates as the
API changes.

## Install

Add the package to the `plugins` array in your global OpenCode V2 config at
`~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["opencode-imagen@0.1.0"],
}
```

Connect OpenAI through OpenCode if it is not already connected:

```text
/connect
```

Select OpenAI and authenticate with ChatGPT/Codex OAuth. Restart OpenCode after
installing or changing the package version.

## Use

Ask any agent to use the `imagen` tool. For example:

```text
Create a wide editorial illustration of a lunar greenhouse at dawn. Save it
to assets/lunar-greenhouse.webp.
```

The tool accepts:

| Input | Values | Default |
| --- | --- | --- |
| `prompt` | Non-empty image description | Required |
| `size` | `auto`, `1024x1024`, `1536x1024`, `1024x1536` | `auto` |
| `quality` | `auto`, `low`, `medium`, `high`, `xhigh`, `max` | `auto` |
| `background` | `auto`, `opaque`, `transparent` | `auto` |
| `outputFormat` | `png`, `webp`, `jpeg` | `png` |
| `thinking` | `off`, `minimal`, `low`, `medium`, `high` | `low` |
| `referencePaths` | Local image paths used as visual references | `[]` |
| `outputPath` | Exact file path, or a directory when extensionless | Generated path |

Without `outputPath`, images are written under
`.opencode/generated-images/<image-id>.<format>` in the current OpenCode
working directory. The tool returns both structured metadata and OpenCode file
content, allowing compatible agents and interfaces to inspect the result.
Existing files are never overwritten; choose a new `outputPath` when a target
already exists.

## How It Works

1. The plugin asks OpenCode for the active `openai` connection.
2. OpenCode resolves that connection without exposing or reading credential
   storage directly.
3. The plugin selects the public Responses endpoint for token-sharing OAuth or
   ChatGPT's Codex backend for legacy OAuth, using
   `gpt-5.5` as the dispatcher and the native `image_generation` tool with
   `gpt-image-2.5-flare`.
4. Account selection uses OpenCode's credential metadata first, then optional
   token claims. Opaque or encrypted claims do not cause local authentication
   failures; the provider authenticates the token. Effect Schema decodes SSE events. Final
   image bytes are read from `response.completed.output`, with populated
   `response.output_item.done` items as a fallback. Partial previews are never
   saved as final images.
5. Effect platform services write the returned image to disk.

The access token is wrapped as `Redacted` and is never logged or returned in
tool output.

The image model identifier and quality levels are documented in OpenAI's
[GPT Image 2.5 Flare model card](https://developers.openai.com/api/docs/models/gpt-image-2.5-flare).
Its default snapshot is `gpt-image-2.5-flare-2026-09-08`. The Responses API
[streaming example](https://developers.openai.com/api/docs/guides/image-generation#streaming)
reads final image data from `response.completed.output`.

Failed image calls report their status and a bounded provider error code/message
when supplied. If only dispatcher text accompanies the failure, it is labeled
`Dispatcher message`; that text is not a structured moderation or service error
code. Missing explanations remain explicit. Logs contain image-result counts
and error tags, not image bytes, prompts, credentials, or raw error objects.

## Development

For local development, load the repository directly:

```jsonc
{
  "plugins": ["/absolute/path/to/opencode-imagen/dist"],
}
```

OpenCode `v0.0.0-beta-19157` requires configured local plugin paths to be
directories and looks for `server` or `index` inside them. Use `dist`, which
contains `index.js`; a direct file path is rejected, and the repository root
is skipped because local directory discovery does not use package exports.
Install dependencies and build the plugin first:

```sh
bun install
bun run build
bun run check
npm pack --dry-run
```

After rebuilding, touch the watched configuration that contains the local
plugin entry to trigger a reload without restarting the shared service:

```sh
touch ~/.config/opencode/opencode.jsonc
```

This hot reload was verified with the installed OpenCode V2 service. Changes
affect subsequent model requests; an in-flight request retains its captured
tool implementation. If an unwatched local dependency stays cached, restart
the service with `opencode2 service restart` when active work has finished.

Verify activation for the session's actual working directory:

```sh
opencode2 api get '/api/plugin?location[directory]=/path/to/project'
```

Look for `opencode-imagen` with `state.status` set to `active`. The `imagen`
tool should then be available to agents in that location.

The completion gate runs strict TypeScript with the Effect language service,
Oxlint with Effect-specific rules, Vitest, dprint, and the publish build.

## Limitations

- This plugin intentionally supports only OpenCode V2 and ChatGPT/Codex OAuth.
- The Codex image endpoint is not a stable public API and can change without
  notice.
- Image availability and usage limits depend on the connected ChatGPT account.
- Browser galleries, batch generation, and slash commands are outside the
  initial scope.

## License

MIT
