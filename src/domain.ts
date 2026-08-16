import * as Schema from 'effect/Schema';

export const ImageSize = Schema.Literals([
	'auto',
	'1024x1024',
	'1536x1024',
	'1024x1536'
]);
export type ImageSize = typeof ImageSize.Type;

export const ImageQuality = Schema.Literals(['auto', 'low', 'medium', 'high']);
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
	prompt: Schema.NonEmptyString.annotate({
		description: 'The image to generate.'
	}),
	size: Schema.optionalKey(ImageSize),
	quality: Schema.optionalKey(ImageQuality),
	background: Schema.optionalKey(ImageBackground),
	outputFormat: Schema.optionalKey(ImageOutputFormat),
	thinking: Schema.optionalKey(ThinkingEffort),
	referencePaths: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
	outputPath: Schema.optionalKey(Schema.NonEmptyString)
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
	imageModel: Schema.Literal('gpt-image-2')
}).annotate({ identifier: 'GenerateImageOutput' });
export type GenerateImageOutput = typeof GenerateImageOutput.Type;

/** OpenCode does not have an active OpenAI OAuth connection. */
export class MissingOpenAiConnectionError extends Schema.TaggedErrorClass<
	MissingOpenAiConnectionError
>()('MissingOpenAiConnectionError', {
	message: Schema.String
}) {}

/** The active OpenAI connection did not resolve to Codex OAuth credentials. */
export class InvalidOpenAiCredentialError extends Schema.TaggedErrorClass<
	InvalidOpenAiCredentialError
>()('InvalidOpenAiCredentialError', {
	message: Schema.String
}) {}

/** OpenCode failed while resolving the active OpenAI credential. */
export class CredentialResolutionError extends Schema.TaggedErrorClass<
	CredentialResolutionError
>()('CredentialResolutionError', {
	message: Schema.String,
	cause: Schema.Defect()
}) {}

/** The Codex access token was malformed or lacked an account identifier. */
export class InvalidAccessTokenError extends Schema.TaggedErrorClass<
	InvalidAccessTokenError
>()('InvalidAccessTokenError', {
	message: Schema.String,
	cause: Schema.OptionFromOptionalKey(Schema.Defect())
}) {}

/** The Codex image request failed or returned an invalid response. */
export class CodexImageError extends Schema.TaggedErrorClass<CodexImageError>()(
	'CodexImageError',
	{
		message: Schema.String,
		cause: Schema.OptionFromOptionalKey(Schema.Defect())
	}
) {}

/** A local reference image could not be read. */
export class ReferenceImageError extends Schema.TaggedErrorClass<
	ReferenceImageError
>()('ReferenceImageError', {
	path: Schema.String,
	message: Schema.String,
	cause: Schema.Defect()
}) {}

/** The generated image could not be written to disk. */
export class ImageWriteError extends Schema.TaggedErrorClass<ImageWriteError>()(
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
