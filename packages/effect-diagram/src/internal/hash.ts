/** A short stable name for a string: FNV-1a over its UTF-16 units, 32 bits, as seven base-36 digits. */
export const hash = (s: string): string => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36).padStart(7, "0")
}
