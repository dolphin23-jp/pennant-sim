/**
 * The name printed across the shoulders of a uniform: the family name alone, as on a real
 * uniform. Names are stored as 「姓 名」 (a space — \s takes the ideographic one too — or a middle
 * dot between), so the first part is the family name; a name with no break is printed whole.
 */
export function uniformName(name: string): string {
  const [first = ''] = name.trim().split(/[\s・]+/);
  return first || name.trim();
}
