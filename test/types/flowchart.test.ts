import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Paint, Picture, Svg, Type } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Mermaid } from "effect-diagram/mermaid"
import { TestPicture } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"
import { corpus, encoded, refused } from "../harness.ts"
import { drawnWords, lettersOf } from "../labelled.ts"
import { blocksOf, descOf } from "../said.ts"

const reader = Mermaid.Flowchart

/** Whether a piece of a line is straight: its handles lie on the line between its ends. */
const isStraight = (curve: TestPicture.Curve): boolean => {
  const cross = (point: { x: number; y: number }) =>
    (curve.end.x - curve.start.x) * (point.y - curve.start.y) - (curve.end.y - curve.start.y) * (point.x - curve.start.x)
  return Math.abs(cross(curve.c1)) + Math.abs(cross(curve.c2)) < 0.01
}

/** Whether a piece runs straight across or down the page. */
const isLevel = (curve: TestPicture.Curve): boolean => Math.abs(curve.start.x - curve.end.x) < 0.01 || Math.abs(curve.start.y - curve.end.y) < 0.01

/** The letters and digits of a model's label, as its drawing draws them. */
const letters = (label: string): string => lettersOf(drawnWords(label))

/** Each end as Mermaid names it: none, arrow_point, arrow_circle or arrow_cross. */
const HEADS: Readonly<Record<string, string>> = { circle: "arrow_circle", cross: "arrow_cross" }

const ours = (diagram: Flowchart.Model) => {
  const lines = (diagram.layout?.type === "flow" ? diagram.layout.lines : undefined) ?? "curved"
  return {
    title: diagram.title,
    direction: diagram.layout?.type === "flow" ? diagram.layout.direction : undefined,
    nodes: diagram.nodes.map((node) => [
      node.id, letters(node.label), node.shape ?? "rect", node.group ?? "", node.link ?? "", node.tooltip ?? "", node.style ?? {},
      node.icon ?? "", node.image ?? "", node.imageWidth ?? "", node.imageHeight ?? "", node.imageFit ?? "", node.imageAt ?? "", node.kind ?? ""
    ]),
    edges: diagram.edges.map((edge) => [
      edge.from,
      edge.to,
      letters(edge.label ?? ""),
      edge.line === "dashed" ? "dotted" : edge.line ?? "normal",
      edge.arrow === "both" ? "arrow_point" : HEADS[edge.ends?.start ?? ""] ?? "none",
      edge.arrow === "both" || edge.arrow === undefined || edge.arrow === "end" ? "arrow_point" : HEADS[edge.ends?.end ?? ""] ?? "none",
      edge.length ?? 1,
      edge.style ?? {},
      edge.kind ?? "",
      edge.lines ?? lines,
      edge.id ?? ""
    ]),
    groups: [...(diagram.groups ?? [])].map((group) => [group.id, letters(group.label ?? ""), group.group ?? "", group.collapsed === true, group.direction ?? ""]).sort(),
    groupKinds: [...(diagram.groups ?? [])].map((group) => [group.id, group.kind ?? ""]).sort()
  }
}

/** A text that draws one line more than the edge limit allows: 50 nodes joined to 100 with `&`, and one line after. */
const OVER_THE_LIMIT = `flowchart LR\n${Array.from({ length: 50 }, (_, index) => `a${index}`).join(" & ")} --> ${Array.from({ length: 100 }, (_, index) => `b${index}`).join(" & ")}\nX --> Y`

