import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Encoding from 'effect/Encoding';
import { pipe } from 'effect/Function';
import * as Match from 'effect/Match';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';
import * as SchemaIssue from 'effect/SchemaIssue';
import * as Str from 'effect/String';
import { HttpClient, HttpClientRequest } from 'effect/unstable/http';

import {
	CodexImageError,
	type ImageBackground,
	imageModel,
	type ImageOutputFormat,
	type ImageQuality,
	type ImageSize,
	InvalidAccessTokenError,
	type ThinkingEffort
} from './domain.js';

const CODEX_RESPONSES_URL = 'https://chatgpt.com/backend-api/codex/responses';

class CodexAuth extends Schema.Class<CodexAuth>('CodexAuth')({
	chatgpt_account_id: Schema.OptionFromOptionalKey(Schema.String)
}) {}

class CodexClaims extends Schema.Class<CodexClaims>('CodexClaims')({
	'https://api.openai.com/auth': Schema.OptionFromOptionalKey(CodexAuth)
}) {}

class CodexEventFailure extends Schema.Class<CodexEventFailure>(
	'CodexEventFailure'
)({
	message: Schema.optionalKey(Schema.NullOr(Schema.String)),
	code: Schema.optionalKey(Schema.NullOr(Schema.String))
}) {}

class CodexHttpFailure
	extends Schema.Class<CodexHttpFailure>('CodexHttpFailure')({
		error: Schema.OptionFromOptionalKey(CodexEventFailure)
	})
{}

class CodexOutputContent
	extends Schema.Class<CodexOutputContent>('CodexOutputContent')({
		type: Schema.String,
		text: Schema.optionalKey(Schema.NullOr(Schema.String)),
		refusal: Schema.optionalKey(Schema.NullOr(Schema.String))
	})
{}

class CodexEventItem extends Schema.Class<CodexEventItem>('CodexEventItem')({
	type: Schema.String,
	status: Schema.optionalKey(Schema.NullOr(Schema.String)),
	error: Schema.optionalKey(Schema.NullOr(CodexEventFailure)),
	content: Schema.optionalKey(
		Schema.NullOr(Schema.Array(CodexOutputContent))
	),
	id: Schema.optionalKey(Schema.NullOr(Schema.String)),
	result: Schema.optionalKey(Schema.NullOr(Schema.String)),
	revised_prompt: Schema.optionalKey(Schema.NullOr(Schema.String)),
	revisedPrompt: Schema.optionalKey(Schema.NullOr(Schema.String))
}) {}

class CodexEventResponse extends Schema.Class<CodexEventResponse>(
	'CodexEventResponse'
)({
	error: Schema.optionalKey(Schema.NullOr(CodexEventFailure)),
	output: Schema.OptionFromOptionalKey(Schema.Array(CodexEventItem))
}) {}

class CodexEvent extends Schema.Class<CodexEvent>('CodexEvent')({
	type: Schema.String,
	message: Schema.optionalKey(Schema.NullOr(Schema.String)),
	code: Schema.optionalKey(Schema.NullOr(Schema.String)),
	response: Schema.optionalKey(Schema.NullOr(CodexEventResponse)),
	item: Schema.optionalKey(Schema.NullOr(CodexEventItem))
}) {}

class InputText extends Schema.Class<InputText>('InputText')({
	type: Schema.Literal('input_text'),
	text: Schema.String
}) {}

class InputImage extends Schema.Class<InputImage>('InputImage')({
	type: Schema.Literal('input_image'),
	image_url: Schema.String
}) {}

const InputContent = Schema.Union([InputText, InputImage]).pipe(
	Schema.toTaggedUnion('type')
);

class UserInput extends Schema.Class<UserInput>('UserInput')({
	role: Schema.Literal('user'),
	content: Schema.Array(InputContent)
}) {}

class ImageTool extends Schema.Class<ImageTool>('ImageTool')({
	type: Schema.Literal('image_generation'),
	background: Schema.String,
	model: Schema.Literal(imageModel),
	moderation: Schema.Literal('auto'),
	output_compression: Schema.Number,
	output_format: Schema.String,
	quality: Schema.String,
	size: Schema.String
}) {}

class TextOptions extends Schema.Class<TextOptions>('TextOptions')({
	verbosity: Schema.Literal('low')
}) {}

class ReasoningOptions extends Schema.Class<ReasoningOptions>(
	'ReasoningOptions'
)({
	effort: Schema.String,
	summary: Schema.Literal('auto')
}) {}

