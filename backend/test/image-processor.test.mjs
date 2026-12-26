import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { ImageProcessingError, inspectProcessedImage, processPhotoImage } from '../src/image-processor.mjs';

test('creates display and thumbnail WebP variants without EXIF or other metadata', async () => {
  const input = await sharp({
    create: {
      width: 2400,
      height: 1200,
      channels: 3,
      background: { r: 35, g: 90, b: 145 }
    }
  })
    .withExif({
      IFD0: { Artist: 'Szlakownik test metadata' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '50/1 1/1 0/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '16/1 1/1 0/1'
      }
    })
    .jpeg()
    .toBuffer();

  const originalMetadata = await sharp(input).metadata();
  assert.ok(originalMetadata.exif, 'test input should contain EXIF');
  const originalInspection = await inspectProcessedImage(input);
  assert.equal(originalInspection.hasExif, true, 'inspection must detect source EXIF');

  const result = await processPhotoImage(input, 'image/jpeg');
  assert.equal(result.outputMimeType, 'image/webp');
  assert.equal(result.exifRemoved, true);
  assert.equal(result.source.format, 'jpeg');
  assert.equal(result.source.width, 2400);
  assert.equal(result.source.height, 1200);

  assert.equal(result.display.width, 1920);
  assert.equal(result.display.height, 960);
  assert.equal(result.thumbnail.width, 480);
  assert.equal(result.thumbnail.height, 240);

  for (const variant of [result.display, result.thumbnail]) {
    const metadata = await sharp(variant.buffer).metadata();
    assert.equal(metadata.format, 'webp');
    assert.equal(metadata.exif, undefined);
    assert.equal(metadata.iptc, undefined);
    assert.equal(metadata.xmp, undefined);
    assert.equal(metadata.icc, undefined);
    const inspection = await inspectProcessedImage(variant.buffer);
    assert.equal(inspection.hasExif, false);
    assert.equal(inspection.hasIptc, false);
    assert.equal(inspection.hasXmp, false);
    assert.equal(inspection.hasIcc, false);
    assert.equal(variant.byteSize, variant.buffer.length);
  }
});

test('accepts PNG and WebP based on actual image content', async () => {
  const base = sharp({
    create: {
      width: 320,
      height: 200,
      channels: 3,
      background: { r: 20, g: 150, b: 80 }
    }
  });

  const png = await base.clone().png().toBuffer();
  const webp = await base.clone().webp().toBuffer();

  const pngResult = await processPhotoImage(png, 'image/png');
  const webpResult = await processPhotoImage(webp, 'image/webp');

  assert.equal(pngResult.source.format, 'png');
  assert.equal(webpResult.source.format, 'webp');
  assert.ok(pngResult.display.byteSize > 0);
  assert.ok(webpResult.thumbnail.byteSize > 0);
});

test('rejects a declared MIME type that does not match the actual image', async () => {
  const input = await sharp({
    create: {
      width: 100,
      height: 100,
      channels: 3,
      background: { r: 0, g: 0, b: 0 }
    }
  }).jpeg().toBuffer();

  await assert.rejects(
    processPhotoImage(input, 'image/png'),
    error => error instanceof ImageProcessingError && /does not match/.test(error.message)
  );
});

test('rejects invalid image bytes', async () => {
  await assert.rejects(
    processPhotoImage(Buffer.from('not an image'), 'image/jpeg'),
    error => error instanceof ImageProcessingError && error.status === 422
  );
});

test('rejects images above the configured pixel limit', async () => {
  const input = await sharp({
    create: {
      width: 6000,
      height: 6000,
      channels: 3,
      background: { r: 0, g: 0, b: 0 }
    }
  }).png().toBuffer();

  await assert.rejects(
    processPhotoImage(input, 'image/png'),
    error => error instanceof ImageProcessingError && error.status === 422
  );
});
