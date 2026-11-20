import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Base64Url from 'effect/encoding/Base64Url';
import { HttpClient, HttpClientResponse } from 'effect/http';
import * as Match from 'effect/Match';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';

import {
	accountIdFromAccessToken,
	buildCodexRequest,
	generateWithCodex,
	inputText,
	parseCodexImageResponse,
	responseModel
} from '../src/codex.js';

const token = (payload: string): Redacted.Redacted<string> =>
	Redacted.make(`header.${Base64Url.encode(payload)}.signature`);

it('extracts the ChatGPT account ID from an OAuth token', () => {
	const accountId = accountIdFromAccessToken(
		token(
			'{"https://api.openai.com/auth":{"chatgpt_account_id":"account-123"}}'
		)
	);
	expect(accountId).toEqual(Option.some('account-123'));
});

it.effect('extracts an image from Codex SSE', () =>
	Effect.gen(function* () {
		const image = yield* parseCodexImageResponse(
			'data: {"type":"response.created","response":{"error":null}}\n\n'
				+ 'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","id":"image-1","result":"aGVsbG8=","revised_prompt":"A refined prompt"}}\n\n'
				+ 'data: [DONE]\n\n'
		);
		expect(image.id).toBe('image-1');
		expect(image.base64).toBe('aGVsbG8=');
		expect(Option.getOrElse(image.revisedPrompt, () => '')).toBe(
			'A refined prompt'
		);
	}));

it.effect('surfaces a failed Codex response', () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(
			parseCodexImageResponse(
				'data: {"type":"response.failed","response":{"error":{"message":"moderation rejected the prompt"}}}\n\n'
			)
		);
		expect(error.message).toBe('moderation rejected the prompt');
	}));

it.effect('reads final data from response.completed after a data-less item', () =>
	Effect.gen(function* () {
		const image = yield* parseCodexImageResponse(
			'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","id":"image-1","status":"completed","result":null}}\r\n\r\n'
				+ 'data: {"type":"response.completed","response":{"output":[{"type":"image_generation_call","id":"image-1","result":"ZmluYWw=","revised_prompt":"Final prompt"}]}}\r\n\r\n'
		);
		expect(image.id).toBe('image-1');
		expect(image.base64).toBe('ZmluYWw=');
		expect(image.revisedPrompt).toEqual(Option.some('Final prompt'));
	}));

it.effect('skips empty image items and prefers the completed response', () =>
	Effect.gen(function* () {
		const image = yield* parseCodexImageResponse(
			'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","id":"empty","result":""}}\n\n'
				+ 'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","id":"image-1","result":"aXRlbQ=="}}\n\n'
				+ 'data: {"type":"response.completed","response":{"output":[{"type":"image_generation_call","id":"image-1","result":"ZmluYWw="}]}}\n\n'
		);
		expect(image.base64).toBe('ZmluYWw=');
	}));

it.effect('accepts a later populated item when the first has no result', () =>
	Effect.gen(function* () {
		const image = yield* parseCodexImageResponse(
			'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","id":"empty"}}\n\n'
				+ 'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","id":"image-2","result":"aGVsbG8="}}\n\n'
		);
		expect(image.id).toBe('image-2');
	}));

it.effect('does not treat a partial image as the final result', () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(parseCodexImageResponse(
			'data: {"type":"response.image_generation_call.partial_image","partial_image_b64":"cGFydGlhbA=="}\n\n'
				+ 'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","id":"image-1","status":"failed","result":null}}\n\n'
		));
		expect(error.message).toBe(
			'Codex returned no usable image data (statuses: failed). The provider supplied no failure reason.'
		);
	}));

it.effect('rejects an incomplete response even if it contains an image', () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(parseCodexImageResponse(
			'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","id":"image-1","result":"aGVsbG8="}}\n\n'
				+ 'data: {"type":"response.incomplete","response":{"output":[]}}\n\n'
		));
		expect(error.message).toBe('Codex image generation was incomplete.');
	}));

it.effect('reports a structured provider error before dispatcher commentary', () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(parseCodexImageResponse(
			'data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"Sorry, that failed."}]},{"type":"image_generation_call","id":"failed","status":"failed","error":{"code":"rate_limit_exceeded","message":"Image generation limit reached."}}]}}\n\n'
		));
		expect(error.message).toContain(
			'Provider error: rate_limit_exceeded: Image generation limit reached.'
		);
		expect(error.message).not.toContain('Sorry');
	}));

it.effect('includes dispatcher refusal text when no provider error is supplied', () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(parseCodexImageResponse(
			'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","id":"failed","status":"failed"}}\n\n'
				+ 'data: {"type":"response.output_item.done","item":{"type":"message","content":[{"type":"refusal","refusal":"I cannot generate that exact image."}]}}\n\n'
		));
		expect(error.message).toContain(
			'Dispatcher message: I cannot generate that exact image.'
		);
	}));