class CodexRequest extends Schema.Class<CodexRequest>('CodexRequest')({
	model: Schema.String,
	store: Schema.Boolean,
	stream: Schema.Boolean,
	instructions: Schema.String,
	input: Schema.Array(UserInput),
	text: TextOptions,
	prompt_cache_key: Schema.String,
	tool_choice: Schema.Literal('auto'),
	parallel_tool_calls: Schema.Boolean,
	tools: Schema.Array(ImageTool),
	include: Schema.OptionFromOptionalKey(Schema.Array(Schema.String)),
	reasoning: Schema.OptionFromOptionalKey(ReasoningOptions)
}) {}

export class GeneratedImage extends Schema.Class<GeneratedImage>(
	'GeneratedImage'
)({
	id: Schema.String,
	base64: Schema.String,
	revisedPrompt: Schema.OptionFromOptionalKey(Schema.String)
}) {}

export interface RequestOptions {
	readonly responseModel: string;
	readonly sessionId: string;
	readonly size: ImageSize;
	readonly quality: ImageQuality;
	readonly background: ImageBackground;
	readonly outputFormat: ImageOutputFormat;
	readonly thinking: ThinkingEffort;
	readonly content: ReadonlyArray<InputText | InputImage>;
}

const decodeClaimsJson = Schema.decodeUnknownEffect(
	Schema.fromJsonString(CodexClaims)
);
const decodeEventJson = Schema.decodeUnknownEffect(
	Schema.fromJsonString(CodexEvent)
);
const encodeRequestJson = Schema.encodeEffect(
	Schema.fromJsonString(CodexRequest)
);
const formatSafeIssue = SchemaIssue.makeFormatterStandardSchemaV1({
	leafHook: ({ _tag: tag }) => tag
});
const encodeSafeIssue = Schema.encodeSync(
	Schema.fromJsonString(Schema.Unknown)
);

const eventMessage = (event: CodexEvent): string =>
	pipe(
		Option.fromNullishOr(event.message),
		Option.orElse(() => Option.fromNullishOr(event.code)),
		Option.getOrElse(() => 'Codex image generation failed.'),
		Str.slice(0, 500)
	);

const failedResponseMessage = (event: CodexEvent): string =>
	pipe(
		Option.fromNullishOr(event.response),
		Option.flatMap((response) => Option.fromNullishOr(response.error)),
		Option.flatMap((error) => failureDetail(error)),
		Option.getOrElse(() => 'Codex image generation failed.')
	);

const failureDetail = (error: CodexEventFailure): Option.Option<string> =>
	pipe(
		[error.code, error.message],
		Arr.flatMap((value) => Option.toArray(Option.fromNullishOr(value))),
		Arr.filter(Str.isNonEmpty),
		Arr.join(': '),
		Option.liftPredicate(Str.isNonEmpty),
		Option.map(Str.slice(0, 500))
	);

const providerExplanation = (items: ReadonlyArray<CodexEventItem>): string => {
	const failure = pipe(
		items,
		Arr.flatMap((item) =>
			Option.toArray(
				Option.flatMap(Option.fromNullishOr(item.error), failureDetail)
			)
		),
		Arr.head,
		Option.map((message) => ` Provider error: ${message}`)
	);
	const explanation = pipe(
		items,
		Arr.filter((item) => item.type === 'message'),
		Arr.flatMap((item) =>
			Option.getOrElse(Option.fromNullishOr(item.content), () => [])
		),
		Arr.flatMap((content) =>
			Option.toArray(
				Option.orElse(Option.fromNullishOr(content.refusal), () =>
					Option.fromNullishOr(content.text))
			)
		),
		Arr.findFirst(Str.isNonEmpty),
		Option.map((message) =>
			` Dispatcher message: ${Str.slice(0, 500)(message)}`
		)
	);
	return pipe(
		failure,
		Option.orElse(() => explanation),
		Option.getOrElse(() => ' The provider supplied no failure reason.')
	);
};

const dataPayload = (frame: string): Result.Result<string, void> =>
	pipe(
		Str.split('\n')(frame),
		Arr.filter(Str.startsWith('data:')),
		Arr.map((line) => Str.trim(Str.slice(5)(line))),
		Arr.join('\n'),
		Str.trim,
		Result.liftPredicate(
			(value) => Str.isNonEmpty(value) && value !== '[DONE]',
			() => undefined
		)
	);

