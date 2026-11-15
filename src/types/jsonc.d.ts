/**
 * Message catalogs are `.jsonc`: strict JSON plus comments, used to record
 * where a string was taken from. The build and Vitest each parse them into a
 * module; TypeScript only needs to know the shape.
 */
declare module "*.jsonc" {
  const value: Record<string, string>;
  export default value;
}
