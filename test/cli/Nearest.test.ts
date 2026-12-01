// One rule for every problem that reports a name that names nothing: it offers the nearest name as its `change`,
// through `Problem.closest`, where one is near, and no change where none is. So the contract's `fix` mends a typo
// one letter off, as it mends the flowchart's, and leaves a name nowhere near for its writer to settle.
import { describe, expect, it, layer } from "@effect/vitest"
import { Effect, Option } from "effect"
import { RpcTest } from "effect/rpc"
import { Problem } from "effect-diagram"
import { Diagrams, Handlers } from "effect-diagram/cli/mcp"

const client = RpcTest.makeClient(Diagrams, { flatten: true })

type Row = Readonly<{
  /** The diagram's text, with the name written in its place. */
  text: (name: string) => string
  /** The type to read the text as, where the text doesn't say. */
  type?: string
  /** A name one letter off the nearest. */
  typo: string
  near: string
  /** A name nowhere near any. */
  far: string
  /** Where the change puts the nearest name. */
  path: string
  /** The change's value, where it is more than the nearest name, such as a list it is written in. */
  value?: unknown
}>

const json = (model: (name: string) => unknown) => (name: string): string => JSON.stringify(model(name))

/** A Wardley map as JSON, of tea in a cup from a kettle, with the rest given. */
const map = (rest: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({
    title: "T",
    nodes: [
      { id: "Tea", label: "Tea", kind: "component", evolution: 20, visibility: 90 },
      { id: "Cup", label: "Cup", kind: "component", evolution: 30, visibility: 80 },
      { id: "Kettle", label: "Kettle", kind: "pipeline-component", evolution: 40, visibility: 50 }
    ],
    links: [],
    trends: [],
    pipelines: [],
    annotations: [],
    notes: [],
    accelerators: [],
    deaccelerators: [],
    ...rest
  })

/** An event model as JSON: the frames given, each fed by the sources given, and the rest. */
const events = (frames: ReadonlyArray<Readonly<{ id: string; sources?: ReadonlyArray<string>; ref?: string }>>, rest: Readonly<Record<string, unknown>> = {}): string =>
  JSON.stringify({
    title: "",
    entities: [],
    frames: frames.map(({ id, sources, ref }) => ({ id, reset: false, kind: "ui", entity: `Screen${id}`, sources: sources ?? [], ...(ref === undefined ? {} : { ref }) })),
    data: [],
    notes: [],
    specifications: [],
    ...rest
  })

const ROWS: ReadonlyArray<readonly [string, Row]> = [
  [
    "missing-node, a flowchart's line to a node",
    {
      text: json((name) => ({ title: "x", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: name }] })),
      type: "flowchart",
      typo: "bb",
      near: "b",
      far: "warehouse",
      path: "edges[0].to"
    }
  ],
  [
    // A key that names nothing is renamed, so the change is the record with the nearest name in its place.
    "unknown-node, a pin a flowchart's pinned layout gives",
    {
      text: json((name) => ({
        title: "x",
        nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
        edges: [{ from: "a", to: "b" }],
        layout: { type: "pinned", at: { a: { x: 40, y: 40 }, [name]: { x: 160, y: 40 } } }
      })),
      type: "flowchart",
      typo: "bb",
      near: "b",
      far: "warehouse",
      path: "layout.at",
      value: { a: { x: 40, y: 40 }, b: { x: 160, y: 40 } }
    }
  ],
  [
    "missing-state, a transition to a state",
    {
      text: json((name) => ({
        title: "",
        direction: "TB",
        states: ["idle", "busy"].map((id) => ({ id, label: id, details: [], kind: "state", classes: [] })),
        transitions: [{ from: "idle", to: name }],
        classes: []
      })),
      type: "state",
      typo: "bussy",
      near: "busy",
      far: "warehouse",
      path: "transitions[0].to"
    }
  ],
  [
    "unknown-participant, a note over a participant",
    {
      text: json((name) => ({ participants: [{ id: "alice" }, { id: "bob" }], items: [{ type: "note", side: "over", at: [name], text: "x" }] })),
      type: "sequence",
      typo: "alise",
      near: "alice",
      far: "warehouse",
      path: "items[0].at[0]"
    }
  ],
  [
    "link-to-nowhere, a Wardley map's link to a node",
    {
      text: json((name) => ({
        title: "T",
        nodes: [
          { id: "Tea", label: "Tea", kind: "component", evolution: 20, visibility: 90 },
          { id: "Cup", label: "Cup", kind: "component", evolution: 30, visibility: 80 }
        ],
        links: [{ source: "Tea", target: name }],
        trends: [],
        pipelines: [],
        annotations: [],
        notes: [],
        accelerators: [],
        deaccelerators: []
      })),
      type: "wardley",
      typo: "Cupp",
      near: "Cup",
      far: "warehouse",
      path: "links[0].target"
    }
  ],
  [
    "kanban-priority, a card's priority",
    { text: (name) => `kanban\n  todo\n    a[A]@{ priority: '${name}' }\n`, typo: "Hgh", near: "High", far: "urgent", path: "columns[0].cards[0].priority" }
  ],
  [
    // As JSON: Mermaid's own grammar refuses a branch that doesn't exist as it reads, so its text has no model to change.
    "gitgraph-checkout, a branch checked out",
    {
      text: json((name) => ({
        title: "",
        direction: "LR",
        mainBranchName: "main",
        mainBranchOrder: 0,
        showBranches: true,
        showCommitLabel: true,
        rotateCommitLabel: true,
        parallelCommits: false,
        ops: [
          { op: "commit", message: "", tags: [] },
          { op: "branch", name: "develop" },
          { op: "commit", message: "", tags: [] },
          { op: "checkout", branch: name },
          { op: "commit", message: "", tags: [] }
        ]
      })),
      type: "gitGraph",
      typo: "develp",
      near: "develop",
      far: "warehouse",
      path: "ops[3].branch"
    }
  ],
  [
    // As JSON, for the same reason: Mermaid's grammar refuses a parent that isn't one as it reads.
    "gitgraph-cherry-pick, the parent a merge commit is picked against",
    {
      text: json((name) => ({
        title: "",
        direction: "LR",
        mainBranchName: "main",
        mainBranchOrder: 0,
        showBranches: true,
        showCommitLabel: true,
        rotateCommitLabel: true,
        parallelCommits: false,
        ops: [
          { op: "commit", id: "base", message: "", tags: [] },
          { op: "branch", name: "dev" },
          { op: "commit", id: "feature", message: "", tags: [] },
          { op: "checkout", branch: "main" },
          { op: "commit", id: "trunk", message: "", tags: [] },
          { op: "merge", branch: "dev", id: "joined", tags: [] },
          { op: "branch", name: "fix" },
          { op: "commit", id: "patch", message: "", tags: [] },
          { op: "cherryPick", id: "joined", parent: name, tags: [] }
        ]
      })),
      type: "gitGraph",
      typo: "featur",
      near: "feature",
      far: "warehouse",
      path: "ops[8].parent"
    }
  ],
  [
    "id-unknown, a gantt task after another",
    {
      text: (name) => `gantt\n  dateFormat YYYY-MM-DD\n  section Work\n  Review :review, 2026-01-05, 3d\n  Write :write, after ${name}, 2d\n`,
      typo: "reviw",
      near: "review",
      far: "warehouse",
      path: "sections[0].tasks[1].start.ids[0]"
    }
  ],
  [
    "id-unknown, a gantt task until another, second of the two it names",
    {
      text: (name) => `gantt\n  dateFormat YYYY-MM-DD\n  section Work\n  Review :review, 2026-01-05, 3d\n  Ship :ship, 2026-01-09, 1d\n  Write :write, 2026-01-01, until ship ${name}\n`,
      typo: "reviw",
      near: "review",
      far: "warehouse",
      path: "sections[0].tasks[2].end.ids[1]"
    }
  ],
  [
    "unknown-end, a block diagram's link to a block",
    {
      text: json((name) => ({ title: "", columns: 2, items: [{ type: "block", id: "a" }, { type: "block", id: "b" }], links: [{ from: "a", to: name, arrow: "end" }], classes: {} })),
      type: "block",
      typo: "bb",
      near: "b",
      far: "warehouse",
      path: "links[0].to"
    }
  ],
  [
    "unknown-end, an agent flow's line to a step",
    {
      text: json((name) => ({
        title: "T",
        direction: "right",
        steps: [{ id: "draft", label: "Draft", kind: "task" }, { id: "check", label: "Check", kind: "task" }],
        flows: [],
        lines: [{ from: name, to: "check", semantic: "sequence" }]
      })),
      type: "agentflow",
      typo: "draf",
      near: "draft",
      far: "warehouse",
      path: "lines[0].from"
    }
  ],
  [
    "unknown-flow, the flow an agent flow's step sits in",
    {
      text: json((name) => ({
        title: "T",
        direction: "right",
        steps: [{ id: "draft", label: "Draft", kind: "task", flow: name }],
        flows: [{ id: "writer", label: "Writer" }],
        lines: []
      })),
      type: "agentflow",
      typo: "writr",
      near: "writer",
      far: "warehouse",
      path: "steps[0].flow"
    }
  ],
  [
    "unknown-flow, the flow an agent flow's flow sits in",
    {
      text: json((name) => ({
        title: "T",
        direction: "right",
        steps: [{ id: "draft", label: "Draft", kind: "task", flow: "reviewer" }],
        flows: [{ id: "writer", label: "Writer" }, { id: "reviewer", label: "Reviewer", flow: name }],
        lines: []
      })),
      type: "agentflow",
      typo: "writr",
      near: "writer",
      far: "warehouse",
      path: "flows[1].flow"
    }
  ],
  [
    "connector-unresolved, the connector an agent flow's tool calls, with what it calls kept",
    {
      text: json((name) => ({
        title: "T",
        direction: "right",
        steps: [{ id: "github", label: "GitHub", kind: "connector" }, { id: "file", label: "File it", kind: "tool", meta: { connectorRef: `${name}.create_issue` } }],
        flows: [],
        lines: []
      })),
      type: "agentflow",
      typo: "githb",
      near: "github",
      far: "warehouse",
      path: "steps[1].meta.connectorRef",
      value: "github.create_issue"
    }
  ],
  [
    "unknown-end, a C4 relation to an element",
    { text: (name) => `C4Context\n  Person(a, "A")\n  System(b, "B")\n  Rel(a, ${name}, "uses")\n`, typo: "bb", near: "b", far: "warehouse", path: "relations[0].to" }
  ],
  [
    "unknown-class, a block's class",
    { text: (name) => `block-beta\n  a b\n  classDef hot fill:#f00\n  class a ${name}\n`, typo: "hott", near: "hot", far: "warehouse", path: "items[0].class" }
  ],
  [
    "quadrant-class, a quadrant chart point's class",
    {
      text: (name) => `quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A:::${name}: [0.3, 0.6]\n  classDef hot color: #ff0000\n`,
      typo: "hott",
      near: "hot",
      far: "warehouse",
      path: "points[0].class"
    }
  ],
  [
    "treemap-class, a treemap node's class",
    { text: (name) => `treemap-beta\n  "A": 1:::${name}\n  classDef hot fill:#f00\n`, typo: "hott", near: "hot", far: "warehouse", path: "roots[0].class" }
  ],
  [
    "venn-unknown-set, a set an overlap names",
    {
      text: json((name) => ({ sets: [{ id: "Cats" }, { id: "Dogs" }], overlaps: [{ sets: ["Cats", name] }] })),
      type: "venn",
      typo: "Dog",
      near: "Dogs",
      far: "warehouse",
      path: "overlaps[0].sets[1]"
    }
  ],
  [
    "venn-text-sets, the sets a text is written in, with the one it names rightly kept",
    {
      text: json((name) => ({ sets: [{ id: "Cats" }, { id: "Dogs" }], texts: [{ id: "both", in: ["Cats", name] }] })),
      type: "venn",
      typo: "Dog",
      near: "Dogs",
      far: "warehouse",
      path: "texts[0].in",
      value: ["Cats", "Dogs"]
    }
  ],
  [
    // Architecture as JSON: Mermaid's own grammar refuses a name that isn't declared as it reads.
    "parent-unknown, the group an architecture service is in",
    {
      text: json((name) => ({ groups: [{ id: "cloud" }], services: [{ id: "api", in: name }], edges: [], aligns: [], junctions: [] })),
      type: "architecture",
      typo: "clod",
      near: "cloud",
      far: "warehouse",
      path: "services[0].in"
    }
  ],
  [
    "edge-unknown, an architecture edge's end",
    {
      text: json((name) => ({ groups: [{ id: "cloud" }], services: [{ id: "api" }, { id: "db" }], edges: [{ from: { id: "api", side: "R" }, to: { id: name, side: "L" } }], aligns: [], junctions: [] })),
      type: "architecture",
      typo: "dbb",
      near: "db",
      far: "warehouse",
      path: "edges[0].to.id"
    }
  ],
  [
    "align-unknown, a member of an architecture alignment",
    {
      text: json((name) => ({ groups: [{ id: "cloud" }], services: [{ id: "api" }, { id: "db" }, { id: "web" }], edges: [], aligns: [{ direction: "row", members: ["api", name] }], junctions: [] })),
      type: "architecture",
      typo: "webb",
      near: "web",
      far: "warehouse",
      path: "aligns[0].members[1]"
    }
  ],
  [
    "eventmodeling-source, a frame that feeds another",
    { text: (name) => events([{ id: "01" }, { id: "02", sources: [name] }]), type: "eventmodeling", typo: "1", near: "01", far: "warehouse", path: "frames[1].sources[0]" }
  ],
  [
    "eventmodeling-data, the data block a frame shows",
    {
      text: (name) => events([{ id: "01", ref: name }], { data: [{ name: "Cart", value: "{}" }] }),
      type: "eventmodeling",
      typo: "Crt",
      near: "Cart",
      far: "warehouse",
      path: "frames[0].ref"
    }
  ],
  [
    "eventmodeling-note, the frame a note is on",
    {
      text: (name) => events([{ id: "01" }, { id: "02" }], { notes: [{ frame: name, text: "x" }] }),
      type: "eventmodeling",
      typo: "2",
      near: "02",
      far: "warehouse",
      path: "notes[0].frame"
    }
  ],
  [
    "eventmodeling-specification, the frame a specification is of",
    {
      text: (name) => events([{ id: "01" }, { id: "02" }], { specifications: [{ frame: name, given: [], when: [], then: [] }] }),
      type: "eventmodeling",
      typo: "2",
      near: "02",
      far: "warehouse",
      path: "specifications[0].frame"
    }
  ],
  [
    "trend-of-nowhere, the node a Wardley map's trend is of",
    { text: (name) => map({ trends: [{ node: name, evolution: 80 }] }), type: "wardley", typo: "Cupp", near: "Cup", far: "warehouse", path: "trends[0].node" }
  ],
  [
    "pipeline-of-nowhere, the node a Wardley map's pipeline belongs to",
    { text: (name) => map({ pipelines: [{ node: name, parts: [] }] }), type: "wardley", typo: "Cupp", near: "Cup", far: "warehouse", path: "pipelines[0].node" }
  ],
  [
    "part-of-nowhere, a part of a Wardley map's pipeline",
    { text: (name) => map({ pipelines: [{ node: "Tea", parts: [name] }] }), type: "wardley", typo: "Kettl", near: "Kettle", far: "warehouse", path: "pipelines[0].parts[0]" }
  ],
  [
    "unknown-boundary, the boundary a C4 element sits in",
    {
      text: json((name) => ({
        title: "",
        level: "context",
        elements: [{ id: "b", label: "B", kind: "system", boundary: name }],
        boundaries: [{ id: "bank", label: "Bank", kind: "boundary" }],
        relations: [],
        elementsInRow: 4,
        boundariesInRow: 2
      })),
      type: "c4",
      typo: "bnk",
      near: "bank",
      far: "warehouse",
      path: "elements[0].boundary"
    }
  ],
  [
    "unknown-boundary, the boundary a C4 boundary sits in",
    {
      text: json((name) => ({
        title: "",
        level: "context",
        elements: [{ id: "b", label: "B", kind: "system", boundary: "branch" }],
        boundaries: [{ id: "bank", label: "Bank", kind: "boundary" }, { id: "branch", label: "Branch", kind: "boundary", boundary: name }],
        relations: [],
        elementsInRow: 4,
        boundariesInRow: 2
      })),
      type: "c4",
      typo: "bnk",
      near: "bank",
      far: "warehouse",
      path: "boundaries[1].boundary"
    }
  ]
]

