import { safeJsonParse } from "./utils.js";

const KEY = {
  theme: "smf.theme",
  recent: "smf.recentSchools.v1",
  favorites: "smf.favoriteSchools.v1",
  prefs: "smf.prefs.v1",
};

function readJson(key, fallback) {
  const v = localStorage.getItem(key);
  const parsed = v ? safeJsonParse(v) : null;
  return parsed ?? fallback;
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function getTheme() {
  return localStorage.getItem(KEY.theme) || "";
}

export function setTheme(theme) {
  localStorage.setItem(KEY.theme, theme);
}

export function getPrefs() {
  return readJson(KEY.prefs, { hideAllergyNumbers: false });
}

export function setPrefs(next) {
  writeJson(KEY.prefs, next);
}

export function getRecentSchools() {
  return readJson(KEY.recent, []);
}

export function pushRecentSchool(school) {
  const prev = getRecentSchools();
  const next = [school, ...prev.filter((s) => s?.sdSchulCode !== school?.sdSchulCode)].slice(
    0,
    8
  );
  writeJson(KEY.recent, next);
}

export function clearRecentSchools() {
  writeJson(KEY.recent, []);
}

export function getFavoriteSchools() {
  return readJson(KEY.favorites, []);
}

export function isFavoriteSchool(sdSchulCode) {
  return getFavoriteSchools().some((s) => s?.sdSchulCode === sdSchulCode);
}

export function toggleFavoriteSchool(school) {
  const prev = getFavoriteSchools();
  const exists = prev.some((s) => s?.sdSchulCode === school?.sdSchulCode);
  const next = exists ? prev.filter((s) => s?.sdSchulCode !== school?.sdSchulCode) : [school, ...prev];
  writeJson(KEY.favorites, next.slice(0, 50));
  return !exists;
}

