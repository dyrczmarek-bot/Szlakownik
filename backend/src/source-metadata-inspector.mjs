import sharp from 'sharp';
import * as exifr from '@sitemark/exifr';

const MAX_SOURCE_BYTES = 50 * 1024 * 1024;

export async function inspectSourceMetadata(input, declaredMime) {
  if (!Buffer.isBuffer(input) || input.length === 0 || input.length > MAX_SOURCE_BYTES) {
    throw new TypeError('Source image buffer is empty, invalid or too large.');
  }

  const metadata = await sharp(input, {
    failOn: 'warning',
    limitInputPixels: 32_000_000,
    pages: 1
  }).metadata();

  const expectedMime = ({
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp'
  })[metadata.format];

  if (!expectedMime || expectedMime !== String(declaredMime || '').toLowerCase()) {
    throw new TypeError('Source image format does not match its stored MIME type.');
  }

  let gpsParseSucceeded = false;
  let gpsCoordinatesPresent = false;

  try {
    const tags = await exifr.parse(input);
    gpsParseSucceeded = true;
    gpsCoordinatesPresent = Number.isFinite(Number(tags?.latitude)) &&
      Number.isFinite(Number(tags?.longitude));
  } catch {
    gpsParseSucceeded = false;
  }

  return {
    format: metadata.format,
    mimeType: expectedMime,
    byteSize: input.length,
    width: Number(metadata.width || 0),
    height: Number(metadata.height || 0),
    exifPresent: Boolean(metadata.exif),
    iptcPresent: Boolean(metadata.iptc),
    xmpPresent: Boolean(metadata.xmp),
    iccPresent: Boolean(metadata.icc),
    gpsParseSucceeded,
    gpsCoordinatesPresent
  };
}
