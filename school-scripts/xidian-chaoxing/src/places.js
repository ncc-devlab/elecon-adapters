/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

export const SAVED_PLACES_KEY = "savedPlaces";
export const MAX_SAVED_PLACES = 16;
export const COORD_SYSTEMS = ["bd09", "gcj02", "wgs84"];

const PI = Math.PI;
const X_PI = (PI * 3000.0) / 180.0;
const EARTH_A = 6378245.0;
const EARTH_EE = 0.006693421622965943;

function outOfChina(lat, lng) {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320.0 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

export function wgs84ToGcj02(latitude, longitude) {
  if (outOfChina(latitude, longitude)) return { latitude, longitude };
  let dLat = transformLat(longitude - 105.0, latitude - 35.0);
  let dLng = transformLng(longitude - 105.0, latitude - 35.0);
  const radLat = (latitude / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EARTH_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((EARTH_A * (1 - EARTH_EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((EARTH_A / sqrtMagic) * Math.cos(radLat) * PI);
  return { latitude: latitude + dLat, longitude: longitude + dLng };
}

export function gcj02ToBd09(latitude, longitude) {
  const z = Math.sqrt(longitude * longitude + latitude * latitude) + 0.00002 * Math.sin(latitude * X_PI);
  const theta = Math.atan2(latitude, longitude) + 0.000003 * Math.cos(longitude * X_PI);
  return {
    longitude: z * Math.cos(theta) + 0.0065,
    latitude: z * Math.sin(theta) + 0.006,
  };
}

/** Converts valid WGS84 / GCJ-02 / BD-09 coordinates into Chaoxing's BD-09 coordinate system. */
export function toBd09(latitude, longitude, coordSystem = "bd09") {
  if (
    typeof latitude !== "number" ||
    typeof longitude !== "number" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 ||
    !COORD_SYSTEMS.includes(coordSystem)
  ) {
    return null;
  }
  const round6 = (v) => Math.round(v * 1e6) / 1e6;
  if (coordSystem === "bd09") {
    return { latitude: round6(latitude), longitude: round6(longitude), coordSystem: "bd09" };
  }
  const gcj = coordSystem === "wgs84" ? wgs84ToGcj02(latitude, longitude) : { latitude, longitude };
  const bd = gcj02ToBd09(gcj.latitude, gcj.longitude);
  return { latitude: round6(bd.latitude), longitude: round6(bd.longitude), coordSystem: "bd09" };
}

function validText(value, maxLen) {
  return typeof value === "string" && value.length <= maxLen && !/\p{Cc}/u.test(value);
}

/** Validates and normalizes one saved or submitted place entry. Supports legacy plain strings. */
export function normalizePlace(raw) {
  if (typeof raw === "string") {
    const label = raw.trim();
    if (!label || !validText(label, 100)) return null;
    return { label, address: label };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const allowedKeys = new Set(["label", "address", "latitude", "longitude", "coordSystem", "source"]);
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.has(key)) return null;
  }
  const rawLabel = typeof raw.label === "string" ? raw.label.trim() : "";
  const rawAddress = typeof raw.address === "string" ? raw.address.trim() : "";
  const label = rawLabel || rawAddress.slice(0, 100);
  if (!label || !validText(label, 100)) return null;
  const address = rawAddress || label;
  if (!validText(address, 200)) return null;

  const hasLat = raw.latitude !== undefined && raw.latitude !== null && raw.latitude !== "";
  const hasLng = raw.longitude !== undefined && raw.longitude !== null && raw.longitude !== "";
  if (hasLat !== hasLng) return null;

  const normalized = { label, address };
  if (hasLat) {
    const lat = Number(raw.latitude);
    const lng = Number(raw.longitude);
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) {
      return null;
    }
    const cs = raw.coordSystem ?? "bd09";
    if (!COORD_SYSTEMS.includes(cs)) return null;
    normalized.latitude = lat;
    normalized.longitude = lng;
    normalized.coordSystem = cs;
  } else if (raw.coordSystem !== undefined && !COORD_SYSTEMS.includes(raw.coordSystem)) {
    return null;
  }
  if (raw.source !== undefined) {
    if (!["manual", "map"].includes(raw.source)) return null;
    normalized.source = raw.source;
  }
  return normalized;
}

export function normalizeSavedPlaces(raw) {
  if (raw === null || raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_SAVED_PLACES) return null;
  const out = [];
  const seen = new Set();
  for (const entry of raw) {
    const place = normalizePlace(entry);
    if (!place) return null;
    if (seen.has(place.label)) continue;
    seen.add(place.label);
    out.push(place);
  }
  return out;
}

export function upsertSavedPlace(existing, candidate) {
  const place = normalizePlace(candidate);
  if (!place) return null;
  const base = normalizeSavedPlaces(existing) ?? [];
  const next = base.filter((item) => item.label !== place.label);
  next.push(place);
  if (next.length > MAX_SAVED_PLACES) return null;
  return next;
}

export function removeSavedPlace(existing, label) {
  const base = normalizeSavedPlaces(existing) ?? [];
  return base.filter((item) => item.label !== label);
}

export function placeHasCoordinates(place) {
  return (
    Boolean(place) &&
    typeof place.latitude === "number" &&
    Number.isFinite(place.latitude) &&
    typeof place.longitude === "number" &&
    Number.isFinite(place.longitude)
  );
}
