function asId(value) {
  if (value === null || value === undefined || value === '') return null;
  const id = String(value);
  return /^\d+$/.test(id) ? id : null;
}

function haversineMeters(a, b) {
  const toRadians = degrees => degrees * Math.PI / 180;
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const deltaLat = lat2 - lat1;
  const deltaLon = toRadians(b.lon - a.lon);
  const sinLat = Math.sin(deltaLat / 2);
  const sinLon = Math.sin(deltaLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

class MinHeap {
  constructor() {
    this.items = [];
  }

  push(item) {
    this.items.push(item);
    let index = this.items.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.items[parent].priority <= item.priority) break;
      this.items[index] = this.items[parent];
      index = parent;
    }
    this.items[index] = item;
  }

  pop() {
    if (!this.items.length) return null;
    const first = this.items[0];
    const last = this.items.pop();
    if (this.items.length) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= this.items.length) break;
        let child = left;
        if (right < this.items.length &&
            this.items[right].priority < this.items[left].priority) child = right;
        if (this.items[child].priority >= last.priority) break;
        this.items[index] = this.items[child];
        index = child;
      }
      this.items[index] = last;
    }
    return first;
  }

  get size() {
    return this.items.length;
  }
}

const ALLOWED_FOOT_ACCESS_VALUES = new Set([
  'yes', 'permissive', 'designated', 'official'
]);
const ALLOWED_GENERAL_ACCESS_VALUES = new Set(['yes', 'permissive']);

/**
 * A recognized mode-specific foot tag overrides general access.
 * Unknown or unsupported explicit values fail closed so malformed or unusual
 * tags never accidentally make a restricted way routable for public hiking.
 */
export function isFootAccessRestricted(memberWay) {
  const footAccess = String(memberWay?.footTag || '').trim().toLowerCase();
  const generalAccess = String(memberWay?.accessTag || '').trim().toLowerCase();
  if (footAccess) return !ALLOWED_FOOT_ACCESS_VALUES.has(footAccess);
  if (!generalAccess) return false;
  return !ALLOWED_GENERAL_ACCESS_VALUES.has(generalAccess);
}

/**
 * Finds a walkable path over OSM way-node sequences from a deliberately
 * selected set of pedestrian route relations.
 *
 * It never creates an edge from a geometric crossing: adjacent node IDs in
 * the same OSM way are the only source of graph edges.
 */
