// Search and rescue: the tip the pilot gets, in words. A tip names a compass sector and a
// distance band from a reference point (home or a named landmark), never a position. Pure.
import { RESCUE } from '../config.js';
import { DEG } from '../shared/geometry.js';
import { sectorName, sectorOf } from '../shared/compass.js';

const KM = 1000;

/** The whole-kilometre band [fromKm, toKm] around a distance, e.g. 2300 m with width 2 -> [1, 3]. */
export function bandAround(distanceM, widthKm) {
  const fromKm = Math.max(0, Math.round(distanceM / KM - widthKm / 2));
  return [fromKm, fromKm + widthKm];
}

function bandWords(bandKm) {
  if (bandKm[0] <= 0) return 'within ' + bandKm[1] + ' km';
  return bandKm[0] + ' to ' + bandKm[1] + ' km out';
}

function whereWords(kind) {
  return kind === 'boat' ? 'adrift on open water' : 'near the shore';
}

function whatWords(kind) {
  return kind === 'boat' ? 'A skiff with a flare reported' : 'Smoke reported';
}

/** "Wind from the west at 8 kt." or "The air is calm." or '' without a wind report. */
export function windWords(report, cfg = RESCUE) {
  if (!report) return '';
  if (report.calm || !(report.speedKt >= cfg.CALM_KT)) return 'The air is calm.';
  const from = sectorName(sectorOf(report.fromDeg * DEG));
  return 'Wind from the ' + from + ' at ' + Math.round(report.speedKt) + ' kt.';
}

/**
 * The tip as one or two sentences, e.g. "Smoke reported north-east of home, 4 to 6 km out, near
 * the shore. Wind from the west at 8 kt."
 * tip: { kind: 'shore' | 'boat', sector, bandKm: [from, to], referenceName: string | null, wind: report | null }
 */
export function describeTip(tip) {
  const reference = tip.referenceName || 'home';
  const main = whatWords(tip.kind) + ' ' + sectorName(tip.sector) + ' of ' + reference
    + ', ' + bandWords(tip.bandKm) + ', ' + whereWords(tip.kind) + '.';
  const wind = windWords(tip.wind);
  return wind ? main + ' ' + wind : main;
}

/** A short form for the objective panel once the search is on: "north-east of home, 4 to 6 km". */
export function shortTip(tip) {
  const reference = tip.referenceName || 'home';
  const band = tip.bandKm[0] <= 0 ? 'within ' + tip.bandKm[1] + ' km' : tip.bandKm[0] + ' to ' + tip.bandKm[1] + ' km';
  return sectorName(tip.sector) + ' of ' + reference + ', ' + band;
}
