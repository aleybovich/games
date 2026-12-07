// Answers for the career service and the words for a discovery (banner, logbook). Pure.
import { KIND_WORDS } from './config.js';
import { cabinName } from './names-model.js';

const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const DEGREES_PER_POINT = 360 / COMPASS_POINTS.length;
const METRES_PER_KM = 1000;
/** Closer to home than this reads "at home". */
const AT_HOME_M = 50;

/**
 * A copy of a cabin record with what the career knows about it (site: its saved site, if any): name,
 * discovered, discoveredAt (ms since 1970, or null), and distanceM when a distance is given.
 */
export function describeCabin(record, site, distanceM) {
  const discovered = !!site && site.discovered === true;
  const described = Object.assign({}, record, {
    name: cabinName(record),
    discovered,
    discoveredAt: discovered ? site.discoveredAt : null,
  });
  if (Number.isFinite(distanceM)) described.distanceM = distanceM;
  return described;
}

/** The record nearest to (x, z) among `records` (each with x, z), with its distance, or null. */
export function nearestRecord(records, x, z) {
  let best = null;
  let bestDistance = Infinity;
  for (const record of records) {
    const distance = Math.hypot(record.x - x, record.z - z);
    if (distance < bestDistance) {
      best = record;
      bestDistance = distance;
    }
  }
  return best ? { record: best, distanceM: bestDistance } : null;
}

/** 'N', 'NE', ... : the direction from one point to another (world axes: north is -z). */
export function compassPoint(fromX, fromZ, toX, toZ) {
  const headingDeg = Math.atan2(toX - fromX, -(toZ - fromZ)) * 180 / Math.PI;
  const wrapped = (headingDeg + 360) % 360;
  return COMPASS_POINTS[Math.round(wrapped / DEGREES_PER_POINT) % COMPASS_POINTS.length];
}

/** 1st, 2nd, 3rd, 4th, ... 11th, 12th, 13th, 21st. */
export function ordinal(n) {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return n + 'th';
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th';
  return n + suffix;
}

/** "2.4 km NE of home", or "at home" when it is closer than 50 m. */
export function whereFromHome(record, home) {
  const distanceM = Math.hypot(record.x - home.x, record.z - home.z);
  if (distanceM < AT_HOME_M) return 'at home';
  const km = (distanceM / METRES_PER_KM).toFixed(1);
  return km + ' km ' + compassPoint(home.x, home.z, record.x, record.z) + ' of home';
}

/**
 * The words for a cabin just found: { title, text } for the banner, { title, detail } for the
 * logbook. count: cabins found so far, this one included.
 */
export function discoveryReport(record, count, home) {
  const name = cabinName(record);
  const nth = ordinal(count);
  const what = KIND_WORDS[record.kind];
  if (what) {
    return {
      banner: { title: name, text: what + ' found · the ' + nth + ' place on your map' },
      log: { title: what + ' found · ' + name, detail: whereFromHome(record, home) + ' · the ' + nth + ' place found' },
    };
  }
  return {
    banner: { title: name, text: 'Cabin found · the ' + nth + ' on your map' },
    log: { title: 'Cabin found · ' + name, detail: whereFromHome(record, home) + ' · the ' + nth + ' cabin found' },
  };
}
