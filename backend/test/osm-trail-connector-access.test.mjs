import test from 'node:test';
import assert from 'node:assert/strict';
import { assessOsmPedestrianConnectorAccess } from '../src/osm-trail-connector-access.mjs';

test('mode-specific affirmative foot values override generic access restrictions', () => {
  for (const foot of ['yes', 'permissive', 'designated', 'official']) {
    const assessment = assessOsmPedestrianConnectorAccess({
      highway: 'track',
      access: 'private',
      foot
    });
    assert.equal(assessment.status, 'allowed', foot);
    assert.equal(assessment.sourceTag, 'foot');
    assert.equal(assessment.sourceValue, foot);
    assert.equal(assessment.requiresManualReview, false);
  }
});

test('generic affirmative access is recognized only when no explicit foot tag exists', () => {
  for (const access of ['yes', 'permissive']) {
    const assessment = assessOsmPedestrianConnectorAccess({ highway: 'path', access });
    assert.equal(assessment.status, 'allowed', access);
    assert.equal(assessment.sourceTag, 'access');
  }

  const footNo = assessOsmPedestrianConnectorAccess({
    highway: 'path',
    access: 'yes',
    foot: 'no'
  });
  assert.equal(footNo.status, 'blocked');
  assert.equal(footNo.sourceTag, 'foot');
});

test('known explicit foot and general access restrictions are blocked', () => {
  for (const foot of ['no', 'private', 'destination', 'customers', 'permit']) {
    const assessment = assessOsmPedestrianConnectorAccess({ foot });
    assert.equal(assessment.status, 'blocked', foot);
    assert.equal(assessment.sourceTag, 'foot');
  }

  for (const access of ['no', 'private', 'destination', 'forestry', 'agricultural']) {
    const assessment = assessOsmPedestrianConnectorAccess({ access });
    assert.equal(assessment.status, 'blocked', access);
    assert.equal(assessment.sourceTag, 'access');
  }
});

test('missing and unsupported access values remain unconfirmed', () => {
  const cases = [
    { highway: 'track', name: 'Hodowlana' },
    { highway: 'footway', access: 'unknown' },
    { highway: 'track', foot: 'unknown', access: 'yes' },
    { highway: 'track', bicycle: 'yes' },
    {}
  ];

  for (const tags of cases) {
    const assessment = assessOsmPedestrianConnectorAccess(tags);
    assert.equal(assessment.status, 'unconfirmed', JSON.stringify(tags));
    assert.equal(assessment.requiresManualReview, true);
  }
});

test('conditional or directional access tags require manual assessment', () => {
  const cases = [
    { foot: 'yes', 'foot:conditional': 'no @ (Mo-Fr 08:00-18:00)' },
    { access: 'yes', 'access:conditional': 'private @ (night)' },
    { foot: 'yes', 'foot:backward': 'no' },
    { access: 'permissive', 'access:forward': 'no' }
  ];

  for (const tags of cases) {
    const assessment = assessOsmPedestrianConnectorAccess(tags);
    assert.equal(assessment.status, 'unconfirmed', JSON.stringify(tags));
    assert.equal(assessment.requiresManualReview, true);
  }
});

test('explicit unconditional foot prohibition remains blocked even when a conditional tag exists', () => {
  const assessment = assessOsmPedestrianConnectorAccess({
    foot: 'no',
    'foot:conditional': 'yes @ (Mo-Fr 09:00-17:00)'
  });
  assert.equal(assessment.status, 'blocked');
  assert.equal(assessment.sourceTag, 'foot');
});

test('assessment is metadata only and always explains its source', () => {
  for (const tags of [
    { foot: 'yes' },
    { access: 'private' },
    { highway: 'track' }
  ]) {
    const assessment = assessOsmPedestrianConnectorAccess(tags);
    assert.ok(['allowed', 'blocked', 'unconfirmed'].includes(assessment.status));
    assert.equal(typeof assessment.label, 'string');
    assert.equal(typeof assessment.reason, 'string');
    assert.ok(assessment.reason.length > 0);
    assert.ok(Object.hasOwn(assessment, 'sourceTag'));
    assert.ok(Object.hasOwn(assessment, 'sourceValue'));
  }
});