export function findOsmTrailPath(trailNetwork, options = {}) {
  const startNodeId = asId(options.startNodeId);
  const endNodeId = asId(options.endNodeId);
  const routeRelationIds = Array.isArray(options.routeRelationIds)
    ? [...new Set(options.routeRelationIds.map(asId).filter(Boolean))]
    : [];
  const maxVisitedNodes = Number.isSafeInteger(options.maxVisitedNodes) && options.maxVisitedNodes > 0
    ? Math.min(options.maxVisitedNodes, 250_000)
    : 100_000;

  if (!startNodeId || !endNodeId || !routeRelationIds.length) {
    return { status: 'invalid_selection', reason: 'Wybierz początek, koniec i co najmniej jeden identyfikator relacji szlaku.' };
  }
  if (!Array.isArray(trailNetwork?.features) || !Array.isArray(trailNetwork?.network?.nodes)) {
    return { status: 'invalid_network', reason: 'Brakuje danych węzłów lub relacji sieci OSM.' };
  }

  const allowedRoutes = new Set(routeRelationIds);
  const coordinates = new Map();
  for (const node of trailNetwork.network.nodes) {
    const id = asId(node?.id);
    const lon = Number(node?.lon);
    const lat = Number(node?.lat);
    if (!id || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (Math.abs(lon) > 180 || Math.abs(lat) > 90) continue;
    coordinates.set(id, { lon, lat });
  }

  if (!coordinates.has(startNodeId) || !coordinates.has(endNodeId)) {
    return { status: 'node_not_found', reason: 'Punkt początkowy lub końcowy nie należy do pobranej sieci szlaków.' };
  }

  const edgesByKey = new Map();
  let excludedRestrictedWayCount = 0;
  for (const feature of trailNetwork.features) {
    const relationId = asId(feature?.properties?.osmId);
    if (!relationId || !allowedRoutes.has(relationId)) continue;
    const memberWays = feature.properties.memberWays;
    if (!Array.isArray(memberWays)) continue;

    for (const memberWay of memberWays) {
      const wayId = asId(memberWay?.wayId);
      const nodeIds = Array.isArray(memberWay?.nodeIds) ? memberWay.nodeIds.map(asId) : [];
      if (!wayId || nodeIds.length < 2) continue;

      // A mode-specific foot tag overrides the generic access tag.
      if (isFootAccessRestricted(memberWay)) {
        excludedRestrictedWayCount += 1;
        continue;
      }

      for (let index = 0; index < nodeIds.length - 1; index += 1) {
        const from = nodeIds[index];
        const to = nodeIds[index + 1];
        if (!from || !to || from === to) continue;
        const a = coordinates.get(from);
        const b = coordinates.get(to);
        if (!a || !b) continue;
        const distanceMeters = haversineMeters(a, b);
        if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) continue;

        // The same physical OSM way segment may be a member of multiple routes.
        const key = wayId + ':' + [from, to].sort().join(':');
        let edge = edgesByKey.get(key);
        if (!edge) {
          edge = {
            key,
            wayId,
            from,
            to,
            distanceMeters,
            routeRelationIds: new Set()
          };
          edgesByKey.set(key, edge);
        }
        edge.routeRelationIds.add(relationId);
      }
    }
  }

  const adjacency = new Map();
  const addAdjacent = (nodeId, edge, otherNodeId) => {
    if (!adjacency.has(nodeId)) adjacency.set(nodeId, []);
    adjacency.get(nodeId).push({
      nodeId: otherNodeId,
      edge: {
        wayId: edge.wayId,
        distanceMeters: edge.distanceMeters,
        routeRelationIds: [...edge.routeRelationIds].sort((a, b) => Number(a) - Number(b))
      }
    });
  };

  for (const edge of edgesByKey.values()) {
    addAdjacent(edge.from, edge, edge.to);
    addAdjacent(edge.to, edge, edge.from);
  }

  if (!adjacency.has(startNodeId) || !adjacency.has(endNodeId)) {
    return { status: 'unreachable', reason: 'W wybranych relacjach nie ma ciągłego przebiegu między tymi węzłami.', excludedRestrictedWayCount };
  }

  const distances = new Map([[startNodeId, 0]]);
  const previous = new Map();
  const queue = new MinHeap();
  queue.push({ nodeId: startNodeId, priority: 0 });
  let visitedNodes = 0;

  while (queue.size) {
    const current = queue.pop();
    if (current.priority !== distances.get(current.nodeId)) continue;
    visitedNodes += 1;
    if (visitedNodes > maxVisitedNodes) {
      return { status: 'search_limit', reason: 'Przekroczono limit przeszukiwania grafu; zawęź obszar lub wybór szlaków.', visitedNodes };
    }
    if (current.nodeId === endNodeId) break;

    for (const adjacent of adjacency.get(current.nodeId) || []) {
      const candidate = current.priority + adjacent.edge.distanceMeters;
      if (candidate >= (distances.get(adjacent.nodeId) ?? Infinity)) continue;
      distances.set(adjacent.nodeId, candidate);
      previous.set(adjacent.nodeId, { from: current.nodeId, edge: adjacent.edge });
      queue.push({ nodeId: adjacent.nodeId, priority: candidate });
    }
  }

  if (!distances.has(endNodeId)) {
    return { status: 'unreachable', reason: 'Wybrane relacje nie tworzą połączonej drogi między wskazanymi węzłami.', visitedNodes, excludedRestrictedWayCount };
  }

  const nodeIds = [endNodeId];
  const edges = [];
  let cursor = endNodeId;
  while (cursor !== startNodeId) {
    const step = previous.get(cursor);
    if (!step) return { status: 'unreachable', reason: 'Nie udało się odtworzyć pełnego przebiegu grafu.' };
    edges.push(step.edge);
    cursor = step.from;
    nodeIds.push(cursor);
  }
  nodeIds.reverse();
  edges.reverse();

  const usedRelationIds = [...new Set(edges.flatMap(edge => edge.routeRelationIds))]
    .sort((a, b) => Number(a) - Number(b));
  const pathCoordinates = nodeIds.map(id => {
    const point = coordinates.get(id);
    return [point.lon, point.lat];
  });

  return {
    status: 'ok',
    startNodeId,
    endNodeId,
    routeRelationIds: usedRelationIds,
    nodeIds,
    coordinates: pathCoordinates,
    edges,
    totalDistanceMeters: Math.round(distances.get(endNodeId) * 10) / 10,
    visitedNodes,
    excludedRestrictedWayCount
  };
}
