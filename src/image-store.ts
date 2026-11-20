import * as Arr from 'effect/Array';
import * as SecureRandom from 'effect/crypto/SecureRandom';
import * as Effect from 'effect/Effect';
import * as Base64 from 'effect/encoding/Base64';
import * as FileSystem from 'effect/FileSystem';
import { pipe } from 'effect/Function';
import * as Match from 'effect/Match';
import * as Option from 'effect/Option';
import * as Path from 'effect/Path';
import type * as Result from 'effect/Result';
import * as Str from 'effect/String';

import {
	type ImageOutputFormat,
	ImageWriteError,
	ReferenceImageError
} from './domain.js';

const extensionFor = (format: ImageOutputFormat): string =>
	Match.value(format).pipe(
		Match.when('jpeg', () => 'jpg'),
		Match.orElse((value) => value)
	);

/** Returns the MIME type used by a generated image format. */
export const mimeTypeFor = (format: ImageOutputFormat): string =>
	Match.value(format).pipe(
		Match.when('jpeg', () => 'image/jpeg'),
		Match.when('webp', () => 'image/webp'),
		Match.when('png', () => 'image/png'),
		Match.exhaustive
	);

const mimeTypeForReference = (path: string): string => {
	const extension = pipe(path, Str.toLowerCase, Str.split('.'), Arr.last);
	return pipe(
		extension,
		Option.match({
			onNone: () => 'application/octet-stream',
			onSome: (value) =>
				Match.value(value).pipe(
					Match.when('jpg', () => 'image/jpeg'),
					Match.when('jpeg', () => 'image/jpeg'),
					Match.when('webp', () => 'image/webp'),
					Match.when('gif', () => 'image/gif'),
					Match.when('png', () => 'image/png'),
					Match.orElse(() => 'application/octet-stream')
				)
		})
	);
};

/** Reads a local reference image and converts it to a data URL. */
export const readReferenceImage = Effect.fn('ImageStore.readReference')(
	function* (referencePath: string) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const resolved = path.resolve(referencePath);
		const bytes = yield* fs.readFile(resolved).pipe(
			Effect.mapError((cause) =>
				new ReferenceImageError({
					path: resolved,
					message: `Could not read reference image: ${resolved}`,
					cause
				})
			)
		);
		return `data:${mimeTypeForReference(resolved)};base64,${
			Base64.encode(bytes)
		}`;
	}
);

/** Resolves an output path, using `.opencode/generated-images` by default. */
export const resolveOutputPath = Effect.fn('ImageStore.resolveOutputPath')(
	function* (
		requestedPath: Option.Option<string>,
		imageId: string,
		format: ImageOutputFormat
	) {
		const path = yield* Path.Path;
		const defaultPath = path.join(
			'.opencode',
			'generated-images',
			`${imageId}.${extensionFor(format)}`
		);
		const selected = Option.getOrElse(requestedPath, () => defaultPath);
		const absolute = path.resolve(selected);
		return Str.isEmpty(path.extname(absolute))
			? path.join(absolute, `${imageId}.${extensionFor(format)}`)
			: absolute;
	}
);

/** Writes a generated base64 image and returns its absolute file path. */
export const writeGeneratedImage = Effect.fn('ImageStore.writeGenerated')(
	function* (outputPath: string, base64: string) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const bytes = yield* resultToEffect(Base64.decode(base64)).pipe(
			Effect.mapError((cause) =>
				new ImageWriteError({
					path: outputPath,
					message: 'Codex returned invalid base64 image data.',
					cause
				})
			)
		);
		yield* fs.makeDirectory(path.dirname(outputPath), { recursive: true })
			.pipe(
				Effect.mapError((cause) =>
					new ImageWriteError({
						path: outputPath,
						message:
							`Could not create the output directory for ${outputPath}.`,
						cause
					})
				)
			);
		yield* fs.writeFile(outputPath, bytes, { flag: 'wx' }).pipe(
			Effect.mapError((cause) =>
				new ImageWriteError({
					path: outputPath,
					message: `Could not write generated image: ${outputPath}`,
					cause
				})
			)
		);
		return outputPath;
	}
);

const resultToEffect = <A, E>(result: Result.Result<A, E>) =>
	Effect.fromResult(result);

/** Produces a collision-resistant request identifier. */
export const makeRequestId = Effect.fn('ImageStore.makeRequestId')(
	function* () {
		const random = yield* SecureRandom.SecureRandom;
		return yield* random.uuidV4();
	}
);
