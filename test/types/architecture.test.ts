import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Mark, Picture, Problem, Svg, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Architecture } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"
import { typeOf } from "../reading.ts"

const read = (text: string): Architecture.Model => Result.getOrThrow(Mermaid.Architecture.decode(text))

describe("architecture", () => {

  const SAMPLE = [
    "architecture-beta",
    "  title Stack",
    "  group api(cloud)[API]",
    "  group inner[Inner] in api",
    "  service db(database)[Database] in api",
    "  service server(server)[Server] in inner",
    "  service text \"Hi\" [Text]",
    "  junction j",
    "  junction k in api",
    "  db:R -[reads]-> L:server",
    "  server{group}:B <--> T:text{group}",
    "  j:R -- L:k",
    "  align row db text"
  ].join("\n")

  it("reads groups, services, junctions, edges and alignments", () => {
    const model = read(SAMPLE)
    expect(model.title).toBe("Stack")
    expect(model.groups.map((group) => group.id)).toEqual(["api", "inner"])
    expect(model.groups[1]?.in).toBe("api")
    expect(model.services.map((service) => [service.id, service.icon, service.text])).toEqual([["db", "database", undefined], ["server", "server", undefined], ["text", undefined, "Hi"]])
    expect(model.junctions.map((junction) => junction.in)).toEqual([undefined, "api"])
    expect(model.edges[0]).toEqual({ from: { id: "db", side: "R" }, to: { id: "server", side: "L", arrow: true }, title: "reads" })
    expect(model.edges[1]?.from).toEqual({ id: "server", side: "B", arrow: true, group: true })
    expect(model.aligns).toEqual([{ direction: "row", members: ["db", "text"] }])
  })

  it("makes groups first, so a service can sit in a group written after it", () => {
    const model = read("architecture-beta\n  service a in g\n  group g\n")
    expect(model.services[0]?.in).toBe("g")
  })

  it("says where a text can't be read, pointing at the name", () => {
    for (const text of ["architecture-beta\n  service a in nope", "architecture-beta\n  service a\n  service a", "architecture-beta\n  group g\n  a:L -- R:g", "architecture-beta\n  service a\n  align row a", "architecture-beta\n  service a\n  service b\n  a:L{group} -- R:b", "architecture-beta\n  group", "service a"]) {
      expect(Result.isFailure(Mermaid.Architecture.decode(text))).toBe(true)
    }
    const failed = Mermaid.Architecture.decode("architecture-beta\n  service a\n  a:R -- L:ghost\n")
    expect(Result.isFailure(failed) && failed.failure.problems[0]?.at?.line).toBe(3)
  })

  it("reads an id that starts with a side letter as a side and the rest, as Mermaid does", () => {
    expect(Result.isFailure(Mermaid.Architecture.decode("architecture-beta\n  service Bar\n  service b\n  Bar:R -- L:b"))).toBe(true)
  })

  describe("round trip", () => {
    it("writes the sample back as the same model", () => {
      const model = read(SAMPLE)
      const written = encoded(Mermaid.Architecture, model)
      const again = Mermaid.Architecture.decode(written)
      if (Result.isFailure(again)) throw new Error(`${again.failure.message}\n${written}`)
      expect(again.success).toEqual(model)
    })

    it("writes every corpus example back as the same model", () => {
      corpus("architecture").forEach((text, index) => {
        const model = read(text)
        const written = encoded(Mermaid.Architecture, model)
        const again = Mermaid.Architecture.decode(written)
        if (Result.isFailure(again)) throw new Error(`example ${index}: ${again.failure.message}\n${written}`)
        expect(again.success).toEqual(model)
      })
    })

    it("quotes a title that has a bracket in it", () => {
      const model = Architecture.make({ title: "T", services: { a: { title: "a [b] c" }, b: { title: "it's" } }, edges: [{ from: "a:R", to: "L:b", title: "x]y" }] })
      const again = Mermaid.Architecture.decode(encoded(Mermaid.Architecture, model))
      expect(Result.isSuccess(again) && again.success).toEqual(model)
    })
  })

  describe("check", () => {
    const codes = (model: Architecture.Model) => Architecture.check(model).map((problem) => problem.code)

    it("reports nothing for a sound diagram", () => {
      expect(codes(read(SAMPLE))).toEqual([])
      expect(codes(Architecture.make({ services: { a: {}, b: {} }, edges: [{ from: "a:R", to: "L:b" }] }))).toEqual([])
    })

    it("finds an id used twice, a parent that is missing, in itself or not a group", () => {
      const base: Architecture.Model = { groups: [], services: [], junctions: [], edges: [], aligns: [] }
      expect(codes({ ...base, services: [{ id: "a" }, { id: "a" }] })).toContain("id-twice")
      expect(codes({ ...base, services: [{ id: "a", in: "g" }] })).toContain("parent-unknown")
      expect(codes({ ...base, groups: [{ id: "g", in: "g" }] })).toContain("in-itself")
      expect(codes({ ...base, services: [{ id: "a" }, { id: "b", in: "a" }] })).toContain("parent-not-group")
    })

    it("finds an edge to nothing or to a group, and a group flag with no border", () => {
      const base: Architecture.Model = { groups: [{ id: "g" }], services: [{ id: "a", in: "g" }, { id: "b", in: "g" }], junctions: [], edges: [], aligns: [] }
      expect(codes({ ...base, edges: [{ from: { id: "a", side: "R" }, to: { id: "zz", side: "L" } }] })).toContain("edge-unknown")
      expect(codes({ ...base, edges: [{ from: { id: "a", side: "R" }, to: { id: "g", side: "L" } }] })).toContain("edge-to-group")
      expect(codes({ ...base, edges: [{ from: { id: "a", side: "R", group: true }, to: { id: "b", side: "L" } }] })).toContain("edge-group-border")
    })

    it("changes a name that names nothing to the nearest that would hold there, and gives none for a name that is a group's or declared later", () => {
      const changes = (model: Architecture.Model, code: string) => Architecture.check(model).flatMap((problem) => (problem.code === code ? [problem.change] : []))
      const base: Architecture.Model = { groups: [{ id: "cloud" }], services: [{ id: "api" }, { id: "web" }], junctions: [], edges: [], aligns: [] }
      expect(changes({ ...base, services: [{ id: "api", in: "clod" }] }, "parent-unknown")).toEqual([Problem.set("services[0].in", "cloud")])
      // "outer" is declared after what it holds: the fix is the order, not another group, though "outr" is one letter off.
      expect(changes({ ...base, groups: [{ id: "outr" }, { id: "inner", in: "outer" }, { id: "outer" }] }, "parent-unknown")).toEqual([undefined])
      // An edge joins services and junctions, so its end is never changed to a group's id.
      expect(changes({ ...base, edges: [{ from: { id: "api", side: "R" }, to: { id: "clod", side: "L" } }] }, "edge-unknown")).toEqual([undefined])
      // "ap" is one letter off "api", which the alignment lists already.
      expect(changes({ ...base, aligns: [{ direction: "row", members: ["api", "ap"] }] }, "align-unknown")).toEqual([undefined])
      expect(changes({ ...base, aligns: [{ direction: "row", members: ["api", "cloud"] }] }, "align-unknown")).toEqual([undefined])
    })

    it("finds an alignment of too few, of what is not a node, or of one twice", () => {
      const base: Architecture.Model = { groups: [{ id: "g" }], services: [{ id: "a" }, { id: "b" }], junctions: [], edges: [], aligns: [] }
      expect(codes({ ...base, aligns: [{ direction: "row", members: ["a"] }] })).toContain("align-few")
      expect(codes({ ...base, aligns: [{ direction: "row", members: ["a", "g"] }] })).toContain("align-unknown")
      expect(codes({ ...base, aligns: [{ direction: "column", members: ["a", "b", "a"] }] })).toContain("align-twice")
    })
  })

  describe("draw", () => {
    const model = read(SAMPLE)

    it("draws a node for each service and junction, a frame for each group and a line for each edge, with stable ids", () => {
      const picture = Architecture.type.draw(model)
      const ids = picture.marks.map((mark) => mark.id)
      expect(new Set(ids).size).toBe(ids.length)
      for (const id of ["node:db", "node:server", "node:text", "node:j", "node:k", "frame:api", "frame:inner", "edge:db>server", "edge:server>text", "edge:j>k", "title"]) expect(ids).toContain(id)
    })

    it("draws the five built-in icons and names any other icon in a title", () => {
      const picture = Architecture.type.draw(Architecture.make({ services: { a: { icon: "database" }, b: { icon: "logos:aws-s3" } } }))
      const icon = (id: string) => picture.marks.find((mark) => mark.id === id)
      expect(icon("node:a:icon")?.title).toBe("database")
      expect(icon("node:b:icon")?.title).toBe("logos:aws-s3")
    })

    it("places a service to the right of the one its edge leaves by the right", () => {
      const picture = Architecture.type.draw(Architecture.make({ services: { a: {}, b: {}, c: {} }, edges: [{ from: "a:R", to: "L:b" }, { from: "b:B", to: "T:c" }] }))
      const at = (id: string) => {
        const shape = picture.marks.find((mark) => mark.id === id)?.shape
        return shape?.type === "box" ? shape : undefined
      }
      expect(at("node:b")!.x).toBeGreaterThan(at("node:a")!.x)
      expect(at("node:b")!.y).toBe(at("node:a")!.y)
      expect(at("node:c")!.y).toBeGreaterThan(at("node:b")!.y)
    })

    it("lines services up in a row or a column when told to", () => {
      const picture = Architecture.type.draw(Architecture.make({ services: { a: {}, b: {}, c: {} }, aligns: [{ direction: "column", members: ["a", "b", "c"] }] }))
      const xs = ["a", "b", "c"].map((id) => {
        const shape = picture.marks.find((mark) => mark.id === `node:${id}`)?.shape
        return shape?.type === "box" ? shape.x : -1
      })
      expect(new Set(xs).size).toBe(1)
    })

    const boxOf = (picture: Mark.Picture, id: string): Mark.Box => {
      const mark = picture.marks.find((item) => item.id === id)
      if (mark === undefined) throw new Error(`no mark ${id} among ${picture.marks.map((item) => item.id).join(", ")}`)
      return Mark.bounds(mark)
    }

    it("keeps a group with nothing in it the room of one service's square across and half of it down", () => {
      // The same group around one service with no title: as wide, and taller by the other half of the square.
      const empty = boxOf(Architecture.type.draw(read("architecture-beta\n  group g(cloud)[Team]\n")), "frame:g")
      const one = Architecture.type.draw(read("architecture-beta\n  group g(cloud)[Team]\n  service s(server) in g\n"))
      expect(empty.width).toBe(boxOf(one, "frame:g").width)
      expect(boxOf(one, "frame:g").height - empty.height).toBeCloseTo(boxOf(one, "node:s").height / 2)
    })

    it("draws a group with nothing in it beside the others and clear of them, its name inside it", () => {
      const picture = Architecture.type.draw(read("architecture-beta\n  group empty(cloud)[Empty]\n  group api(cloud)[API]\n  service db(database)[Database] in api\n  service web(server)[Web] in api\n  db:R -- L:web\n"))
      const [empty, api, name] = [boxOf(picture, "frame:empty"), boxOf(picture, "frame:api"), boxOf(picture, "frame:empty:label")]
      const apart = Math.max(api.x - (empty.x + empty.width), empty.x - (api.x + api.width), api.y - (empty.y + empty.height), empty.y - (api.y + api.height))
      expect(apart).toBeGreaterThan(0)
      expect(name.x).toBeGreaterThanOrEqual(empty.x)
      expect(name.x + name.width).toBeLessThanOrEqual(empty.x + empty.width)
      expect(name.y).toBeGreaterThanOrEqual(empty.y)
      expect(name.y + name.height).toBeLessThanOrEqual(empty.y + empty.height)
      // The empty group changes nothing of the group beside it: its frame is the size it is alone.
      const alone = Architecture.type.draw(read("architecture-beta\n  group api(cloud)[API]\n  service db(database)[Database] in api\n  service web(server)[Web] in api\n  db:R -- L:web\n"))
      expect([api.width, api.height]).toEqual([boxOf(alone, "frame:api").width, boxOf(alone, "frame:api").height])
    })

    it("draws arrowheads where an end says so, and a label on an edge with a title", () => {
      const ids = Architecture.type.draw(model).marks.map((mark) => mark.id)
      expect(ids).toContain("edge:db>server:arrow:0")
      expect(ids).toContain("edge:db>server:label")
      expect(ids).not.toContain("edge:j>k:arrow:0")
    })

    it("has no press target smaller than 24 pixels, and the title survives", () => {
      for (const text of [SAMPLE, ...corpus("architecture")]) {
        const picture = Architecture.type.draw(read(text))
        expect(Picture.problems(picture).filter((problem) => problem.severity === "error")).toEqual([])
      }
    })

    it("draws as SVG and gets narrower in tight room", () => {
      const wide = Architecture.type.draw(model)
      const tight = Architecture.type.draw(model, { room: 200 })
      expect(Svg.render(wide)).toContain("<svg")
      expect(tight.width).toBeLessThanOrEqual(wide.width)
    })

    it("draws a loop back to the same side and an empty diagram", () => {
      expect(Architecture.type.draw(Architecture.make({ services: { a: {} }, edges: [{ from: "a:R", to: "R:a", arrows: "to" }] })).marks.map((mark) => mark.id)).toContain("edge:a>a")
      expect(Architecture.type.draw(Architecture.make({})).marks).toEqual([])
    })
  })

  describe("describe", () => {
    it("says what is where and what joins what", () => {
      const words = Architecture.type.describe(read(SAMPLE))
      expect(words).toContain("# Stack")
      expect(words).toContain("API")
      expect(words).toContain("Database (right) to Server (left), reads")
      expect(words).toContain("In a row: Database, Text")
    })
  })

  describe("make", () => {
    it("refuses an edge to a service no one declared", () => {
      // @ts-expect-error nothing is called missing
      Architecture.make({ services: { a: {} }, edges: [{ from: "a:R", to: "L:missing" }] })
      // @ts-expect-error g is not declared
      Architecture.make({ services: { a: { in: "g" } } })
      Architecture.make({ groups: { g: {} }, services: { a: { in: "g" } }, junctions: { j: { in: "g" } }, edges: [{ from: "a:R", to: "L:j" }] })
    })
  })

  describe("registry and schema", () => {
    it("is a type, a Schema and a reader", () => {
      expect(typeOf("architecture").type).toBe(Architecture.type)
      expect(typeOf("architecture").Model).toBe(Architecture.Model)
    })

    it("decodes a model and refuses a side that does not exist", () => {
      const model = read(SAMPLE)
      expect(Schema.decodeUnknownSync(Architecture.Model)(JSON.parse(JSON.stringify(model)))).toEqual(model)
      expect(() => Schema.decodeUnknownSync(Architecture.Model)({ ...model, edges: [{ from: { id: "a", side: "X" }, to: { id: "b", side: "L" } }] })).toThrow()
    })

    it("has Type.problems agree with check on a corpus example", () => {
      expect(Type.problems(Architecture.type, read(corpus("architecture")[0] ?? ""))).toEqual([])
    })
  })
})

