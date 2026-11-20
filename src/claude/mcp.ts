import * as BunChildProcessSpawner from '@effect/platform-bun/BunChildProcessSpawner';
import * as BunFileSystem from '@effect/platform-bun/BunFileSystem';
import * as BunPath from '@effect/platform-bun/BunPath';
import * as BunRuntime from '@effect/platform-bun/BunRuntime';
import * as BunStdio from '@effect/platform-bun/BunStdio';
import * as McpProtocol from 'effect/ai/McpProtocol';
import {
	CallToolResult,
	ImageContent,
	InvalidParams,
	TextContent,
	Tool as McpTool,
	ToolJson
} from 'effect/ai/McpSchema';
import * as McpServer from 'effect/ai/McpServer';
import * as Arr from 'effect/Array';
import * as Config from 'effect/Config';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import { pipe } from 'effect/Function';
import * as Layer from 'effect/Layer';
import * as Logger from 'effect/Logger';
import * as Option from 'effect/Option';
import * as Path from 'effect/Path';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import {
	type GenerateImageInput,
	GenerateImageOutput,
	ImageBackground,
	ImageOutputFormat,
	ImageQuality,
	ImageSize,
	ThinkingEffort
} from '../domain.js';
import {
	generateThroughOpenCode,
	type OpenCodeTarget
} from './opencode-rpc.js';

/** Tool input as Claude sees it; relative paths use the project directory. */
const ClaudeImagenInput = Schema.Struct({
	prompt: Schema.String.annotate({
		description: 'The image to generate, or the edit to make.'
	}),
	size: Schema.optionalKey(ImageSize.annotate({
		description: 'Output dimensions. Defaults to auto.'
	})),
	quality: Schema.optionalKey(ImageQuality.annotate({
		description: 'Rendering quality. Defaults to auto.'
	})),
	background: Schema.optionalKey(ImageBackground.annotate({
		description: 'Use transparent for cut-out assets. Defaults to auto.'
	})),
	outputFormat: Schema.optionalKey(ImageOutputFormat.annotate({
		description: 'File format. Defaults to png.'
	})),
	thinking: Schema.optionalKey(ThinkingEffort.annotate({
		description: 'Dispatcher reasoning effort. Defaults to low.'
	})),
	referencePaths: Schema.optionalKey(
		Schema.Array(Schema.String).annotate({
			description:
				'Local images to use as visual references or edit sources.'
		})
	),
	outputPath: Schema.optionalKey(Schema.String.annotate({
		description:
			'Exact file path, or a directory when extensionless. Existing files are never overwritten. Defaults to .opencode/generated-images/.'
	}))
});

const decodeInput = Schema.decodeUnknownEffect(ClaudeImagenInput);
const encodeOutput = Schema.encodeEffect(GenerateImageOutput);

/** Claude rejects images over 5 MB once base64-encoded. */
const maxInlineImageBytes = 3_700_000;

const description =
	'Generate or edit an image with OpenAI GPT Image 2.5 Flare through the local OpenCode service and its ChatGPT/Codex OAuth connection. Saves the image to disk and returns it inline.';

const errorResult = (message: string) =>
	new CallToolResult({
		isError: true,
		content: [TextContent.make({ text: message })]
	});

const resolveInput = Effect.fn('ClaudeImagen.resolveInput')(function* (
	baseDirectory: string,
	input: typeof ClaudeImagenInput.Type
) {
	const path = yield* Path.Path;
	const resolve = (value: string) => path.resolve(baseDirectory, value);
	const resolved: GenerateImageInput = {
		...input,
		referencePaths: pipe(
			Option.getOrElse(
				Option.fromNullishOr(input.referencePaths),
				Arr.empty<string>
			),
			Arr.filter(Str.isNonEmpty),
			Arr.map(resolve)
		),
		outputPath: pipe(
			Option.fromNullishOr(input.outputPath),
			Option.filter(Str.isNonEmpty),
			Option.getOrElse(() => path.join('.opencode', 'generated-images')),
			resolve
		)
	};
	return resolved;
});

