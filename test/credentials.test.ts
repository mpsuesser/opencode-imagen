import { expect, it } from '@effect/vitest';
import * as Base64Url from 'effect/encoding/Base64Url';
import * as Option from 'effect/Option';

import {
	accountIdFromCredential,
	responsesUrlForMethod
} from '../src/credentials.js';

it('routes token-sharing OAuth to the public Responses API', () => {
	expect(responsesUrlForMethod('chatgpt-token-sharing')).toBe(
		'https://api.openai.com/v1/responses'
	);
});

it.each(['chatgpt-browser', 'chatgpt-headless'])(
	'routes legacy %s OAuth to Codex',
	(method) => {
		expect(responsesUrlForMethod(method)).toBe(
			'https://chatgpt.com/backend-api/codex/responses'
		);
	}
);

const token = (claims: string) =>
	`header.${Base64Url.encode(claims)}.signature`;
const access = token(
	'{"https://api.openai.com/auth":{"chatgpt_account_id":"token-account"}}'
);

it('uses the resolved account when the access token has no account claim', () => {
	expect(accountIdFromCredential({
		access: token('{"sub":"user"}'),
		metadata: { accountID: 'resolved-account' }
	})).toEqual(Option.some('resolved-account'));
});

it('prefers the resolved account selection over a different token claim', () => {
	expect(accountIdFromCredential({
		access,
		metadata: { accountID: 'selected-workspace' }
	})).toEqual(Option.some('selected-workspace'));
});

it('does not require a JWT when OpenCode already resolved the account', () => {
	expect(accountIdFromCredential({
		access: 'opaque-access-token',
		metadata: { accountID: 'resolved-account' }
	})).toEqual(Option.some('resolved-account'));
});

it.each([undefined, {}, { accountID: '' }, { accountID: 42 }])(
	'falls back to the token without usable account metadata: %j',
	(metadata) => {
		expect(accountIdFromCredential({ access, metadata })).toEqual(
			Option.some('token-account')
		);
	}
);

it('accepts encrypted auth claims without inventing an account identifier', () => {
	expect(accountIdFromCredential({
		access: token(
			'{"https://api.openai.com/auth":{"per_user_salt":"salt","encrypted_auth_metadata":"opaque"}}'
		),
		metadata: { clientID: 'client', scopes: ['openid'] }
	})).toEqual(Option.none());
});

it.each(['opaque-token', 'header.%%%.signature', token('not-json')])(
	'leaves opaque credentials to provider authentication: %s',
	(opaqueAccess) => {
		expect(accountIdFromCredential({ access: opaqueAccess })).toEqual(
			Option.none()
		);
	}
);