describe("flowchart", () => {
  it("codes each failure: what doesn't hold together, too many lines, or the text's syntax", () => {
    const texts = ["flowchart LR\nA@{ shape: Rect }", "flowchart LR\nA@{ shape: blob }", "flowchart LR\nA-->B\nlinkStyle 1 stroke:red", OVER_THE_LIMIT, "flowchart LR\nA-->"]
    const codes = texts.map((text) => {
      const read = reader.decode(text)
      return Result.isFailure(read) ? read.failure.problems[0]?.code : undefined
    })
    expect(codes).toEqual(["meaning", "meaning", "meaning", "too-many-edges", "syntax"])
  })

  it("says a shape is written in lower case with - between words when given uppercase or underscore names", () => {
    const texts = ["flowchart LR\nA@{ shape: Rect }", "flowchart LR\nA@{ shape: lean_r }", "flowchart LR\nA@{ shape: blob }"]
    const found = texts.map((text) => {
      const read = reader.decode(text)
      return Result.isFailure(read) && read.failure.problems[0]?.what.includes("in lower case, with - between words") === true
    })
    expect(found).toEqual([true, true, false])
  })

  it("marks a label as Markdown where Mermaid reads it as Markdown, and keeps a plain one's marks as written", () => {
    const text = "flowchart LR\nA@{ label: \"*a*\", labelType: string }\nB@{ label: \"*b*\" }\nC@{ label: \"*c*\", labelType: text }\nC -- \"`*c*`\" --> D\nE -- \"*e*\" --> F"
    const diagram = Result.getOrThrow(reader.decode(text))
    const italic = (label: string | undefined): boolean => Picture.words(label ?? "").lines.some((line) => line.runs.some((run) => run.italic === true))
    expect([...diagram.nodes.map((node) => italic(node.label)), ...diagram.edges.map((edge) => italic(edge.label))]).toEqual([
      false, true, false, false, false, false, true, false
    ])
  })

  it("reads a line's own id and names a line whose id a line before it took from its ends", () => {
    // Mermaid takes the first `@` out of an id, and gives a second line named e1 an id made from its ends.
    expect(Result.isSuccess(reader.decode("flowchart LR\n  A e1@--> B\n  A --> B\n  B e1@--> C\n  C x-y@-.-> D\n  D a@b@--> E\n  E e9@-- text --> F\n  F e8@---|lbl| G\n  e1@{ animate: true }"))).toBe(true)
    const read = Result.getOrThrow(reader.decode("flowchart LR\n  A e1@--> B\n  A --> B\n  B e1@--> C\n  D a@b@--> E"))
    expect(read.edges.map((edge) => edge.id)).toEqual(["e1", undefined, undefined, "ab@"])
  })

  it("writes a line's own id before its arrow, and a kind by the id Mermaid makes from its ends, so both come back", () => {
    const diagram: Flowchart.Model = {
      title: "",
      nodes: [{ id: "a", label: "a" }, { id: "b", label: "b" }],
      edges: [{ from: "a", to: "b", kind: "k" }, { from: "a", to: "b", kind: "j" }, { id: "x-y", from: "b", to: "a", kind: "k" }, { id: "e1", from: "b", to: "a" }]
    }
    const written = encoded(reader, diagram)
    expect(written).toContain("  b x-y@--> a\n  b e1@--> a\n  class L_a_b_0 k\n  class L_a_b_2 j\n  class x-y k")
    expect(Result.getOrThrow(reader.decode(written)).edges).toEqual(diagram.edges)
  })

  it.each([
    { which: "a line's id Mermaid reads as its keyword", edges: [{ id: "end", from: "a", to: "b" }], path: "edges[0].id", what: "Mermaid can't name a line \"end\": its grammar doesn't read that as one name" },
    { which: "an @ in a line's id, which Mermaid takes out", edges: [{ id: "a@b", from: "a", to: "b" }], path: "edges[0].id", what: "Mermaid can't name a line \"a@b\": its grammar doesn't read that as one name" },
    { which: "two lines of one id", edges: [{ id: "e", from: "a", to: "b" }, { id: "e", from: "b", to: "a" }], path: "edges[1].id", what: "\"e\" names a line before this one, and Mermaid names this one from its ends" },
    { which: "a line named as a node, which `class` and `style` would reach too", edges: [{ id: "a", from: "a", to: "b" }], path: "edges[0].id", what: "Mermaid can't name a line \"a\" as a node or group is named: `class` and `style` would reach both" },
    { which: "a kind on a line whose made id a line before it has", edges: [{ from: "a_b", to: "c" }, { from: "a", to: "b_c", kind: "k" }], path: "edges[1].kind", what: "Mermaid can't give this line a kind: \"L_a_b_c_0\", the id it makes from the line's ends, names a line before it" }
  ])("gives no text for a line its text can't say, and names the part and why: $which", ({ edges, path, what }) => {
    const ids = [...new Set(edges.flatMap((edge) => [edge.from, edge.to]))]
    const diagram: Flowchart.Model = { title: "", nodes: ids.map((id) => ({ id, label: id })), edges }
    expect(refused(reader.encode?.(diagram))).toEqual([["not-written", path, what]])
  })

  it("reads flowchart headers, arrow heads, brackets, entities, clicks, linkStyle, node data and subgraphs", () => {
    const texts = [
      "flowchart-elk LR\nA",
      "flowchart BR\nA",
      "flowchart v\nA",
      "flowchart <\nA",
      "flowchart LR\nlinkStylex --> classDefx\ninterpolatex\n_blankx --> _topy",
      "flowchart LR\nsubgraph graph\nA\nend",
      "flowchart LR\nsubgraph a end\nA\nend",
      "flowchart LR\n\tA\t&\tB\nsubgraph a\tb\nC\nend",
      "flowchart LR\nA@{ shape: cyl } & B --> C",
      "flowchart LR\naccDescr: a; b\nA",
      "flowchart LR\naccTitle: t  \nA",
      "flowchart LR\nA ==x B\nC ==o D\nE ~~~~ F",
      "flowchart LR\nA x== t ==x B\nC o== u ==o D",
      "flowchart LR\nA <-. t .-> B\nC x-. u .-x D",
      "flowchart LR\nA o-- t --o B\nC <-- u --> D",
      "flowchart LR\nA(-x))\nB(-y/)\nC(-a-b-)",
      "flowchart LR\nA[/a(]\nB[/b)]\nC[/c]]",
      "flowchart LR\nA[|field:value|label]",
      "flowchart LR\nA[\"ﬂ°a b¶ß\"] -- \"x ﬂ°¶ß y\" --> B[\"ﬂ°°1 2¶ß\"]",
      "flowchart LR\nA[\"#35; and ﬂ°quot¶ß\"]\nsubgraph S [\"ﬂ°a-b¶ß\"]\nC\nend",
      "flowchart LR\nA\nB\nC-1\nclick A call fn x()\nclick B call fn(a, b)\nclick C-1 href \"http://a\"",
      "flowchart LR\nA\nclick A 2fn",
      "flowchart LR\nA-->B-->C-->D-->E-->F-->G-->H-->I-->J-->K-->L\nlinkStyle 10 stroke:red",
      "flowchart LR\nA-->B\nlinkStyle default stroke:red\nlinkStyle 0 interpolate linear stroke:blue",
      "flowchart LR\nA-->B\nlinkStyle 0 interpolate 2d",
      "flowchart LR\nA\nstyle A fill:violet",
      "flowchart LR\nsubgraph S\naccTitle: B\nend\nB",
      "flowchart LR\nsubgraph S\naccDescr: B  \nend\nB",
      "flowchart LR\nsubgraph S\naccDescr {\nB\n}\nend\nB",
      "flowchart LR\nsubgraph;\nA\nend",
      "flowchart LR\nsubgraph S\nA\nend\nS@{ view: collapsed }\nS@{ other: 1 }",
      "flowchart LR\nA@{\n5\n}\nB",
      "flowchart LR\nA@{ icon: \"fa:x\" }\nB@{ img: \"https://x.org/b.png\" }\nC@{ icon: \"fa:y\", label: \"\" }\nD@{ img: \"https://x.org/d.png\", label: \"\" }",
      "flowchart LR\nA e1@--> B\ne1@{ curve: step }\nC e2@--> D\ne2@{ curve: linear }",
      "flowchart LR\nlinkStyle default interpolate step\nA e1@--> B\nlinkStyle default interpolate linear\ne1@{ other: 1 }",
      "flowchart LR\nA e1@--> B\ne1@{ curve: [step] }",
      "flowchart LR\nA@{ shape: \"\" }",
      "flowchart LR\nA[\" A \"]\nA@{ icon: \"fa:x\" }",
      "flowchart LR\nA@{ label: \" A \" }\nA@{ icon: \"fa:x\" }",
      "flowchart LR\nA-->B\nA-->B\nA-->B\nclassDef j fill:red\nclassDef k fill:blue\nclass L_A_B_2 j\nclass L_A_B_3 k",
      "flowchart LR\nA e1@--> B\nC e1@--> D\nclassDef k fill:red\nclass L_C_D_0 k",
      "flowchart LR\nA L_A_B_0@--> C\nA-->B\nclassDef k fill:red\nclass L_A_B_0 k",
      "flowchart LR\nA & B e1@--> C & D\nclassDef k fill:red\nclass e1 k",
      "flowchart LR\nA e1@--> B\nstyle e1 fill:red",
      "flowchart LR\nA -------------> B\nC ===========> D",
      "flowchart LR\nlinkStyle default interpolate step\nA-->B\nlinkStyle default interpolate linear\nC-->D",
      "flowchart LR\nA-->B\nC-->D\nlinkStyle 0 interpolate step\nlinkStyle 0 stroke:red\nlinkStyle 1 stroke:blue\nlinkStyle 1 interpolate linear",
      "flowchart LR\nlinkStyle default interpolate step stroke:red\nlinkStyle default stroke:blue\nA-->B",
      "flowchart LR\nA-->B\nlinkStyle 0 stroke:red,font-family:fill",
      "flowchart LR\nA\nB\nclassDef a,b stroke-dasharray:5\\,5\nclassDef a fill:red\nclass A a\nclass B b",
      "flowchart LR\nA\nB\nclick X,A,B href \"https://x.org\" \"tip\"\nclassDef clickable fill:red",
      "flowchart LR\nsubgraph S\nA\nend\nsubgraph S\nB\nend",
      "---\nconfig:\n  flowchart:\n    inheritDir: true\n---\nflowchart LR\nsubgraph S\nA\nend"
    ]
    for (const text of texts) expect(Result.isSuccess(reader.decode(text)), text).toBe(true)
    expect(Result.getOrThrow(reader.decode("flowchart LR\nA@{ label: \"a\n   b\" }\nB[\"c} \t\n  d\"]")).nodes.map((node) => node.label)).toEqual(["a\nb", "c}\n  d"])
    expect(Result.getOrThrow(reader.decode("flowchart LR\nA e1@--> B\ne1@{ curve: step }\nC e2@--> D\ne2@{ curve: linear }")).edges.map((edge) => edge.lines)).toEqual(["square", "straight"])
  })

  it("draws a line whose heads Mermaid can't pair as a plain arrow of one step", () => {
    const text = "flowchart LR\nA x-- t --o B\nC x-- u ----> D"
    const diagram = Result.getOrThrow(reader.decode(text))
    expect(diagram.edges.map((edge) => [edge.arrow, edge.ends, edge.line, edge.length])).toEqual([[undefined, undefined, undefined, undefined], [undefined, undefined, undefined, undefined]])
  })

  it("reads and draws every documented example with nothing for the scene's or the picture's checks to report", () => {
    const reported: Array<string> = []
    corpus("flowchart").forEach((text, index) => {
      const read = reader.decode(text)
      if (Result.isFailure(read)) return
      const drawn = Flowchart.drawing(read.success)
      if (Result.isFailure(drawn)) {
        reported.push(`${index}: ${drawn.failure.message}`)
        return
      }
      const picture = Flowchart.type.draw(read.success)
      // The type's check runs the scene's on its drawing after the model's own rules, which say what the diagram
      // asks for, not what its drawing does: what it finds beyond them is the drawing's.
      const ruled = new Set(Flowchart.rule(read.success).map((problem) => `${problem.code} ${problem.path}`))
      const problems = [...Flowchart.check(read.success).filter((problem) => !ruled.has(`${problem.code} ${problem.path}`)), ...Picture.problems(picture)]
      problems.forEach((problem) => reported.push(`${index}: ${problem.code}: ${problem.what}`))
    })
    expect(reported).toEqual([])
  })

  const drawnAt = (text: string) => {
    const diagram = Result.getOrThrow(reader.decode(text))
    const picture = Flowchart.type.draw(diagram)
    expect(Picture.problems(picture).filter((problem) => problem.severity === "error")).toEqual([])
    expect(Flowchart.type.check(diagram).filter((problem) => problem.severity === "error")).toEqual([])
    const boxOf = (id: string) => {
      const mark = Picture.find(picture, id)
      return mark === undefined ? { x: 0, y: 0, width: 0, height: 0 } : Mark.shapeBox(mark.shape)
    }
    return { diagram, box: (id: string) => boxOf(`node:${id}`), frame: (id: string) => boxOf(`frame:${id}`), label: (id: string) => boxOf(`frame:${id}:label`) }
  }

  it("reads BT and RL the other way up and across, a frame's label at its top as Mermaid writes it", () => {
    const up = drawnAt("flowchart BT\n  subgraph s [Group]\n    a --> b\n  end\n  b --> c")
    expect(up.diagram.layout).toEqual({ type: "flow", direction: "up" })
    expect(up.box("b").y).toBeLessThan(up.box("a").y)
    expect(up.box("c").y).toBeLessThan(up.box("b").y)
    expect(up.label("s").y).toBeLessThan(up.frame("s").y + 1)
    expect(up.label("s").y + up.label("s").height).toBeLessThanOrEqual(up.box("b").y)
    const left = drawnAt("flowchart RL\n  a --> b --> c")
    expect(left.box("b").x).toBeLessThan(left.box("a").x)
    expect(Result.getOrThrow(reader.decode(encoded(reader, left.diagram))).layout).toEqual({ type: "flow", direction: "left" })
  })

  it("lays a subgraph out its own way, unless a line crosses its frame, as Mermaid does", () => {
    const own = drawnAt("flowchart LR\n  subgraph s [Own]\n    direction TB\n    a --> b\n  end\n  subgraph t [Up]\n    direction BT\n    c --> d\n  end\n  e --> f")
    expect(own.box("b").y).toBeGreaterThan(own.box("a").y + own.box("a").height)
    expect(Math.abs(own.box("b").x - own.box("a").x)).toBeLessThan(1)
    expect(own.box("d").y + own.box("d").height).toBeLessThan(own.box("c").y)
    expect(own.label("t").y + own.label("t").height).toBeLessThanOrEqual(own.box("d").y)
    expect(own.box("f").x).toBeGreaterThan(own.box("e").x + own.box("e").width)
    const crossed = drawnAt("flowchart LR\n  subgraph s [Crossed]\n    direction TB\n    a --> b\n  end\n  b --> c")
    expect(crossed.box("b").x).toBeGreaterThan(crossed.box("a").x + crossed.box("a").width)
    const nested = drawnAt("flowchart TD\n  subgraph s [Outer]\n    direction LR\n    subgraph t [Inner]\n      a --> b\n    end\n    b --> c\n  end")
    expect(nested.box("b").x).toBeGreaterThan(nested.box("a").x + nested.box("a").width)
    expect(nested.box("c").x).toBeGreaterThan(nested.box("b").x + nested.box("b").width)
  })

  it("keeps a subgraph's direction when a line meets its frame, and ends the line there", () => {
    // Mermaid's own example: a line to subgraph1 keeps its TB, a line into subgraph2 gives it the chart's LR.
    const text = "flowchart LR\n  subgraph subgraph1\n    direction TB\n    top1[top] --> bottom1[bottom]\n  end\n  subgraph subgraph2\n    direction TB\n    top2[top] --> bottom2[bottom]\n  end\n  outside --> subgraph1\n  outside ---> top2"
    const drawn = drawnAt(text)
    expect(drawn.box("bottom1").y).toBeGreaterThan(drawn.box("top1").y + drawn.box("top1").height)
    expect(drawn.box("bottom2").x).toBeGreaterThan(drawn.box("top2").x + drawn.box("top2").width)
    const drawing = Result.getOrThrow(Flowchart.drawing(drawn.diagram))
    const frame = drawing.scene.frames.find((each) => each.id === "subgraph1")?.box
    const end = drawing.scene.edges[2]?.curves.at(-1)?.end
    expect(frame).toBeDefined()
    expect(end).toBeDefined()
    // The line stops a head's length short of the frame, as a line to a node stops short of its box.
    expect(Math.abs((frame?.x ?? 0) - (end?.x ?? 0) - 8)).toBeLessThan(0.5)
    // Groups in groups: TOP reads down, B1 left and B2 up, since the lines meet frames and cross none.
    const nested = drawnAt("flowchart LR\n  subgraph TOP\n    direction TB\n    subgraph B1\n      direction RL\n      i1 --> f1\n    end\n    subgraph B2\n      direction BT\n      i2 --> f2\n    end\n  end\n  A --> TOP --> B\n  B1 --> B2")
    expect(nested.box("f1").x + nested.box("f1").width).toBeLessThan(nested.box("i1").x)
    expect(nested.box("f2").y + nested.box("f2").height).toBeLessThan(nested.box("i2").y)
    expect(nested.frame("B2").y).toBeGreaterThan(nested.frame("B1").y + nested.frame("B1").height)
    expect(nested.box("B").x).toBeGreaterThan(nested.frame("TOP").x + nested.frame("TOP").width)
    // Three lines meeting one side of a frame meet it at three points, spread as at a node.
    const meeting = Result.getOrThrow(reader.decode("flowchart TB\n  c1-->a2\n  subgraph one\n  a1-->a2\n  end\n  subgraph two\n  b1-->b2\n  end\n  subgraph three\n  c1-->c2\n  end\n  one --> two\n  three --> two\n  two --> c2"))
    const lines = Result.getOrThrow(Flowchart.drawing(meeting)).scene.edges
    const atTwo = [lines[4]?.curves.at(-1)?.end.x, lines[5]?.curves.at(-1)?.end.x, lines[6]?.curves[0]?.start.x]
    expect(new Set(atTwo.map((x) => Math.round(x ?? 0))).size).toBe(3)
  })

  it("names a line to or from a subgraph for the subgraph, as Mermaid's id and the rail name it, and has the line join it", () => {
    // The layout runs a line to g to g's first node, b, and a line from g from b. The line keeps g's name all the
    // same, so it isn't `edge:a>b`, the name of the line written `a --> b`, which a pin would then mistake for it.
    const diagram = Result.getOrThrow(Result.flatMap(reader.decode("flowchart LR\n  a --> g\n  subgraph g [Packing]\n    b --> c\n  end\n  g --> d\n  a --> b"), Flowchart.checked))
    const pinned = { ...diagram, layout: { type: "pinned" as const, at: { a: { x: 60, y: 60 }, b: { x: 300, y: 60 }, c: { x: 300, y: 200 }, d: { x: 560, y: 60 } } } }
    const lines = [
      ["edge:a>g", ["edges", 0], [["nodes", 0], ["groups", 0]]],
      ["edge:b>c", ["edges", 1], [["nodes", 1], ["nodes", 2]]],
      ["edge:g>d", ["edges", 2], [["groups", 0], ["nodes", 3]]],
      ["edge:a>b", ["edges", 3], [["nodes", 0], ["nodes", 1]]]
    ]
    for (const drawn of [diagram, pinned].map((each) => Flowchart.type.draw(each))) {
      expect(drawn.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.of, mark.joins])).toEqual(lines)
      // Each of a line's marks, its head too, is named for its line.
      expect(drawn.marks.filter((mark) => mark.of[0] === "edges").every((mark) => mark.id.startsWith(`${lines[Number(mark.of[1])]?.[0]}:`) || mark.id === lines[Number(mark.of[1])]?.[0])).toBe(true)
    }
  })

  it("says a subgraph's words in the name a screen reader hears for a line to or from it, though the layout runs the line to a node inside", () => {
    // The layout runs the line to g to Pack, g's first node, and the line from g from Pack, and both were named with
    // Pack's words, "from Order to Pack" and "from Pack to Ship", in a flow and with the nodes pinned.
    const namesIn = (picture: Mark.Picture): Record<string, string | undefined> => Object.fromEntries(picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.name]))
    const read = (text: string): Flowchart.Model => Result.getOrThrow(Result.flatMap(reader.decode(text), Flowchart.checked))
    const diagram = read("flowchart LR\n  a[Order] --> g\n  subgraph g [Packing]\n    b[Pack] --> c[Wrap]\n  end\n  g --> d[Ship]\n  a --> b\n  a -->|fa:fa-box| g")
    const pinned = { ...diagram, layout: { type: "pinned" as const, at: { a: { x: 60, y: 60 }, b: { x: 300, y: 60 }, c: { x: 300, y: 200 }, d: { x: 560, y: 60 } } } }
    // A line written between two nodes keeps their words, and so does one whose label is an icon the page draws nothing for.
    const names = { "edge:a>g": "from Order to Packing", "edge:b>c": "from Pack to Wrap", "edge:g>d": "from Packing to Ship", "edge:a>b": "from Order to Pack", "edge:a>g:1": "from Order to Packing" }
    for (const drawn of [diagram, pinned].map((each) => Flowchart.type.draw(each))) expect(namesIn(drawn)).toEqual(names)
    // A group in a group: the line to the outer one says the outer one's words, and the line from the inner one the inner one's.
    const nested = read("flowchart LR\n  a[Order] --> outer\n  subgraph outer [Outer]\n    subgraph inner [Inner]\n      b[Pack] --> c[Wrap]\n    end\n  end\n  inner --> d[Ship]")
    expect(namesIn(Flowchart.type.draw(nested))).toEqual({ "edge:a>outer": "from Order to Outer", "edge:b>c": "from Pack to Wrap", "edge:inner>d": "from Inner to Ship" })
    // A loop on a group, drawn on its frame, says the group's words, where it said its id: "from g to g".
    const looped = read("flowchart LR\n  subgraph g [Packing]\n    b[Pack] --> c[Wrap]\n  end\n  g --> g")
    expect(namesIn(Flowchart.type.draw(looped))).toEqual({ "edge:b>c": "from Pack to Wrap", "edge:g>g": "from Packing to Packing" })
  })

  it("draws a line with more dashes across as many steps of the flow at least", () => {
    const short = drawnAt("flowchart TD\n  a --> b\n  a --> c")
    expect(short.box("c").y).toBe(short.box("b").y)
    const long = drawnAt("flowchart TD\n  a --> b\n  a ----> c\n  a -. note ..-> d")
    expect(long.diagram.edges[1]?.length).toBe(3)
    expect(long.box("c").y).toBeGreaterThan(long.box("b").y + long.box("b").height * 2)
    expect(long.box("d").y).toBeGreaterThan(long.box("b").y)
    expect(long.box("c").y).toBeGreaterThan(long.box("d").y)
  })

  it("draws an icon as the text the page's resolver gives it, and leaves it out without one, as Mermaid does without its pack", () => {
    const diagram = Result.getOrThrow(reader.decode(`flowchart TD
  B["fa:fa-twitter for peace"] --> C@{ icon: "fa:fa-user", label: "User" }
  C --> D@{ img: "https://example.com/a.png", label: "Picture" }
  D --> E@{ img: "javascript:alert(1)", label: "Not" }`))
    expect(diagram.nodes.map((node) => [node.id, node.icon ?? "", node.image ?? ""])).toEqual([["B", "", ""], ["C", "fa:fa-user", ""], ["D", "", "https://example.com/a.png"], ["E", "", ""]])
    const words = (icons?: Type.Drawing["icons"]) =>
      Flowchart.type.draw(diagram, { icons }).marks.filter((mark) => mark.role === "node-label").map((mark) => mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join("/"))
    expect(words()).toEqual(["for peace", "User", "Picture", "Not"])
    expect(words((name) => (name === "fa:fa-twitter" ? "🐦" : name === "fa:fa-user" ? "👤" : undefined))).toEqual(["🐦 for peace", "👤/User", "Picture", "Not"])
    // What a screen reader calls the line from B, which has no label: its ends' words, the icon left out.
    expect(Picture.find(Flowchart.type.draw(diagram), "edge:B>C")?.name).toBe("from for peace to User")
  })

  it("keeps an image's w, h, constraint and pos, writes them back, and draws each as Pele does", () => {
    const text = `flowchart LR
  A@{ img: "https://example.com/a.png", label: "Stretched", w: 60, h: 40 } --> B@{ img: "https://example.com/b.png", label: "Label on top", pos: "t", w: 120, h: 60, constraint: "on" }
  B --> C@{ img: "https://example.com/c.png", label: "Plain" }
  C --> D@{ img: "https://example.com/d.png", label: "Bad", w: 9000, pos: "x", constraint: "maybe" }`
    const read = Mermaid.Flowchart.read(text)
    if (Result.isFailure(read)) throw new Error(read.failure.message)
    const { model: diagram, notes } = read.success
    expect(diagram.nodes.map((node) => [node.id, node.imageWidth, node.imageHeight, node.imageFit, node.imageAt])).toEqual([
      ["A", 60, 40, undefined, undefined],
      ["B", 120, 60, "contain", "bottom"],
      ["C", undefined, undefined, undefined, undefined],
      ["D", undefined, undefined, undefined, undefined]
    ])
    expect(notes.map((note) => note.what)).toEqual([
      "The image's w of 9000 is left out",
      "The image's constraint \"maybe\" is left out",
      "The label's pos \"x\" is left out"
    ])
    const written = encoded(reader, diagram)
    expect(written).toContain(`B["Label on top"]@{ img: "https://example.com/b.png", w: 120, h: 60, constraint: on, pos: t }`)
    expect(Result.getOrThrow(reader.decode(written))).toEqual(diagram)
    const picture = Flowchart.type.draw(diagram)
    expect(Picture.problems(picture).filter((problem) => problem.severity === "error")).toEqual([])
    const box = (id: string) => Mark.bounds(Picture.find(picture, id)!)
    const image = (id: string) => Picture.find(picture, `node:${id}:image`)?.image
    // Given a width and a height and no constraint, an image is stretched to them, as Mermaid draws it.
    expect([box("node:A:image").width, box("node:A:image").height, image("A")?.fit]).toEqual([60, 40, "fill"])
    expect([box("node:B:image").width, box("node:B:image").height, image("B")?.fit]).toEqual([120, 60, undefined])
    expect(box("node:B:label").y + box("node:B:label").height).toBeLessThanOrEqual(box("node:B:image").y)
    expect(box("node:A:image").y + box("node:A:image").height).toBeLessThanOrEqual(box("node:A:label").y)
    expect([box("node:C:image").width, box("node:C:image").height, image("C")?.fit]).toEqual([80, 80, undefined])
    for (const id of ["A", "B", "C"]) {
      const node = box(`node:${id}`)
      const inside = box(`node:${id}:image`)
      expect(TestPicture.within(node, inside), id).toBe(true)
    }
  })

  // An id Mermaid reads as another word, a comma it reads as a list, one id for two things, a group in itself.
  it.each([
    { which: "a node's id Mermaid reads as more than a name", nodes: [{ id: "a" }, { id: "1accTitle" }], groups: [], path: "nodes[1].id", what: "Mermaid can't name \"1accTitle\": its grammar doesn't read that as one name" },
    { which: "a group's id a node could have and a subgraph's line can't", nodes: [{ id: "a" }], groups: [{ id: "a,b" }], path: "groups[0].id", what: "Mermaid can't name \"a,b\": its grammar doesn't read that as one name" },
    { which: "a comma in the id of a node with a kind", nodes: [{ id: "x,y", kind: "k" }], groups: [], path: "nodes[0].id", what: "Mermaid can't give \"x,y\" a kind or a link: it reads a comma there as the end of an id" },
    { which: "a comma in the id of a node with a link", nodes: [{ id: "a" }, { id: "x,y", link: "https://example.com/" }], groups: [], path: "nodes[1].id", what: "Mermaid can't give \"x,y\" a kind or a link: it reads a comma there as the end of an id" },
    { which: "a node and a group of one id", nodes: [{ id: "a" }], groups: [{ id: "a" }], path: "groups[0].id", what: "\"a\" names two things, and Mermaid gives nodes and subgraphs one set of ids" },
    { which: "two groups each inside the other", nodes: [{ id: "a", group: "g" }], groups: [{ id: "g", group: "h" }, { id: "h", group: "g" }], path: "groups[0].group", what: "The group \"g\" sits inside itself, through the groups it's in" }
  ])("gives no text for a diagram its text can't say, and names the part and why: $which", ({ nodes, groups, path, what }) => {
    const diagram: Flowchart.Model = { title: "", nodes: nodes.map((node) => ({ label: node.id, ...node })), edges: [], ...(groups.length === 0 ? {} : { groups }) }
    expect(refused(reader.encode?.(diagram))).toEqual([["not-written", path, what]])
  })

  it("writes each corpus diagram back as Mermaid that reads as the same diagram", () => {
    corpus("flowchart").forEach((text, index) => {
      const read = reader.decode(text)
      if (Result.isFailure(read)) return
      const written = encoded(reader, read.success)
      const again = reader.decode(written)
      expect(Result.isSuccess(again), `example ${index} written as\n${written}`).toBe(true)
    })
  })

  // Mermaid's own example of subgraphs that flow their own way: TOP down, B1 to the left and B2 up.
  it("writes each subgraph's own direction and reads Mermaid's three back from the text", () => {
    const text = "flowchart LR\n  subgraph TOP\n    direction TB\n    subgraph B1\n      direction RL\n      i1 --> f1\n    end\n    subgraph B2\n      direction BT\n      i2 --> f2\n    end\n  end\n  A --> TOP --> B\n  B1 --> B2\n"
    const groups = [["B1", "B1", "TOP", false, "left"], ["B2", "B2", "TOP", false, "up"], ["TOP", "TOP", "", false, "down"]]
    const diagram = Result.getOrThrow(reader.decode(text))
    expect(ours(diagram).groups).toEqual(groups)
    const written = encoded(reader, diagram)
    expect(Result.getOrThrow(reader.decode(written))).toEqual(diagram)
  })

  it.each([
    // Mermaid's own example of a subgraph drawn closed.
    { which: "the only one", text: "flowchart TD\n  Start --> one\n  subgraph one [My Group]\n    A --> B\n    B --> C\n  end\n  one --> End\n  one@{ view: collapsed }\n", groups: [["one", "MyGroup", "", true, ""]] },
    { which: "one of three, inside another", text: "flowchart TD\n  subgraph one [Outer]\n    A --> B\n    subgraph two [Inner]\n      C\n    end\n  end\n  subgraph three [Beside]\n    D\n  end\n  two@{ view: collapsed }\n", groups: [["one", "Outer", "", false, ""], ["three", "Beside", "", false, ""], ["two", "Inner", "one", true, ""]] }
  ])("writes a collapsed subgraph as collapsed and the others open: $which", ({ text, groups }) => {
    const diagram = Result.getOrThrow(reader.decode(text))
    expect(ours(diagram).groups).toEqual(groups)
    const written = encoded(reader, diagram)
    expect(Result.getOrThrow(reader.decode(written))).toEqual(diagram)
  })

  it("reads the config's curve, spacing and wrapping width, draws them, and writes them back", () => {
    const text = "---\nconfig:\n  flowchart:\n    curve: linear\n    nodeSpacing: 70\n    rankSpacing: 90\n    wrappingWidth: 100\n---\nflowchart LR\n  a[A label long enough to wrap at a hundred pixels] --> b & c"
    const diagram = Result.getOrThrow(reader.decode(text))
    expect(diagram.layout).toEqual({ type: "flow", direction: "right", lines: "straight", gap: 70, rankGap: 90, words: 100 })
    const drawing = Result.getOrThrow(Flowchart.drawing(diagram))
    // Every piece of a straight line is straight: its handles lie on the line between its ends.
    drawing.scene.edges.forEach((edge) =>
      edge.curves.forEach((curve) => {
        const cross = (point: { x: number; y: number }) =>
          (curve.end.x - curve.start.x) * (point.y - curve.start.y) - (curve.end.y - curve.start.y) * (point.x - curve.start.x)
        expect(Math.abs(cross(curve.c1)) + Math.abs(cross(curve.c2))).toBeLessThan(0.01)
      })
    )
    const narrow = drawing.scene.nodes.find((node) => node.id === "a")?.box.width ?? 0
    const wide = Result.getOrThrow(Flowchart.drawing({ ...diagram, layout: { type: "flow", direction: "right" } })).scene.nodes.find((node) => node.id === "a")?.box.width ?? 0
    expect(narrow).toBeLessThan(wide)
    expect(Result.getOrThrow(reader.decode(encoded(reader, diagram))).layout).toEqual(diagram.layout)
    const square = Result.getOrThrow(reader.decode('%%{init: {"flowchart": {"curve": "stepAfter"}}}%%\nflowchart TD\n  a --> b'))
    expect(square.layout).toEqual({ type: "flow", direction: "down", lines: "square-end" })
  })

  it("wraps a line's label at the wrapping width, as it wraps a node's, and sizes its pill and its room to the lines", () => {
    const long = "a label long enough that it runs past the wrapping width of the flow"
    const labelOf = (text: string) => {
      const diagram = Result.getOrThrow(reader.decode(text))
      const mark = Flowchart.type.draw(diagram).marks.find((item) => item.role === "label")
      const room = Result.getOrThrow(Flowchart.drawing(diagram)).scene.edges[0]?.label
      return { lines: mark?.words?.lines.length ?? 0, words: mark?.words, box: mark?.shape.type === "box" ? mark.shape : undefined, room }
    }
    const one = labelOf("flowchart LR\n  a -- short --> b")
    const wide = labelOf(`flowchart LR\n  a -- ${long} --> b`)
    const narrow = labelOf(`---\nconfig:\n  flowchart:\n    wrappingWidth: 100\n---\nflowchart LR\n  a -- ${long} --> b`)
    const broken = labelOf("flowchart LR\n  a -- two<br>lines --> b")
    expect(one.lines).toBe(1)
    expect(one.box?.height).toBe(24)
    expect(wide.lines).toBeGreaterThan(1)
    expect(narrow.lines).toBeGreaterThan(wide.lines)
    expect(broken.lines).toBe(2)
    // The pill holds its words, and the flow kept room for it.
    ;[wide, narrow, broken].forEach(({ words, box, room }) => {
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(words?.width ?? Infinity)
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(words?.height ?? Infinity)
      expect(room?.height ?? 0).toBeGreaterThan(24)
    })
    expect(wide.words?.width ?? Infinity).toBeLessThanOrEqual(200)
    expect(narrow.words?.width ?? Infinity).toBeLessThanOrEqual(100)
  })

  it("bends one line its own way, as Mermaid's curve on an edge or linkStyle's interpolate says", () => {
    const diagram = Result.getOrThrow(reader.decode("flowchart LR\n  a e1@--> b\n  a --> c & d\n  e1@{ curve: linear }\n  linkStyle 1 interpolate stepBefore\n  linkStyle 2 interpolate natural"))
    expect(diagram.edges.map((edge) => edge.lines)).toEqual(["straight", "square-start", undefined])
    const edges = Result.getOrThrow(Flowchart.drawing(diagram)).scene.edges
    expect(edges[0]?.curves.every(isStraight)).toBe(true)
    // A square line runs across or down the page, never aslant, and turns at rounded corners.
    expect(edges[1]?.curves.every((curve) => !isStraight(curve) || isLevel(curve))).toBe(true)
    expect(edges[1]?.curves.some((curve) => !isStraight(curve))).toBe(true)
    expect(Result.getOrThrow(reader.decode(encoded(reader, diagram))).edges.map((edge) => edge.lines)).toEqual(["straight", "square-start", undefined])
  })

  it("turns stepBefore as the line leaves and stepAfter as it arrives, as Pele does", () => {
    const turnOf = (curve: string): number => {
      const diagram = Result.getOrThrow(reader.decode(`flowchart LR\n  a --> b & c & d\n  linkStyle 0,1,2 interpolate ${curve}`))
      const drawing = Result.getOrThrow(Flowchart.drawing(diagram))
      const edge = drawing.scene.edges.find((line) => line.curves.some((piece) => !isLevel(piece) && !isStraight(piece)))
      // Where the line runs down the page between its two corners.
      const down = edge?.curves.find((piece) => isStraight(piece) && Math.abs(piece.start.x - piece.end.x) < 0.01)
      const a = drawing.scene.nodes.find((node) => node.id === "a")?.box
      const b = drawing.scene.nodes.find((node) => node.id === "b")?.box
      return ((down?.start.x ?? 0) - ((a?.x ?? 0) + (a?.width ?? 0))) / ((b?.x ?? 0) - ((a?.x ?? 0) + (a?.width ?? 0)))
    }
    expect(turnOf("stepBefore")).toBeLessThan(0.05)
    expect(turnOf("step")).toBeCloseTo(0.5, 1)
    expect(turnOf("stepAfter")).toBeGreaterThan(0.95)
    const written = Result.getOrThrow(reader.decode("flowchart LR\n  a --> b & c\n  linkStyle 0 interpolate stepBefore\n  linkStyle 1 interpolate stepAfter"))
    expect(Result.getOrThrow(reader.decode(encoded(reader, written))).edges.map((edge) => edge.lines)).toEqual(["square-start", "square-end"])
  })

  it("keeps a line on a stepped flow's track where it bends its own way, and turns its corners that way", () => {
    const text = (curve: string) => `%%{init: {"flowchart": {"curve": "step"}}}%%\nflowchart LR\n  a --> b & c\n  a e1@--> d\n  e1@{ curve: ${curve} }`
    const drawn = (curve: string) => Result.getOrThrow(Flowchart.drawing(Result.getOrThrow(reader.decode(text(curve))))).scene.edges[2]?.curves ?? []
    const ends = (curves: ReadonlyArray<TestPicture.Curve>) => [curves[0]?.start, curves[curves.length - 1]?.end]
    const own = drawn("step")
    const sharp = drawn("linear")
    const wide = drawn("basis")
    // The same track, from the same start to the same end.
    expect(ends(sharp)).toEqual(ends(own))
    expect(ends(wide)).toEqual(ends(own))
    // Straight turns its corners sharp, every piece across or down the page.
    expect(sharp.every((curve) => isStraight(curve) && isLevel(curve))).toBe(true)
    expect(sharp.length).toBeGreaterThan(1)
    // Curved turns them wider than the track's rounded corners.
    const widest = (curves: ReadonlyArray<TestPicture.Curve>) =>
      Math.max(...curves.filter((curve) => !isStraight(curve)).map((curve) => Math.abs(curve.end.x - curve.start.x)))
    expect(widest(wide)).toBeGreaterThan(widest(own))
    // The track's corners are Pele's, 12 across at most.
    expect(widest(own)).toBeCloseTo(12, 1)
    // A curved line runs straight into its head, the head's length and up to 6 more, and bends right up to an end with none.
    const last = wide[wide.length - 1]
    expect(last !== undefined && isStraight(last) && isLevel(last)).toBe(true)
    const run = last === undefined ? 0 : Math.hypot(last.end.x - last.start.x, last.end.y - last.start.y)
    expect(run).toBeGreaterThan(0)
    expect(run).toBeLessThanOrEqual(6.01)
    const open = Result.getOrThrow(Flowchart.drawing(Result.getOrThrow(reader.decode(text("basis").replace("a e1@--> d", "a e1@--- d"))))).scene.edges[2]?.curves ?? []
    expect(open.at(-1) !== undefined && !isStraight(open.at(-1)!)).toBe(true)
  })

  // Off a flow, a line to a group runs to the first node inside and is cut back to the frame; its head is cut as
  // Layout.withArrows cuts any line's, with Geometry.cutEnd, so the line stops at the head's base.
  it("stops a line cut at a group's frame at its head's base, never turning back under it", () => {
    const read = Result.getOrThrow(reader.decode("flowchart LR\n  a --> G\n  G --> b\n  subgraph G\n    x --> y\n  end"))
    const layouts: ReadonlyArray<NonNullable<Flowchart.Model["layout"]>> = [
      ...[[40, 60], [40, 200], [120, 330], [200, 60]].map(([x, y]) => ({
        type: "pinned" as const,
        at: { a: { x: x ?? 0, y: y ?? 0 }, x: { x: 320, y: 200 }, y: { x: 440, y: 200 }, b: { x: 600, y: (y ?? 0) + 40 } }
      })),
      { type: "along", track: "right" }
    ]
    layouts.forEach((layout) => {
      const scene = Result.getOrThrow(Flowchart.drawing({ ...read, layout })).scene
      const frame = scene.frames.find((item) => item.id === "G")?.box
      const cut = scene.edges.filter((edge) => edge.from === "a" || edge.to === "b")
      expect(cut).toHaveLength(2)
      cut.forEach((edge) => {
        const [tip, left, right] = edge.arrows[0] ?? []
        if (tip === undefined || left === undefined || right === undefined || frame === undefined) throw new Error(`no head on ${edge.from} to ${edge.to}`)
        // The line into the group is cut at the frame, so its head's tip is on it.
        if (edge.from === "a") {
          const off = Math.min(Math.abs(tip.x - frame.x), Math.abs(tip.x - frame.x - frame.width), Math.abs(tip.y - frame.y), Math.abs(tip.y - frame.y - frame.height))
          expect(off, `${layout.type}: the head on the frame`).toBeLessThan(0.5)
        }
        const base = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 }
        const way = { x: tip.x - base.x, y: tip.y - base.y }
        const along = edge.curves.slice(-2).flatMap((curve) =>
          Array.from({ length: 33 }, (_, step) => {
            const t = step / 32
            const u = 1 - t
            const x = u * u * u * curve.start.x + 3 * u * u * t * curve.c1.x + 3 * u * t * t * curve.c2.x + t * t * t * curve.end.x
            const y = u * u * u * curve.start.y + 3 * u * u * t * curve.c1.y + 3 * u * t * t * curve.c2.y + t * t * t * curve.end.y
            return ((x - base.x) * way.x + (y - base.y) * way.y) / Math.hypot(way.x, way.y)
          })
        )
        along.slice(1).forEach((at, index) => expect(at, `${layout.type}: ${edge.from} to ${edge.to}`).toBeGreaterThanOrEqual((along[index] ?? 0) - 0.01))
        expect(along.at(-1)).toBeCloseTo(0, 1)
      })
    })
  })

  it("keeps a click's link target, and says what it leaves out of a click", () => {
    const read = Result.getOrThrow(Mermaid.Flowchart.read('flowchart LR\n  a --> b --> c\n  click a "https://example.com" "Go" _blank\n  click b href "javascript:alert(1)"\n  click c callback "Tip"'))
    const [a, b, c] = read.model.nodes
    expect(a).toMatchObject({ link: "https://example.com/", target: "_blank", tooltip: "Go" })
    expect(b?.link).toBeUndefined()
    expect(c).toMatchObject({ tooltip: "Tip" })
    expect(read.notes.map((note) => note.what)).toEqual(["The link on b is left out", "The click on c calls a function, which is left out"])
    const mark = Picture.find(Flowchart.type.draw(read.model), "node:a")
    expect(mark?.link).toEqual({ href: "https://example.com/", target: "_blank" })
    expect(encoded(reader, read.model)).toContain('click a href "https://example.com/" "Go" _blank')
  })

  // The first two clicks are from Mermaid's own example. The first names a function to call, which the reader leaves out.
  it("writes a tooltip that has no link with nothing to call and reads each link and tooltip back", () => {
    const read = Result.getOrThrow(Mermaid.Flowchart.read('flowchart LR\n  A-->B\n  B-->C\n  click A callback "Tooltip for a callback"\n  click B "https://www.github.com" "This is a tooltip for a link"\n  click C href "https://example.com"\n'))
    const clicks = [["A", "", "Tooltip for a callback"], ["B", "https://www.github.com/", "This is a tooltip for a link"], ["C", "https://example.com/", ""]]
    expect(read.model.nodes.map((node) => [node.id, node.link ?? "", node.tooltip ?? ""])).toEqual(clicks)
    const written = encoded(reader, read.model)
    const again = Result.getOrThrow(Mermaid.Flowchart.read(written))
    expect(again.model).toEqual(read.model)
    expect(again.notes).toEqual([])
  })

  it("names a line with no label by its ends' words for a screen reader, and a labelled one by its label", () => {
    const diagram = Result.getOrThrow(reader.decode("graph LR\n  A[Paid] --> B[Points]\n  B -->|matched| C[Caught]"))
    const picture = Flowchart.type.draw(diagram)
    expect(Picture.find(picture, "edge:A>B")?.name).toBe("from Paid to Points")
    expect(Picture.find(picture, "edge:B>C")?.name).toBe("matched")
    expect(Picture.find(picture, "edge:A>B")?.title).toBeUndefined()
  })

  it("names a line whose label has no words by its ends' words too", () => {
    const diagram = Result.getOrThrow(reader.decode("graph LR\n  A[Paid] --> B[Points]"))
    const nameOf = (label: string): string | undefined => Picture.find(Flowchart.type.draw({ ...diagram, edges: [{ from: "A", to: "B", label }] }), "edge:A>B")?.name
    // An icon the page gives no drawing for is left out, which leaves this label empty.
    expect(["", "   ", "fa:fa-user"].map(nameOf)).toEqual(["from Paid to Points", "from Paid to Points", "from Paid to Points"])
    // A label with words names the line by them, with its marks taken out.
    expect(nameOf("**matched**")).toBe("matched")
  })

  it("draws Mermaid's start as a solid dot and its stop as a ring around one, as Pele does", () => {
    const { marks } = Flowchart.type.draw(Result.getOrThrow(reader.decode("flowchart LR\n  A@{ shape: sm-circ } --> B@{ shape: fr-circ } --> C@{ shape: circle }")))
    // A shape painted solid is filled with its line's tone; one in outline, as a plain circle is, with the page's.
    const paint = (id: string): string | undefined => {
      const mark = marks.find((each) => each.id === id)
      if (mark === undefined) return undefined
      if (mark.fill !== undefined && mark.fill !== "none" && mark.fill === mark.stroke) return "solid"
      return mark.fill === "bg" ? "outline" : `filled ${String(mark.fill)}, drawn ${String(mark.stroke)}`
    }
    expect(paint("node:C")).toBe("outline")
    expect(paint("node:A:shape")).toBe("solid")
    expect(paint("node:B:shape")).toBe("outline")
    expect(marks.filter((mark) => mark.id.startsWith("node:B:detail:")).map((mark) => paint(mark.id))).toEqual(["solid"])
  })
})

