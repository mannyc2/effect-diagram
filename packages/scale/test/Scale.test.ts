/** `Scale.make`: where each kind of scale puts a value, and what domain it keeps. */
import * as Scale from "@effect-diagram/scale/Scale"
import * as Time from "@effect-diagram/scale/Time"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"

type Values = ReadonlyArray<number | string>
const linear = (domain: Values, range: readonly [number, number] = [0, 100]) =>
  Scale.make({ kind: "linear", domain, range })
const log = (domain: Values, range: readonly [number, number]) => Scale.make({ kind: "log", domain, range })
const mapped = (scale: Scale.Scale, values: Values) => Array.map(values, scale.map)

describe("a linear scale", () => {
  it("maps in proportion, also beyond its ends", () => {
    expect(mapped(linear([0, 10]), [-1, 0, 2.5, 10, 20])).toEqual([-10, 0, 25, 100, 200])
  })

  it("runs backwards over a range that does", () => {
    expect(linear([0, 10], [100, 0]).map(2.5)).toBe(75)
  })

  it("reads a number written as text, and gives NaN for what is none", () => {
    expect(mapped(linear([0, 10]), ["5", "x", "", NaN])).toEqual([50, NaN, NaN, NaN])
  })

  it("is a time scale under another name", () => {
    const week = Scale.make({ kind: "time", domain: [0, Time.WEEK], range: [0, 700] })
    expect([week.kind, week.map(Time.DAY), week.bandwidth, week.range]).toEqual(["time", 100, 0, [0, 700]])
  })

  const domains: ReadonlyArray<readonly [string, Values, ReadonlyArray<number>]> = [
    ["the least and the greatest of its values", [3, 1, 9], [1, 9]],
    ["turned round when the first value is after the last", [3, 9, 1], [9, 1]],
    ["its finite values only", [100, "", 0, NaN, Infinity], [100, 0]],
    ["0 to 1 without any number", ["x", NaN], [0, 1]],
    ["0 to 1 without any value", [], [0, 1]]
  ]
  for (const [name, domain, expected] of domains) {
    it(`has for its domain ${name}`, () => {
      expect(linear(domain).domain).toEqual(expected)
    })
  }

  it("puts every number in the middle of the range when its ends are equal", () => {
    expect(mapped(linear([5, 5], [0, 200]), [5, 7, NaN, "x"])).toEqual([100, 100, NaN, NaN])
  })
})

describe("a log scale", () => {
  it("gives each power of ten the same room", () => {
    const scale = log([1, 1000], [0, 300])
    expect(Array.map([1, 10, 100, 1000], (v) => Math.round(scale.map(v)))).toEqual([0, 100, 200, 300])
    expect(log([1000, 1], [0, 300]).map(100)).toBeCloseTo(100, 10)
  })

  it("puts 0 and less at the low end of a domain above 0", () => {
    expect(mapped(log([10, 1000], [0, 200]), [0, -3, 10])).toEqual([0, 0, 0])
  })

  it("starts a domain from 0 at 1", () => {
    const scale = log([0, 100], [0, 400])
    expect(mapped(scale, [0, -5, 0.5, 1, 10, 100])).toEqual([0, 0, 0, 0, 200, 400])
    expect(scale.domain).toEqual([0, 100])
  })

  it("starts a domain from 0 that ends by 1 a tenth of the way to its end", () => {
    const scale = log([0, 0.5], [0, 100])
    expect(Array.map([0, 0.05, Math.sqrt(0.05 * 0.5), 0.5], (v) => Math.round(scale.map(v)))).toEqual([0, 0, 50, 100])
  })

  it("puts everything in the middle where the domain has nothing above 0", () => {
    expect(mapped(log([-10, -1], [0, 100]), [-5, 3])).toEqual([50, 50])
  })

  it("gives NaN for what is no number", () => {
    expect(mapped(log([0, 100], [0, 1]), ["x", NaN])).toEqual([NaN, NaN])
  })
})

