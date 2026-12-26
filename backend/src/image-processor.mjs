import sharp from 'sharp';

const MAX_INPUT_BYTES = 50 * 1024 * 1024;
const MAX_INPUT_PIXELS = 32_000_000;
const ALLOWED_FORMATS = new Map([
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp']
]);

export class ImageProcessingError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.name = 'ImageProcessingError';
    this.status = status;
  }
}

function createSharp(input) {
  return sharp(input, {
    failOn: 'warning',
    limitInputPixels: MAX_INPUT_PIXELS,
    limitInputChannels: 4,
    pages: 1
  });
}

async function makeVariant(input, maxEdge, quality) {
  const { data, info } = await createSharp(input)
    .rotate()
    .resize({
      width: maxEdge,
      height: maxEdge,
      fit: 'inside',
      withoutEnlargement: true
    })
    .webp({ quality, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  if (!Buffer.isBuffer(data) || data.length === 0 ||
      info.format !== 'webp' || !info.width || !info.height) {
    throw new ImageProcessingError('The image processor could not create a valid WebP image.');
  }

  return {
    buffer: data,
    width: info.width,
    height: info.height,
    byteSize: data.length
  };
}

export async function inspectProcessedImage(input) {
  if (!Buffer.isBuffer(input) || input.length === 0) {
    throw new ImageProcessingError('The processed image is empty or invalid.', 500);
  }

  let metadata;
  try {
    metadata = await createSharp(input).metadata();
  } catch {
    throw new ImageProcessingError('The processed image could not be decoded.', 500);
  }

  return {
    format: metadata.format || null,
    width: Number(metadata.width || 0),
    height: Number(metadata.height || 0),
    hasExif: Boolean(metadata.exif),
    hasIptc: Boolean(metadata.iptc),
    hasXmp: Boolean(metadata.xmp),
    hasIcc: Boolean(metadata.icc)
  };
}

async function assertNoMetadata(variant) {
  const metadata = await inspectProcessedImage(variant.buffer);
  if (metadata.hasExif || metadata.hasIptc || metadata.hasXmp || metadata.hasIcc) {
    throw new ImageProcessingError('The processed image still contains embedded metadata.', 500);
  }
  if (metadata.format !== 'webp') {
    throw new ImageProcessingError('The processed image is not WebP.', 500);
  }
}

export async function processPhotoImage(input, declaredMime) {
  if (!Buffer.isBuffer(input) || input.length === 0) {
    throw new ImageProcessingError('The uploaded file is empty or invalid.');
  }
  if (input.length > MAX_INPUT_BYTES) {
    throw new ImageProcessingError('The uploaded image exceeds the 50 MB limit.', 413);
  }

  const normalizedMime = String(declaredMime || '').toLowerCase().split(';')[0].trim();
  let metadata;
  try {
    metadata = await createSharp(input).metadata();
  } catch {
    throw new ImageProcessingError('The uploaded file is not a valid image or is damaged.');
  }

  const actualMime = ALLOWED_FORMATS.get(metadata.format);
  if (!actualMime || actualMime !== normalizedMime) {
    throw new ImageProcessingError('The image content does not match the declared JPEG, PNG or WebP type.');
  }

  const width = Number(metadata.width);
  const height = Number(metadata.height);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width <= 0 || height <= 0 || width * height > MAX_INPUT_PIXELS) {
    throw new ImageProcessingError('The image dimensions are invalid or exceed the 32-megapixel processing limit.');
  }
  if (Number(metadata.pages || 1) > 1) {
    throw new ImageProcessingError('Animated images are not supported. Upload a single-frame photograph.');
  }

  let display;
  let thumbnail;
  try {
    display = await makeVariant(input, 1920, 82);
    thumbnail = await makeVariant(input, 480, 76);
    await Promise.all([assertNoMetadata(display), assertNoMetadata(thumbnail)]);
  } catch (error) {
    if (error instanceof ImageProcessingError) throw error;
    throw new ImageProcessingError('The image could not be processed safely.');
  }

  return {
    source: {
      format: metadata.format,
      width,
      height
    },
    display,
    thumbnail,
    outputMimeType: 'image/webp',
    exifRemoved: true
  };
}
