import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOsmTrailNetwork } from '../src/osm-trail-network.mjs';
import { findOsmTrailPath } from '../src/osm-trail-pathfinder.mjs';

const point = (lon, lat) => ({ lon, lat });

function sampleNetwork() {
  const elements = [
    {
      type: 'relation', id: 100,
      members: [{ type: 'way', ref: 10, role: '' }, { type: 'way', ref: 11, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Szlak czerwony', colour: 'red' }
    },
    {
      type: 'relation', id: 200,
      members: [{ type: 'way', ref: 20, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Szlak niebieski', colour: 'blue' }
    },
    {
      type: 'relation', id: 300,
      members: [{ type: 'way', ref: 30, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Odległy szlak', colour: 'green' }
    },
    { type: 'way', id: 10, nodes: [1, 2, 3], geometry: [point(16, 50), point(16.001, 50), point(16.002, 50)] },
    { type: 'way', id: 11, nodes: [3, 4], geometry: [point(16.002, 50), point(16.003, 50)] },
    { type: 'way', id: 20, nodes: [4, 5], geometry: [point(16.003, 50), point(16.004, 50)] },
    { type: 'way', id: 30, nodes: [8, 9], geometry: [point(16.01, 50), point(16.011, 50)] }
  ];
  return buildOsmTrailNetwork(elements, '2027-01-01T12:00:00.000Z');
}

test('finds a continuous shortest path over selected route relations and their shared node', () => {
  const result = findOsmTrailPath(sampleNetwork(), {
    startNodeId: '1', endNodeId: '5', routeRelationIds: ['100', '200']
  });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.nodeIds, ['1', '2', '3', '4', '5']);
  assert.deepEqual(result.routeRelationIds, ['100', '200']);
  assert.equal(result.edges.length, 4);
  assert.equal(result.coordinates.length, 5);
  assert.ok(result.totalDistanceMeters > 0);
  assert.ok(result.totalDistanceMeters < 400);
});

test('does not silently switch to a route that was not selected', () => {
  const result = findOsmTrailPath(sampleNetwork(), {
    startNodeId: '1', endNodeId: '5', routeRelationIds: ['100']
  });
  assert.equal(result.status, 'unreachable');
});

test('does not invent a connection from geometric crossings', () => {
  const network = sampleNetwork();
  network.features.push({
    type: 'Feature',
    properties: { osmId: '400', memberWays: [{ wayId: '40', nodeIds: ['6', '7'] }] }
  });
  network.network.nodes.push(
    { id: '6', lon: 16.001, lat: 50.001 },
    { id: '7', lon: 16.002, lat: 49.999 }
  );
  const result = findOsmTrailPath(network, {
    startNodeId: '1', endNodeId: '7', routeRelationIds: ['100', '400']
  });
  assert.equal(result.status, 'unreachable');
});

test('merges route membership for the same physical OSM way segment', () => {
  const network = sampleNetwork();
  network.features.push({
    type: 'Feature',
    properties: { osmId: '201', memberWays: [{ wayId: '20', nodeIds: ['4', '5'] }] }
  });
  const result = findOsmTrailPath(network, {
    startNodeId: '1', endNodeId: '5', routeRelationIds: ['100', '200', '201']
  });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.edges.at(-1).routeRelationIds, ['200', '201']);
  assert.deepEqual(result.routeRelationIds, ['100', '200', '201']);
});

test('returns explicit validation statuses for missing route selection and nodes', () => {
  assert.equal(findOsmTrailPath(sampleNetwork(), {
    startNodeId: '1', endNodeId: '5', routeRelationIds: []
  }).status, 'invalid_selection');
  assert.equal(findOsmTrailPath(sampleNetwork(), {
    startNodeId: '1', endNodeId: '999', routeRelationIds: ['100']
  }).status, 'node_not_found');
});

test('handles identical start and end nodes without creating artificial distance', () => {
  const result = findOsmTrailPath(sampleNetwork(), {
    startNodeId: '1', endNodeId: '1', routeRelationIds: ['100']
  });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.nodeIds, ['1']);
  assert.deepEqual(result.coordinates, [[16, 50]]);
  assert.equal(result.edges.length, 0);
  assert.equal(result.totalDistanceMeters, 0);
});

test('excludes explicit foot and general private/no access unless foot explicitly allows passage', () => {
  const network = buildOsmTrailNetwork([
    {
      type: 'relation', id: 920,
      members: [{ type: 'way', ref: 92, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Odcinek z zakazem pieszym' }
    },
    {
      type: 'relation', id: 921,
      members: [{ type: 'way', ref: 93, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Odcinek prywatny' }
    },
    {
      type: 'relation', id: 922,
      members: [{ type: 'way', ref: 94, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Jawne dopuszczenie pieszych' }
    },
    { type: 'way', id: 92, nodes: [20, 21], geometry: [point(16.02, 50), point(16.021, 50)], tags: { foot: 'no' } },
    { type: 'way', id: 93, nodes: [22, 23], geometry: [point(16.03, 50), point(16.031, 50)], tags: { access: 'private' } },
    { type: 'way', id: 94, nodes: [24, 25], geometry: [point(16.04, 50), point(16.041, 50)], tags: { access: 'private', foot: 'yes' } }
  ]);

  const forbiddenFoot = findOsmTrailPath(network, {
    startNodeId: '20', endNodeId: '21', routeRelationIds: ['920']
  });
  assert.equal(forbiddenFoot.status, 'unreachable');
  assert.equal(forbiddenFoot.excludedRestrictedWayCount, 1);

  const forbiddenGeneral = findOsmTrailPath(network, {
    startNodeId: '22', endNodeId: '23', routeRelationIds: ['921']
  });
  assert.equal(forbiddenGeneral.status, 'unreachable');
  assert.equal(forbiddenGeneral.excludedRestrictedWayCount, 1);

  const explicitlyAllowedFoot = findOsmTrailPath(network, {
    startNodeId: '24', endNodeId: '25', routeRelationIds: ['922']
  });
  assert.equal(explicitlyAllowedFoot.status, 'ok');
  assert.equal(explicitlyAllowedFoot.excludedRestrictedWayCount, 0);
});

test('never bridges a missing geometry coordinate inside an OSM way', () => {
  const network = buildOsmTrailNetwork([
    {
      type: 'relation', id: 900,
      members: [{ type: 'way', ref: 90, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Przerwa geometrii' }
    },
    {
      type: 'way', id: 90, nodes: [91, 92, 93, 94, 95],
      geometry: [point(16, 50), point(16.001, 50), { lon: 'bad', lat: 50 }, point(16.003, 50), point(16.004, 50)]
    }
  ]);
  const result = findOsmTrailPath(network, {
    startNodeId: '92', endNodeId: '94', routeRelationIds: ['900']
  });
  assert.equal(result.status, 'unreachable');
});


test('excludes restrictive general and pedestrian-only access values unless foot explicitly overrides them', () => {
  const cases = [
    { access: 'no' },
    { access: 'private' },
    { access: 'destination' },
    { access: 'permit' },
    { access: 'customers' },
    { access: 'delivery' },
    { access: 'agricultural' },
    { access: 'forestry' },
    { access: 'military' },
    { access: 'yes', foot: 'no' },
    { access: 'yes', foot: 'private' },
    { access: 'yes', foot: 'destination' },
    { access: 'yes', foot: 'permit' },
    { access: 'yes', foot: 'customers' },
    { access: 'yes', foot: 'delivery' },
    { access: 'yes', foot: 'agricultural' },
    { access: 'yes', foot: 'forestry' },
    { access: 'yes', foot: 'military' }
  ];
  const elements = [];
  cases.forEach((access, index) => {
    const relationId = 1000 + index;
    const wayId = 2000 + index;
    const startNode = 3000 + index * 2;
    const endNode = startNode + 1;
    const lon = 16.1 + index * 0.001;
    elements.push(
      {
        type: 'relation', id: relationId,
        members: [{ type: 'way', ref: wayId, role: '' }],
        tags: { type: 'route', route: 'hiking', name: 'Ograniczony dostęp ' + relationId }
      },
      {
        type: 'way', id: wayId,
        nodes: [startNode, endNode],
        geometry: [point(lon, 50.84), point(lon + 0.0005, 50.84)],
        tags: {
          ...(access.access ? { access: access.access } : {}),
          ...(access.foot ? { foot: access.foot } : {})
        }
      }
    );
  });
  const network = buildOsmTrailNetwork(elements, 'test');

  cases.forEach((_, index) => {
    const relationId = String(1000 + index);
    const startNode = String(3000 + index * 2);
    const endNode = String(Number(startNode) + 1);
    const result = findOsmTrailPath(network, {
      startNodeId: startNode,
      endNodeId: endNode,
      routeRelationIds: [relationId]
    });
    assert.equal(result.status, 'unreachable', 'restricted value case ' + JSON.stringify(cases[index]));
    assert.equal(result.excludedRestrictedWayCount, 1);
  });

  const explicitlyAllowed = buildOsmTrailNetwork([
    {
      type: 'relation', id: 9000,
      members: [{ type: 'way', ref: 900, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Piesi jawnie dopuszczeni' }
    },
    {
      type: 'way', id: 900, nodes: [9001, 9002],
      geometry: [point(16.2, 50.84), point(16.201, 50.84)],
      tags: { access: 'forestry', foot: 'yes' }
    }
  ]);
  const allowedResult = findOsmTrailPath(explicitlyAllowed, {
    startNodeId: '9001', endNodeId: '9002', routeRelationIds: ['9000']
  });
  assert.equal(allowedResult.status, 'ok');
  assert.equal(allowedResult.excludedRestrictedWayCount, 0);
});


test('allows only recognized public foot overrides and rejects unknown explicit access tags', () => {
  const cases = [
    { access: 'no', foot: 'yes', allowed: true },
    { access: 'forestry', foot: 'permissive', allowed: true },
    { access: 'private', foot: 'designated', allowed: true },
    { access: 'private', foot: 'official', allowed: true },
    { access: 'permissive', allowed: true },
    { access: 'unknown', allowed: false },
    { access: 'yes', foot: 'unknown', allowed: false },
    { access: 'yes', foot: 'use_sidepath', allowed: false }
  ];
  const elements = [];
  cases.forEach((access, index) => {
    const relationId = 5000 + index;
    const wayId = 6000 + index;
    const startNode = 7000 + index * 2;
    const endNode = startNode + 1;
    const lon = 16.3 + index * 0.001;
    elements.push(
      {
        type: 'relation', id: relationId,
        members: [{ type: 'way', ref: wayId, role: '' }],
        tags: { type: 'route', route: 'hiking', name: 'Kontrola dostępu ' + relationId }
      },
      {
        type: 'way', id: wayId,
        nodes: [startNode, endNode],
        geometry: [point(lon, 50.84), point(lon + 0.0005, 50.84)],
        tags: {
          ...(access.access ? { access: access.access } : {}),
          ...(access.foot ? { foot: access.foot } : {})
        }
      }
    );
  });
  const network = buildOsmTrailNetwork(elements, 'test');

  cases.forEach((access, index) => {
    const startNode = String(7000 + index * 2);
    const result = findOsmTrailPath(network, {
      startNodeId: startNode,
      endNodeId: String(Number(startNode) + 1),
      routeRelationIds: [String(5000 + index)]
    });
    assert.equal(result.status === 'ok', access.allowed, JSON.stringify(access));
    if (!access.allowed) assert.equal(result.excludedRestrictedWayCount, 1);
  });
});


test('does not use diagnostic connector candidates in the selected-route pathfinder graph', () => {
  const network = buildOsmTrailNetwork([
    {
      type: 'relation', id: 970,
      members: [
        { type: 'way', ref: 971, role: '' },
        { type: 'way', ref: 972, role: '' }
      ],
      tags: { type: 'route', route: 'hiking', name: 'Szlak z luką' }
    },
    { type: 'way', id: 971, nodes: [1, 2], geometry: [point(16, 50), point(16.001, 50)] },
    { type: 'way', id: 972, nodes: [3, 4], geometry: [point(16.00105, 50), point(16.002, 50)] }
  ], 'test', [{
    id: '532491244',
    nodeIds: ['2', '3'],
    geometry: [point(16.001, 50), point(16.00105, 50)],
    tags: { highway: 'track', name: 'Hodowlana' }
  }]);
  assert.equal(network.diagnosticConnectors.length, 1);

  const result = findOsmTrailPath(network, {
    startNodeId: '2', endNodeId: '3', routeRelationIds: ['970']
  });
  assert.equal(result.status, 'unreachable');
});
