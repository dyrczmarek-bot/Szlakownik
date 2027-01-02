import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOsmTrailNetwork } from '../src/osm-trail-network.mjs';

const point = (lon, lat) => ({ lon, lat });

test('builds switch points only from shared OSM node IDs across distinct pedestrian route relations', () => {
  const elements = [
    {
      type: 'relation', id: 100, timestamp: '2026-12-30T12:00:00Z', version: 4,
      members: [
        { type: 'way', ref: 10, role: '' },
        { type: 'way', ref: 11, role: '' }
      ],
      tags: { type: 'route', route: 'hiking', name: 'Szlak czerwony', ref: 'R-1', colour: 'red' }
    },
    {
      type: 'relation', id: 200,
      members: [{ type: 'way', ref: 20, role: 'backward' }],
      tags: { type: 'route', route: 'foot', name: 'Szlak niebieski', colour: 'blue' }
    },
    {
      type: 'relation', id: 300,
      members: [{ type: 'way', ref: 30, role: '' }],
      tags: { type: 'route', route: 'walking', name: 'Szlak zielony', colour: 'green' }
    },
    {
      type: 'relation', id: 400,
      members: [{ type: 'way', ref: 40, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Linia krzyżująca się tylko geometrycznie', colour: 'yellow' }
    },
    { type: 'way', id: 10, nodes: [1, 2], geometry: [point(16, 50), point(16.01, 50.01)] },
    { type: 'way', id: 11, nodes: [2, 3], geometry: [point(16.01, 50.01), point(16.02, 50.02)] },
    { type: 'way', id: 20, nodes: [3, 4], geometry: [point(16.02, 50.02), point(16.03, 50.03)] },
    { type: 'way', id: 30, nodes: [4, 5], geometry: [point(16.03, 50.03), point(16.04, 50.04)] },
    // This way crosses another line geometrically but has no shared OSM node ID.
    { type: 'way', id: 40, nodes: [6, 7], geometry: [point(16, 50.02), point(16.02, 50)] }
  ];

  const result = buildOsmTrailNetwork(elements, '2027-01-01T12:00:00.000Z');
  assert.equal(result.routeRelationCount, 4);
  assert.equal(result.featureCount, 4);
  assert.equal(result.graphNodeCount, 7);
  assert.equal(result.switchPointCount, 2);
  assert.deepEqual(result.network.switchPoints.map(item => item.nodeId), ['3', '4']);
  assert.equal(result.network.nodes.length, 7);

  const atNode3 = result.network.switchPoints.find(item => item.nodeId === '3');
  assert.deepEqual(atNode3.routes.map(route => route.osmId), ['100', '200']);
  assert.deepEqual(atNode3.routes.map(route => route.colour), ['red', 'blue']);

  const red = result.features.find(feature => feature.properties.osmId === '100');
  assert.equal(red.properties.memberWayCount, 2);
  assert.deepEqual(red.properties.memberWays[0].nodeIds, ['1', '2']);
  assert.deepEqual(red.properties.memberWays[1].nodeIds, ['2', '3']);

  const blue = result.features.find(feature => feature.properties.osmId === '200');
  assert.deepEqual(blue.geometry.coordinates[0], [[16.03, 50.03], [16.02, 50.02]]);
  assert.deepEqual(blue.properties.memberWays[0].nodeIds, ['4', '3']);
});

test('counts relations without geometry and members whose node references are unavailable', () => {
  const elements = [
    {
      type: 'relation', id: 500,
      members: [{ type: 'way', ref: 50, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Bez węzłów' }
    },
    {
      type: 'relation', id: 501,
      members: [{ type: 'way', ref: 51, role: '' }],
      tags: { type: 'route', route: 'foot', name: 'Brak referencji węzłów' }
    },
    { type: 'way', id: 51, nodes: [1], geometry: [point(16, 50), point(16.01, 50.01)] }
  ];

  const result = buildOsmTrailNetwork(elements, 'acquired');
  assert.equal(result.routeRelationCount, 2);
  assert.equal(result.relationsWithoutGeometry, 1);
  assert.equal(result.memberWaysWithoutNodeRefs, 1);
  assert.equal(result.featureCount, 1);
  assert.equal(result.graphNodeCount, 0);
  assert.equal(result.switchPointCount, 0);
});

test('does not include equestrian routes, route masters, or unrelated relations', () => {
  const elements = [
    { type: 'relation', id: 1, members: [], tags: { type: 'route', route: 'horse' } },
    { type: 'relation', id: 2, members: [], tags: { type: 'superroute', route: 'hiking' } },
    { type: 'relation', id: 3, members: [], tags: { type: 'route', route: 'bus' } }
  ];

  const result = buildOsmTrailNetwork(elements);
  assert.equal(result.routeRelationCount, 0);
  assert.equal(result.featureCount, 0);
  assert.equal(result.graphNodeCount, 0);
  assert.equal(result.switchPointCount, 0);
});

test('rejects malformed Overpass payload shape', () => {
  assert.throws(() => buildOsmTrailNetwork(null), /must be an array/);
});


test('does not coerce missing OSM coordinates to zero or create a false graph node', () => {
  const elements = [
    {
      type: 'relation', id: 700,
      members: [{ type: 'way', ref: 70, role: '' }],
      tags: { type: 'route', route: 'hiking', name: 'Brak współrzędnej' }
    },
    {
      type: 'way', id: 70, nodes: [701, 702, 703],
      geometry: [{ lon: null, lat: null }, point(16.02, 50.02), point(16.021, 50.021)]
    }
  ];
  const result = buildOsmTrailNetwork(elements, 'acquired');
  assert.equal(result.graphNodeCount, 2);
  assert.deepEqual(result.network.nodes, [
    { id: '702', lon: 16.02, lat: 50.02 },
    { id: '703', lon: 16.021, lat: 50.021 }
  ]);
  assert.equal(result.features[0].properties.memberWays[0].nodeIds[0], null);
});


test('stores only allowlisted pedestrian relation tags and excludes personal or arbitrary contact fields', () => {
  const result = buildOsmTrailNetwork([
    {
      type: 'relation', id: 700,
      members: [{ type: 'way', ref: 70, role: '' }],
      tags: {
        type: 'route', route: 'hiking', name: 'Szlak testowy', ref: 'R-9',
        network: 'rwn', colour: 'red', operator: 'Jan Kowalski',
        'contact:email': 'personal@example.test', phone: '+48123456789',
        description: 'Private note', website: 'https://example.test/private'
      }
    },
    { type: 'way', id: 70, nodes: [701, 702], geometry: [point(16.49, 50.84), point(16.50, 50.85)], tags: { foot: 'yes', access: 'yes', contact: 'personal', email: 'personal@example.test' } }
  ]);
  const feature = result.features[0];
  assert.deepEqual(feature.properties.tags, {
    type: 'route', route: 'hiking', name: 'Szlak testowy', ref: 'R-9',
    network: 'rwn', colour: 'red'
  });
  assert.equal(feature.properties.operator, undefined);
  const serialized = JSON.stringify(result);
  assert.doesNotMatch(serialized, /personal@example\.test|Jan Kowalski|Private note|example\.test\/private/);
});


test('finds an exact OSM diagnostic connector edge between consecutive relation members without adding it to the route graph', () => {
  const elements = [
    {
      type: 'relation', id: 950,
      members: [
        { type: 'way', ref: 951, role: '' },
        { type: 'way', ref: 952, role: '' }
      ],
      tags: { type: 'route', route: 'hiking', name: 'Szlak testowy', colour: 'green' }
    },
    { type: 'way', id: 951, nodes: [1, 2], geometry: [point(16, 50), point(16.001, 50)] },
    { type: 'way', id: 952, nodes: [3, 4], geometry: [point(16.00105, 50), point(16.002, 50)] }
  ];
  const connectorWays = [{
    id: '532491244',
    nodeIds: ['8', '2', '3', '9'],
    geometry: [
      point(15.999, 50),
      point(16.001, 50),
      point(16.00105, 50),
      point(16.003, 50)
    ],
    tags: {
      highway: 'track',
      name: 'Hodowlana',
      contact: 'must-not-copy',
      description: 'must-not-copy'
    }
  }];

  const result = buildOsmTrailNetwork(elements, 'test', connectorWays);
  assert.equal(result.diagnosticConnectors.length, 1);
  const connector = result.diagnosticConnectors[0];
  assert.equal(connector.relationId, '950');
  assert.equal(connector.precedingWayId, '951');
  assert.equal(connector.followingWayId, '952');
  assert.equal(connector.fromNodeId, '2');
  assert.equal(connector.toNodeId, '3');
  assert.equal(connector.connectorWayId, '532491244');
  assert.equal(connector.connectorWayDirection, 'forward');
  assert.deepEqual(connector.segmentCoordinates, [[16.001, 50], [16.00105, 50]]);
  assert.deepEqual(connector.connectorWayTags, { highway: 'track', name: 'Hodowlana' });
  assert.deepEqual(connector.accessAssessment, {
    status: 'unconfirmed',
    label: 'Dostęp pieszy niepotwierdzony',
    sourceTag: null,
    sourceValue: null,
    reason: 'Brak jawnych tagów foot/access. Sama wartość highway=track nie wystarcza do potwierdzenia dostępności pieszego łącznika.',
    requiresManualReview: true
  });
  assert.equal(result.features[0].properties.memberWays.length, 2);
  assert.deepEqual(result.features[0].properties.memberWays.map(way => way.wayId), ['951', '952']);
  assert.ok(result.network.nodes.every(node => !['8', '9'].includes(node.id)));

  const notAdjacent = buildOsmTrailNetwork(elements, 'test', [{
    ...connectorWays[0],
    nodeIds: ['8', '2', '77', '3', '9'],
    geometry: [
      point(15.999, 50), point(16.001, 50), point(16.00102, 50),
      point(16.00105, 50), point(16.003, 50)
    ]
  }]);
  assert.equal(notAdjacent.diagnosticConnectors.length, 0,
    'nearby endpoints separated by another OSM node are not a direct connector edge');

  const missingEndpoint = buildOsmTrailNetwork([
    {
      type: 'relation', id: 953,
      members: [
        { type: 'way', ref: 954, role: '' },
        { type: 'way', ref: 955, role: '' }
      ],
      tags: { type: 'route', route: 'hiking', name: 'Relation with missing endpoint' }
    },
    { type: 'way', id: 954, nodes: [11, 12], geometry: [point(16, 50), { lon: null, lat: null }] },
    { type: 'way', id: 955, nodes: [13, 14], geometry: [point(16.00105, 50), point(16.002, 50)] }
  ], 'test', [{
    id: '532491244',
    nodeIds: ['11', '13'],
    geometry: [point(16, 50), point(16.00105, 50)],
    tags: { highway: 'track', name: 'Hodowlana' }
  }]);
  assert.equal(missingEndpoint.diagnosticConnectors.length, 0,
    'a missing OSM endpoint reference must not shift the endpoint inward to another member node');
});
