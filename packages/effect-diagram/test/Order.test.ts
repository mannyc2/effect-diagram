/**
 * Order keys: a key between two others always exists, sorts between them as a plain string, and is itself a key, so a
 * list kept by keys takes any number of inserts anywhere without renumbering.
 */
import * as Order from "@effect-diagram/doc/Order"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

const key = (s: string): Order.OrderKey => Order.OrderKey.make(s)

describe("Order.keyBetween", () => {
  it("puts a first key in the middle, and a key at either end beyond the rest", () => {
    const first = Order.keyBetween(Option.none(), Option.none())
    expect(first).toBe("V")
    expect(Order.keyBetween(Option.some(first), Option.none()) > first).toBe(true)
    expect(Order.keyBetween(Option.none(), Option.some(first)) < first).toBe(true)
  })

  it("finds a key between neighbours, between a key and its own extension, and below the lowest", () => {
    const cases: ReadonlyArray<readonly [string, string]> = [["1", "2"], ["V", "V1"], ["V", "V01"], ["1z", "2"], [
      "0V",
      "1"
    ], ["V5", "V6"]]
    for (const [a, b] of cases) {
      const k = Order.keyBetween(Option.some(key(a)), Option.some(key(b)))
      expect([a < k, k < b, Order.isOrderKey(k)]).toEqual([true, true, true])
    }
    const low = Order.keyBetween(Option.none(), Option.some(key("01")))
    expect([low < "01", Order.isOrderKey(low)]).toEqual([true, true])
  })

  it("keeps a list in order through many inserts anywhere", () => {
    const keys: Array<Order.OrderKey> = []
    for (let i = 0; i < 400; i++) {
      const at = (i * 7919) % (keys.length + 1)
      keys.splice(at, 0, Order.keyBetween(Array.get(keys, at - 1), Array.get(keys, at)))
    }
    expect(Array.every(keys, Order.isOrderKey)).toBe(true)
    expect(Array.sort(keys, Order.order)).toEqual(keys)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it("rejects keys out of order, and a key that ends in the lowest digit", () => {
    expect(() => Order.keyBetween(Option.some(key("W")), Option.some(key("V")))).toThrow(/out of order/)
    expect(Order.isOrderKey("V0")).toBe(false)
    expect(Order.isOrderKey("")).toBe(false)
  })
})
