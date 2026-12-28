/** The contrast law on the built-in looks, and on one whose text does not read. */
import { describe, expect, it } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Testing from "effect-diagram/testing"

describe("Testing.contrast", () => {
  it("passes the four looks, with every CSS colour name tinted", () => {
    for (const look of [Look.standard, Look.print, Look.contrast, Look.mermaid]) {
      expect(Testing.contrast(look), look.name).toEqual({ law: "contrast", ok: true })
    }
  })

  it("fails a look whose text does not read", () => {
    expect(Testing.contrast(Look.merge(Look.standard, { light: { text: "#cccccc" } })).ok).toBe(false)
  })
})
