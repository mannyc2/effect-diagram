/**
 * A git graph's history: what each Mermaid line adds to it, which commits each commit follows, what Mermaid would
 * refuse of it, and where its commits and lanes stand against each other in a drawing.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { GitGraph, plan } from "@effect-diagram/types/types/gitgraph"
import { mermaid } from "@effect-diagram/types/types/gitgraph/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(GitGraph, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { box, lines } = TestDiagram.Asserts

type Commit = GitGraph["commits"][number]
type Branch = GitGraph["branches"][number]
const main = { id: "main" }
const dev = { id: "dev", from: "main" }
const of = (
  branches: ReadonlyArray<Branch>,
  commits: ReadonlyArray<Commit>,
  more: Partial<GitGraph> = {}
): GitGraph => ({
  ...more,
  branches,
  commits
})
/** The last commit that some lines after `gitGraph` make. */
const last = (text: string) => read(`gitGraph\n${text}`).model?.commits.at(-1)

describe("a commit in Mermaid's gitGraph", () => {
  const cases: ReadonlyArray<readonly [line: string, commit: Omit<Commit, "branch">, written?: string]> = [
    ["commit", {}],
    ["commit id: \"a1\"", { id: "a1" }],
    ["commit id:\"a1\"", { id: "a1" }, "commit id: \"a1\""],
    ["commit id: \"fix: it\"", { id: "fix-it", label: "fix: it" }],
    ["commit msg: \"hello you\"", { message: "hello you" }],
    ["commit \"hello you\"", { message: "hello you" }, "commit msg: \"hello you\""],
    ["commit tag: \"v1\"", { tags: ["v1"] }],
    ["commit tag: \"v1\" tag: \"v2\"", { tags: ["v1", "v2"] }],
    ["commit type: REVERSE", { kind: "reverse" }],
    ["commit type: HIGHLIGHT", { kind: "highlight" }],
    ["commit type: NORMAL", {}, "commit"],
    [
      "commit tag: \"v1\" type: REVERSE id: \"a\" msg: \"m\"",
      { id: "a", message: "m", kind: "reverse", tags: ["v1"] },
      "commit id: \"a\" msg: \"m\" type: REVERSE tag: \"v1\""
    ]
  ]
  for (const [line, commit, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model = of([main], [{ branch: "main", ...commit }])
      expect(read(`gitGraph\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([lines(text), problems]).toEqual([["gitGraph", written], []])
    })
  }

  it("a merge names its branch, and has an id, tags and a type but no message", () => {
    const before = "commit\nbranch \"a/b\"\ncommit\ncheckout main\n"
    expect(last(`${before}merge "a/b"`)).toEqual({ branch: "main", merge: "a-b" })
    expect(last(`${before}merge a/b id: "m" tag: "x" tag: "y" type: HIGHLIGHT`)).toEqual({
      id: "m",
      branch: "main",
      merge: "a-b",
      kind: "highlight",
      tags: ["x", "y"]
    })
  })

  it("a cherry-pick names a commit by its id as written, and a parent of it", () => {
    const before = "commit id: \"one two\"\nbranch b\ncommit\n"
    expect(last(`${before}cherry-pick id: "one two" tag: "t"`)).toEqual({ branch: "b", pick: "one-two", tags: ["t"] })
    expect(last(`${before}cherry-pick id: "one two" parent: "one two"`)).toMatchObject({ parent: "one-two" })
  })

  const wrong: ReadonlyArray<readonly [line: string, says: string]> = [
    ["commit now", "commit takes no now"],
    ["commit order: 1", "commit takes no order: 1"],
    ["commit type: LOUD", "commit takes no type: LOUD"],
    ["merge b c", "merge takes no c"],
    ["merge b msg: \"x\"", "merge takes no msg: x"],
    ["cherry-pick b", "cherry-pick takes no b"],
    ["cherry-pick id: \"a\" type: REVERSE", "cherry-pick takes no type: REVERSE"],
    ["branch c d", "branch takes order: and a whole number, not d"],
    ["branch c order: first", "branch takes order: and a whole number, not order"],
    ["branch c order: 1.5", "branch takes order: and a whole number, not order"],
    ["branch b", "branch b exists already; check it out to go back to it"],
    ["checkout main b", "checkout takes one branch name"],
    ["checkout", "checkout takes one branch name"],
    ["switch name: main", "switch takes one branch name"],
    ["commit : x", "cannot read \":\""]
  ]
  for (const [line, says] of wrong) {
    it(`${line} is an error at its line: ${says}`, () => {
      const { model, problems } = read(`gitGraph\ncommit id: "a"\nbranch b\ncommit\ncheckout main\n${line}`)
      expect(model).toBe(undefined)
      const errors = Array.filter(problems, (p) => p.severity === "error")
      expect(Array.map(errors, (p) => [p.code, p.span?.line])).toEqual([["syntax", 6]])
      expect(errors[0]?.message).toContain(says)
    })
  }
})

describe("a branch in Mermaid's gitGraph", () => {
  it("starts from the one checked out, after the commits it has, and commits go to it", () => {
    const { model } = read("gitGraph\ncommit\nbranch a\ncommit\ncommit\nbranch b order: 3\ncommit\nswitch main\ncommit")
    expect(model).toEqual(of([main, { id: "a", from: "main" }, { id: "b", from: "a", order: 3 }], [
      { branch: "main" },
      { branch: "a" },
      { branch: "a" },
      { branch: "b" },
      { branch: "main" }
    ]))
  })

  it("says after how many commits it starts when more were made before its own first", () => {
    const at = (text: string) => read(`gitGraph\n${text}`).model?.branches[1]?.at
    expect(at("commit\nbranch b\ncheckout main\ncommit\ncheckout b\ncommit")).toBe(1)
    expect(at("commit\nbranch b\ncheckout main\ncommit")).toBe(1)
    expect(at("commit\nbranch b\ncommit\ncheckout main\ncommit")).toBe(undefined)
  })

  it("made before any commit starts from nothing, and one made from that too", () => {
    expect(read("gitGraph\nbranch a\nbranch b\ncommit").model?.branches).toEqual([main, { id: "a" }, { id: "b" }])
  })

  it("made from one with no commit of its own starts where that starts", () => {
    const { model } = read("gitGraph\ncommit\nbranch a\nbranch b\ncommit")
    expect(model?.branches).toEqual([main, { id: "a", from: "main" }, { id: "b", from: "a" }])
    expect(model && plan(model).parents).toEqual([[], [0]])
  })

  it("whose names make one id have two ids, and each is checked out by its name", () => {
    const { model } = read("gitGraph\ncommit\nbranch \"a/b\"\ncommit\nbranch \"a b\"\ncommit\ncheckout a/b\ncommit")
    expect(Array.map(model?.branches ?? [], (b) => [b.id, b.name])).toEqual([
      ["main", undefined],
      ["a-b", "a/b"],
      ["a-b-2", "a b"]
    ])
    expect(Array.map(model?.commits ?? [], (c) => c.branch)).toEqual(["main", "a-b", "a-b-2", "a-b"])
  })

  const written: ReadonlyArray<readonly [name: string, model: GitGraph, text: ReadonlyArray<string>]> = [
    ["with an order", of([main, { ...dev, order: 2 }], [{ branch: "main" }, { branch: "dev" }]), [
      "commit",
      "branch dev order: 2",
      "commit"
    ]],
    [
      "after the commit it starts from, then checked out again",
      of([main, { ...dev, at: 1 }], [
        { branch: "main" },
        { branch: "main" },
        { branch: "dev" }
      ]),
      ["commit", "branch dev", "checkout main", "commit", "checkout dev", "commit"]
    ],
    ["from nothing, before any commit", of([main, { id: "dev" }], [{ branch: "main" }]), [
      "branch dev",
      "checkout main",
      "commit"
    ]],
    ["with no commit, after its parent's last", of([main, dev], [{ branch: "main" }]), ["commit", "branch dev"]],
    [
      "by a name that is a word of Mermaid's, in quotes",
      of([main, { id: "merge", from: "main" }], [
        { branch: "main" },
        { branch: "merge" },
        { branch: "main", merge: "merge" }
      ]),
      ["commit", "branch \"merge\"", "commit", "checkout main", "merge \"merge\""]
    ],
    [
      "by a name with a slash and a dot, bare",
      of([main, { id: "a-b.c", name: "a/b.c", from: "main" }], [
        { branch: "main" },
        { branch: "a-b.c" }
      ]),
      ["commit", "branch a/b.c", "commit"]
    ]
  ]
  for (const [name, model, text] of written) {
    it(`is written ${name}`, () => {
      const got = write(model)
      expect([lines(got.text), got.problems]).toEqual([["gitGraph", ...text], []])
      expect(read(got.text).model).toEqual(model)
    })
  }

  it("a merge and a cherry-pick are written with the names and ids they had as text", () => {
    const model = of([main, { id: "d-1", name: "d/1", from: "main" }], [
      { id: "a-b", label: "a b", branch: "main" },
      { id: "c", branch: "d-1" },
      { id: "m", branch: "main", merge: "d-1", kind: "highlight", tags: ["t"] },
      { branch: "d-1", pick: "m", parent: "a-b", tags: ["u"] }
    ])
    const { problems, text } = write(model)
    expect(problems).toEqual([])
    expect(lines(text)).toEqual([
      "gitGraph",
      "commit id: \"a b\"",
      "branch d/1",
      "commit id: \"c\"",
      "checkout main",
      "merge d/1 id: \"m\" tag: \"t\" type: HIGHLIGHT",
      "checkout d/1",
      "cherry-pick id: \"m\" parent: \"a b\" tag: \"u\""
    ])
  })
})

describe("a git graph's header and config", () => {
  const headers: ReadonlyArray<readonly [line: string, direction: string | undefined, written: string]> = [
    ["gitGraph", undefined, "gitGraph"],
    ["gitGraph:", undefined, "gitGraph"],
    ["gitGraph LR:", "LR", "gitGraph LR:"],
    ["gitGraph TB :", "TB", "gitGraph TB:"],
    ["gitGraph BT", "BT", "gitGraph BT:"]
  ]
  for (const [line, direction, written] of headers) {
    it(`${line} is read, and written as ${written}`, () => {
      const { model, problems } = read(`${line}\ncommit`)
      expect([model?.layout?.direction, problems]).toEqual([direction, []])
      expect(model && lines(write(model).text)[0]).toBe(written)
    })
  }

  it("with anything else after it is an error", () => {
    const { problems } = read("gitGraph sideways\ncommit")
    expect(Array.map(problems, (p) => [p.code, p.span?.line])).toEqual([["syntax", 1]])
    expect(problems[0]?.message).toContain("gitGraph takes LR, TB or BT and a colon, not sideways")
  })

  const front = (key: string) => read(`---\nconfig:\n  gitGraph:\n    ${key}\n---\ngitGraph\ncommit`)
  const keys: ReadonlyArray<readonly [key: string, more: Partial<GitGraph>]> = [
    ["showBranches: false", { showBranches: false }],
    ["showCommitLabel: false", { showCommitLabel: false }],
    ["parallelCommits: true", { parallelCommits: true }],
    ["mainBranchOrder: 2", { branches: [{ id: "main", order: 2 }] }],
    ["mainBranchName: \"a/b\"", { branches: [{ id: "a-b", name: "a/b" }], commits: [{ branch: "a-b" }] }]
  ]
  for (const [key, more] of keys) {
    it(`${key} is read, and written again`, () => {
      const model = { ...of([main], [{ branch: "main" }]), ...more }
      expect(front(key)).toEqual({ model, problems: [] })
      expect(read(write(model).text)).toEqual({ model, problems: [] })
    })
  }

  it("a main branch's name or order of another kind is said and changes nothing", () => {
    for (const key of ["mainBranchName: \" \"", "mainBranchOrder: last"]) {
      const { model, problems } = front(key)
      expect(model, key).toEqual(of([main], [{ branch: "main" }]))
      expect(problems, key).toHaveLength(1)
    }
  })
})

describe("the commits a commit follows", () => {
  const m = (id: string): Commit => ({ id, branch: "main" })
  const d = (id: string): Commit => ({ id, branch: "dev" })
  const cases: ReadonlyArray<readonly [name: string, model: GitGraph, parents: ReadonlyArray<ReadonlyArray<number>>]> =
    [
      ["the one before it on its branch", of([main], [m("a"), m("b"), m("c")]), [[], [0], [1]]],
      ["the last of the branch its own starts from", of([main, dev], [m("a"), m("b"), d("c"), m("e")]), [[], [0], [1], [
        1
      ]]],
      ["the one its branch starts after", of([main, { ...dev, at: 1 }], [m("a"), m("b"), d("c")]), [[], [0], [0]]],
      ["none on a branch from nothing", of([main, { id: "dev" }], [m("a"), d("c"), d("e")]), [[], [], [1]]],
      [
        "where the parent starts, for a branch that starts at 0",
        of([main, { ...dev, at: 1 }, { id: "x", from: "dev", at: 0 }], [m("a"), d("b"), { branch: "x" }]),
        [[], [0], [0]]
      ],
      ["none, for a branch at 0 of the main one", of([main, { ...dev, at: 0 }], [m("a"), d("b")]), [[], []]],
      [
        "for a merge, its own branch's then the other's last",
        of([main, dev], [m("a"), d("b"), m("c"), { branch: "main", merge: "dev" }]),
        [[], [0], [0], [2, 1]]
      ],
      [
        "for a cherry-pick, its own branch's then the one it takes",
        of([main, dev], [m("a"), d("b"), m("c"), { branch: "dev", pick: "c" }]),
        [[], [0], [0], [1, 2]]
      ],
      ["one on a branch that only commits name", of([main], [m("a"), { branch: "x" }, { branch: "x" }]), [[], [], [1]]]
    ]
  for (const [name, model, parents] of cases) {
    it(name, () => {
      const got = plan(model)
      expect([got.parents, got.problems]).toEqual([parents, []])
    })
  }

  it("lanes go by order, those without one before 1, as they are listed, and one only commits name last", () => {
    const branches = [main, { id: "a" }, { id: "last", order: 1 }, { id: "b" }, { id: "first", order: -1 }]
    const { lanes, tips } = plan(of(branches, [m("a"), { branch: "x" }, m("b")]))
    expect(lanes).toEqual(["first", "main", "a", "b", "x", "last"])
    expect([tips.get("main"), tips.get("x"), tips.get("a")]).toEqual([2, 1, -1])
  })

  it("a lane with no commit ends where it starts", () => {
    expect(plan(of([main, { ...dev, at: 1 }], [m("a"), m("b")])).tips.get("dev")).toBe(0)
  })
})

describe("what Mermaid refuses of a history", () => {
  const a: Commit = { id: "a", branch: "main" }
  const b: Commit = { id: "b", branch: "dev" }
  /** A merge of dev into main: its parents are a and b. */
  const merge: Commit = { id: "m", branch: "main", merge: "dev" }
  const cases: ReadonlyArray<
    readonly [name: string, model: GitGraph, at: string, fix: string | undefined, says: string]
  > = [
    [
      "a merge of a branch into itself",
      of([main], [a, { id: "x", branch: "main", merge: "main" }]),
      "/commits/x/merge",
      "/commits/x/merge",
      "commit x merges main into main: there is nothing to merge"
    ],
    [
      "a merge of a branch with nothing new",
      of([main, dev], [a, { id: "x", branch: "main", merge: "dev" }]),
      "/commits/x/merge",
      "/commits/x/merge",
      "there is nothing to merge"
    ],
    [
      "a merge of a branch that starts after it",
      of([main, dev], [a, { id: "x", branch: "main", merge: "dev" }, { id: "c", branch: "main" }]),
      "/commits/x/merge",
      "/commits/x/merge",
      "there is nothing to merge"
    ],
    [
      "a merge into a branch with no commit",
      of([main, { id: "dev" }], [b, { id: "x", branch: "main", merge: "dev" }]),
      "/commits/x/merge",
      "/commits/x/merge",
      "there is nothing to merge"
    ],
    [
      "a pick from its own branch",
      of([main], [a, { branch: "main", pick: "a" }]),
      "/commits/#1/pick",
      "/commits/#1/pick",
      "commit #1 picks a, which is no earlier commit on another branch"
    ],
    [
      "a pick of a later commit",
      of([main, dev], [a, { branch: "main", pick: "b" }, b]),
      "/commits/#1/pick",
      "/commits/#1/pick",
      "which is no earlier commit on another branch"
    ],
    [
      "a pick onto a branch with no commit",
      of([main, { id: "dev" }], [a, { branch: "dev", pick: "a" }]),
      "/commits/#1/pick",
      "/commits/#1/pick",
      "which is no earlier commit on another branch"
    ],
    [
      "a pick of a merge with no parent named",
      of([main, dev], [a, b, merge, { branch: "dev", pick: "m" }]),
      "/commits/#3",
      undefined,
      "a parent is named for a merge, and only for one"
    ],
    [
      "a pick of a plain commit with a parent",
      of([main, dev], [a, b, { branch: "dev", pick: "a", parent: "b" }]),
      "/commits/#2/parent",
      "/commits/#2/parent",
      "a parent is named for a merge, and only for one"
    ],
    [
      "a parent that is none of the merge it picks",
      of([main, dev], [
        a,
        b,
        merge,
        { id: "c", branch: "dev" },
        { branch: "dev", pick: "m", parent: "c" }
      ]),
      "/commits/#4/parent",
      "/commits/#4/parent",
      "takes c, no parent of a commit it picks"
    ],
    [
      "a parent and no pick",
      of([main], [a, { branch: "main", parent: "a" }]),
      "/commits/#1/parent",
      "/commits/#1/parent",
      "takes a, no parent of a commit it picks"
    ],
    [
      "a branch that starts after more commits than there are",
      of([main, { ...dev, at: 2 }], [a, b]),
      "/branches/dev/at",
      "/branches/dev/at",
      "branch dev starts after commit 2 of main, made after its own"
    ]
  ]
  for (const [name, model, at, fix, says] of cases) {
    it(name, () => {
      const problems = Diagram.problems(GitGraph, model)
      expect(Array.map(problems, (p) => [p.code, p.severity, p.at])).toEqual([["gitGraph/refused", "warning", at]])
      expect(problems[0]?.message).toContain(says)
      expect(problems[0]?.fix).toEqual(
        fix === undefined ? undefined : [expect.objectContaining({ op: "remove", path: fix })]
      )
    })
  }

  it("a pick of a merge that names either of its parents is fine", () => {
    for (const parent of ["a", "b"]) {
      const model = of([main, dev], [a, b, merge, { branch: "dev", pick: "m", parent }])
      expect(Diagram.problems(GitGraph, model), parent).toEqual([])
    }
  })

  it("an id used twice as Mermaid sees it: the label's fix is to go, an id's own has none", () => {
    const said = (one: Commit, two: Commit) =>
      Array.map(Diagram.problems(GitGraph, of([main], [one, two])), (p) => [p.code, p.at, p.fix?.length, p.message])
    const main2 = { branch: "main" }
    expect(said({ id: "x", label: "a b", ...main2 }, { id: "y", label: "a b", ...main2 })).toEqual([
      ["gitGraph/same-id", "/commits/y", 1, "commit y has the id a b, as commit x does: Mermaid keeps only the later"]
    ])
    expect(said({ id: "x", label: "a", ...main2 }, { id: "a", ...main2 })).toEqual([
      [
        "gitGraph/same-id",
        "/commits/a",
        undefined,
        "commit a has the id a, as commit x does: Mermaid keeps only the later"
      ]
    ])
    expect(said(main2, main2)).toEqual([])
  })
})

describe("a git graph's alt text", () => {
  const cases: ReadonlyArray<readonly [name: string, model: GitGraph, text: string]> = [
    ["with no merge", of([main], [{ branch: "main" }]), "A git graph of 1 commit in 1 branch: main."],
    [
      "with a merge, its branches by name",
      of([main, { id: "d", name: "d/1", from: "main" }], [
        { branch: "main" },
        { branch: "d" },
        { branch: "main", merge: "d" }
      ], { title: "Log" }),
      "Log: a git graph of 3 commits in 2 branches, 1 merge among them: main; d/1."
    ]
  ]
  for (const [name, model, text] of cases) {
    it(name, () => expect(Diagram.describe(GitGraph, model)).toBe(text))
  }
})

const draw = (model: GitGraph, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  Effect.map(td.drawing().succeedEffect(model, { width, layout }), ({ scene }) => scene)
const middle = (scene: Scene.Scene, id: string) => {
  const { height, width, x, y } = box(scene, id)
  return { x: x + width / 2, y: y + height / 2 }
}
const has = (scene: Scene.Scene, id: string) => Array.some(scene.marks, (m) => m.id === id)
const words = (scene: Scene.Scene, id: string) =>
  Option.getOrUndefined(
    Array.findFirst(
      scene.marks,
      (m) => isText(m) && m.id === id ? Option.some(Array.join(m.lines, " ")) : Option.none()
    )
  )
const story = of([main, dev], [
  { id: "a", branch: "main", tags: ["v1", "v2"] },
  { id: "b", branch: "dev", message: "work" },
  { id: "c", branch: "main" },
  { id: "d", branch: "dev" }
])

layer(Testing.TestTextMetrics.layer())("a git graph across the page", (it) => {
  it.effect("has a column to each commit in order, and a lane to each branch, its name at the left", () =>
    Effect.gen(function*() {
      const scene = yield* draw(story, 1440)
      const at = (id: string) => middle(scene, `commits/${id}#dot`)
      const a = at("a")
      const b = at("b")
      const c = at("c")
      const d = at("d")
      expect([a.x < b.x, b.x < c.x, c.x < d.x]).toEqual([true, true, true])
      expect([c.y, d.y]).toEqual([expect.closeTo(a.y, 6), expect.closeTo(b.y, 6)])
      expect(b.y).toBeGreaterThan(a.y)
      expect(middle(scene, "branches/main#name").x).toBeLessThan(a.x)
      // Words' boxes are their letters', so a name's middle is by its lane, not on it.
      const name = box(scene, "branches/dev#name")
      expect([name.y < b.y, name.y + name.height > b.y]).toEqual([true, true])
    }))

  it.effect("has a commit's words under its dot, and its tags over it, one over another", () =>
    Effect.gen(function*() {
      const scene = yield* draw(story, 1440)
      const dot = middle(scene, "commits/a#dot")
      const label = middle(scene, "commits/a#label")
      expect([label.x, label.y > dot.y]).toEqual([expect.closeTo(dot.x, 6), true])
      const one = middle(scene, "commits/a#chip0")
      const two = middle(scene, "commits/a#chip1")
      expect([one.y < two.y, two.y < dot.y]).toEqual([true, true])
      expect([words(scene, "commits/a#chip0"), words(scene, "commits/b#label")]).toEqual(["v1", "b work"])
    }))

  it.effect("has commits as far from the first in one column when they may be parallel", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ ...story, parallelCommits: true }, 1440)
      const x = (id: string) => middle(scene, `commits/${id}#dot`).x
      expect(x("b")).toBeCloseTo(x("c"), 6)
      expect([x("a") < x("b"), x("b") < x("d")]).toEqual([true, true])
    }))

  it.effect("leaves out the branches' names, or the commits', when told to", () =>
    Effect.gen(function*() {
      const none = yield* draw({ ...story, showBranches: false }, 1440)
      expect([has(none, "branches/main#name"), has(none, "commits/a#label")]).toEqual([false, true])
      const bare = yield* draw({ ...story, showCommitLabel: false }, 1440)
      expect([has(bare, "branches/main#name"), has(bare, "commits/a#label")]).toEqual([true, false])
    }))

  it.effect("crosses a reversal's dot and no other", () =>
    Effect.gen(function*() {
      const kinds = of([main], [
        { id: "r", branch: "main", kind: "reverse" },
        { id: "h", branch: "main", kind: "highlight" },
        { id: "n", branch: "main" }
      ])
      const scene = yield* draw(kinds, 1440)
      expect(Array.map(["r", "h", "n"], (id) => has(scene, `commits/${id}#cross`))).toEqual([true, false, false])
      expect(middle(scene, "commits/r#cross").x).toBeCloseTo(middle(scene, "commits/r#dot").x, 6)
    }))

  it.effect("a cherry-pick with no tag of its own is tagged with what it takes", () =>
    Effect.gen(function*() {
      const picks = of([main, dev], [
        { id: "a", branch: "main" },
        { id: "b", branch: "dev" },
        { id: "m", branch: "main", merge: "dev" },
        { id: "p", branch: "dev", pick: "a" },
        { id: "q", branch: "dev", pick: "m", parent: "b" },
        { id: "r", branch: "dev", pick: "a", tags: ["mine"] }
      ])
      const scene = yield* draw(picks, 1440)
      expect(Array.map(["a", "p", "q", "r"], (id) => words(scene, `commits/${id}#chip0`))).toEqual([
        undefined,
        "cherry-pick:a",
        "cherry-pick:m|parent:b",
        "mine"
      ])
    }))

  it.effect("a line runs from each commit to each it follows", () =>
    Effect.gen(function*() {
      const model = of([main, dev], [
        { id: "a", branch: "main" },
        { id: "b", branch: "dev" },
        { id: "m", branch: "main", merge: "dev" }
      ])
      const scene = yield* draw(model, 1440)
      const ends = (id: string) => {
        const { height, width, x, y } = box(scene, id)
        return [x, x + width, y, y + height]
      }
      const between = (one: string, two: string) => {
        const p = middle(scene, `commits/${one}#dot`)
        const q = middle(scene, `commits/${two}#dot`)
        return Array.map([Math.min(p.x, q.x), Math.max(p.x, q.x), Math.min(p.y, q.y), Math.max(p.y, q.y)], (n) =>
          expect.closeTo(n, 6))
      }
      expect(ends("commits/b#from0")).toEqual(between("a", "b"))
      expect(ends("commits/m#from0")).toEqual(between("a", "m"))
      expect(ends("commits/m#from1")).toEqual(between("b", "m"))
      expect([has(scene, "commits/a#from0"), has(scene, "commits/b#from1")]).toEqual([false, false])
      // A branch leaves its lane at once; what is merged goes on along its own until the merge.
      const turns = (id: string, from: string) => {
        const start = middle(scene, `commits/${from}#dot`)
        const points = Array.flatMap(scene.marks, (m) =>
          isPath(m) && m.id === id ? Array.chunksOf(m.outline.contours[0]?.points ?? [], 2) : [])
        return {
          along: Array.some(points, ([x, y = 0]) =>
            x > start.x + 1 && Math.abs(y - start.y) < 1e-6),
          across: Array.some(points, ([x, y = 0]) =>
            Math.abs(y - start.y) > 1 && Math.abs(x - start.x) < 1e-6)
        }
      }
      expect(turns("commits/b#from0", "a")).toEqual({ along: false, across: true })
      expect(turns("commits/m#from1", "b")).toEqual({ along: true, across: false })
    }))
})

