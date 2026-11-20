import * as Effect from 'effect/Effect';
import { pipe } from 'effect/Function';
import * as Option from 'effect/Option';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';

import { type GenerateImageInput, GenerateImageOutput } from '../domain.js';

/** How the MCP server reaches the OpenCode service. */
export interface OpenCodeTarget {
	/** The `opencode` executable. */
	readonly bin: string;
	/** OpenCode location for the RPC; the service default when absent. */
	readonly directory: Option.Option<string>;
}

/** The OpenCode RPC call failed or returned an unexpected response. */
export class OpenCodeRpcError extends Schema.TaggedError<OpenCodeRpcError>()(
	'OpenCodeRpcError',
	{
		message: Schema.String,
		/** OpenCode's RPC error type, such as `rpc.unavailable`. */
		type: Schema.OptionFromOptionalKey(Schema.String)
	}
) {}

const decodeSuccess = Schema.decodeUnknownEffect(
	Schema.fromJsonString(Schema.Struct({ output: GenerateImageOutput }))
);

const decodeFailure = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Struct({
		type: Schema.optionalKey(Schema.String),
		message: Schema.String
	}))
);

const encodeBody = Schema.encodeEffect(
	Schema.fromJsonString(Schema.Struct({ input: Schema.Unknown }))
);

const rpcPath = (directory: Option.Option<string>): string =>
	Option.match(directory, {
		onNone: () => '/api/rpc/imagen/generate',
		onSome: (value) =>
			`/api/rpc/imagen/generate?location[directory]=${
				encodeURIComponent(value)
			}`
	});

const unavailableMessage =
	'OpenCode does not expose the imagen RPC. Check that opencode-imagen is in the OpenCode plugins config and active: opencode api get /api/plugin';

/** Converts a failed `opencode api` call into a typed RPC error. */
export const failureFrom = (stdout: string, stderr: string): OpenCodeRpcError =>
	pipe(
		decodeFailure(stdout),
		Option.match({
			onNone: () =>
				new OpenCodeRpcError({
					message: pipe(
						Str.trim(`${stdout}\n${stderr}`),
						Option.liftPredicate(Str.isNonEmpty),
						Option.map(Str.slice(0, 1000)),
						Option.getOrElse(() => 'OpenCode returned no output.'),
						(detail) => `OpenCode RPC call failed: ${detail}`
					),
					type: Option.none()
				}),
			onSome: (failure) =>
				new OpenCodeRpcError({
					message: failure.type === 'rpc.unavailable'
						? unavailableMessage
						: failure.message,
					type: Option.fromNullishOr(failure.type)
				})
		})
	);

const spawnFailure = (target: OpenCodeTarget): OpenCodeRpcError =>
	new OpenCodeRpcError({
		message:
			`Could not run ${target.bin}. Install OpenCode or set IMAGEN_OPENCODE_BIN.`,
		type: Option.none()
	});

const collect = <E>(stream: Stream.Stream<Uint8Array, E>) =>
	stream.pipe(Stream.decodeText(), Stream.mkString);

const callOnce = Effect.fn('OpenCodeRpc.callOnce')(function* (
	target: OpenCodeTarget,
	body: string
) {
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const handle = yield* spawner.spawn(
		ChildProcess.make(target.bin, [
			'api',
			'post',
			rpcPath(target.directory),
			'--data',
			body
		])
	).pipe(Effect.mapError(() => spawnFailure(target)));
	const [stdout, stderr, exitCode] = yield* Effect.all([
		collect(handle.stdout),
		collect(handle.stderr),
		handle.exitCode
	], { concurrency: 3 }).pipe(Effect.mapError(() => spawnFailure(target)));
	if (exitCode !== 0) {
		return yield* Effect.fail(failureFrom(stdout, stderr));
	}
	const { output } = yield* decodeSuccess(stdout).pipe(
		Effect.mapError(() =>
			new OpenCodeRpcError({
				message: 'OpenCode returned an unexpected imagen RPC response.',
				type: Option.none()
			})
		)
	);
	return output;
}, Effect.scoped);

/**
 * Calls `imagen.generate` on the running OpenCode service. The service owns the
 * OpenAI connection, so credentials never reach this process.
 */
export const generateThroughOpenCode = Effect.fn(
	'OpenCodeRpc.generate'
)(function* (target: OpenCodeTarget, input: GenerateImageInput) {
	const body = yield* encodeBody({ input }).pipe(
		Effect.mapError(() =>
			new OpenCodeRpcError({
				message: 'Could not encode the imagen request.',
				type: Option.none()
			})
		)
	);
	return yield* callOnce(target, body).pipe(
		// A location that is still loading plugins reports the RPC as unavailable.
		Effect.retry({
			while: (error) => Option.contains(error.type, 'rpc.unavailable'),
			schedule: Schedule.spaced('1 second'),
			times: 5
		})
	);
});