it.effect('reports an invalid field path without exposing its data', () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(parseCodexImageResponse(
			'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","result":{"private":"sensitive-payload"}}}\n\n'
		));
		expect(error.message).toContain('result');
		expect(error.message).not.toContain('sensitive-payload');
	}));

it.effect('does not return image bytes from a failed call', () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(parseCodexImageResponse(
			'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","id":"failed","status":"failed","result":"cGFydGlhbA=="}}\n\n'
		));
		expect(error.message).toContain('no usable image data');
	}));

class ImageToolRequest
	extends Schema.Class<ImageToolRequest>('ImageToolRequest')({
		model: Schema.String,
		tools: Schema.Array(
			Schema.Struct({ model: Schema.String, quality: Schema.String })
		)
	})
{}

const sampleRequest = {
	url: 'https://chatgpt.com/backend-api/codex/responses' as const,
	accessToken: Redacted.make('test-token'),
	accountId: Option.some('account-test'),
	sessionId: 'session-test',
	request: buildCodexRequest({
		responseModel,
		sessionId: 'session-test',
		size: '1024x1024',
		quality: 'max',
		background: 'auto',
		outputFormat: 'jpeg',
		thinking: 'off',
		content: [inputText('A red mug')]
	})
};

it.effect('sends Flare in the image tool and decodes the final HTTP SSE result', () =>
	Effect.gen(function* () {
		const client = HttpClient.make((request) =>
			Effect.gen(function* () {
				expect(request.url).toBe(
					'https://chatgpt.com/backend-api/codex/responses'
				);
				expect(request.headers.authorization).toBe('Bearer test-token');
				expect(request.headers['chatgpt-account-id']).toBe(
					'account-test'
				);
				const serialized = yield* Match.value(request.body).pipe(
					Match.tag(
						'Uint8Array',
						(body) =>
							Effect.succeed(new TextDecoder().decode(body.body))
					),
					Match.orElse(() =>
						Effect.die('Expected a serialized JSON request')
					)
				);
				const body = yield* Schema.decodeUnknownEffect(
					Schema.fromJsonString(ImageToolRequest)
				)(serialized).pipe(Effect.orDie);
				expect(body.model).toBe('gpt-6.1-sol');
				expect(body.tools).toEqual([{
					model: 'gpt-image-2.5-flare',
					quality: 'max'
				}]);
				return HttpClientResponse.fromWeb(
					request,
					new Response(
						'data: {"type":"response.completed","response":{"output":[{"type":"image_generation_call","id":"image-http","result":"aGVsbG8="}]}}\n\n',
						{ headers: { 'content-type': 'text/event-stream' } }
					)
				);
			})
		);
		const image = yield* generateWithCodex(sampleRequest).pipe(
			Effect.provideService(HttpClient.HttpClient, client)
		);
		expect(image.id).toBe('image-http');
		expect(image.base64).toBe('aGVsbG8=');
	}));

it.effect('sends bearer authentication without an account header for encrypted claims', () =>
	Effect.gen(function* () {
		const client = HttpClient.make((request) =>
			Effect.sync(() => {
				expect(request.headers.authorization).toBe('Bearer test-token');
				expect(request.headers).not.toHaveProperty(
					'chatgpt-account-id'
				);
				expect(request.url).toBe('https://api.openai.com/v1/responses');
				return HttpClientResponse.fromWeb(
					request,
					new Response(
						'data: {"type":"response.completed","response":{"output":[{"type":"image_generation_call","id":"image-http","result":"aGVsbG8="}]}}\n\n',
						{ headers: { 'content-type': 'text/event-stream' } }
					)
				);
			})
		);
		const image = yield* generateWithCodex({
			...sampleRequest,
			url: 'https://api.openai.com/v1/responses',
			accountId: Option.none()
		}).pipe(Effect.provideService(HttpClient.HttpClient, client));
		expect(image.id).toBe('image-http');
	}));

it.effect('returns only bounded provider fields from an HTTP failure', () =>
	Effect.gen(function* () {
		const client = HttpClient.make((request) =>
			Effect.succeed(HttpClientResponse.fromWeb(
				request,
				new Response(
					'{"error":{"code":"rate_limit_exceeded","message":"Try later.","debug":"sensitive-debug"},"private":"sensitive-body"}',
					{ status: 429 }
				)
			))
		);
		const error = yield* generateWithCodex(sampleRequest).pipe(
			Effect.provideService(HttpClient.HttpClient, client),
			Effect.flip
		);
		expect(error.message).toBe(
			'Codex image request failed (429): rate_limit_exceeded: Try later.'
		);
	}));

it.effect('does not expose an unstructured HTTP error body', () =>
	Effect.gen(function* () {
		const client = HttpClient.make((request) =>
			Effect.succeed(HttpClientResponse.fromWeb(
				request,
				new Response('sensitive gateway diagnostics', { status: 502 })
			))
		);
		const error = yield* generateWithCodex(sampleRequest).pipe(
			Effect.provideService(HttpClient.HttpClient, client),
			Effect.flip
		);
		expect(error.message).toBe('Codex image request failed (502)');
	}));