layer(Testing.TestTextMetrics.layer())("a git graph down the page", (it) => {
  const rows = (direction: "TB" | "BT") =>
    Effect.map(draw(story, 390, { direction }), (scene) => ({
      scene,
      y: Array.map(["a", "b", "c", "d"], (id) => middle(scene, `commits/${id}#dot`).y)
    }))

  it.effect("has a row to each commit, the first at the top, or the newest there when it runs up", () =>
    Effect.gen(function*() {
      const down = yield* rows("TB")
      const up = yield* rows("BT")
      expect(Array.map(Array.zip(down.y, Array.drop(down.y, 1)), ([one, next]) => one < next)).toEqual([
        true,
        true,
        true
      ])
      expect(Array.map(Array.zip(up.y, Array.drop(up.y, 1)), ([one, next]) => one > next)).toEqual([true, true, true])
    }))

  it.effect("names a branch in the row of its last commit, before that commit's own tags", () =>
    Effect.gen(function*() {
      const { scene } = yield* rows("TB")
      const named = Array.flatMap(
        scene.marks,
        (m) => isText(m) && (m.part === "branches/main" || m.part === "branches/dev") ? [[m.part, m.id]] : []
      )
      expect(named).toEqual([["branches/main", "commits/c#chip0"], ["branches/dev", "commits/d#chip0"]])
      expect([words(scene, "commits/a#chip0"), words(scene, "commits/a#chip1")]).toEqual(["v1", "v2"])
    }))
})
