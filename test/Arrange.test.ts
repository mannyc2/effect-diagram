/**
 * A flowchart drawn by the layout its model names, as its type draws it, `Flowchart.drawing`: its bands, a ring
 * around a hub, a row lane by lane, a node at the size a page measured, a label's pill, and the checks of its kinds
 * and steps.
 */
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Paint, Problem, Svg, type Type } from "effect-diagram"
import { LabelsBank, Ptr, Where } from "effect-diagram/examples"
import { TestPicture } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"
import { BOX, boxOf, drawn, drawnBy, mended, pictureOf, said } from "./flowchart-drawn.ts"
import { permitAtBmeu } from "./repeats.ts"

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

const Ring = Schema.Struct({
  sizes: Schema.Array(Schema.Struct({ width: between(40, 280), height: between(24, 172) })).check(Schema.isBetweenLength(2, 12)),
  hub: Schema.Boolean,
  start: between(0, 359)
})

describe("a flowchart's drawing", () => {
  it("draws a band as the rule along its top and the name of a band no node sits in muted, in its marks, so the SVG string draws them as the board does", () => {
    expect(drawn(Where.recordsOf("ship", "bmeu")).scene.bands.map((band) => band.label)).toContain("USPS Ship")
    const diagram = Where.recordsOf("stamps", "counter")
    const drawing = drawn(diagram)
    const { bands, marks } = drawing.scene
    const used = new Set(diagram.nodes.flatMap((node) => (node.band === undefined ? [] : [node.band])))
    const markOf = (id: string) => marks.find((mark) => mark.id === id)
    expect(bands.map((band) => markOf(`band:${band.id}`)?.shape)).toEqual(
      bands.map(({ box }) => ({ type: "path", segments: [["M", box.x, box.y], ["L", box.x + box.width, box.y]] }))
    )
    const names = bands.map((band) => [band.id, markOf(`band:${band.id}:label`)?.fill])
    expect(names).toEqual(bands.map((band) => [band.id, used.has(band.id) ? "fg" : "muted"]))
    // The stamps' records sit in some of the bands and not in others, so both are drawn here.
    expect(new Set(names.map(([, fill]) => fill))).toEqual(new Set(["fg", "muted"]))
    const svg = Svg.render(pictureOf(drawing))
    expect([...svg.matchAll(/data-mark="ed-band:([^":]+)"><(\w+)/g)].map(([, id, tag]) => [id, tag])).toEqual(bands.map((band) => [band.id, "path"]))
    expect([...svg.matchAll(/data-mark="ed-band:([^":]+):label"><text [^>]*fill="([^"]+)"/g)].map(([, id, fill]) => [id, fill])).toEqual(
      bands.map((band) => [band.id, Paint.tone(used.has(band.id) ? "fg" : "muted")])
    )
  })

  it("puts PTR in the middle of a ring, the rest the same distance away, and nothing on anything else", () => {
    const ring: Flowchart.Model = { ...Ptr.feeds, layout: { type: "along", track: "circle", hub: "ptr", start: 200, node: BOX } }
    const { scene } = drawn(ring)
    const middle = TestPicture.center(boxOf(scene, "ptr"))
    const distances = scene.nodes
      .filter((node) => node.id !== "ptr")
      .map((node) => Math.hypot(TestPicture.center(node.box).x - middle.x, TestPicture.center(node.box).y - middle.y))
    distances.forEach((distance) => expect(distance).toBeCloseTo(distances[0] ?? 0, 6))
    expect(Flowchart.check(ring)).toEqual([])
  })

  it.prop("draws a ring of any sizes with no box on another", { ring: Ring }, ({ ring }) => {
    const diagram: Flowchart.Model = {
      title: "Ring",
      layout: {
        type: "along",
        track: "circle",
        start: ring.start,
        sizes: Object.fromEntries(ring.sizes.map((size, index) => [`n${index}`, size])),
        ...(ring.hub ? { hub: "n0" } : {})
      },
      nodes: ring.sizes.map((_, index) => ({ id: `n${index}`, label: `Node ${index}` })),
      edges: ring.sizes.slice(1).map((_, index) => ({ from: ring.hub ? "n0" : `n${index}`, to: `n${index + 1}` }))
    }
    // A box on another and one off the drawing are the drawing's only errors, and an error in the model would keep
    // the check from drawing it, so no error at all says the ring was drawn with neither.
    expect(said(Problem.errors(Flowchart.check(diagram)))).toEqual([])
  }, { arbitrary: { runs: 200 } })

  it("puts nodes in a row lane by lane, in the order they're written within each", () => {
    const { scene } = drawnBy(permitAtBmeu, { type: "along", track: "right", gap: 20 })
    const byLeft = [...scene.nodes].sort((a, b) => a.box.x - b.box.x).map((node) => node.id)
    expect(byLeft).toEqual(["eps", "nmats", "postalone", "ptr", "ams", "webbats", "edw", "adm", "apat"])
    expect(scene.order.flatMap((section) => section.nodes)).toEqual(byLeft)
    expect(scene.order.map((section) => section.label)).toEqual(["Pay", "Document", "Enter", "Process", "Deliver", "Settle"])
  })

  it("draws a node at the size the page measured, and never smaller than its layout's", () => {
    const { scene } = drawn(LabelsBank.flowing, { sizes: { "node:akram": { width: 300, height: 90 } } })
    expect(boxOf(scene, "akram")).toMatchObject({ width: 300, height: 90 })
    const tall = drawn(Ptr.feeds, { sizes: { "node:ptr": { height: 64 }, "node:files": { height: 80 } } }).scene
    expect(boxOf(tall, "ptr").height).toBe(172)
    expect(boxOf(tall, "files")).toMatchObject({ width: 230, height: 80 })
  })

  it("draws no pill for a line's label of an icon alone, which it has no drawing for, and a pill the size of the words beside one", () => {
    const pillOf = (label: string) => {
      const pill = drawn({ title: "", nodes: [{ id: "a", label: "Paid" }, { id: "b", label: "Points" }], edges: [{ from: "a", to: "b", label }] }).scene.marks.find((mark) => mark.id === "edge:a>b:label")
      return pill === undefined || pill.shape.type !== "box" ? pill?.shape.type : { width: pill.shape.width, height: pill.shape.height, words: pill.words }
    }
    expect(pillOf("fa:fa-box")).toBeUndefined()
    // A pill beside an icon is fitted to its words, so it is whole pixels, where the pill the layout gives "ships" is its text's width.
    const [beside, words] = [pillOf("fa:fa-box ships"), pillOf("ships")]
    if (typeof beside !== "object" || typeof words !== "object") throw new Error("a pill is not a box")
    expect(beside.words).toEqual(words.words)
    expect([beside.width - words.width, beside.height - words.height].map((gap) => Math.abs(gap) < 1)).toEqual([true, true])
  })

  describe("the room it keeps for a label with icons", () => {
    const nodes = [{ id: "a", label: "Paid" }, { id: "b", label: "Points" }]
    // Where each part sits and the room each label takes: the boxes of the nodes, the lines' labels, the frames and their labels, and the lanes' and bands' headers.
    const placed = (diagram: Flowchart.Model, options?: Type.Drawing) => {
      const { scene } = drawn(diagram, options)
      return { width: scene.width, height: scene.height, nodes: scene.nodes.map((node) => node.box), labels: scene.edges.map((edge) => edge.label), frames: scene.frames, headers: scene.headers.map((header) => header.box), bands: scene.bands.map((band) => band.box) }
    }
    const line = (label?: string): Flowchart.Model => ({ title: "", nodes, edges: [{ from: "a", to: "b", ...(label === undefined ? {} : { label }) }] })
    const group = (label?: string): Flowchart.Model => ({ title: "", nodes: nodes.map((node) => ({ ...node, group: "g" })), groups: [{ id: "g", ...(label === undefined ? {} : { label }) }], edges: [{ from: "a", to: "b" }] })
    const lane = (label: string, layout?: Flowchart.Placing): Flowchart.Model => ({
      title: "",
      lanes: [{ id: "c", label }, { id: "s", label: "Shop" }],
      nodes: [{ id: "a", label: "Paid", lane: "c" }, { id: "b", label: "Points", lane: "s" }],
      edges: [{ from: "a", to: "b", label: "fa:fa-box ships" }],
      ...(layout === undefined ? {} : { layout })
    })
    const icons = (name: string) => (name === "fa:fa-box" ? { path: "M4 4h16v16H4z" } : undefined)

    it("is the room of the words left after the icons the page doesn't draw, as the marks draw them: none for a label of an icon alone", () => {
      expect([placed(line("fa:fa-box ships")), placed(line("ships fa:fa-box")), placed(line("fa:fa-box")), placed(line(" fa:fa-box "))]).toEqual([placed(line("ships")), placed(line("ships")), placed(line()), placed(line())])
      expect([placed(group("fa:fa-box Packing")), placed(group("fa:fa-box"))]).toEqual([placed(group("Packing")), placed(group())])
      // A lane's header in a flow, and a line's label in columns.
      const plain = (diagram: Flowchart.Model): Flowchart.Model => ({ ...diagram, lanes: diagram.lanes?.map((each) => ({ ...each, label: each.label?.replace("fa:fa-user ", "") })), edges: diagram.edges.map((edge) => ({ ...edge, label: "ships" })) })
      for (const diagram of [lane("fa:fa-user Customer"), lane("fa:fa-user Customer", { type: "columns" })]) expect(placed(diagram)).toEqual(placed(plain(diagram)))
      // And where the lane's name is the only label that names an icon.
      const unsaid = (diagram: Flowchart.Model): Flowchart.Model => ({ ...diagram, edges: diagram.edges.map(({ label: _, ...edge }) => edge) })
      for (const diagram of [lane("fa:fa-user Customer"), lane("fa:fa-user Customer", { type: "columns" })]) expect(placed(unsaid(diagram))).toEqual(placed(unsaid(plain(diagram))))
      // A band's name wraps in its header by the words left, so the icon's name makes it no taller, whether or not
      // another label names an icon.
      const words = "Orders placed online by customers who pay at the counter with cards and cash"
      const band = (label: string): Flowchart.Model => ({ ...lane("Customer", { type: "columns" }), bands: [{ id: "r", label }, { id: "t", label: "Two" }], nodes: [{ id: "a", label: "Paid", lane: "c", band: "r" }, { id: "b", label: "Points", lane: "s", band: "t" }] })
      expect([placed(band(`fa:fa-user ${words}`)), placed(unsaid(band(`fa:fa-user ${words}`)))]).toEqual([placed(band(words)), placed(unsaid(band(words)))])
    })

    it("keeps the room its drawn words take for an icon the page draws, as a type that draws it gives Arrange its icons", () => {
      // Drawn as Arrange draws a flow, each node a box of the layout's own size: a line's label takes the room of the
      // words it draws, the icon's drawing with them, the pill its marks draw, as test/LabelRoom.test.ts holds in every
      // layout.
      const boxed = (diagram: Flowchart.Model): Flowchart.Model => ({ ...diagram, layout: { type: "flow", node: BOX } })
      const room = (text: string) => placed(boxed(line(text)), { icons }).labels[0]
      expect([room("fa:fa-box ships"), room("fa:fa-box")].map((label) => [label?.width, label?.height])).toEqual([[66, 24], [33, 24]])
      // The text as written, its colon a semicolon, which names no icon, takes more: the room it took before the
      // room was what is drawn.
      const written = (text: string) => placed(boxed(line(text.replace(":", ";")))).labels[0]?.width ?? 0
      expect([written("fa:fa-box ships"), written("fa:fa-box")]).toEqual([101, 69])
      expect(placed(boxed(group("fa:fa-box")), { icons }).frames[0]?.label?.width).toBeGreaterThan(0)
      // An icon the page has no drawing for is left out as before.
      expect(placed(boxed(line("fa:fa-user ships")), { icons })).toEqual(placed(boxed(line("ships"))))
    })

    it("draws the diagram as it was given, its icons in its labels, for a page's resolver to draw them again", () => {
      const given = line("fa:fa-box ships")
      // The drawing's diagram is the one given, as it was written, each line with the head the type draws on it, and
      // its layout the room the type keeps for each part. Where the page has no drawing for an icon, the line's label is
      // the words left, as the page draws them.
      const asWritten = ({ diagram: { layout: _layout, ...diagram } }: Flowchart.Drawing) => diagram
      expect(asWritten(drawn(given, { icons }))).toEqual({ ...given, edges: [{ from: "a", to: "b", label: "fa:fa-box ships", arrow: "end" }] })
      expect(asWritten(drawn(given))).toEqual({ ...given, edges: [{ from: "a", to: "b", label: "ships", arrow: "end" }] })
      // The type's drawing keeps the icon the page draws in its line's label, and the label's words draw it with the page's path.
      const drawing = drawn(given, { icons })
      expect(drawing.diagram.edges.map((edge) => edge.label)).toEqual(["fa:fa-box ships"])
      const runs = drawing.scene.marks.find((mark) => mark.id === "edge:a>b:label")?.words?.lines.flatMap((each) => each.runs)
      expect(runs?.map((run) => run.text)).toEqual(["fa:fa-box", " ships"])
      expect(runs?.[0]).toMatchObject({ inline: { path: "M4 4h16v16H4z" } })
    })
  })
})

describe("kinds and steps", () => {
  it("draws the explained links with nothing for the checks to find", () => {
    expect(Flowchart.check(LabelsBank.explained)).toEqual([])
  })

  it("warns about a kind that kinds doesn't have, with the near one as a change", () => {
    const typo: Flowchart.Model = {
      ...LabelsBank.explained,
      nodes: LabelsBank.explained.nodes.map((node) => (node.id === "akram" ? { ...node, kind: "persn" } : node))
    }
    const problem = Flowchart.check(typo).find((item) => item.code === "unknown-kind")
    expect(problem?.path).toBe("nodes[0].kind")
    expect(problem?.change).toEqual(Problem.set("nodes[0].kind", "person"))
    expect(Flowchart.check(mended(typo, Flowchart.check(typo)))).toEqual([])
  })

  it("reports a step about a node that isn't there", () => {
    const typo: Flowchart.Model = { ...LabelsBank.explained, steps: [{ nodes: ["akrm"], note: "Faheem Akram owned it.", source: "Indictment" }] }
    expect(said(Flowchart.rule(typo))).toContain("missing-node steps[0].nodes[0]")
  })

  it("asks a step for its source when the diagram says every claim has one", () => {
    const unsourced: Flowchart.Model = { ...LabelsBank.explained, steps: [{ nodes: ["akram"], note: "Faheem Akram owned it." }] }
    expect(said(Flowchart.rule(unsourced))).toContain("missing-source steps[0].source")
  })
})
