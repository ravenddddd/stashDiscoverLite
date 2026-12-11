/**
 * A short stable hash for an identity built from a few strings.
 *
 * A change detector, not a secret. FNV-1a over the joined parts: the values
 * already live in the same settings map, and a cryptographic digest would
 * need a secure context (the NAS is plain HTTP).
 */
export function fingerprint(parts: readonly string[]): string {
  const text = parts.join("\n");
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}
