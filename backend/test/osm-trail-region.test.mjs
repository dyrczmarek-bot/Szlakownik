import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOsmTrailNetwork } from '../src/osm-trail-network.mjs';
import { filterPedestrianTrailSnapshot, DOLNOSLASKIE_BOUNDS, SWIDNICA_PILOT_BOUNDS } from '../src/osm-trail-region.mjs';

const point = (lon, lat) => ({ lon, lat });

function makeSnapshot() {
  const elements = [
    {
      type: 'relation', id: 100,
      members: [{ type: 'way', ref: 10, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Szlak czerwony', colour: 'red' }
    },
    {
      type: 'relation', id: 200,
      members: [{ type: 'way', ref: 20, role: '' }],
      tags: { type: 'route', route: 'foot', name: 'Szlak niebieski', colour: 'blue' }
    },
    {
      type: 'relation', id: 300,
      members: [{ type: 'way', ref: 30, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Odległy szlak' }
    },
    { type: 'way', id: 10, nodes: [1, 2, 3], geometry: [point(16.48, 50.84), point(16.49, 50.84), point(16.5, 50.84)] },
    { type: 'way', id: 20, nodes: [3, 4], geometry: [point(16.5, 50.84), point(16.51, 50.84)] },
    { type: 'way', id: 30, nodes: [8, 9], geometry: [point(16.9, 51.4), point(16.91, 51.4)] }
  ];
  const network = buildOsmTrailNetwork(elements, '2027-01-01T22:00:00.000Z');
  return {
    schemaVersion: 1,
    region: 'Województwo dolnośląskie',
    license: 'ODbL 1.0',
    ...network
  };
}

test('returns only route relations whose member geometry overlaps the visible area', () => {
  const snapshot = makeSnapshot();
  const result = filterPedestrianTrailSnapshot(snapshot, {
    west: 16.485, south: 50.83, east: 16.515, north: 50.85
  });
  assert.equal(result.featureCount, 2);
  assert.deepEqual(result.features.map(feature => feature.properties.osmId), ['100', '200']);
  assert.deepEqual(result.network.nodes.map(node => node.id), ['2', '3', '4']);
  assert.deepEqual(result.features[0].properties.memberWays[0].nodeIds, [null, '2', '3']);
  assert.equal(result.switchPointCount, 1);
  assert.equal(result.network.switchPoints[0].nodeId, '3');
});

test('detects a segment crossing the viewport even when both endpoints are outside', () => {
  const snapshot = {
    schemaVersion: 1,
    features: [{
      type: 'Feature',
      geometry: { type: 'MultiLineString', coordinates: [[[16.4, 50.8], [16.6, 51.0]]] },
      properties: { osmId: '900', memberWays: [{ wayId: '90', nodeIds: ['91', '92'] }] }
    }],
    network: {
      nodes: [{ id: '91', lon: 16.4, lat: 50.8 }, { id: '92', lon: 16.6, lat: 51.0 }],
      switchPoints: []
    }
  };
  const result = filterPedestrianTrailSnapshot(snapshot, {
    west: 16.49, south: 50.89, east: 16.51, north: 50.91
  });
  // A geometric crossing with no OSM vertices inside the view is displayed as no routable edge.
  assert.equal(result.featureCount, 0);
  assert.equal(result.network.nodes.length, 0);
});

test('clips OSM way sequences to edges whose two nodes are inside the pilot bounds', () => {
  const snapshot = {
    schemaVersion: 1,
    features: [{
      type: 'Feature',
      geometry: { type: 'MultiLineString', coordinates: [[
        [16.2, 50.8], [16.4, 50.8], [16.9, 50.8], [17.1, 50.8]
      ]] },
      properties: {
        osmId: '901',
        memberWays: [{ wayId: '91', nodeIds: ['101', '102', '103', '104'] }]
      }
    }],
    network: {
      nodes: [
        { id: '101', lon: 16.2, lat: 50.8 },
        { id: '102', lon: 16.4, lat: 50.8 },
        { id: '103', lon: 16.9, lat: 50.8 },
        { id: '104', lon: 17.1, lat: 50.8 }
      ],
      switchPoints: []
    }
  };
  const result = filterPedestrianTrailSnapshot(snapshot, {
    west: 16.15, south: 50.6, east: 16.85, north: 51.1
  });
  assert.equal(result.featureCount, 1);
  assert.deepEqual(result.network.nodes.map(node => node.id), ['101', '102']);
  assert.deepEqual(result.features[0].properties.memberWays[0].nodeIds, ['101', '102', null, null]);
  assert.deepEqual(result.features[0].geometry.coordinates, [[[16.2, 50.8], [16.4, 50.8]]]);
});

test('rejects malformed snapshot and invalid bounds', () => {
  assert.throws(() => filterPedestrianTrailSnapshot(null, {
    west: 16, south: 50, east: 16.1, north: 50.1
  }), /Invalid regional pedestrian trail snapshot/);
  assert.throws(() => filterPedestrianTrailSnapshot(makeSnapshot(), {
    west: 16.1, south: 50, east: 16, north: 50.1
  }), /Invalid map bounds/);
});

test('Świdnica pilot window is bounded and includes the local test area', () => {
  assert.ok(16.49 >= SWIDNICA_PILOT_BOUNDS.west && 16.49 <= SWIDNICA_PILOT_BOUNDS.east);
  assert.ok(50.84 >= SWIDNICA_PILOT_BOUNDS.south && 50.84 <= SWIDNICA_PILOT_BOUNDS.north);
  assert.ok(15.0 < SWIDNICA_PILOT_BOUNDS.west);
  assert.ok(17.0 > SWIDNICA_PILOT_BOUNDS.east);
});

test('Dolnośląskie coverage includes Świdnica but excludes remote Poland areas', () => {
  assert.ok(16.49 >= DOLNOSLASKIE_BOUNDS.west && 16.49 <= DOLNOSLASKIE_BOUNDS.east);
  assert.ok(50.84 >= DOLNOSLASKIE_BOUNDS.south && 50.84 <= DOLNOSLASKIE_BOUNDS.north);
  assert.ok(19.0 > DOLNOSLASKIE_BOUNDS.east);
});


test('returns only connector diagnostics whose relation and both exact endpoint nodes remain in view', () => {
  const snapshot = makeSnapshot();
  snapshot.diagnosticConnectors = [{
    id: 'connector/100/10/20/532491244/2/3',
    relationId: '100',
    fromNodeId: '2',
    toNodeId: '3',
    connectorWayId: '532491244',
    segmentCoordinates: [[16.49, 50.84], [16.5, 50.84]],
    connectorWayTags: { highway: 'track', name: 'Hodowlana' }
  }];

  const full = filterPedestrianTrailSnapshot(snapshot, {
    west: 16.485, south: 50.83, east: 16.515, north: 50.85
  });
  assert.equal(full.diagnosticConnectors.length, 1);
  assert.equal(full.diagnosticConnectors[0].connectorWayId, '532491244');

  const partial = filterPedestrianTrailSnapshot(snapshot, {
    west: 16.485, south: 50.83, east: 16.495, north: 50.85
  });
  assert.equal(partial.featureCount, 1);
  assert.equal(partial.diagnosticConnectors.length, 0,
    'a connector is not exposed when one of its exact OSM endpoint nodes is outside the visible graph');
});
