import { Rpc } from '@opencode/schema/rpc';
import * as Schema from 'effect/Schema';

import { GenerateImageInput, GenerateImageOutput } from './domain.js';

/** Data attached to a failed `imagen.generate` call. */
export const ImagenFailure = Schema.Struct({
	errorTag: Schema.String
}).annotate({ identifier: 'ImagenFailure' });
export type ImagenFailure = typeof ImagenFailure.Type;

/**
 * Plugin RPC that exposes image generation to clients outside OpenCode, such
 * as the Claude Code MCP server. Callers reach it through
 * `POST /api/rpc/imagen/generate`; relative paths resolve in the OpenCode
 * server process, so callers should send absolute paths.
 */
export const ImagenRpc = Rpc.define({
	id: 'imagen',
	methods: {
		generate: {
			input: GenerateImageInput,
			output: GenerateImageOutput,
			errors: { 'imagen.failed': ImagenFailure }
		}
	},
	events: {}
});
