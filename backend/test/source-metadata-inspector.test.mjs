import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { inspectSourceMetadata } from '../src/source-metadata-inspector.mjs';

async function makeJpeg(exif) {
  return sharp({
    create: {
      width: 320,
      height: 240,
      channels: 3,
      background: { r: 120, g: 145, b: 170 }
    }
  }).withExif(exif).jpeg().toBuffer();
}

test('detects GPS coordinates in source EXIF without returning their values', async () => {
  const input = await makeJpeg({
    IFD0: { Artist: 'Szlakownik test image' },
    IFD3: {
      GPSLatitudeRef: 'N',
      GPSLatitude: '50/1 50/1 3000/100',
      GPSLongitudeRef: 'E',
      GPSLongitude: '16/1 29/1 1500/100'
    }
  });

  const result = await inspectSourceMetadata(input, 'image/jpeg');
  assert.equal(result.exifPresent, true);
  assert.equal(result.gpsParseSucceeded, true);
  assert.equal(result.gpsCoordinatesPresent, true);
  assert.equal(result.mimeType, 'image/jpeg');
  assert.equal(result.width, 320);
  assert.equal(result.height, 240);
  assert.equal(Object.hasOwn(result, 'latitude'), false);
  assert.equal(Object.hasOwn(result, 'longitude'), false);
});

test('reports no GPS coordinates when source EXIF contains no GPS IFD', async () => {
  const input = await makeJpeg({
    IFD0: { Artist: 'Szlakownik no GPS test image' }
  });

  const result = await inspectSourceMetadata(input, 'image/jpeg');
  assert.equal(result.exifPresent, true);
  assert.equal(result.gpsParseSucceeded, true);
  assert.equal(result.gpsCoordinatesPresent, false);
});

test('reports absent EXIF when a source JPEG has no metadata', async () => {
  const input = await sharp({
    create: {
      width: 160,
      height: 120,
      channels: 3,
      background: { r: 80, g: 110, b: 140 }
    }
  }).jpeg().toBuffer();

  const result = await inspectSourceMetadata(input, 'image/jpeg');
  assert.equal(result.exifPresent, false);
  assert.equal(result.gpsParseSucceeded, true);
  assert.equal(result.gpsCoordinatesPresent, false);
});

test('rejects a declared MIME type that does not match the stored source', async () => {
  const input = await makeJpeg({ IFD0: { Artist: 'Test' } });
  await assert.rejects(inspectSourceMetadata(input, 'image/png'), /format does not match/);
});