layer(Handlers)("a name that names nothing", (it) => {
  it.effect.each(ROWS)("%s: the nearest name is the change, fix makes it, and a name nowhere near gets none", ([code, row]) =>
    Effect.gen(function*() {
      const ask = yield* client
      const named = code.slice(0, code.indexOf(","))
      const asked = (name: string) => ({ text: row.text(name), ...(row.type === undefined ? {} : { type: row.type }) })
      const changes = (problems: ReadonlyArray<Readonly<{ code: string; change?: unknown }>>) =>
        problems.filter((problem) => problem.code === named).map((problem) => problem.change)
      expect(changes((yield* ask("check", asked(row.typo))).problems)).toEqual([Problem.set(row.path, row.value ?? row.near)])
      const fixed = yield* ask("fix", asked(row.typo))
      expect(fixed.left.map((problem) => problem.code)).not.toContain(named)
      expect(fixed.text).toBeDefined()
      expect(fixed.text).toBe((yield* ask("fix", asked(row.near))).text)
      expect(changes((yield* ask("check", asked(row.far))).problems)).toEqual([undefined])
    }))

  it.effect("a short name that shares no letter with any, and a name as near two names as one, get none", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const changes = (to: string, nodes: ReadonlyArray<string>) =>
        ask("check", {
          text: JSON.stringify({ title: "x", nodes: nodes.map((id) => ({ id, label: id })), edges: [{ from: nodes[0], to }] }),
          type: "flowchart"
        }).pipe(Effect.map(({ problems }) => problems.filter((problem) => problem.code === "missing-node").map((problem) => problem.change)))
      expect(yield* changes("c", ["a"])).toEqual([undefined])
      expect(yield* changes("c", ["a", "b"])).toEqual([undefined])
      expect(yield* changes("07", ["01", "02", "03"])).toEqual([undefined])
      expect(yield* changes("06", ["start", "05", "33"])).toEqual([Problem.set("edges[0].to", "05")])
    }))
})

