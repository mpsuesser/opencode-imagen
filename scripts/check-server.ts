import * as BunChildProcessSpawner from '@effect/platform-bun/BunChildProcessSpawner';
import * as BunFileSystem from '@effect/platform-bun/BunFileSystem';
import * as BunPath from '@effect/platform-bun/BunPath';
import * as BunRuntime from '@effect/platform-bun/BunRuntime';
import { Plugin } from '@opencode/schema/plugin';
import * as Arr from 'effect/Array';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Path from 'effect/Path';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';

const decodePlugins = Schema.decodeUnknownEffect(
	Schema.fromJsonString(Schema.Struct({ data: Schema.Array(Plugin.Info) }))
);

const program = Effect.gen(function* () {
	const path = yield* Path.Path;
	const requested = yield* Config.String('IMAGEN_TEST_DIRECTORY').pipe(
		Config.withDefault('.')
	);
	const directory = path.resolve(requested);
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const response = yield* spawner.string(ChildProcess.make('opencode', [
		'api',
		'get',
		`/api/plugin?location[directory]=${encodeURIComponent(directory)}`
	]));
	const plugins = yield* decodePlugins(response);
	const plugin = yield* Arr.findFirst(
		plugins.data,
		(item) =>
			item.id === 'opencode-imagen'
			|| (item.source.type === 'local'
				&& item.source.path ===
					path.resolve(import.meta.dirname, '../dist'))
	).pipe(
		Option.match({
			onNone: () =>
				Effect.fail(
					new Error(
						'OpenCode Imagen is not configured in this location.'
					)
				),
			onSome: Effect.succeed
		})
	);
	if (plugin.state.status !== 'active') {
		return yield* Effect.fail(
			new Error(
				`OpenCode Imagen failed to load (reference: ${
					plugin.state.ref ?? 'unavailable'
				}). Inspect the server log.`
			)
		);
	}
	yield* Effect.logInfo('OpenCode Imagen is active in the real server', {
		directory
	});
}).pipe(
	// A newly opened location can return an empty list during initialization.
	Effect.retry({ times: 10, schedule: Schedule.spaced('500 millis') }),
	Effect.timeout('30 seconds'),
	Effect.provide(BunChildProcessSpawner.layer.pipe(
		Layer.provideMerge(Layer.mergeAll(BunFileSystem.layer, BunPath.layer))
	))
);

BunRuntime.runMain(program);
