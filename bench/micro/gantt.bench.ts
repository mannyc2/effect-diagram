/**
 * Microbenchmark of a Gantt chart's schedule at its longest: one task of 5,000 years, 1.8 million days, each asked
 * whether it is excluded. A day is told by its number; one whose date is written and read again takes many times as
 * long, and a chart that asks for it would hold a page still.
 *
 *   bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts gantt'
 */
import { plan } from "effect-diagram/types/gantt"
import { describe, test } from "vitest"

const without = (day: string) => ({
  excludes: [day],
  tasks: [{ id: "a", name: "a", start: "2024-01-01", duration: "5000y" }]
})

describe("gantt", () => {
  test("a schedule of 5,000 years", async ({ bench }) => {
    await bench.compare(
      bench("without one day", () => void plan(without("2024-01-03"))),
      bench("without weekends, given up at the most an end is pushed", () => void plan(without("weekends")))
    )
  })
})