describe("a nice domain", () => {
  const nice = (kind: Scale.Kind, domain: Values) => Scale.make({ kind, domain, range: [0, 100], nice: true }).domain

  const linears: ReadonlyArray<readonly [string, Values, ReadonlyArray<number>]> = [
    ["widens to round steps", [3, 97], [0, 100]],
    ["keeps its direction", [97, 3], [100, 0]],
    ["widens fractions", [0.13, 0.87], [0.1, 0.9]],
    ["widens below 0", [-97, -3], [-100, -0]],
    ["stays when its ends are equal", [5, 5], [5, 5]]
  ]
  for (const [name, domain, expected] of linears) {
    it(name, () => {
      expect(nice("linear", domain)).toEqual(expected)
    })
  }

  it("leaves a log domain as it is", () => {
    expect(nice("log", [3, 97])).toEqual([3, 97])
  })

  const at = (month: number, day = 1, hour = 0, year = 2026) => Date.UTC(year, month - 1, day, hour)
  const times: ReadonlyArray<readonly [string, Values, ReadonlyArray<number>]> = [
    ["to whole days", [at(3, 5, 10), at(3, 14, 12)], [at(3, 5), at(3, 15)]],
    ["no further than an end already whole", [at(3, 5, 10), at(3, 14)], [at(3, 5), at(3, 14)]],
    ["to whole months", [at(1, 15), at(10, 20)], [at(1), at(11)]],
    // 38 years are ticked every 5: the end goes that far past the start of its year.
    ["to years, the end a whole step further", [at(6, 1, 0, 1985), at(2, 1, 0, 2024)], [
      at(1, 1, 0, 1985),
      at(1, 1, 0, 2029)
    ]]
  ]
  for (const [name, domain, expected] of times) {
    it(`widens times ${name}`, () => {
      expect(nice("time", domain)).toEqual(expected)
    })
  }

  it("is not made unless asked for", () => {
    expect(linear([3, 97]).domain).toEqual([3, 97])
  })
})

describe("a band scale", () => {
  const band = (domain: Values, range: readonly [number, number], padding?: number) =>
    Scale.make({ kind: "band", domain, range, padding })

  it("shares its range among the values", () => {
    const scale = band(["a", "b", "c", "d"], [0, 100])
    expect([mapped(scale, ["a", "b", "d"]), scale.bandwidth]).toEqual([[0, 25, 75], 25])
  })

  it("leaves the padding's share of a step before each band and after the last", () => {
    // Two bands and half a step more in 100: a step of 40, of which half is band.
    const scale = band(["a", "b"], [0, 100], 0.5)
    expect([mapped(scale, ["a", "b"]), scale.bandwidth]).toEqual([[20, 60], 20])
  })

  it("starts from the other end over a range that runs backwards, its width still positive", () => {
    const scale = band(["a", "b"], [100, 0], 0.5)
    expect([mapped(scale, ["a", "b"]), scale.bandwidth]).toEqual([[60, 20], 20])
  })

  for (const padding of [-1, NaN, Infinity]) {
    it(`takes a padding of ${padding} for none`, () => {
      expect(band(["a", "b"], [0, 100], padding).bandwidth).toBe(50)
    })
  }

  it("keeps a band of almost no width, never a negative one, at a padding of 1 or more", () => {
    const { bandwidth } = band(["a", "b"], [0, 100], 1.5)
    expect(bandwidth > 0 && bandwidth < 1e-6).toBe(true)
  })

  it("takes values that read alike for one, the first of them", () => {
    const scale = band([1, "a", "1", "a"], [0, 100])
    expect([scale.domain, mapped(scale, [1, "1", "a"])]).toEqual([[1, "a"], [0, 0, 50]])
  })

  it("gives NaN for a value it does not have, and one band of the whole range to none", () => {
    const scale = band([], [0, 100])
    expect([scale.domain, scale.bandwidth, scale.map("a")]).toEqual([[], 100, NaN])
  })
})

describe("a point scale", () => {
  const point = (domain: Values, range: readonly [number, number], padding?: number) =>
    Scale.make({ kind: "point", domain, range, padding })

  it("puts its first value at one end and its last at the other", () => {
    const scale = point(["a", "b", "c"], [0, 100])
    expect([mapped(scale, ["a", "b", "c", "d"]), scale.bandwidth]).toEqual([[0, 50, 100, NaN], 0])
  })

  it("runs backwards over a range that does", () => {
    expect(mapped(point(["a", "b", "c"], [100, 0]), ["a", "c"])).toEqual([100, 0])
  })

  it("leaves the padding's share of a step at each end", () => {
    // Three steps between and two halves at the ends: four steps of 25.
    expect(mapped(point(["a", "b", "c", "d"], [0, 100], 0.5), ["a", "b", "d"])).toEqual([12.5, 37.5, 87.5])
  })

  it("puts a value alone in the middle", () => {
    expect(point(["only"], [20, 80], 0.3).map("only")).toBe(50)
  })
})