describe("closest", () => {
  it("is the name fewest edits away, ignoring case, within a third of its letters, or two", () => {
    expect(Problem.closest("reviw", ["write", "review"])).toEqual(Option.some("review"))
    expect(Problem.closest("MAIN", ["main"])).toEqual(Option.some("main"))
    // Nine letters: three edits are near, four aren't.
    expect(Problem.closest("abcdefghi", ["abcdefxyz"])).toEqual(Option.some("abcdefxyz"))
    expect(Problem.closest("abcdefghi", ["abcdewxyz"])).toEqual(Option.none())
    expect(Problem.closest("warehouse", ["Tea", "Cup", "Kettle"])).toEqual(Option.none())
  })

  it("is never a whole new name: one that keeps no letter of it, however short", () => {
    expect(Problem.closest("c", ["a", "b"])).toEqual(Option.none())
    expect(Problem.closest("ab", ["cd"])).toEqual(Option.none())
    expect(Problem.closest("", ["ai", "b"])).toEqual(Option.none())
    // A letter kept is enough.
    expect(Problem.closest("c", ["cc"])).toEqual(Option.some("cc"))
    expect(Problem.closest("bb", ["a", "b"])).toEqual(Option.some("b"))
  })

  it("is none where two names are as near as each other, and the same name twice is one name", () => {
    expect(Problem.closest("07", ["01", "02", "03"])).toEqual(Option.none())
    expect(Problem.closest("Cat", ["Cats", "Cart"])).toEqual(Option.none())
    expect(Problem.closest("bb", ["b", "b"])).toEqual(Option.some("b"))
    // Where two are as near ignoring case, the one nearer as written is the nearer.
    expect(Problem.closest("main", ["MAIN", "Main"])).toEqual(Option.some("Main"))
  })
})
