import { assessOsmPedestrianConnectorAccess } from './osm-trail-connector-access.mjs';

const PEDESTRIAN_ROUTE_TYPES = new Set(['hiking', 'foot', 'walking']);
const DIAGNOSTIC_CONNECTOR_TAG_ALLOWLIST = new Set([
  'highway', 'foot', 'access', 'name', 'surface', 'smoothness', 'tracktype',
  'service', 'bicycle', 'vehicle', 'motor_vehicle', 'motorcar',
  'foot:conditional', 'access:conditional', 'foot:forward', 'foot:backward',
  'access:forward', 'access:backward', 'foot:forward:conditional',
  'foot:backward:conditional', 'access:forward:conditional',
  'access:backward:conditional'
]);

function asId(value) {
  if (value === null || value === undefined || value === '') return null;
  const id = String(value);
  return /^\d+$/.test(id) ? id : null;
}

const ROUTE_TAG_ALLOWLIST = new Set([
  'type', 'route', 'name', 'ref', 'network', 'colour', 'osmc:symbol', 'symbol',
  'from', 'to', 'distance', 'roundtrip'
]);

function safeTag(tags, key) {
  const value = tags?.[key];
  return value === null || value === undefined ? '' : String(value);
}

function selectRouteTags(tags) {
  const selected = {};
  for (const key of ROUTE_TAG_ALLOWLIST) {
    if (tags?.[key] !== undefined && tags?.[key] !== null) {
      selected[key] = String(tags[key]);
    }
  }
  return selected;
}

function selectDiagnosticConnectorTags(tags) {
  const selected = {};
  for (const key of DIAGNOSTIC_CONNECTOR_TAG_ALLOWLIST) {
    if (tags?.[key] !== undefined && tags?.[key] !== null) {
      selected[key] = String(tags[key]);
    }
  }
  return selected;
}

