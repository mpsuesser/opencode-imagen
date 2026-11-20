import { expect, it } from '@effect/vitest';
import * as Option from 'effect/Option';
import * as R from 'effect/Record';

import { failureFrom } from '../src/claude/opencode-rpc.js';
import { ImagenRpc } from '../src/rpc.js';

it('exposes generation as the imagen.generate plugin RPC', () => {
	expect(ImagenRpc.id).toBe('imagen');
	expect(R.keys(ImagenRpc.methods)).toEqual(['generate']);
});

it('passes plugin failures through with their RPC type', () => {
	const error = failureFrom(
		'{"_tag":"RpcError","type":"imagen.failed","message":"Codex image request failed (400)","data":{"errorTag":"CodexImageError"}}',
		'HTTP 400 Bad Request'
	);
	expect(error.message).toBe('Codex image request failed (400)');
	expect(error.type).toEqual(Option.some('imagen.failed'));
});

it('explains how to fix an unregistered RPC', () => {
	const error = failureFrom(
		'{"_tag":"RpcError","type":"rpc.unavailable","message":"RPC is unavailable: imagen"}',
		''
	);
	expect(error.message).toContain('opencode-imagen');
	expect(error.type).toEqual(Option.some('rpc.unavailable'));
});

it('reports bounded raw output when OpenCode returns no JSON error', () => {
	const error = failureFrom('', 'connection refused');
	expect(error.message).toBe('OpenCode RPC call failed: connection refused');
	expect(error.type).toEqual(Option.none());
});