describe("an architecture diagram in a narrow room", () => {
  const model = Architecture.make({
    title: "What feeds Product Tracking and Reporting",
    groups: { feeds: { title: "What feeds it" }, fed: { title: "What it feeds" } },
    services: {
      files: { icon: "disk", title: "Mailers’ files", in: "feeds" },
      scanners: { icon: "server", title: "Handheld scanners", in: "feeds" },
      retail: { icon: "server", title: "Retail equipment", in: "feeds" },
      ptr: { icon: "database", title: "Product Tracking and Reporting" },
      site: { icon: "internet", title: "USPS.com and Informed Delivery", in: "fed" },
      api: { icon: "server", title: "Tracking API and webhooks", in: "fed" }
    },
    junctions: { into: {}, outof: {} },
    edges: [
      { from: "files:R", to: "L:into" },
      { from: "scanners:R", to: "L:into" },
      { from: "retail:R", to: "L:into" },
      { from: "into:R", to: "L:ptr", arrows: "to" },
      { from: "ptr:R", to: "L:outof" },
      { from: "outof:R", to: "L:site", arrows: "to" },
      { from: "outof:R", to: "L:api", arrows: "to" }
    ],
    aligns: [{ direction: "column", members: ["files", "scanners", "retail"] }]
  })
  const textOf = (mark: { words?: { lines: ReadonlyArray<{ runs: ReadonlyArray<{ text: string }> }> } | undefined } | undefined): string | undefined =>
    mark?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")

  it("stacks its services as cards in their groups' frames, a junction's lines joined into one arrow each way", () => {
    const wide = Architecture.type.draw(model)
    const phone = Architecture.type.draw(model, { room: 326 })
    expect(wide.width).toBeGreaterThan(326)
    expect(phone.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(phone)).toEqual([])
    // Each service's title at its wide size, beside its icon, in the column's order.
    const titles = phone.marks.filter((mark) => mark.role === "node-label")
    expect(titles.map(textOf)).toEqual(["Mailers’ files", "Handheld scanners", "Retail equipment", "Product Tracking and Reporting", "USPS.com and Informed Delivery", "Tracking API and webhooks"])
    expect(titles.every((mark) => mark.words?.size === 14)).toBe(true)
    expect(phone.marks.filter((mark) => mark.role === "node-icon")).toHaveLength(6)
    expect(phone.marks.filter((mark) => mark.role === "frame-label").map(textOf)).toEqual(["What feeds it", "What it feeds"])
    // The three sources say one line, an arrow from their frame down to the system, and the system one arrow into the frame it feeds.
    const lines = phone.marks.filter((mark) => mark.role === "line")
    expect(lines).toHaveLength(2)
    expect(lines.every((line) => line.shape.type === "path")).toBe(true)
    const frame = (id: string) => Mark.shapeBox(phone.marks.find((mark) => mark.id === `frame:${id}`)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })
    const system = Mark.shapeBox(phone.marks.find((mark) => mark.id === "node:ptr")?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })
    const [into, out] = lines.map((line) => Mark.shapeBox(line.shape))
    expect(into?.y).toBeCloseTo(frame("feeds").y + frame("feeds").height)
    expect((into?.y ?? 0) + (into?.height ?? 0)).toBeCloseTo(system.y)
    expect(out?.y).toBeCloseTo(system.y + system.height)
    expect((out?.y ?? 0) + (out?.height ?? 0)).toBeCloseTo(frame("fed").y)
    // The title over the column.
    expect(textOf(phone.marks.find((mark) => mark.id === "title"))).toBe("What feeds Product Tracking and Reporting")
  })

  it("draws a line into a frame that opens at the top of the one under it as an arrow down to that frame, not said", () => {
    // Inner opens where Outer does, so the line into Inner enters the stack where Outer begins.
    const nested = Architecture.make({
      groups: { outer: { icon: "cloud", title: "Outer" }, inner: { icon: "cloud", title: "Inner", in: "outer" } },
      services: { a: { icon: "server", title: "A" }, x: { icon: "disk", title: "X", in: "inner" }, y: { icon: "disk", title: "Y", in: "inner" } },
      edges: [{ from: "a:R", to: "L:x" }, { from: "a:R", to: "L:y" }]
    })
    const phone = Architecture.type.draw(nested, { room: 200 })
    expect(Architecture.type.draw(nested).width).toBeGreaterThan(200)
    expect(phone.width).toBeLessThanOrEqual(200)
    expect(Picture.problems(phone)).toEqual([])
    const box = (id: string): Mark.Box => {
      const mark = phone.marks.find((each) => each.id === id)
      if (mark === undefined) throw new Error(`no mark ${id}`)
      return Mark.shapeBox(mark.shape)
    }
    const lines = phone.marks.filter((mark) => mark.role === "line")
    expect(lines.map((line) => [line.id, line.shape.type, line.name])).toEqual([["edge:a>x", "path", "to X, Y"]])
    expect(box("edge:a>x").y).toBeCloseTo(box("node:a").y + box("node:a").height)
    expect(box("edge:a>x").y + box("edge:a>x").height).toBeCloseTo(box("frame:outer").y)
  })

  it("draws as it always did in a room wide enough", () => {
    expect(Architecture.type.draw(model, { room: 2000 })).toEqual(Architecture.type.draw(model))
  })
})
