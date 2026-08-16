import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Encoding from 'effect/Encoding';
import * as FileSystem from 'effect/FileSystem';
import * as Option from 'effect/Option';
import * as Path from 'effect/Path';

import { ImageWriteError } from '../src/domain.js';
import { resolveOutputPath, writeGeneratedImage } from '../src/image-store.js';

it.effect('uses the default OpenCode image directory', () =>
	Effect.gen(function* () {
		const path = yield* resolveOutputPath(
			Option.none(),
			'image-1',
			'png'
		);
		expect(path).toMatch(/\.opencode\/generated-images\/image-1\.png$/);
	}).pipe(Effect.provide(NodeServices.layer)));

it.effect('treats an extensionless output path as a directory', () =>
	Effect.gen(function* () {
		const path = yield* resolveOutputPath(
			Option.some('artifacts'),
			'image-2',
			'jpeg'
		);
		expect(path).toMatch(/artifacts\/image-2\.jpg$/);
	}).pipe(Effect.provide(NodeServices.layer)));

it.effect('does not overwrite an existing image', () =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const directory = yield* fs.makeTempDirectoryScoped();
		const outputPath = path.join(directory, 'image.png');
		yield* fs.writeFileString(outputPath, 'original');

		const error = yield* Effect.flip(
			writeGeneratedImage(
				outputPath,
				Encoding.encodeBase64('replacement')
			)
		);

		expect(error).toBeInstanceOf(ImageWriteError);
		expect(yield* fs.readFileString(outputPath)).toBe('original');
	}).pipe(Effect.provide(NodeServices.layer)));