describe("a flowchart's picture", () => {
  it("names in each line's `joins` the parts of the model at its two ends, as each mark's `of` names its own, where a collapsed group took a node and a line out of the drawing", () => {
    const folded: Flowchart.Model = {
      title: "A fold",
      nodes: [{ id: "a", label: "A" }, { id: "b", label: "B", group: "fold" }, { id: "d", label: "D", group: "fold" }, { id: "c", label: "C" }],
      groups: [{ id: "fold", label: "The fold", collapsed: true }],
      edges: [{ from: "b", to: "d" }, { from: "a", to: "b" }, { from: "b", to: "c" }]
    }
    const joins = new Map(Flowchart.type.draw(folded).marks.map((mark) => [mark.id, mark.joins]))
    expect([joins.get("edge:a>fold"), joins.get("edge:fold>c")]).toEqual([[["nodes", 0], ["groups", 0]], [["groups", 0], ["nodes", 3]]])
  })

  it("joins with each line parts it draws, in each of Mermaid's documented flowcharts", () => {
    for (const text of corpus("flowchart")) {
      const read = reader.decode(text)
      if (Result.isFailure(read)) continue
      const { marks } = Flowchart.type.draw(read.success)
      const drawn = new Set(marks.map((mark) => JSON.stringify(mark.of)))
      expect(marks.flatMap((mark) => (mark.joins ?? []).map((end) => JSON.stringify(end))).filter((end) => !drawn.has(end)), text).toEqual([])
    }
  })
})

