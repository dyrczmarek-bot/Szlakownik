export const PHOTO_REPORT_REASONS = Object.freeze([
  'inappropriate',
  'incorrect_location',
  'privacy',
  'copyright',
  'spam',
  'other'
]);

const PHOTO_REPORT_TARGET_STATUSES = new Set(['reviewing', 'dismissed', 'actioned']);

export function normalizePhotoReport(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('Report must be an object.');
  }
  if (typeof input.reason !== 'string' || !PHOTO_REPORT_REASONS.includes(input.reason)) {
    throw new TypeError('A valid report reason is required.');
  }

  const detailsInput = input.details ?? '';
  if (typeof detailsInput !== 'string') {
    throw new TypeError('Report details must be text.');
  }
  const details = detailsInput.trim();
  if (details.length > 1000) {
    throw new RangeError('Report details cannot exceed 1000 characters.');
  }

  return { reason: input.reason, details: details || null };
}

export function normalizePhotoReportStatus(value) {
  if (typeof value !== 'string' || !PHOTO_REPORT_TARGET_STATUSES.has(value)) {
    throw new TypeError('A valid next report status is required.');
  }
  return value;
}

export function canTransitionPhotoReportStatus(current, next) {
  if (current === 'open') return PHOTO_REPORT_TARGET_STATUSES.has(next);
  if (current === 'reviewing') return next === 'dismissed' || next === 'actioned';
  return false;
}
