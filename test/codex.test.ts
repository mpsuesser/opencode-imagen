import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Encoding from 'effect/Encoding';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';

import {
	accountIdFromAccessToken,
	parseCodexImageResponse
} from '../src/codex.js';

const token = (payload: string): Redacted.Redacted<string> =>
	Redacted.make(`header.${Encoding.encodeBase64Url(payload)}.signature`);

it.effect('extracts the ChatGPT account ID from an OAuth token', () =>
	Effect.gen(function* () {
		const accountId = yield* accountIdFromAccessToken(
			token(
				'{"https://api.openai.com/auth":{"chatgpt_account_id":"account-123"}}'
			)
		);
		expect(accountId).toBe('account-123');
	}));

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
