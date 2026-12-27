import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHOTO_REPORT_REASONS,
  normalizePhotoReport,
  normalizePhotoReportStatus,
  canTransitionPhotoReportStatus
} from '../src/photo-report.mjs';

test('photo reports accept only the documented reason codes', () => {
  for (const reason of PHOTO_REPORT_REASONS) {
    assert.deepEqual(normalizePhotoReport({ reason }), { reason, details: null });
  }
  assert.throws(() => normalizePhotoReport({ reason: 'made_up' }), /valid report reason/);
});

test('photo report details are trimmed and limited to 1000 characters', () => {
  assert.deepEqual(
    normalizePhotoReport({ reason: 'other', details: '  Please review this.  ' }),
    { reason: 'other', details: 'Please review this.' }
  );
  assert.equal(
    normalizePhotoReport({ reason: 'spam', details: '   ' }).details,
    null
  );
  assert.throws(() => normalizePhotoReport({ reason: 'other', details: 'x'.repeat(1001) }), /1000/);
  assert.throws(() => normalizePhotoReport({ reason: 'other', details: { text: 'not text' } }), /must be text/);
});

test('report status transitions are one-way and terminal states cannot be reopened', () => {
  assert.equal(normalizePhotoReportStatus('reviewing'), 'reviewing');
  assert.equal(normalizePhotoReportStatus('dismissed'), 'dismissed');
  assert.equal(normalizePhotoReportStatus('actioned'), 'actioned');
  assert.throws(() => normalizePhotoReportStatus('open'), /next report status/);

  assert.equal(canTransitionPhotoReportStatus('open', 'reviewing'), true);
  assert.equal(canTransitionPhotoReportStatus('open', 'dismissed'), true);
  assert.equal(canTransitionPhotoReportStatus('open', 'actioned'), true);
  assert.equal(canTransitionPhotoReportStatus('reviewing', 'dismissed'), true);
  assert.equal(canTransitionPhotoReportStatus('reviewing', 'actioned'), true);
  assert.equal(canTransitionPhotoReportStatus('reviewing', 'open'), false);
  assert.equal(canTransitionPhotoReportStatus('dismissed', 'reviewing'), false);
  assert.equal(canTransitionPhotoReportStatus('actioned', 'dismissed'), false);
});