/** Extracts and decodes an image result from a complete Codex SSE response. */
export const parseCodexImageResponse = Effect.fn(
	'Codex.parseImageResponse'
)(function* (body: string) {
	const payloads = pipe(
		body,
		Str.replaceAll('\r\n', '\n'),
		Str.split('\n\n'),
		Arr.filterMap(dataPayload)
	);
	const events = yield* Effect.forEach(
		payloads,
		(payload) => decodeEventJson(payload),
		{
			concurrency: 1
		}
	).pipe(
		Effect.mapError((cause) =>
			new CodexImageError({
				message: `Codex returned an invalid SSE event: ${
					encodeSafeIssue(formatSafeIssue(cause.issue))
				}`,
				cause: Option.some(cause)
			})
		)
	);

	const failed = Arr.findFirst(
		events,
		(event) =>
			event.type === 'error' || event.type === 'response.failed'
			|| event.type === 'response.incomplete'
	);
	if (Option.isSome(failed)) {
		return yield* Effect.fail(
			new CodexImageError({
				message: Match.value(failed.value.type).pipe(
					Match.when(
						'response.failed',
						() => failedResponseMessage(failed.value)
					),
					Match.when(
						'response.incomplete',
						() => 'Codex image generation was incomplete.'
					),
					Match.orElse(() => eventMessage(failed.value))
				),
				cause: Option.none()
			})
		);
	}

	const responseItems = pipe(
		events,
		Arr.filter((event) => event.type === 'response.completed'),
		Arr.flatMap((event) =>
			pipe(
				Option.fromNullishOr(event.response),
				Option.flatMap((response) => response.output),
				Option.getOrElse(() => [])
			)
		)
	);
	const outputItems = pipe(
		responseItems,
		Arr.appendAll(pipe(
			events,
			Arr.filter((event) => event.type === 'response.output_item.done'),
			Arr.flatMap((event) =>
				Option.toArray(Option.fromNullishOr(event.item))
			)
		))
	);
	const completedItems = Arr.filter(
		outputItems,
		(value) => value.type === 'image_generation_call'
	);
	yield* Effect.logInfo('Codex image response received').pipe(
		Effect.annotateLogs({
			imageModel,
			imageCalls: Arr.length(completedItems),
			completedResponseImages: Arr.length(Arr.filter(
				responseItems,
				(value) =>
					value.type === 'image_generation_call'
					&& Option.exists(
						Option.fromNullishOr(value.result),
						Str.isNonEmpty
					)
			)),
			imageCallsWithoutData: Arr.length(Arr.filter(
				completedItems,
				(value) =>
					!Option.exists(
						Option.fromNullishOr(value.result),
						Str.isNonEmpty
					)
			))
		})
	);
	const item = Arr.findFirst(
		completedItems,
		(value) =>
			Option.exists(Option.fromNullishOr(value.result), Str.isNonEmpty)
			&& !Option.exists(
				Option.fromNullishOr(value.status),
				(status) => status !== 'completed'
			)
	);
	if (Option.isNone(item)) {
		return yield* Effect.fail(
			new CodexImageError({
				message: Arr.match(completedItems, {
					onEmpty: () => 'Codex returned no image generation result.',
					onNonEmpty: (items) =>
						`Codex returned no usable image data (statuses: ${
							pipe(
								items,
								Arr.map((value) =>
									Option.getOrElse(
										Option.fromNullishOr(value.status),
										() => 'unspecified'
									)
								),
								Arr.dedupe,
								Arr.join(', ')
							)
						}).`
				}) + providerExplanation(outputItems),
				cause: Option.none()
			})
		);
	}

	const id = yield* Option.match(Option.fromNullishOr(item.value.id), {
		onNone: () =>
			Effect.fail(
				new CodexImageError({
					message: 'Codex returned an image without an identifier.',
					cause: Option.none()
				})
			),
		onSome: Effect.succeed
	});
	const base64 = yield* Option.match(
		Option.fromNullishOr(item.value.result),
		{
			onNone: () =>
				Effect.fail(
					new CodexImageError({
						message: 'Codex returned an image without image data.',
						cause: Option.none()
					})
				),
			onSome: Effect.succeed
		}
	);

	return new GeneratedImage({
		id,
		base64,
		revisedPrompt: Option.orElse(
			Option.fromNullishOr(item.value.revised_prompt),
			() => Option.fromNullishOr(item.value.revisedPrompt)
		)
	});
});