// A flowchart with four kinds, given in another order than its parts name them: a line's, a node's and a group's,
// and one that nothing names.
const KINDED: Flowchart.Model = {
  title: "Paid for",
  kinds: [{ id: "money", label: "Money paid" }, { id: "person", label: "Person", note: "Charged" }, { id: "unused", label: "Not drawn" }, { id: "ring", label: "Ring" }],
  groups: [{ id: "g", label: "The ring", kind: "ring" }],
  nodes: [{ id: "a", label: "Akram", kind: "person" }, { id: "b", label: "Site" }, { id: "c", label: "Wallet", group: "g" }],
  edges: [{ from: "a", to: "b", label: "pays", kind: "money" }, { from: "b", to: "c" }]
}

/** Whether one box lies inside another. */
const isWithin = (inner: TestPicture.Box, outer: TestPicture.Box): boolean =>
  inner.x >= outer.x - 0.01 && inner.y >= outer.y - 0.01 && inner.x + inner.width <= outer.x + outer.width + 0.01 && inner.y + inner.height <= outer.y + outer.height + 0.01

describe("a flowchart's legend", () => {
  it("is drawn under the drawing in marks after its own: for each kind a part names, in the order `kinds` gives, a swatch, its words, and over them the entry a reader presses", () => {
    const picture = Flowchart.type.draw(KINDED)
    const legend = picture.marks.filter((mark) => mark.id.startsWith("legend:"))
    const drawing = picture.marks.filter((mark) => !mark.id.startsWith("legend:"))
    expect(picture.marks.slice(drawing.length)).toEqual(legend)
    expect(legend.map((mark) => `${mark.id} ${mark.role}`)).toEqual([
      "legend:money:swatch legend-swatch",
      "legend:money:label legend-label",
      "legend:money legend",
      "legend:person:swatch legend-swatch",
      "legend:person:label legend-label",
      "legend:person:note legend-note",
      "legend:person legend",
      "legend:ring:swatch legend-swatch",
      "legend:ring:label legend-label",
      "legend:ring legend"
    ])
    // Each entry is its kind's, at its place in `kinds`, and a box a finger can press that holds its swatch and words.
    for (const [id, at] of [["money", 0], ["person", 1], ["ring", 3]] as const) {
      const entry = Picture.find(picture, `legend:${id}`)
      expect([entry?.kind, entry?.of, entry?.press, entry?.fill], id).toEqual([id, ["kinds", at], true, "none"])
      const box = entry === undefined ? { x: 0, y: 0, width: 0, height: 0 } : Mark.bounds(entry)
      expect(Picture.fits(box), id).toBe(true)
      for (const part of legend.filter((mark) => mark.id.startsWith(`legend:${id}:`))) {
        expect(part.of, part.id).toEqual(["kinds", at])
        expect(isWithin(Mark.bounds(part), box), part.id).toBe(true)
      }
    }
    // A swatch is drawn as its kind's parts are, in the kind's tone, with the kind for a page's styles: a line with its
    // head, a node's box, a group's frame.
    const swatch = (id: string) => {
      const mark = Picture.find(picture, `legend:${id}:swatch`)
      return [mark?.kind, mark?.shape.type, mark?.fill, mark?.stroke]
    }
    expect([swatch("money"), swatch("person"), swatch("ring")]).toEqual([["money", "path", "series-1", "series-1"], ["person", "box", "bg", "series-2"], ["ring", "box", "frame-bg", "series-4"]])
    expect([Picture.find(picture, "legend:person:label")?.fill, Picture.find(picture, "legend:person:note")?.fill]).toEqual(["fg", "muted"])
    // Under the drawing, in a picture grown to hold it, and nothing for a picture's checks to find.
    const under = Picture.bounds({ ...picture, marks: drawing })
    expect(legend.filter((mark) => Mark.bounds(mark).y < under.y + under.height).map((mark) => mark.id)).toEqual([])
    expect(Type.problems(Flowchart.type, KINDED)).toEqual([])
  })

  it("isn't drawn where no part names a kind the diagram has, so the picture is as it was", () => {
    const { kinds: _kinds, ...bare } = KINDED
    const none = Flowchart.type.draw({ ...bare, kinds: [{ id: "unused", label: "Not drawn" }] })
    expect(none).toEqual(Flowchart.type.draw(bare))
    expect(none.marks.filter((mark) => mark.id.startsWith("legend:"))).toEqual([])
  })

  it("pins a kind by its entry, as the one look lights a kind: its parts, the lines that touch them and the entry stay, and the other entries fade", () => {
    const lit = Paint.lit(Flowchart.type.draw(KINDED), { pin: "legend:person" })
    const opacity = (id: string): number => Picture.find(lit, id)?.opacity ?? 1
    expect(["node:a", "edge:a>b", "legend:person", "legend:person:swatch", "legend:person:label", "legend:person:note"].map(opacity)).toEqual([1, 1, 1, 1, 1, 1])
    expect(["node:c", "legend:money", "legend:money:label", "legend:ring:swatch"].map(opacity)).toEqual([0.2, 0.2, 0.2, 0.2])
  })

  it("is drawn under the rail too, in a phone's room, and inside it", () => {
    const rail = Result.getOrThrow(Type.render(Flowchart.type, KINDED, { room: 390 }))
    expect(rail.marks.some((mark) => mark.role === "stop")).toBe(true)
    const legend = rail.marks.filter((mark) => mark.id.startsWith("legend:"))
    expect(legend.filter((mark) => mark.role === "legend").map((mark) => mark.id)).toEqual(["legend:money", "legend:person", "legend:ring"])
    expect(legend.filter((mark) => Mark.bounds(mark).x + Mark.bounds(mark).width > 390).map((mark) => mark.id)).toEqual([])
    expect(Type.problems(Flowchart.type, KINDED, { room: 390 })).toEqual([])
  })

  it("is written by the SVG string as the board draws it: each entry's words and its box", () => {
    const svg = Svg.render(Flowchart.type.draw(KINDED))
    expect([...svg.matchAll(/data-mark="ed-(legend:[a-z]+)"><rect/g)].map(([, id]) => id)).toEqual(["legend:money", "legend:person", "legend:ring"])
    expect(["Money paid", "Person", "Charged", "Ring"].filter((words) => !svg.includes(`>${words}<`))).toEqual([])
  })
})

