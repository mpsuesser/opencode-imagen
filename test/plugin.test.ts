import { expect, it } from '@effect/vitest';

import plugin, { ImagenPlugin } from '../src/index.js';

it('loads the complete plugin entrypoint with the supported SDK and Effect modules', () => {
	expect(plugin.id).toBe('opencode-imagen');
	expect(plugin).toBe(ImagenPlugin);
	expect(plugin.effect).toBeTypeOf('function');
});
