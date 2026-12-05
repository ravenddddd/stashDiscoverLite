/**
 * Version answers as the downloaders spell them ("v5.2.0", "4.6.2").
 *
 * An absent or unreadable version reads as "yes": a feature gate should not
 * take a control away because the client could not be asked.
 */
export function versionAtLeast(
  version: string,
  want: [number, number, number]
): boolean {
  const match = /^v?(\d+)\.(\d+)(?:\.(\d+))?/i.exec(version.trim());
  if (!match) return true;
  const have = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
  for (let index = 0; index < want.length; index += 1) {
    const current = have[index] ?? 0;
    const target = want[index] ?? 0;
    if (current > target) return true;
    if (current < target) return false;
  }
  return true;
}
