const ALLOWED_FOOT_VALUES = new Set([
  'yes',
  'permissive',
  'designated',
  'official'
]);

const ALLOWED_GENERAL_ACCESS_VALUES = new Set([
  'yes',
  'permissive'
]);

const RESTRICTED_ACCESS_VALUES = new Set([
  'no',
  'private',
  'restricted',
  'destination',
  'customers',
  'delivery',
  'agricultural',
  'forestry',
  'military',
  'emergency',
  'permit',
  'use_sidepath'
]);

const CONDITIONAL_OR_DIRECTIONAL_TAGS = [
  'foot:conditional',
  'access:conditional',
  'foot:forward',
  'foot:backward',
  'access:forward',
  'access:backward',
  'foot:forward:conditional',
  'foot:backward:conditional',
  'access:forward:conditional',
  'access:backward:conditional'
];

function normalizeTag(tags, key) {
  const value = tags?.[key];
  return value === null || value === undefined ? '' : String(value).trim().toLowerCase();
}

function result(status, sourceTag, sourceValue, reason) {
  const labels = {
    allowed: 'Dostęp wskazany w tagach OSM',
    blocked: 'Ograniczenie wskazane w tagach OSM',
    unconfirmed: 'Dostęp pieszy niepotwierdzony'
  };
  return {
    status,
    label: labels[status],
    sourceTag: sourceTag || null,
    sourceValue: sourceValue || null,
    reason,
    requiresManualReview: status === 'unconfirmed'
  };
}

/**
 * Classifies only the explicit OSM access tags for a connector candidate.
 *
 * This is a conservative metadata assessment, not a legal determination.
 * It does not add the connector to a route relation or to the pathfinder.
 * A mode-specific foot value takes precedence over generic access.
 */
export function assessOsmPedestrianConnectorAccess(tags = {}) {
  const foot = normalizeTag(tags, 'foot');
  const access = normalizeTag(tags, 'access');

  if (foot && RESTRICTED_ACCESS_VALUES.has(foot)) {
    return result(
      'blocked',
      'foot',
      foot,
      'Jawny tag foot=' + foot + ' wskazuje ograniczenie ruchu pieszego.'
    );
  }

  const conditionalOrDirectional = CONDITIONAL_OR_DIRECTIONAL_TAGS
    .filter(key => normalizeTag(tags, key) !== '');

  if (conditionalOrDirectional.length) {
    return result(
      'unconfirmed',
      conditionalOrDirectional[0],
      normalizeTag(tags, conditionalOrDirectional[0]),
      'Występują reguły warunkowe lub kierunkowe (' +
        conditionalOrDirectional.join(', ') +
        '), których ten etap nie interpretuje.'
    );
  }

  if (foot) {
    if (ALLOWED_FOOT_VALUES.has(foot)) {
      return result(
        'allowed',
        'foot',
        foot,
        'Tag foot=' + foot + ' jawnie wskazuje dostęp pieszy. To ocena tagu OSM, a nie potwierdzenie stanu prawnego ani bezpieczeństwa przejścia.'
      );
    }
    return result(
      'unconfirmed',
      'foot',
      foot,
      'Wartość foot=' + foot + ' nie należy do obsługiwanych jawnych wartości zezwalających ani ograniczających.'
    );
  }

  if (access) {
    if (RESTRICTED_ACCESS_VALUES.has(access)) {
      return result(
        'blocked',
        'access',
        access,
        'Tag access=' + access + ' nie potwierdza publicznego przejścia pieszego przez łącznik.'
      );
    }
    if (ALLOWED_GENERAL_ACCESS_VALUES.has(access)) {
      return result(
        'allowed',
        'access',
        access,
        'Tag access=' + access + ' wskazuje ogólny dostęp. To ocena tagu OSM, a nie potwierdzenie stanu prawnego ani bezpieczeństwa przejścia.'
      );
    }
    return result(
      'unconfirmed',
      'access',
      access,
      'Wartość access=' + access + ' nie jest obsługiwana przez konserwatywną ocenę łączników.'
    );
  }

  return result(
    'unconfirmed',
    null,
    null,
    'Brak jawnych tagów foot/access. Sama wartość highway=' +
      (normalizeTag(tags, 'highway') || 'brak') +
      ' nie wystarcza do potwierdzenia dostępności pieszego łącznika.'
  );
}
