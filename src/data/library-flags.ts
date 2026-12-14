/**
 * The two library flags every catalog read derives from one `includeOwned`.
 *
 * The server treats `missingOnly` and `includeOwned` as the two halves of one
 * choice; keeping the pair in one helper stops a read from sending only one
 * and skipping the ownership mirror it filters by.
 */
export function libraryFlags(includeOwned: boolean): {
  missingOnly: boolean;
  includeOwned: boolean;
} {
  return { missingOnly: !includeOwned, includeOwned };
}