/** Reads the ChatGPT account identifier from a Codex OAuth access token. */
export const accountIdFromAccessToken = Effect.fn(
	'Codex.accountIdFromAccessToken'
)(function* (accessToken: Redacted.Redacted<string>) {
	const segments = Str.split('.')(Redacted.value(accessToken));
	const payload = Arr.get(segments, 1);
	const encoded = yield* Option.match(payload, {
		onNone: () =>
			Effect.fail(
				new InvalidAccessTokenError({
					message: 'The OpenAI OAuth access token is not a JWT.',
					cause: Option.none()
				})
			),
		onSome: Effect.succeed
	});
	const decoded = yield* Result.match(
		Encoding.decodeBase64UrlString(encoded),
		{
			onFailure: (cause) =>
				Effect.fail(
					new InvalidAccessTokenError({
						message:
							'The OpenAI OAuth token payload is not valid base64url.',
						cause: Option.some(cause)
					})
				),
			onSuccess: Effect.succeed
		}
	);
	const claims = yield* decodeClaimsJson(decoded).pipe(
		Effect.mapError((cause) =>
			new InvalidAccessTokenError({
				message: 'The OpenAI OAuth token payload is invalid.',
				cause: Option.some(cause)
			})
		)
	);
	return yield* pipe(
		claims['https://api.openai.com/auth'],
		Option.flatMap((auth) => auth.chatgpt_account_id),
		Option.match({
			onNone: () =>
				Effect.fail(
					new InvalidAccessTokenError({
						message:
							'The OpenAI OAuth token has no ChatGPT account identifier.',
						cause: Option.none()
					})
				),
			onSome: Effect.succeed
		})
	);
});

/** Builds the JSON body sent to the Codex Responses endpoint. */
export const buildCodexRequest = (options: RequestOptions): CodexRequest => {
	const reasoning = Match.value(options.thinking).pipe(
		Match.when('off', () => Option.none<ReasoningOptions>()),
		Match.orElse((effort) =>
			Option.some(new ReasoningOptions({ effort, summary: 'auto' }))
		)
	);
	return new CodexRequest({
		model: options.responseModel,
		store: false,
		stream: true,
		instructions:
			'You are an image generation dispatcher. Use the image_generation tool to create exactly the image requested by the user. Do not write code.',
		input: [new UserInput({ role: 'user', content: options.content })],
		text: new TextOptions({ verbosity: 'low' }),
		prompt_cache_key: options.sessionId,
		tool_choice: 'auto',
		parallel_tool_calls: true,
		tools: [
			new ImageTool({
				type: 'image_generation',
				background: options.background,
				model: imageModel,
				moderation: 'auto',
				output_compression: 100,
				output_format: options.outputFormat,
				quality: options.quality,
				size: options.size
			})
		],
		include: Option.map(reasoning, () => ['reasoning.encrypted_content']),
		reasoning
	});
};

export interface GenerateRequest {
	readonly accessToken: Redacted.Redacted<string>;
	readonly accountId: string;
	readonly request: CodexRequest;
	readonly sessionId: string;
}

/** Calls the Codex Responses API and extracts its generated image. */
export const generateWithCodex = Effect.fn('Codex.generate')(function* (
	input: GenerateRequest
) {
	const client = yield* HttpClient.HttpClient;
	const body = yield* encodeRequestJson(input.request).pipe(
		Effect.mapError((cause) =>
			new CodexImageError({
				message: 'Could not encode the Codex image request.',
				cause: Option.some(cause)
			})
		)
	);
	const request = HttpClientRequest.post(CODEX_RESPONSES_URL).pipe(
		HttpClientRequest.setHeaders({
			authorization: `Bearer ${Redacted.value(input.accessToken)}`,
			'chatgpt-account-id': input.accountId,
			originator: 'opencode-imagen',
			'openai-beta': 'responses=experimental',
			accept: 'text/event-stream',
			'content-type': 'application/json',
			session_id: input.sessionId,
			'x-client-request-id': input.sessionId,
			'user-agent': 'opencode-imagen'
		}),
		HttpClientRequest.bodyText(body, 'application/json')
	);
	const response = yield* client.execute(request).pipe(
		Effect.mapError((cause) =>
			new CodexImageError({
				message: 'The Codex image request could not be sent.',
				cause: Option.some(cause)
			})
		)
	);
	const responseBody = yield* response.text.pipe(
		Effect.mapError((cause) =>
			new CodexImageError({
				message: 'The Codex response body could not be read.',
				cause: Option.some(cause)
			})
		)
	);
	if (response.status < 200 || response.status >= 300) {
		const detail = pipe(
			Schema.decodeUnknownOption(Schema.fromJsonString(CodexHttpFailure))(
				responseBody
			),
			Option.flatMap((failure) => failure.error),
			Option.flatMap(failureDetail),
			Option.match({
				onNone: () => '',
				onSome: (message) => `: ${message}`
			})
		);
		return yield* Effect.fail(
			new CodexImageError({
				message:
					`Codex image request failed (${response.status})${detail}`,
				cause: Option.none()
			})
		);
	}
	return yield* parseCodexImageResponse(responseBody);
});

/** Creates a text item for the Codex request. */
export const inputText = (prompt: string): InputText =>
	new InputText({
		type: 'input_text',
		text: `Generate this image: ${prompt}`
	});

/** Creates an image-reference item for the Codex request. */
export const inputImage = (dataUrl: string): InputImage =>
	new InputImage({ type: 'input_image', image_url: dataUrl });
