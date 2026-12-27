import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhotoCaption } from '../src/photo-caption.mjs';

test('normalizes surrounding whitespace but preserves the actual description', () => {
  assert.equal(normalizePhotoCaption('  Widok na dolinę  '), 'Widok na dolinę');
});

test('allows an empty caption to clear a description', () => {
  assert.equal(normalizePhotoCaption('   '), '');
});

test('accepts a caption of exactly 240 characters', () => {
  assert.equal(normalizePhotoCaption('x'.repeat(240)).length, 240);
});

test('rejects a caption longer than 240 characters', () => {
  assert.throws(() => normalizePhotoCaption('x'.repeat(241)), /240 characters/);
});

test('rejects non-text caption values', () => {
  for (const value of [null, undefined, 12, {}, ['text']]) {
    assert.throws(() => normalizePhotoCaption(value), /must be text/);
  }
});
