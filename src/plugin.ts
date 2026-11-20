import * as BunFileSystem from '@effect/platform-bun/BunFileSystem';
import * as BunPath from '@effect/platform-bun/BunPath';
import { Plugin } from '@opencode/plugin/effect';
import { Tool } from '@opencode/schema/tool';
import * as SecureRandom from 'effect/crypto/SecureRandom';
import * as Effect from 'effect/Effect';
import { FetchHttpClient } from 'effect/http';
import * as Layer from 'effect/Layer';
import * as Path from 'effect/Path';
import * as P from 'effect/Predicate';

import { GenerateImageInput, GenerateImageOutput } from './domain.js';
import { generateImage } from './generate.js';
import { ImagenRpc } from './rpc.js';

const runtimeLayer = Layer.mergeAll(
	SecureRandom.layerWebCrypto,
	BunFileSystem.layer,
	BunPath.layer,
	FetchHttpClient.layer
);

const errorMessage = (error: unknown): string =>
	P.isError(error) ? error.message : 'Image generation failed.';

const logFailure = (source: string) => ({ _tag: errorTag }: { _tag: string }) =>
	Effect.logError('OpenCode Imagen generation failed').pipe(
		Effect.annotateLogs({ errorTag, source })
	);

/** OpenCode V2 plugin that registers the `imagen` tool and RPC. */
export const ImagenPlugin = Plugin.define({
	id: 'opencode-imagen',
	effect: Effect.fn('ImagenPlugin.setup')(function* (context) {
		yield* context.tool.transform((tools) => {
			tools.add({
				name: 'imagen',
				description:
					'Generate or edit an image with GPT Image 2.5 Flare using the active OpenAI ChatGPT/Codex OAuth connection. Saves the image to disk and returns it as file content.',
				input: GenerateImageInput,
				output: GenerateImageOutput,
				options: { codemode: false },
				execute: Effect.fn('ImagenTool.execute')(
					function* (input, toolContext) {
						const { output, base64, mimeType } =
							yield* generateImage(
								context.integration,
								input,
								(message) => toolContext.progress({ message })
							);
						const path = yield* Path.Path;
						const content: ReadonlyArray<Tool.Content> = [
							{
								type: 'text',
								text:
									`Generated image saved to ${output.savedPath}`
							},
							{
								type: 'file',
								uri: `data:${mimeType};base64,${base64}`,
								mime: mimeType,
								name: path.basename(output.savedPath)
							}
						];
						return {
							output,
							content,
							metadata: {
								imageId: output.imageId,
								savedPath: output.savedPath,
								model: output.imageModel
							}
						};
					},
					(effect) =>
						effect.pipe(
							Effect.tapError(logFailure('tool')),
							Effect.mapError((error) =>
								new Tool.Error({
									message: errorMessage(error)
								})
							),
							Effect.provide(runtimeLayer)
						)
				)
			});
		});
		yield* context.rpc.register(ImagenRpc, {
			generate: (input, rpcContext) =>
				generateImage(context.integration, input, () => Effect.void)
					.pipe(
						Effect.map(({ output }) => output),
						Effect.tapError(logFailure('rpc')),
						Effect.mapError((error) => {
							const { _tag: errorTag } = error;
							return rpcContext.error(
								'imagen.failed',
								errorMessage(error),
								{ errorTag }
							);
						}),
						Effect.provide(runtimeLayer)
					)
		}).pipe(
			Effect.catchCause((cause) =>
				Effect.logError(
					'OpenCode Imagen RPC registration failed',
					cause
				)
			)
		);
	})
});

/** Default OpenCode plugin export. */
export default ImagenPlugin;
