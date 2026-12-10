/**
 * Message catalogs are `.jsonc`: strict JSON plus comments, used to record
 * where a string was taken from. The build and Vitest each parse them into a
 * module; TypeScript only needs to know the shape.
 *
 * The wildcard covers every `.jsonc`, and the shape is a flat message map.
 * A `.jsonc` added for something else (structured settings, say) would not
 * fit this declaration and needs its own.
 */
declare module "*.jsonc" {
  const messages: Record<string, string>;
  export default messages;
}
