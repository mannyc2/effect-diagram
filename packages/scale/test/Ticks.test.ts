/** `Scale.ticks` and `Scale.thin`: which values are labelled, and what is said when some are left out. */
import * as Scale from "@effect-diagram/scale/Scale"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"

/** Labels 7 px a character. */
const width = (label: string) => label.length * 7

const scaleOf = (kind: Scale.Kind, domain: ReadonlyArray<number | string>, length = 1000) =>
  Scale.make({ kind, domain, range: [0, length] })
/** The ticks of a scale in a room as long as its range. */
const ticked = (scale: Scale.Scale, room = scale.range[1]) => Scale.ticks(scale, { room, width })
const labels = (scale: Scale.Scale, room?: number) => Array.map(ticked(scale, room).ticks, (t) => t.label)
const values = (scale: Scale.Scale) => Array.map(ticked(scale).ticks, (t) => t.value)
const messages = (found: Scale.Ticked) => Array.map(found.problems, (p) => p.message)

describe("the ticks of a linear scale", () => {
  const cases: ReadonlyArray<readonly [string, ReadonlyArray<number>, ReadonlyArray<string>]> = [
    ["round steps", [0, 90], ["0", "10", "20", "30", "40", "50", "60", "70", "80", "90"]],
    ["every second step where there would be eleven", [0, 1000], ["0", "200", "400", "600", "800", "1000"]],
    ["labels rounded to six places", [0, 1], ["0", "0.2", "0.4", "0.6", "0.8", "1"]],
    // Steps of 2 from 4 to 26 are twelve values, so every second is kept.
    ["only the steps inside the domain", [3, 27], ["4", "8", "12", "16", "20", "24"]],
    ["from the high end on a domain that runs down", [40, -40], [
      "40",
      "30",
      "20",
      "10",
      "0",
      "-10",
      "-20",
      "-30",
      "-40"
    ]],
    ["the one value of a domain with equal ends", [5, 5], ["5"]],
    ["0 to 1 without a number in the domain", [NaN], ["0", "0.2", "0.4", "0.6", "0.8", "1"]]
  ]
  for (const [name, domain, expected] of cases) {
    it(`are ${name}`, () => {
      expect(labels(scaleOf("linear", domain))).toEqual(expected)
    })
  }

  it("say nothing when none is left out", () => {
    expect(ticked(scaleOf("linear", [0, 1000])).problems).toEqual([])
  })

  it("are the low end alone where the span is past what a number holds", () => {
    expect(values(scaleOf("linear", [-1e308, 1e308]))).toEqual([-1e308])
  })

  it("rise, inside the domain, where the step is finer than the numbers are", () => {
    // Doubles near 1e16 stand 2 apart, and the step is 1.
    const made = values(scaleOf("linear", [1e16, 1e16 + 10]))
    expect(made).toEqual([1e16, 1e16 + 2, 1e16 + 4, 1e16 + 6, 1e16 + 8, 1e16 + 10])
  })
})

describe("the ticks of a narrow axis", () => {
  it("take a coarser step, and say so as a note", () => {
    // Room for 3 labels of "1000" and a gap: steps of 500.
    const found = ticked(scaleOf("linear", [0, 1000], 120))
    expect(Array.map(found.ticks, (t) => t.label)).toEqual(["0", "500", "1000"])
    expect(found.problems).toMatchObject([{
      code: "thinned-ticks",
      severity: "info",
      message: "3 of 6 axis labels left out to fit; a coarser step is taken",
      expected: 6,
      related: ["0", "500", "1000"]
    }])
  })

  it("count the steps by the wider of the two end labels", () => {
    // Two labels of "-1000" and a gap fit in 86; five of "0" would.
    expect(labels(scaleOf("linear", [-1000, 0]), 86)).toEqual(["-1000", "-500", "0"])
  })

  for (const room of [0, -50, NaN]) {
    it(`label both ends in a room of ${room}`, () => {
      expect(labels(scaleOf("linear", [0, 1000]), room)).toEqual(["0", "1000"])
    })
  }

  it("try a coarser step again while labels between the ends collide", () => {
    const format = (v: number) => (v === 0 || v === 1000 ? "" : String.repeat("x", 10))
    const found = Scale.ticks(scaleOf("linear", [0, 1000], 300), { room: 300, width, format })
    expect(Array.map(found.ticks, (t) => t.value)).toEqual([0, 500, 1000])
    expect(messages(found)).toEqual(["3 of 6 axis labels left out to fit; a coarser step is taken"])
  })

  it("keep one label where even the two ends collide", () => {
    const found = ticked(scaleOf("linear", [0, 1000], 20))
    expect(Array.map(found.ticks, (t) => t.label)).toEqual(["0"])
    expect(messages(found)).toEqual(["5 of 6 axis labels left out to fit; a coarser step is taken"])
  })

  it("are thinned where no coarser step has fewer values", () => {
    // Powers of ten stay four however few are asked for; only the first and last stand clear.
    const found = ticked(scaleOf("log", [1, 1000], 30))
    expect(Array.map(found.ticks, (t) => t.value)).toEqual([1, 1000])
    expect(messages(found)).toEqual(["2 of 4 axis labels left out to fit; every 3rd is kept"])
  })

  it("take the labels a format writes", () => {
    const found = Scale.ticks(scaleOf("linear", [0, 90]), { room: 1000, width, format: (v) => `${v}%` })
    expect(found.ticks[1]).toEqual({ value: 10, label: "10%" })
  })

  it("are the same with the options given first", () => {
    const scale = scaleOf("linear", [0, 90])
    expect(Scale.ticks({ room: 1000, width })(scale)).toEqual(Scale.ticks(scale, { room: 1000, width }))
  })
})

