/**
 * Microbenchmark of a paragraph that changes its font at every character: Latin letters and Chinese ones by turns, each
 * family standing in for what the other lacks. Its time is to grow as its length does: four times the text, four times
 * as long. One that goes over every stretch of the text for each word takes sixteen.
 *
 *   bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts text'
 */
import * as Text from "effect-diagram/Text"
import * as String from "effect/String"
import { describe, test } from "vitest"

const face = (has: (cp: number) => boolean): Text.Table => ({
  unitsPerEm: 10,
  ascent: 8,
  descent: -2,
  advance: () => 10,
  has
})
const measure = Text.fromTables(
  new Map([["Latin", face((cp) => cp < 0x7f)], ["Han", face((cp) => cp >= 0x4e00 && cp < 0xa000)]])
)
const paragraph = (pairs: number, fallback?: ReadonlyArray<string>) => () =>
  void measure({
    text: String.repeat("a\u{732b}", pairs),
    font: { family: "Latin", size: 10, fallback },
    maxWidth: 300,
    wrap: "fill"
  })

describe("text", () => {
  test("a paragraph in two families", async ({ bench }) => {
    await bench.compare(
      bench("2,000 characters", paragraph(1000, ["Han"])),
      bench("8,000 characters", paragraph(4000, ["Han"])),
      bench("8,000 characters of one family", paragraph(4000))
    )
  })
})
