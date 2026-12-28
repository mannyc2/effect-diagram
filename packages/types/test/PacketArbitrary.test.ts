import * as Testing from "@effect-diagram/testing/testing"
import { MAX_ROWS, Model, Packet } from "@effect-diagram/types/types/packet"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"

const decode = Schema.decodeUnknownExit(Model)

/** A header of `widths`' fields, `bitsPerRow` a row when given. */
const header = (widths: ReadonlyArray<number>, bitsPerRow?: number) => ({
  fields: Array.map(widths, (bits, i) => ({ id: `f${i}`, label: `Field ${i}`, bits })),
  ...(bitsPerRow === undefined ? {} : { bitsPerRow })
})

/** How many rows a model takes. */
const rows = (m: { readonly fields: ReadonlyArray<{ readonly bits: number }>; readonly bitsPerRow?: number }) =>
  Math.ceil(Number.sumAll(Array.map(m.fields, (f) => f.bits)) / (m.bitsPerRow ?? 32))

// What a Packet model may be is its Schema's: the bounds on what `Testing.arbitrary` draws leave decoding as it was.
describe("Packet's model", () => {
  it("still takes a field of 1,000,000 bits, a row of 4096 bits and exactly MAX_ROWS rows", () => {
    expect(MAX_ROWS).toBe(10_000)
    expect(Exit.isSuccess(decode(header([1_000_000], 4096)))).toBe(true)
    expect(Exit.isSuccess(decode(header(Array.replicate(1_000_000, 10), 1000)))).toBe(true)
    expect(Exit.isSuccess(decode(header([MAX_ROWS * 32])))).toBe(true)
  })

  it("still refuses a field over 1,000,000 bits, a row over 4096 and a packet over MAX_ROWS rows", () => {
    expect(Exit.isFailure(decode(header([1_000_001], 4096)))).toBe(true)
    expect(Exit.isFailure(decode(header([8], 4097)))).toBe(true)
    expect(Exit.isFailure(decode(header([...Array.replicate(1_000_000, 10), 1], 1000)))).toBe(true)
    expect(Exit.isFailure(decode(header([MAX_ROWS * 32 + 1])))).toBe(true)
  })
})

describe("Testing.arbitrary(Packet)", () => {
  it.effect("draws headers of a few dozen rows, a field at most 512 bits and a row at most 128", () =>
    Effect.gen(function*() {
      const models = yield* Arbitrary.sampleEffect(Testing.arbitrary(Packet), { count: 50, size: 8, seed: 1 })
      expect(models).toHaveLength(50)
      const bits = Array.flatMap(models, (m) => Array.map(m.fields, (f) => f.bits))
      expect(Array.filter(bits, (b) => b > 512)).toEqual([])
      expect(Array.filter(models, (m) => (m.bitsPerRow ?? 32) > 128)).toEqual([])
      // Eight fields of 512 bits at a bit a row is the most; most are far fewer.
      const each = Array.sort(Array.map(models, rows), Number.Order)
      expect(Array.filter(each, (r) => r > 8 * 512)).toEqual([])
      expect(each[25]).toBeLessThan(100)
    }))
})
