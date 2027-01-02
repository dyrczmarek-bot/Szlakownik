import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPedestrianTrailSnapshot } from '../src/osm-trail-snapshot.mjs';
import { findOsmTrailPath, isFootAccessRestricted } from '../src/osm-trail-pathfinder.mjs';

test('diagnose Świdnica–Krzyżowa relation connectivity for the two phone-selected OSM nodes', async () => {
  const snapshot = await loadPedestrianTrailSnapshot(
    new URL('../data/pedestrian-trails-swidnica.json.gz', import.meta.url)
  );
  const relationId = '14245357';
  const startNodeId = '6236267104';
  const endNodeId = '3701902500';
  const feature = snapshot.features.find(item => String(item.properties?.osmId) === relationId);

  assert.ok(feature, 'The selected pedestrian OSM relation must exist in the regional snapshot.');

  const memberWays = Array.isArray(feature.properties.memberWays) ? feature.properties.memberWays : [];
  const allowedWays = memberWays.filter(way => !isFootAccessRestricted(way));
  const restrictedWays = memberWays.filter(isFootAccessRestricted);
  const adjacency = new Map();
  const wayByNode = new Map();

  const addEdge = (a, b, wayId) => {
    if (!adjacency.has(a)) adjacency.set(a, new Map());
    if (!adjacency.has(b)) adjacency.set(b, new Map());
    adjacency.get(a).set(b, wayId);
    adjacency.get(b).set(a, wayId);
    for (const id of [a, b]) {
      if (!wayByNode.has(id)) wayByNode.set(id, new Set());
      wayByNode.get(id).add(wayId);
    }
  };

  let missingNodePairs = 0;
  for (const way of allowedWays) {
    const ids = (way.nodeIds || []).map(value =>
      value === null || value === undefined ? null : String(value)
    );
    for (let index = 0; index < ids.length - 1; index += 1) {
      const a = ids[index];
      const b = ids[index + 1];
      if (!a || !b || a === b) {
        missingNodePairs += 1;
        continue;
      }
      addEdge(a, b, String(way.wayId));
    }
  }

  const componentByNode = new Map();
  const componentSizes = [];
  let componentId = 0;
  for (const start of adjacency.keys()) {
    if (componentByNode.has(start)) continue;
    componentId += 1;
    const queue = [start];
    componentByNode.set(start, componentId);
    let size = 0;
    while (queue.length) {
      const node = queue.shift();
      size += 1;
      for (const adjacent of adjacency.get(node).keys()) {
        if (componentByNode.has(adjacent)) continue;
        componentByNode.set(adjacent, componentId);
        queue.push(adjacent);
      }
    }
    componentSizes.push(size);
  }

  const coordinatesByNode = new Map((snapshot.network?.nodes || []).map(node => [
    String(node.id),
    { lon: Number(node.lon), lat: Number(node.lat) }
  ]));
  const componentNodes = new Map();
  for (const [nodeId, id] of componentByNode) {
    if (!componentNodes.has(id)) componentNodes.set(id, []);
    componentNodes.get(id).push(nodeId);
  }
  const radians = value => value * Math.PI / 180;
  const distanceMeters = (a, b) => {
    const lat1 = radians(a.lat);
    const lat2 = radians(b.lat);
    const dLat = lat2 - lat1;
    const dLon = radians(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  };
  let nearestCrossComponentPair = null;
  const [componentA, componentB] = [...componentNodes.keys()].sort((a,b) => a-b);
  for (const aId of componentNodes.get(componentA) || []) {
    const a = coordinatesByNode.get(aId);
    if (!a) continue;
    for (const bId of componentNodes.get(componentB) || []) {
      const b = coordinatesByNode.get(bId);
      if (!b) continue;
      const distance = distanceMeters(a, b);
      if (!nearestCrossComponentPair || distance < nearestCrossComponentPair.distanceMeters) {
        nearestCrossComponentPair = {
          nodeA: aId,
          nodeB: bId,
          componentA,
          componentB,
          distanceMeters: Math.round(distance * 10) / 10,
          coordinateA: [a.lon, a.lat],
          coordinateB: [b.lon, b.lat],
          memberWaysA: memberWays.filter(way => (way.nodeIds || []).some(value => String(value) === aId))
            .map(way => ({wayId:String(way.wayId), memberIndex:way.memberIndex})),
          memberWaysB: memberWays.filter(way => (way.nodeIds || []).some(value => String(value) === bId))
            .map(way => ({wayId:String(way.wayId), memberIndex:way.memberIndex}))
      };
      }
    }
  }

  const memberWayTopology = memberWays.map(way => {
    const ids = (way.nodeIds || []).filter(value => value !== null && value !== undefined).map(String);
    const components = [...new Set(ids.map(id => componentByNode.get(id)).filter(Boolean))];
    return {
      memberIndex: way.memberIndex,
      wayId: String(way.wayId),
      firstNodeId: ids[0] || null,
      lastNodeId: ids[ids.length - 1] || null,
      components
    };
  });

  const endpoint = nodeId => ({
    nodeId,
    inGraph: adjacency.has(nodeId),
    degree: adjacency.get(nodeId)?.size || 0,
    component: componentByNode.get(nodeId) || null,
    memberWays: memberWays
      .filter(way => (way.nodeIds || []).some(value => String(value) === nodeId))
      .map(way => ({
        wayId: String(way.wayId),
        memberIndex: way.memberIndex,
        role: way.role,
        footTag: way.footTag,
        accessTag: way.accessTag,
        restricted: isFootAccessRestricted(way)
      }))
  });

  const networkNodeIds = new Set((snapshot.network?.nodes || []).map(node => String(node.id)));
  const path = findOsmTrailPath({
    features: [feature],
    network: { nodes: snapshot.network.nodes }
  }, {
    startNodeId,
    endNodeId,
    routeRelationIds: [relationId]
  });

  const firstComponentPath = findOsmTrailPath({
    features: [feature],
    network: { nodes: snapshot.network.nodes }
  }, {
    startNodeId,
    endNodeId: '14440263949',
    routeRelationIds: [relationId]
  });
  const secondComponentPath = findOsmTrailPath({
    features: [feature],
    network: { nodes: snapshot.network.nodes }
  }, {
    startNodeId: '5167083144',
    endNodeId,
    routeRelationIds: [relationId]
  });

  const allRouteRelationIds = snapshot.features
    .map(item => String(item.properties?.osmId || ''))
    .filter(Boolean);
  const allRoutesPath = findOsmTrailPath({
    features: snapshot.features,
    network: { nodes: snapshot.network.nodes }
  }, {
    startNodeId,
    endNodeId,
    routeRelationIds: allRouteRelationIds
  });
  const greenYellowPath = findOsmTrailPath({
    features: snapshot.features,
    network: { nodes: snapshot.network.nodes }
  }, {
    startNodeId,
    endNodeId,
    routeRelationIds: [relationId, '5626283']
  });
  const relationSummaries = (allRoutesPath.routeRelationIds || []).map(id => {
    const item = snapshot.features.find(feature => String(feature.properties?.osmId) === String(id));
    return {
      osmId: String(id),
      name: item?.properties?.name || '',
      colour: item?.properties?.colour || '',
      route: item?.properties?.route || ''
    };
  });

  const switchPointMembership = nodeId => {
    const point = (snapshot.network?.switchPoints || []).find(item => String(item.nodeId) === nodeId);
    return point ? point.routes : [];
  };

  console.log('OSM_RELATION_CONNECTIVITY_DIAGNOSTIC ' + JSON.stringify({
    relationId,
    relationName: feature.properties.name,
    routeType: feature.properties.route,
    wayCount: memberWays.length,
    allowedWayCount: allowedWays.length,
    restrictedWayCount: restrictedWays.length,
    waysWithoutNodeRefs: memberWays.filter(way => !(way.nodeIds || []).some(Boolean)).length,
    missingNodePairs,
    graphNodeCount: adjacency.size,
    componentCount: componentSizes.length,
    largestComponentSizes: [...componentSizes].sort((a,b) => b-a).slice(0, 10),
    start: {...endpoint(startNodeId), inSnapshotNetwork: networkNodeIds.has(startNodeId)},
    end: {...endpoint(endNodeId), inSnapshotNetwork: networkNodeIds.has(endNodeId)},
    nearestCrossComponentPair,
    firstComponentPathStatus: firstComponentPath.status,
    firstComponentPathDistanceMeters: firstComponentPath.totalDistanceMeters ?? null,
    firstComponentPathNodeCount: firstComponentPath.nodeIds?.length ?? null,
    secondComponentPathStatus: secondComponentPath.status,
    secondComponentPathDistanceMeters: secondComponentPath.totalDistanceMeters ?? null,
    secondComponentPathNodeCount: secondComponentPath.nodeIds?.length ?? null,
    memberWayTopology,
    allSnapshotRouteIds: allRouteRelationIds,
    allRoutesPathStatus: allRoutesPath.status,
    allRoutesPathDistanceMeters: allRoutesPath.totalDistanceMeters ?? null,
    allRoutesPathNodeCount: allRoutesPath.nodeIds?.length ?? null,
    allRoutesPathRelations: relationSummaries,
    greenYellowPathStatus: greenYellowPath.status,
    greenYellowPathDistanceMeters: greenYellowPath.totalDistanceMeters ?? null,
    greenYellowPathRelationIds: greenYellowPath.routeRelationIds || [],
    allRoutesPathRelationIds: allRoutesPath.routeRelationIds || [],
    startSharedRouteMembership: switchPointMembership(startNodeId),
    endSharedRouteMembership: switchPointMembership(endNodeId),
    nearestGapNodeAMembership: switchPointMembership(nearestCrossComponentPair?.nodeA),
    nearestGapNodeBMembership: switchPointMembership(nearestCrossComponentPair?.nodeB),
    sameComponent: Boolean(componentByNode.get(startNodeId) &&
      componentByNode.get(startNodeId) === componentByNode.get(endNodeId)),
    pathfinder: path
  }));

  assert.ok(networkNodeIds.has(startNodeId), 'The phone-selected start node should be in the snapshot network.');
  assert.ok(networkNodeIds.has(endNodeId), 'The phone-selected end node should be in the snapshot network.');
});
