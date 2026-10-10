import type { Credential } from '@opencode-ai/schema/credential';
import * as Match from 'effect/Match';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';

import { accountIdFromAccessToken } from './codex.js';

/** Selects the Responses endpoint belonging to OpenCode's OAuth method. */
export const responsesUrlForMethod = (methodId: string):
	| 'https://api.openai.com/v1/responses'
	| 'https://chatgpt.com/backend-api/codex/responses' =>
	Match.value(methodId).pipe(
		Match.when(
			'chatgpt-token-sharing',
			() => 'https://api.openai.com/v1/responses' as const
		),
		Match.orElse(() =>
			'https://chatgpt.com/backend-api/codex/responses' as const
		)
	);

const decodeAccountId = Schema.decodeUnknownOption(
	Schema.NonEmptyString.check(Schema.isTrimmed())
);

/**
 * Uses OpenCode's resolved account selection before inspecting the access token.
 * OpenCode can obtain this ID from the ID token and retain it across refreshes;
 * the access token alone need not contain the ChatGPT account claim.
 */
export const accountIdFromCredential = (
	credential: Pick<Credential.OAuth, 'access' | 'metadata'>
): Option.Option<string> =>
	decodeAccountId(credential.metadata?.['accountID']).pipe(
		Option.orElse(() =>
			accountIdFromAccessToken(Redacted.make(credential.access))
		)
	);
