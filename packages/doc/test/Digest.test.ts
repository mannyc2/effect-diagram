/**
 * Short names for strings. The 32 bits behind a name are held to FNV-1a's published test vectors, and to the sum done
 * again with whole numbers of any size, where the code's own wraps at 32 bits.
 */
import * as Digest from "@effect-diagram/doc/Digest"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"

/** The UTF-16 unit at `i` of a string. */
const unit = (s: string, i: number) => Option.getOrThrow(String.charCodeAt(s, i))
const bits = (name: string) => globalThis.Number.parseInt(name, 36)
/** FNV-1a over a string's UTF-16 units, by whole numbers. */
const fnv = (s: string) =>
  globalThis.Number(Array.reduce(
    Array.makeBy(s.length, (i) => BigInt(unit(s, i))),
    0x811c9dc5n,
    (h, u) => ((h ^ u) * 0x01000193n) % 2n ** 32n
  ))

/** `s` with its unit at `i` one further on. */
const changed = (s: string, i: number) =>
  `${String.slice(s, 0, i)}${globalThis.String.fromCharCode(unit(s, i) + 1)}${String.slice(s, i + 1)}`

describe("Digest.of", () => {
  // From the FNV authors' list for the 32-bit 1a form.
  const vectors: ReadonlyArray<readonly [text: string, sum: number]> = [
    ["", 0x811c9dc5],
    ["a", 0xe40c292c],
    ["b", 0xe70c2de5],
    ["foo", 0xa9f37ed7],
    ["foobar", 0xbf9cf968]
  ]
  for (const [text, sum] of vectors) {
    it(`is FNV-1a's sum for "${text}", in base 36`, () => expect(bits(Digest.of(text))).toBe(sum))
  }

  it("is seven digits or letters, whatever the string, its low sums filled up with zeros", () => {
    const names = Array.makeBy(3_000, (i) => Digest.of(`node-${i}`))
    expect(Array.filter(names, (name) => !/^[0-9a-z]{7}$/.test(name))).toEqual([])
    // Six digits hold up to 36⁶, about half of what 32 bits do.
    expect(Array.some(names, String.startsWith("0"))).toBe(true)
  })

  it("takes each UTF-16 unit whole, past a byte too", () => {
    for (const text of ["é", "Überblick", "日本", "🙂", "a\u0000b"]) expect(bits(Digest.of(text)), text).toBe(fnv(text))
  })

  it("goes on from a sum it is given, so a string has as many names as there are seeds", () => {
    expect(Digest.of("bar", bits(Digest.of("foo")))).toBe(Digest.of("foobar"))
    expect(Digest.of("foo", 1)).not.toBe(Digest.of("foo", 2))
  })
})

describe("Digest.ofLong", () => {
  // Three rounds of eight units, and three units more.
  const text = "flowchart LR; a --> b --> c"

  it("is the same for the same string, in the same form as `of`'s, and another than `of`'s", () => {
    expect(text).toHaveLength(27)
    expect(Digest.ofLong(text)).toMatch(/^[0-9a-z]{7}$/)
    expect(Digest.ofLong(text)).toBe(Digest.ofLong(`${String.slice(text, 0, 9)}${String.slice(text, 9)}`))
    expect(Digest.ofLong(text)).not.toBe(Digest.of(text))
  })

  it("is another for a string with any one letter changed, or cut short anywhere", () => {
    const places = Array.range(0, text.length - 1)
    const others = [
      text,
      ...Array.map(places, (i) => changed(text, i)),
      ...Array.map(places, (i) => String.slice(text, 0, i))
    ]
    expect(others).toHaveLength(55)
    expect(Array.dedupe(Array.map(others, Digest.ofLong))).toHaveLength(55)
  })

  it("spreads over all its digits: of a thousand strings that differ in a number, none share a name", () => {
    const names = Array.makeBy(1_000, (i) => Digest.ofLong(`<path id="edge-${i}" d="M0 0L10 10"/>`))
    expect(Array.dedupe(names)).toHaveLength(1_000)
    // Half of 32 bits' sums are past the middle.
    const high = Array.filter(names, (name) => bits(name) >= 2 ** 31).length
    expect(Number.between(high, { minimum: 400, maximum: 600 })).toBe(true)
  })
})
