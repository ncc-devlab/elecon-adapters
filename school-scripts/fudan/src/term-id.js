// Both sites label semesters by academic year and season. Keep service-local
// numeric IDs inside JWGL, so the grade portal never needs a student lookup.
const SEASONS = [
  ["1", "秋", "一", "上", "fall", "autumn"],
  ["2", "春", "二", "下", "spring"],
  ["3", "夏", "暑", "三", "summer"],
  ["4", "冬", "寒", "四", "winter"],
];

export function termKey(name) {
  const parts = /^(\d{4}-\d{4})(?:学年|\s+|-)第?([1-4一二三四春夏秋冬上下寒暑]|[a-z]+)(?:季)?(?:学期)?$/i
    .exec(name.trim());
  if (!parts) return undefined;
  const index = SEASONS.findIndex(labels => labels.includes(parts[2].toLowerCase()));
  return index < 0 ? undefined : `${parts[1]}-${index + 1}`;
}
