/** The scene's id joints, each with one writer: `.` a number or a role under an id, `/` a scope, `#` a later drawing. */
import { describe, expect, it } from "@effect/vitest"
import * as Ids from "../../scene/src/internal/scene/ids.ts"

describe("scene Ids", () => {
  it("joins a number, a role, a scope and a later drawing, each with its own joint", () => {
    expect(Ids.child("v", 0)).toBe("v.0")
    expect(Ids.sub("e1", "label")).toBe("e1.label")
    expect(Ids.under("x", "nodes/a")).toBe("x/nodes/a")
    expect(Ids.nth("card:a", 2)).toBe("card:a#2")
  })

  it("reads a scope by its whole stem and `/`, never by a longer stem", () => {
    expect(Ids.within("x", "x")).toBe(true)
    expect(Ids.within("x", "x/m")).toBe(true)
    expect(Ids.within("x", "xy/m")).toBe(false)
    expect(Ids.isUnder("x", "x")).toBe(false)
    expect(Ids.isUnder("nodes", "nodes/a/b")).toBe(true)
  })

  it("draws an id held already apart as its first free `#n`, from 2", () => {
    expect(Ids.apart(new Set(["a"]), "b")).toBe("b")
    expect(Ids.apart(new Set(["a", "a#2", "a#3"]), "a")).toBe("a#4")
    expect(Ids.again("a", (id) => id === "a#2")).toBe("a#3")
  })
})
