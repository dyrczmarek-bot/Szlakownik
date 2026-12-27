export function normalizePhotoCaption(value) {
  if (typeof value !== 'string') {
    throw new TypeError('Caption must be text.');
  }
  const caption = value.trim();
  if (caption.length > 240) {
    throw new RangeError('Caption cannot exceed 240 characters.');
  }
  return caption;
}
