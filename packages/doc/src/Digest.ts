/**
 * Short stable names for strings, for names made from content: an SVG's class names and id prefix, an agent's
 * reference to a diagram it was sent. Seven base-36 digits from 32 bits of FNV-1a over the string's UTF-16 units: the
 * same string always gets the same name, and two strings can share one, so a name proves nothing about its content.
 *
 * @since 1.0.0
 */
import * as String from "effect/String"

// pattern-exception: PAT-04 — a loop per UTF-16 unit (bench: FNV-1a over 4 KB, native 4.7 µs, an Option a unit 46 µs)
/* oxlint-disable effecttsgo/prefer-effect-string */

/**
 * A string's name: FNV-1a over its UTF-16 units, 32 bits, as seven base-36 digits. `seed` is the state to start from
 * (FNV-1a's offset basis unless given), so one string can have several independent names.
 */
export const of = (s: string, seed = 0x811c9dc5): string => {
  let h = seed
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return String.padStart((h >>> 0).toString(36), 7, "0")
}

/**
 * The same kind of name for a long string, five to seven times as fast as `of`: four FNV-1a lanes, each taking two
 * units at a time, so their multiplies overlap instead of waiting on one another. A different name from `of`'s.
 */
export const ofLong = (s: string): string => {
  // Plain lets, each lane a 32-bit integer from the start (a third faster); destructured with `i`, the loop ran 40 times
  // slower in bun.
  let a = 0x811c9dc5 | 0
  let b = 0x01000193
  let c = 0x9e3779b9 | 0
  let d = 0x85ebca6b | 0
  let i = 0
  for (; i + 7 < s.length; i += 8) {
    a = Math.imul(a ^ (s.charCodeAt(i) | (s.charCodeAt(i + 1) << 16)), 0x01000193)
    b = Math.imul(b ^ (s.charCodeAt(i + 2) | (s.charCodeAt(i + 3) << 16)), 0x01000193)
    c = Math.imul(c ^ (s.charCodeAt(i + 4) | (s.charCodeAt(i + 5) << 16)), 0x01000193)
    d = Math.imul(d ^ (s.charCodeAt(i + 6) | (s.charCodeAt(i + 7) << 16)), 0x01000193)
  }
  // The last few units, by FNV-1a from the four lanes mixed.
  return of(String.slice(s, i), Math.imul(Math.imul(Math.imul(a ^ b, 0x01000193) ^ c, 0x01000193) ^ d, 0x01000193))
}