describe("the ticks of a log scale", () => {
  const cases: ReadonlyArray<readonly [string, ReadonlyArray<number>, ReadonlyArray<number>]> = [
    ["the powers of ten", [1, 10_000], [1, 10, 100, 1000, 10_000]],
    ["the two powers of ten of a domain that has two", [1, 90], [1, 10]],
    ["one to nine times them where there is one power", [2, 20], [2, 3, 4, 5, 6, 7, 8, 9, 10, 20]],
    ["one to nine times them where there is no power", [2, 9], [2, 3, 4, 5, 6, 7, 8, 9]],
    ["from 1 on a domain from 0", [0, 100], [1, 10, 100]],
    ["from the high end on a domain that runs down", [100, 1], [100, 10, 1]],
    ["none where the domain has nothing above 0", [-10, -1], []],
    ["the one value of a domain with equal ends", [5, 5], [5]],
    ["none for equal ends at 0", [0, 0], []]
  ]
  for (const [name, domain, expected] of cases) {
    it(`are ${name}`, () => {
      expect(values(scaleOf("log", domain))).toEqual(expected)
    })
  }

  it("take an end that rounding puts a hair outside", () => {
    // 3 × 0.1 and 7 × 0.1 are both a little over 0.3 and 0.7.
    expect(labels(scaleOf("log", [0.3, 0.7]))).toEqual(["0.3", "0.4", "0.5", "0.6", "0.7"])
  })

  it("start a domain from 0 that ends by 1 a tenth of the way to its end", () => {
    expect(labels(scaleOf("log", [0, 0.5]))).toEqual([
      "0.05",
      "0.06",
      "0.07",
      "0.08",
      "0.09",
      "0.1",
      "0.2",
      "0.3",
      "0.4",
      "0.5"
    ])
  })
})

describe("the ticks of a time scale", () => {
  it("are every second month of a year, named by month and the first by year", () => {
    const year = scaleOf("time", [Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31)], 1200)
    const found = ticked(year)
    expect(Array.map(found.ticks, (t) => t.label)).toEqual(["2026", "March", "May", "July", "September", "November"])
    expect(Array.map(found.ticks, (t) => t.value)).toEqual(Array.map([0, 2, 4, 6, 8, 10], (m) => Date.UTC(2026, m, 1)))
  })
})

describe("the ticks of names", () => {
  const months = ["January", "February", "March", "April", "May", "June"]

  it("are every kth name, the fewest left out that clear each other", () => {
    const found = ticked(scaleOf("band", months, 200))
    expect(Array.map(found.ticks, (t) => t.label)).toEqual(["January", "March", "May"])
    expect(found.problems).toMatchObject([{
      code: "thinned-ticks",
      severity: "info",
      message: "3 of 6 axis labels left out to fit; every 2nd is kept",
      expected: 6,
      related: ["January", "March", "May"]
    }])
  })

  it("are all of them when they fit", () => {
    expect(ticked(scaleOf("point", ["a", "b", "c"], 300))).toEqual({
      ticks: [{ value: "a", label: "a" }, { value: "b", label: "b" }, { value: "c", label: "c" }],
      problems: []
    })
  })

  it("format the numbers among them, not the text", () => {
    const scale = scaleOf("band", [1, "two"])
    const found = Scale.ticks(scale, { room: 1000, width, format: (v) => `#${v}` })
    expect(Array.map(found.ticks, (t) => t.label)).toEqual(["#1", "two"])
  })
})

describe("thin", () => {
  const three = Array.map([0, 1, 2], (i) => ({ value: i, label: `${i}` }))
  /** `count` ticks 10 px apart. */
  const apart = (count: number) => {
    const domain = Array.range(0, count - 1)
    return {
      scale: scaleOf("point", domain, 10 * (count - 1)),
      ticks: Array.map(domain, (i) => ({ value: i, label: `${i}` }))
    }
  }

  it("keeps labels that just leave the gap of 8 between them", () => {
    const { scale, ticks } = apart(3)
    expect(Scale.thin(scale, ticks, () => 2).ticks).toEqual(three)
    expect(Scale.thin(scale, ticks, () => 2.5).ticks).toEqual([three[0], three[2]])
  })

  const ordinals: ReadonlyArray<readonly [number, string]> = [
    [2, "2nd"],
    [3, "3rd"],
    [4, "4th"],
    [11, "11th"],
    [12, "12th"],
    [13, "13th"],
    [21, "21st"],
    [22, "22nd"],
    [23, "23rd"]
  ]
  for (const [k, said] of ordinals) {
    it(`says every ${said} is kept when that is the step`, () => {
      const { scale, ticks } = apart(2 * k + 1)
      const found = Scale.thin(scale, ticks, () => 10 * k - 8)
      expect(messages(found)).toEqual([
        `${2 * k - 2} of ${2 * k + 1} axis labels left out to fit; every ${said} is kept`
      ])
    })
  }

  it("keeps the first tick alone when no two clear each other", () => {
    const { scale, ticks } = apart(3)
    expect(Scale.thin(scale, ticks, () => 1000).ticks).toEqual([three[0]])
  })

  it("leaves one tick, and none, as they are", () => {
    const { scale } = apart(3)
    for (const ticks of [[], Array.take(three, 1)]) {
      expect(Scale.thin(scale, ticks, () => 1000)).toEqual({ ticks, problems: [] })
    }
  })

  it("is the same with the scale given last", () => {
    const { scale, ticks } = apart(3)
    expect(Scale.thin(ticks, () => 2.5)(scale)).toEqual(Scale.thin(scale, ticks, () => 2.5))
  })
})