describe("a flowchart's kinds' tones", () => {
  /** A mark's fill and stroke. */
  const paint = (picture: Mark.Picture, id: string): ReadonlyArray<Mark.Tone | undefined> => {
    const mark = Picture.find(picture, id)
    return [mark?.fill, mark?.stroke]
  }

  it("draw each kind's parts in its own tone, the series tone at its place in `kinds`, where they'd take a line's, so two kinds differ, and each swatch as its kind's parts are", () => {
    const picture = Flowchart.type.draw(KINDED)
    // money is first in `kinds` and person second; ring is fourth, after a kind nothing names.
    expect({
      line: paint(picture, "edge:a>b"),
      head: paint(picture, "edge:a>b:arrow:0"),
      node: paint(picture, "node:a"),
      frame: paint(picture, "frame:g"),
      lineSwatch: paint(picture, "legend:money:swatch"),
      nodeSwatch: paint(picture, "legend:person:swatch"),
      frameSwatch: paint(picture, "legend:ring:swatch")
    }).toEqual({
      line: [undefined, "series-1"],
      head: ["series-1", undefined],
      node: ["bg", "series-2"],
      frame: ["frame-bg", "series-4"],
      lineSwatch: ["series-1", "series-1"],
      nodeSwatch: ["bg", "series-2"],
      frameSwatch: ["frame-bg", "series-4"]
    })
    // A part of no kind keeps the drawing's own tones, and so do a line's words and a node's.
    expect([paint(picture, "node:b"), paint(picture, "edge:b>c"), paint(picture, "edge:a>b:label"), paint(picture, "node:a:label")]).toEqual([
      ["bg", "line"],
      [undefined, "line"],
      ["bg", "line-faint"],
      ["fg", undefined]
    ])
    expect(Type.problems(Flowchart.type, KINDED)).toEqual([])
  })

  it("give no tone to a kind `kinds` doesn't list, as a Mermaid class gives a node, so such a drawing is as it was", () => {
    const classed: Flowchart.Model = { title: "Classed", nodes: [{ id: "a", label: "A", kind: "hot" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b", kind: "hot" }] }
    const picture = Flowchart.type.draw(classed)
    expect([paint(picture, "node:a"), paint(picture, "edge:a>b")]).toEqual([["bg", "line"], [undefined, "line"]])
    expect(Flowchart.type.draw({ ...classed, kinds: [{ id: "cold", label: "Cold" }] })).toEqual(picture)
  })

  it("draw a stop's dot on the rail in its kind's tone, with the kind for a page's styles, as the swatch under the rail is", () => {
    const rail = Result.getOrThrow(Type.render(Flowchart.type, KINDED, { room: 390 }))
    const dot = Picture.find(rail, "node:a:dot")
    expect([dot?.kind, dot?.fill]).toEqual(["person", "series-2"])
    expect(Picture.find(rail, "node:b:dot")?.fill).toBe("muted")
    expect(paint(rail, "legend:person:swatch")).toEqual(["bg", "series-2"])
    expect(Type.problems(Flowchart.type, KINDED, { room: 390 })).toEqual([])
  })

  it("are written as the shapes' own colours, which a page's `.ed-kind-<id>` styles outweigh, and in the SVG a PNG is made from, one colour for a kind's node and its swatch and another for a node of no kind", () => {
    const picture = Flowchart.type.draw(KINDED)
    const shape = (svg: string, id: string) => {
      const found = new RegExp(`<g class="([^"]*)" data-mark="ed-${id}"><rect([^>]*)/>`).exec(svg)
      const attributes = found?.[2] ?? ""
      return { classes: found?.[1], stroke: /\sstroke="([^"]*)"/.exec(attributes)?.[1], isStyled: /\sstyle="/.test(attributes) }
    }
    // An attribute of the shape, under a group with the kind's class, so a page's rule for `.ed-kind-person > rect` wins.
    expect(shape(Svg.render(picture), "node:a")).toEqual({ classes: "ed-m ed-node ed-kind-person ed-pressable", stroke: Paint.tone("series-2"), isStyled: false })
    const png = Svg.render(picture, { theme: "light" })
    expect(["node:a", "legend:person:swatch", "node:b"].map((id) => shape(png, id).stroke)).toEqual([Paint.TONES["series-2"]?.[0], Paint.TONES["series-2"]?.[0], Paint.TONES["line"]?.[0]])
  })
})

describe("a flowchart's words", () => {
  /** A walk with a node no line reaches, a node's note, band, lane and source, and a line of a kind. */
  const SOLD: Flowchart.Model = {
    title: "Sold",
    lanes: [{ id: "web", label: "Web" }],
    bands: [{ id: "eps", label: "Payments" }],
    kinds: [{ id: "money", label: "Money" }],
    nodes: [
      { id: "buyer", label: "Buyer", note: "Pays by card" },
      { id: "site", label: "Label site", lane: "web", band: "eps", source: "Indictment, paragraph 6" },
      { id: "carrier", label: "Carrier" },
      { id: "broker", label: "Broker", note: "Never paid" }
    ],
    edges: [{ from: "buyer", to: "site", label: "pays", kind: "money" }, { from: "site", to: "carrier" }],
    steps: [{ nodes: ["buyer"], note: "The buyer pays." }, { nodes: ["site", "carrier"], note: "The site hands the label on." }]
  }

  it("are the type's Markdown, the one source of the picture's description, which a still board writes for a screen reader and an SVG's `<desc>` says, of the rail's on a phone, and of `describe`, which an agent reads", () => {
    for (const diagram of [SOLD, KINDED]) {
      const rail = Result.getOrThrow(Type.render(Flowchart.type, diagram, { room: 390 }))
      expect(rail.marks.some((mark) => mark.id.startsWith("rail:")), diagram.title).toBe(true)
      const said = Flowchart.type.describe(diagram)
      expect([Flowchart.type.draw(diagram).description, rail.description], diagram.title).toEqual([said, said])
    }
  })

  it("say its title, how many nodes, lines and steps it has, each node with its band, lane, note and source, one no line reaches among them, each line, each step in order and each kind, each list after its name", () => {
    const said = Flowchart.type.describe(SOLD)
    expect(said.split("\n")).toEqual([
      "# Sold",
      "",
      "4 nodes, 2 edges and 2 steps.",
      "",
      "Nodes:",
      "- Buyer: Pays by card",
      "- Label site, in Payments (Web) [Indictment, paragraph 6]",
      "- Carrier",
      "- Broker: Never paid",
      "",
      "Edges:",
      "- Buyer to Label site: pays.",
      "- Label site to Carrier.",
      "",
      "Steps:",
      "1. The buyer pays.",
      "2. The site hands the label on.",
      "",
      "Kinds:",
      "- Money: Buyer to Label site"
    ])
    // As a still board writes them for a screen reader, a block each: each list after the paragraph that names it.
    const shape = (block: Board.Child): string =>
      typeof block === "string" || Board.isOwn(block) ? "" : block.tag === "ul" || block.tag === "ol" ? `${block.tag} of ${block.children.length}` : `${block.tag} ${block.children.filter((child) => typeof child === "string").join("")}`
    expect(blocksOf(said).map(shape)).toEqual(["h3 Sold", "p 4 nodes, 2 edges and 2 steps.", "p Nodes:", "ul of 4", "p Edges:", "ul of 2", "p Steps:", "ol of 2", "p Kinds:", "ul of 1"])
  })

  it("say a route's steps by the nodes they reach, a diagram with no lines or steps by its nodes alone, and an empty one by its count", () => {
    expect(Flowchart.type.describe({ ...SOLD, route: true }).split("\n").slice(14, 17)).toEqual(["Route:", "1. Buyer: The buyer pays.", "2. Label site, Carrier: The site hands the label on."])
    const { steps: _, edges: __, kinds: ___, ...boxes } = SOLD
    expect(Flowchart.type.describe({ ...boxes, edges: [] }).split("\n").slice(2, 4)).toEqual(["4 nodes.", ""])
    expect(Flowchart.type.describe({ ...boxes, edges: [] })).not.toMatch(/Edges|Steps|Kinds/)
    expect(Flowchart.type.describe({ title: "", nodes: [], edges: [] })).toBe("# Flowchart\n\n0 nodes.")
  })

  it("say each kind a part names last, as the legend under the drawing says them", () => {
    expect(Flowchart.type.describe(KINDED).split("\n").slice(-4)).toEqual(["Kinds:", "- Money paid: Akram to Site", "- Person (Charged): Akram", "- Ring: The ring"])
  })

  it("say a part whose label has no word, as one of an icon the page has no drawing for, by its id, so no item of a list is empty", () => {
    const iconed = (label: string): Flowchart.Model => ({
      ...SOLD,
      lanes: [{ id: "web", label }],
      bands: [{ id: "eps", label }],
      kinds: [{ id: "money", label }],
      nodes: SOLD.nodes.map((node) => (node.id === "carrier" ? { ...node, label } : node))
    })
    const said = Flowchart.type.describe(iconed("fa:fa-truck"))
    expect(said.split("\n")).toEqual([
      "# Sold",
      "",
      "4 nodes, 2 edges and 2 steps.",
      "",
      "Nodes:",
      "- Buyer: Pays by card",
      "- Label site, in eps (web) [Indictment, paragraph 6]",
      "- carrier",
      "- Broker: Never paid",
      "",
      "Edges:",
      "- Buyer to Label site: pays.",
      "- Label site to carrier.",
      "",
      "Steps:",
      "1. The buyer pays.",
      "2. The site hands the label on.",
      "",
      "Kinds:",
      "- money: Buyer to Label site"
    ])
    // As a label left empty is, and as the words a still board writes and `<desc>` says, which read again are the same.
    expect(Flowchart.type.describe(iconed(""))).toBe(said)
    expect(descOf(descOf(said))).toBe(descOf(said))
    const ringed: Flowchart.Model = { ...KINDED, groups: [{ id: "g", label: "fa:fa-users", kind: "ring" }] }
    expect(Flowchart.type.describe(ringed).split("\n").slice(-1)).toEqual(["- Ring: g"])
  })
})
