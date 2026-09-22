import * as Schema from 'effect/Schema';

/** Image tool model verified against OpenAI's model catalog. */
export const imageModel = 'gpt-image-2.5-flare';

export const ImageSize = Schema.Literals([
	'auto',
	'1024x1024',
	'1536x1024',
	'1024x1536'
]);
export type ImageSize = typeof ImageSize.Type;

export const ImageQuality = Schema.Literals([
	'auto',
	'low',
	'medium',
	'high',
	'xhigh',
	'max'
]);
export type ImageQuality = typeof ImageQuality.Type;

export const ImageBackground = Schema.Literals([
	'auto',
	'opaque',
	'transparent'
]);
export type ImageBackground = typeof ImageBackground.Type;

export const ImageOutputFormat = Schema.Literals(['png', 'webp', 'jpeg']);
export type ImageOutputFormat = typeof ImageOutputFormat.Type;

export const ThinkingEffort = Schema.Literals([
	'off',
	'minimal',
	'low',
	'medium',
	'high'
]);
export type ThinkingEffort = typeof ThinkingEffort.Type;

/** Input accepted by the `imagen` tool. */
export const GenerateImageInput = Schema.Struct({
	prompt: Schema.String.annotate({
		description: 'The image to generate.'
	}),
	size: Schema.optionalKey(ImageSize),
	quality: Schema.optionalKey(ImageQuality),
	background: Schema.optionalKey(ImageBackground),
	outputFormat: Schema.optionalKey(ImageOutputFormat),
	thinking: Schema.optionalKey(ThinkingEffort),
	referencePaths: Schema.optionalKey(Schema.Array(Schema.String)),
	outputPath: Schema.optionalKey(Schema.String)
}).annotate({ identifier: 'GenerateImageInput' });
export type GenerateImageInput = typeof GenerateImageInput.Type;

/** Structured result returned by the `imagen` tool. */
export const GenerateImageOutput = Schema.Struct({
	imageId: Schema.String,
	savedPath: Schema.String,
	mimeType: Schema.String,
	revisedPrompt: Schema.optionalKey(Schema.String),
	provider: Schema.Literal('openai'),
	responseModel: Schema.String,
	imageModel: Schema.Literal(imageModel)
}).annotate({ identifier: 'GenerateImageOutput' });
export type GenerateImageOutput = typeof GenerateImageOutput.Type;

/** OpenCode does not have an active OpenAI OAuth connection. */
export class MissingOpenAiConnectionError extends Schema.TaggedError<
	MissingOpenAiConnectionError
>()('MissingOpenAiConnectionError', {
	message: Schema.String
}) {}

/** The active OpenAI connection did not resolve to Codex OAuth credentials. */
export class InvalidOpenAiCredentialError extends Schema.TaggedError<
	InvalidOpenAiCredentialError
>()('InvalidOpenAiCredentialError', {
	message: Schema.String
}) {}

/** OpenCode failed while resolving the active OpenAI credential. */
export class CredentialResolutionError extends Schema.TaggedError<
	CredentialResolutionError
>()('CredentialResolutionError', {
	message: Schema.String,
	cause: Schema.Defect()
}) {}

/** The Codex access token was malformed or lacked an account identifier. */
export class InvalidAccessTokenError extends Schema.TaggedError<
	InvalidAccessTokenError
>()('InvalidAccessTokenError', {
	message: Schema.String,
	cause: Schema.OptionFromOptionalKey(Schema.Defect())
}) {}

/** The Codex image request failed or returned an invalid response. */
export class CodexImageError extends Schema.TaggedError<CodexImageError>()(
	'CodexImageError',
	{
		message: Schema.String,
		cause: Schema.OptionFromOptionalKey(Schema.Defect())
	}
) {}

/** A local reference image could not be read. */
export class ReferenceImageError extends Schema.TaggedError<
	ReferenceImageError
>()('ReferenceImageError', {
	path: Schema.String,
	message: Schema.String,
	cause: Schema.Defect()
}) {}

/** The generated image could not be written to disk. */
export class ImageWriteError extends Schema.TaggedError<ImageWriteError>()(
	'ImageWriteError',
	{
		path: Schema.String,
		message: Schema.String,
		cause: Schema.Defect()
	}
) {}

export type ImagenError =
	| MissingOpenAiConnectionError
	| InvalidOpenAiCredentialError
	| CredentialResolutionError
	| InvalidAccessTokenError
	| CodexImageError
	| ReferenceImageError
	| ImageWriteError;
