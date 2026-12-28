export function documentedDepartment(refs, institution) {
  // 先核對每一筆來源的逐校指定，再採用共用的系所名稱。
  const specific = refs.find((ref) => ref.departments?.[institution]);
  if (specific) return specific.departments[institution];
  return refs.find((ref) => ref.department && ref.institutions?.includes(institution))?.department;
}
