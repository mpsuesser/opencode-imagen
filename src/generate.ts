import type { Plugin } from '@opencode/plugin/effect';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import { pipe } from 'effect/Function';
import * as Match from 'effect/Match';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import {
	buildCodexRequest,
	generateWithCodex,
	inputImage,
	inputText,
	responseModel
} from './codex.js';
import {
	accountIdFromCredential,
	responsesUrlForMethod
} from './credentials.js';
import {
	CredentialResolutionError,
	type GenerateImageInput,
	type GenerateImageOutput,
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

const defaultSize: ImageSize = 'auto';
const defaultQuality: ImageQuality = 'auto';
const defaultBackground: ImageBackground = 'auto';
const defaultOutputFormat: ImageOutputFormat = 'png';
const defaultThinking: ThinkingEffort = 'low';
const decodePrompt = Schema.decodeUnknownEffect(Schema.NonEmptyString);

/** The saved image plus the encoded bytes for callers that display it. */
export interface GeneratedImageResult {
	readonly output: GenerateImageOutput;
	readonly base64: string;
	readonly mimeType: string;
}

/**
 * Generates and saves one image using OpenCode's active OpenAI connection.
 * Shared by the OpenCode `imagen` tool and the `imagen` plugin RPC.
 */
export const generateImage = Effect.fn('Imagen.generate')(function* (
	integration: Plugin.Context['integration'],
	input: GenerateImageInput,
	progress: (message: string) => Effect.Effect<void>
) {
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
	const connection = yield* integration.connection.active('openai');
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
	const credential = yield* integration.connection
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
				Match.when({ type: 'oauth' }, (oauth) => Option.some(oauth)),
				Match.orElse(() => Option.none())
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
	const accessToken = Redacted.make(oauthCredential.access);
	const accountId = accountIdFromCredential(oauthCredential);
	const sessionId = yield* makeRequestId();
	const references = yield* Effect.forEach(
		Arr.filter(
			Option.getOrElse(
				Option.fromNullishOr(input.referencePaths),
				() => []
			),
			Str.isNonEmpty
		),
		(path) => readReferenceImage(path).pipe(Effect.map(inputImage)),
		{ concurrency: 4 }
	);
	const request = buildCodexRequest({
		responseModel,
		sessionId,
		size,
		quality,
		background,
		outputFormat,
		thinking,
		content: Arr.prepend(references, inputText(prompt))
	});
	yield* progress('Generating image with OpenAI GPT Image 2.5 Flare');
	const image = yield* generateWithCodex({
		url: responsesUrlForMethod(oauthCredential.methodID),
		accessToken,
		accountId,
		request,
		sessionId
	});
	const outputPath = yield* resolveOutputPath(
		Option.filter(Option.fromNullishOr(input.outputPath), Str.isNonEmpty),
		image.id,
		outputFormat
	);
	const savedPath = yield* writeGeneratedImage(outputPath, image.base64);
	const mimeType = mimeTypeFor(outputFormat);
	const output: GenerateImageOutput = Option.match(image.revisedPrompt, {
		onNone: () => ({
			imageId: image.id,
			savedPath,
			mimeType,
			provider: 'openai',
			responseModel,
			imageModel
		}),
		onSome: (revisedPrompt) => ({
			imageId: image.id,
			savedPath,
			mimeType,
			revisedPrompt,
			provider: 'openai',
			responseModel,
			imageModel
		})
	});
	return { output, base64: image.base64, mimeType };
});