const inlineImage = Effect.fn('ClaudeImagen.inlineImage')(function* (
	output: GenerateImageOutput
) {
	const fs = yield* FileSystem.FileSystem;
	const bytes = yield* fs.readFile(output.savedPath).pipe(Effect.option);
	return pipe(
		bytes,
		Option.filter((value) => value.byteLength <= maxInlineImageBytes),
		Option.map((data) =>
			ImageContent.make({ data, mimeType: output.mimeType })
		)
	);
});

const handle = Effect.fn('ClaudeImagen.handle')(function* (
	target: OpenCodeTarget,
	baseDirectory: string,
	payload: unknown
) {
	const input = yield* decodeInput(payload).pipe(
		Effect.mapError((error) =>
			new InvalidParams({ message: error.message })
		)
	);
	const request = yield* resolveInput(baseDirectory, input);
	return yield* generateThroughOpenCode(target, request).pipe(
		Effect.flatMap((output) =>
			Effect.gen(function* () {
				const image = yield* inlineImage(output);
				const structuredContent = yield* encodeOutput(output).pipe(
					Effect.orDie
				);
				const summary = Option.match(
					Option.fromNullishOr(output.revisedPrompt),
					{
						onNone: () =>
							`Generated image saved to ${output.savedPath}`,
						onSome: (revised) =>
							`Generated image saved to ${output.savedPath}\nRevised prompt: ${revised}`
					}
				);
				const note = Option.match(image, {
					onNone: () => [
						TextContent.make({
							text:
								'The image is too large to return inline; read the saved file to view it.'
						})
					],
					onSome: (content) => [content]
				});
				return new CallToolResult({
					content: [TextContent.make({ text: summary }), ...note],
					structuredContent
				});
			})
		),
		Effect.tapError(({ _tag: errorTag }) =>
			Effect.logError('Claude imagen call failed').pipe(
				Effect.annotateLogs({ errorTag })
			)
		),
		Effect.catchTag(
			'OpenCodeRpcError',
			(error) => Effect.succeed(errorResult(error.message))
		)
	);
});

const ImagenTool = Layer.effectDiscard(Effect.gen(function* () {
	const server = yield* McpServer.McpServer;
	const path = yield* Path.Path;
	const bin = yield* Config.String('IMAGEN_OPENCODE_BIN').pipe(
		Config.withDefault('opencode')
	);
	const directory = yield* Config.option(
		Config.String('IMAGEN_OPENCODE_DIRECTORY')
	);
	const projectDirectory = yield* Config.String('CLAUDE_PROJECT_DIR').pipe(
		Config.withDefault('.')
	);
	const baseDirectory = path.resolve(projectDirectory);
	const inputSchema = yield* Schema.decodeUnknownEffect(ToolJson)(
		Schema.toJsonSchemaDocument(ClaudeImagenInput).schema
	);
	const services = yield* Effect.context<
		FileSystem.FileSystem | Path.Path
	>();
	const spawner = yield* Effect.context<
		import('effect/process').ChildProcessSpawner.ChildProcessSpawner
	>();
	yield* server.addTool({
		tool: new McpTool({
			name: 'imagen',
			description,
			inputSchema,
			annotations: {
				title: 'Generate image',
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: true
			}
		}),
		annotations: Context.empty(),
		handle: (payload) =>
			handle({ bin, directory }, baseDirectory, payload).pipe(
				Effect.provide(Context.merge(services, spawner))
			)
	});
}));

const ServerLayer = McpServer.layerStdio({
	name: 'imagen',
	version: '0.1.0',
	protocols: [
		McpProtocol.v2025_11_25,
		McpProtocol.v2025_06_18,
		McpProtocol.v2025_03_26,
		McpProtocol.v2024_11_05
	],
	registrations: ImagenTool
}).pipe(
	Layer.provide(
		Layer.mergeAll(
			BunStdio.layer,
			BunChildProcessSpawner.layer.pipe(
				Layer.provideMerge(
					Layer.mergeAll(BunFileSystem.layer, BunPath.layer)
				)
			)
		)
	)
);

// Stdout carries the MCP protocol, so logs must go to stderr.
const StderrLogger = Logger.layer([
	Logger.formatSimple.pipe(Logger.withConsoleError)
]);

Layer.launch(ServerLayer).pipe(
	Effect.provide(StderrLogger),
	BunRuntime.runMain
);
