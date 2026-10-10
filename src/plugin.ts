import { BunHttpClient, BunServices } from '@effect/platform-bun';
import { Plugin } from '@opencode-ai/plugin/effect';
import { Tool } from '@opencode-ai/schema/tool';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import { pipe } from 'effect/Function';
import * as Layer from 'effect/Layer';
import * as Match from 'effect/Match';
import * as Option from 'effect/Option';
import * as Path from 'effect/Path';
import * as P from 'effect/Predicate';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import {
	buildCodexRequest,
	generateWithCodex,
	inputImage,
	inputText
} from './codex.js';
import {
	accountIdFromCredential,
	responsesUrlForMethod
} from './credentials.js';
import {
	CredentialResolutionError,
	GenerateImageInput,
	GenerateImageOutput,
	type ImageBackground,
	imageModel,
	type ImageOutputFormat,
	type ImageQuality,
	type ImageSize,
	InvalidOpenAiCredentialError,
	MissingOpenAiConnectionError,
	type ThinkingEffort
} from './domain.js';
import {
	makeRequestId,
	mimeTypeFor,
	readReferenceImage,
	resolveOutputPath,
	writeGeneratedImage
} from './image-store.js';

const runtimeLayer = Layer.mergeAll(
	BunServices.layer,
	BunHttpClient.layer
);

const defaultSize: ImageSize = 'auto';
const defaultQuality: ImageQuality = 'auto';
const defaultBackground: ImageBackground = 'auto';
const defaultOutputFormat: ImageOutputFormat = 'png';
const defaultThinking: ThinkingEffort = 'low';
const decodePrompt = Schema.decodeUnknownEffect(Schema.NonEmptyString);

const toToolError = (error: unknown): Tool.Error =>
	new Tool.Error({
		message: P.isError(error) ? error.message : 'Image generation failed.'
	});

/** OpenCode V2 plugin that registers the `imagen` image-generation tool. */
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
						const prompt = yield* decodePrompt(input.prompt);
						const size = Option.getOrElse(
							Option.fromNullishOr(input.size),
							() => defaultSize
						);
						const quality = Option.getOrElse(
							Option.fromNullishOr(input.quality),
							() => defaultQuality
						);
						const background = Option.getOrElse(
							Option.fromNullishOr(input.background),
							() => defaultBackground
						);
						const outputFormat = Option.getOrElse(
							Option.fromNullishOr(input.outputFormat),
							() => defaultOutputFormat
						);
						const thinking = Option.getOrElse(
							Option.fromNullishOr(input.thinking),
							() => defaultThinking
						);
						const connection = yield* context.integration.connection
							.active(
								'openai'
							);
						const activeConnection = yield* pipe(
							Option.fromNullishOr(connection),
							Option.match({
								onNone: () =>
									Effect.fail(
										new MissingOpenAiConnectionError({
											message:
												'No active OpenAI connection. Run /connect and authenticate OpenAI with ChatGPT/Codex OAuth.'
										})
									),
								onSome: Effect.succeed
							})
						);
						const credential = yield* context.integration.connection
							.resolve(activeConnection)
							.pipe(
								Effect.mapError((cause) =>
									new CredentialResolutionError({
										message:
											'OpenCode could not resolve the active OpenAI connection.',
										cause
									})
								)
							);
						const oauthCredential = yield* pipe(
							Option.fromNullishOr(credential),
							Option.flatMap((value) =>
								Match.value(value).pipe(
									Match.when({ type: 'oauth' }, (oauth) =>
										Option.some(oauth)),
									Match.orElse(() =>
										Option.none()
									)
								)
							),
							Option.match({
								onNone: () =>
									Effect.fail(
										new InvalidOpenAiCredentialError({
											message:
												'The active OpenAI connection is not a ChatGPT/Codex OAuth credential.'
										})
									),
								onSome: Effect.succeed
							})
						);
						const accessToken = Redacted.make(
							oauthCredential.access
						);
						const accountId = accountIdFromCredential(
							oauthCredential
						);
						const sessionId = yield* makeRequestId();
						const references = yield* Effect.forEach(
							Arr.filter(
								Option.getOrElse(
									Option.fromNullishOr(input.referencePaths),
									() => []
								),
								Str.isNonEmpty
							),
							(path) =>
								readReferenceImage(path).pipe(
									Effect.map(inputImage)
								),
							{ concurrency: 4 }
						);
						const request = buildCodexRequest({
							responseModel: 'gpt-5.5',
							sessionId,
							size,
							quality,
							background,
							outputFormat,
							thinking,
							content: Arr.prepend(
								references,
								inputText(prompt)
							)
						});
						yield* toolContext.progress({
							message:
								'Generating image with OpenAI GPT Image 2.5 Flare'
						});
						const image = yield* generateWithCodex({
							url: responsesUrlForMethod(
								oauthCredential.methodID
							),
							accessToken,
							accountId,
							request,
							sessionId
						});
						const outputPath = yield* resolveOutputPath(
							Option.filter(
								Option.fromNullishOr(input.outputPath),
								Str.isNonEmpty
							),
							image.id,
							outputFormat
						);
						const savedPath = yield* writeGeneratedImage(
							outputPath,
							image.base64
						);
						const path = yield* Path.Path;
						const mimeType = mimeTypeFor(outputFormat);
						const output: GenerateImageOutput = Option.match(
							image.revisedPrompt,
							{
								onNone: () => ({
									imageId: image.id,
									savedPath,
									mimeType,
									provider: 'openai',
									responseModel: 'gpt-5.5',
									imageModel
								}),
								onSome: (revisedPrompt) => ({
									imageId: image.id,
									savedPath,
									mimeType,
									revisedPrompt,
									provider: 'openai',
									responseModel: 'gpt-5.5',
									imageModel
								})
							}
						);
						const content: ReadonlyArray<Tool.Content> = [
							{
								type: 'text',
								text: `Generated image saved to ${savedPath}`
							},
							{
								type: 'file',
								uri: `data:${mimeType};base64,${image.base64}`,
								mime: mimeType,
								name: path.basename(savedPath)
							}
						];
						return {
							output,
							content,
							metadata: {
								imageId: image.id,
								savedPath,
								model: imageModel
							}
						};
					},
					(effect) =>
						effect.pipe(
							Effect.tapError(({ _tag: errorTag }) =>
								Effect.logError(
									'OpenCode Imagen tool execution failed'
								)
									.pipe(Effect.annotateLogs({ errorTag }))
							),
							Effect.mapError(toToolError),
							Effect.provide(runtimeLayer)
						)
				)
			});
		});
	})
});

/** Default OpenCode plugin export. */
export default ImagenPlugin;