function distanceBetweenOsmNodesMeters(a, b) {
  const toRadians = value => value * Math.PI / 180;
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const deltaLat = lat2 - lat1;
  const deltaLon = toRadians(b.lon - a.lon);
  const sinLat = Math.sin(deltaLat / 2);
  const sinLon = Math.sin(deltaLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function isValidCoordinate(coordinate) {
  return coordinate.length === 2 &&
    coordinate.every(value => value !== null && value !== undefined && value !== '') &&
    Number.isFinite(coordinate[0]) &&
    Number.isFinite(coordinate[1]) &&
    Math.abs(coordinate[0]) <= 180 &&
    Math.abs(coordinate[1]) <= 90;
}

export function buildOsmTrailNetwork(
  elements,
  acquiredAt = new Date().toISOString(),
  diagnosticConnectorWays = []
) {
  if (!Array.isArray(elements)) throw new TypeError('Overpass elements must be an array.');

  const waysById = new Map();
  for (const element of elements) {
    if (element?.type !== 'way') continue;
    const wayId = asId(element.id);
    if (!wayId || !Array.isArray(element.geometry)) continue;
    waysById.set(wayId, element);
  }

  const relations = elements.filter(element =>
    element?.type === 'relation' &&
    element.tags?.type === 'route' &&
    PEDESTRIAN_ROUTE_TYPES.has(String(element.tags?.route || '').toLowerCase())
  );

  const features = [];
  const nodeUses = new Map();
  const graphNodes = new Map();
  let relationsWithoutGeometry = 0;
  let memberWaysWithoutNodeRefs = 0;

  for (const relation of relations) {
    const relationId = asId(relation.id);
    if (!relationId) continue;

    const tags = relation.tags || {};
    const route = {
      osmId: relationId,
      name: safeTag(tags, 'name') || safeTag(tags, 'ref') || 'Relacja OSM ' + relationId,
      ref: safeTag(tags, 'ref'),
      route: safeTag(tags, 'route'),
      network: safeTag(tags, 'network'),
      colour: safeTag(tags, 'colour'),
      osmcSymbol: safeTag(tags, 'osmc:symbol'),
      symbol: safeTag(tags, 'symbol')
    };

    const coordinates = [];
    const memberWays = [];

    for (let memberIndex = 0; memberIndex < (relation.members || []).length; memberIndex += 1) {
      const member = relation.members[memberIndex];
      if (member?.type !== 'way') continue;
      const wayId = asId(member.ref);
      if (!wayId) continue;
      const way = waysById.get(wayId);
      if (!way || !Array.isArray(way.geometry)) continue;

      const hasNodeRefs = Array.isArray(way.nodes) && way.nodes.length === way.geometry.length;
      let points = way.geometry.map((point, index) => {
        const hasCoordinates = point?.lon !== null && point?.lon !== undefined && point?.lon !== '' &&
          point?.lat !== null && point?.lat !== undefined && point?.lat !== '';
        const coordinate = hasCoordinates
          ? [Number(point.lon), Number(point.lat)]
          : [Number.NaN, Number.NaN];
        return {
          coordinate,
          valid: isValidCoordinate(coordinate),
          nodeId: hasNodeRefs ? asId(way.nodes[index]) : null
        };
      });

      if (member.role === 'backward' || member.role === 'reverse') points = points.reverse();
      if (points.length < 2) continue;

      const coordinateSegmentsBefore = coordinates.length;
      let currentSegment = [];
      for (const point of points) {
        if (point.valid) {
          currentSegment.push(point.coordinate);
        } else {
          if (currentSegment.length >= 2) coordinates.push(currentSegment);
          currentSegment = [];
        }
      }
      if (currentSegment.length >= 2) coordinates.push(currentSegment);
      if (coordinates.length === coordinateSegmentsBefore) continue;

      const nodeIds = points.map(point => point.valid ? point.nodeId : null);
      if (!hasNodeRefs || nodeIds.some(nodeId => !nodeId)) memberWaysWithoutNodeRefs += 1;

      memberWays.push({
        id: relationId + ':' + wayId + ':' + memberIndex,
        wayId,
        memberIndex,
        role: String(member.role || ''),
        nodeIds,
        accessTag: safeTag(way.tags, 'access').trim().toLowerCase(),
        footTag: safeTag(way.tags, 'foot').trim().toLowerCase()
      });

      for (const point of points) {
        if (!point.valid || !point.nodeId) continue;
        if (!graphNodes.has(point.nodeId)) {
          graphNodes.set(point.nodeId, {
            id: point.nodeId,
            lon: point.coordinate[0],
            lat: point.coordinate[1]
          });
        }
        let uses = nodeUses.get(point.nodeId);
        if (!uses) {
          uses = new Map();
          nodeUses.set(point.nodeId, uses);
        }
        let routeUse = uses.get(relationId);
        if (!routeUse) {
          routeUse = { ...route, wayIds: new Set() };
          uses.set(relationId, routeUse);
        }
        routeUse.wayIds.add(wayId);
        if (!routeUse.coordinate) routeUse.coordinate = point.coordinate;
      }
    }

    if (!memberWays.length) {
      relationsWithoutGeometry += 1;
      continue;
    }

    features.push({
      type: 'Feature',
      id: 'relation/' + relationId,
      geometry: { type: 'MultiLineString', coordinates },
      properties: {
        ...route,
        osmType: 'relation',
        from: safeTag(tags, 'from'),
        to: safeTag(tags, 'to'),
        distance: safeTag(tags, 'distance'),
        roundtrip: safeTag(tags, 'roundtrip'),
        timestamp: safeTag(relation, 'timestamp'),
        version: relation.version ?? null,
        memberWayCount: memberWays.length,
        memberWays,
        tags: selectRouteTags(tags)
      }
    });
  }

  const switchPoints = [];
  for (const [nodeId, uses] of nodeUses) {
    if (uses.size < 2) continue;
    const routeUses = [...uses.values()].map(route => ({
      osmId: route.osmId,
      name: route.name,
      ref: route.ref,
      route: route.route,
      network: route.network,
      colour: route.colour,
      wayIds: [...route.wayIds].sort()
    })).sort((a, b) => a.name.localeCompare(b.name, 'pl'));

    const coordinate = [...uses.values()].find(route => route.coordinate)?.coordinate;
    if (!coordinate) continue;
    switchPoints.push({
      id: 'node/' + nodeId,
      nodeId,
      lon: coordinate[0],
      lat: coordinate[1],
      routeCount: routeUses.length,
      routes: routeUses
    });
  }

  switchPoints.sort((a, b) => Number(a.nodeId) - Number(b.nodeId));
  const nodes = [...graphNodes.values()].sort((a, b) => Number(a.id) - Number(b.id));

  // Explicitly selected non-route ways are inspected only for exact OSM
  // adjacency between two consecutive member-way endpoints. They are never
  // added to graphNodes, route features, or the pathfinder graph.
  const connectorEdgesByPair = new Map();
  for (const connectorWay of Array.isArray(diagnosticConnectorWays) ? diagnosticConnectorWays : []) {
    const connectorWayId = asId(connectorWay?.id);
    const nodeIds = Array.isArray(connectorWay?.nodeIds)
      ? connectorWay.nodeIds.map(asId)
      : [];
    const geometry = Array.isArray(connectorWay?.geometry) ? connectorWay.geometry : [];
    if (!connectorWayId || nodeIds.length < 2 || geometry.length !== nodeIds.length) continue;
    const tags = selectDiagnosticConnectorTags(connectorWay.tags || {});
    for (let index = 0; index < nodeIds.length - 1; index += 1) {
      const fromNodeId = nodeIds[index];
      const toNodeId = nodeIds[index + 1];
      if (!fromNodeId || !toNodeId || fromNodeId === toNodeId) continue;
      const fromGeometry = geometry[index] || {};
      const toGeometry = geometry[index + 1] || {};
      const fromCoordinate = [Number(fromGeometry.lon), Number(fromGeometry.lat)];
      const toCoordinate = [Number(toGeometry.lon), Number(toGeometry.lat)];
      if (!isValidCoordinate(fromCoordinate) || !isValidCoordinate(toCoordinate)) continue;
      const pairKey = [fromNodeId, toNodeId].sort().join(':');
      const matches = connectorEdgesByPair.get(pairKey) || [];
      matches.push({
        connectorWayId,
        fromNodeId,
        toNodeId,
        fromCoordinate,
        toCoordinate,
        tags
      });
      connectorEdgesByPair.set(pairKey, matches);
    }
  }

  const diagnosticConnectors = [];
  const seenDiagnosticConnectors = new Set();
  for (const feature of features) {
    const memberWays = Array.isArray(feature.properties?.memberWays)
      ? [...feature.properties.memberWays].sort((a, b) => Number(a.memberIndex) - Number(b.memberIndex))
      : [];
    for (let index = 0; index < memberWays.length - 1; index += 1) {
      const firstWay = memberWays[index];
      const secondWay = memberWays[index + 1];
      const firstIds = Array.isArray(firstWay.nodeIds) ? firstWay.nodeIds.map(asId) : [];
      const secondIds = Array.isArray(secondWay.nodeIds) ? secondWay.nodeIds.map(asId) : [];
      if (firstIds.length < 2 || secondIds.length < 2) continue;
      const secondIdSet = new Set(secondIds.filter(Boolean));
      if (firstIds.some(id => id && secondIdSet.has(id))) continue;

      // Only literal first/last node IDs are endpoints. Do not shift inward
      // over nulls: a missing endpoint reference must never become a connector.
      const firstEndpoints = [...new Set([firstIds[0], firstIds[firstIds.length - 1]].filter(Boolean))];
      const secondEndpoints = [...new Set([secondIds[0], secondIds[secondIds.length - 1]].filter(Boolean))];
      for (const fromNodeId of firstEndpoints) {
        for (const toNodeId of secondEndpoints) {
          if (fromNodeId === toNodeId) continue;
          const fromNode = graphNodes.get(fromNodeId);
          const toNode = graphNodes.get(toNodeId);
          if (!fromNode || !toNode) continue;
          const pairKey = [fromNodeId, toNodeId].sort().join(':');
          for (const edge of connectorEdgesByPair.get(pairKey) || []) {
            const uniqueKey = [
              feature.properties.osmId, firstWay.wayId, secondWay.wayId,
              edge.connectorWayId, fromNodeId, toNodeId
            ].join(':');
            if (seenDiagnosticConnectors.has(uniqueKey)) continue;
            seenDiagnosticConnectors.add(uniqueKey);
            const matchesForward = edge.fromNodeId === fromNodeId && edge.toNodeId === toNodeId;
            const segmentCoordinates = matchesForward
              ? [edge.fromCoordinate, edge.toCoordinate]
              : [edge.toCoordinate, edge.fromCoordinate];
            diagnosticConnectors.push({
              id: 'connector/' + uniqueKey,
              relationId: feature.properties.osmId,
              relationName: feature.properties.name,
              relationColour: feature.properties.colour,
              precedingWayId: String(firstWay.wayId),
              followingWayId: String(secondWay.wayId),
              fromNodeId,
              toNodeId,
              connectorWayId: edge.connectorWayId,
              connectorWayTags: edge.tags,
              accessAssessment: assessOsmPedestrianConnectorAccess(edge.tags),
              connectorWayDirection: matchesForward ? 'forward' : 'reverse',
              segmentCoordinates,
              segmentDistanceMeters: Math.round(distanceBetweenOsmNodesMeters(fromNode, toNode) * 100) / 100
            });
          }
        }
      }
    }
  }

  return {
    acquiredAt,
    routeRelationCount: relations.length,
    featureCount: features.length,
    graphNodeCount: nodes.length,
    relationsWithoutGeometry,
    memberWaysWithoutNodeRefs,
    switchPointCount: switchPoints.length,
    features,
    diagnosticConnectors,
    network: { nodes, switchPoints }
  };
}
