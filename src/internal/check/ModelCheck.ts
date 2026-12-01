/**
 * What's wrong with what a diagram says, whatever draws it, as `model` finds it: a reference to an id
 * nothing has, lanes, bands and routes, groups, empty or dotted words, sources, kinds, a node with no edges, and
 * nodes the lines keep apart from the rest. `placedAs` finds the same where a type places the diagram its own way.
 * `Check.layout` adds what a layout can't place or names that the diagram doesn't have, and `diagram` lets through a
 * diagram with no error, as the graph layout needs before it places one (`Arrange.checked`). Each problem says its fix.
 */
import { Graph, Option, Result } from "effect"
import { type Diagram, holders, type Layout as LayoutSpec } from "../../model/Diagram.ts"
import { type Checked, check } from "../model/Checked.ts"
import { graphOf } from "../layout/Indexed.ts"
import * as Problem from "../../model/Problem.ts"
import { edgeIds } from "../scene/GraphMarks.ts"

const DOTTED = /\s[·•|]\s/

const laneIds = (diagram: Diagram): ReadonlyArray<string> => (diagram.lanes ?? []).map((lane) => lane.id)

const missingLane = (diagram: Diagram, path: string, what: string, id: string): Problem.Problem => {
  const ids = laneIds(diagram)
  const near = Problem.closest(id, ids)
  return Problem.make({
    code: "missing-lane",
    path,
    what,
    why: "The diagram has no lane to put it in",
    fix: Option.match(near, {
      onSome: (lane) => `Change it to \`"${lane}"\`, or add a lane with the id \`"${id}"\` to \`lanes\``,
      onNone: () => `Use one of ${Problem.quoted(ids)}, or add a lane with the id \`"${id}"\` to \`lanes\``
    }),
    change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
  })
}

const laning = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const ids = laneIds(diagram)
  const indexOf = new Map(ids.map((id, index) => [id, index]))
  // The groups with something in them, which sit in the lanes of what they hold.
  const holding = holders(diagram)
  return [
    ...(diagram.lanes ?? []).flatMap((lane, index) =>
      ids.indexOf(lane.id) === index ? [] : [
        Problem.make({
          code: "duplicate-lane",
          path: `lanes[${index}].id`,
          what: `Two lanes have the id "${lane.id}"`,
          why: "A node in that lane could mean either one",
          fix: `Rename this one, such as \`"${lane.id}-2"\``
        })
      ]
    ),
    ...diagram.nodes.flatMap((node, index): ReadonlyArray<Problem.Problem> => {
      const first = node.lane === undefined ? undefined : indexOf.get(node.lane)
      const last = node.through === undefined ? first : indexOf.get(node.through)
      return [
        ...(node.lane === undefined || first !== undefined ? [] : [
          missingLane(diagram, `nodes[${index}].lane`, `"${node.id}" is in the lane "${node.lane}", and no lane has that id`, node.lane)
        ]),
        ...(node.through === undefined || last !== undefined ? [] : [
          missingLane(diagram, `nodes[${index}].through`, `"${node.id}" stretches through "${node.through}", and no lane has that id`, node.through)
        ]),
        ...(node.through === undefined || node.lane !== undefined ? [] : [
          Problem.make({
            code: "no-lane",
            path: `nodes[${index}].lane`,
            what: `"${node.id}" stretches through "${node.through}" from no lane`,
            why: "A node stretches from its own lane to the one in `through`",
            fix: `Add \`"lane"\` with the lane it starts in, such as \`"${ids[0] ?? "first"}"\``
          })
        ]),
        ...(first === undefined || last === undefined || last >= first ? [] : [
          Problem.make({
            code: "backward-span",
            path: `nodes[${index}].through`,
            what: `"${node.id}" stretches from "${node.lane ?? ""}" back to "${node.through ?? ""}"`,
            why: "A node stretches from its lane forward",
            fix: `Swap them: \`"lane": "${node.through ?? ""}", "through": "${node.lane ?? ""}"\``
          })
        ])
      ]
    }),
    ...(diagram.steps ?? []).flatMap((step, index) =>
      step.lane === undefined || indexOf.has(step.lane) ? [] : [
        missingLane(diagram, `steps[${index}].lane`, `Step ${index + 1} is in the lane "${step.lane}", and no lane has that id`, step.lane)
      ]
    ),
    ...(diagram.groups ?? []).flatMap((group, index): ReadonlyArray<Problem.Problem> => [
      ...(group.lane === undefined || indexOf.has(group.lane) ? [] : [
        missingLane(diagram, `groups[${index}].lane`, `The group "${group.id}" is in the lane "${group.lane}", and no lane has that id`, group.lane)
      ]),
      ...(group.lane === undefined || !holding.has(group.id) ? [] : [
        Problem.make({
          code: "unread-lane",
          severity: "warning",
          path: `groups[${index}].lane`,
          what: `The group "${group.id}" holds nodes or groups, so it sits in their lanes, and its lane "${group.lane}" isn't read`,
          why: "Only a group with nothing in it sits in a lane of its own",
          fix: `Remove \`"lane"\` from "${group.id}", or put what it holds in the lane \`"${group.lane}"\``
        })
      ])
    ])
  ]
}

const bandIds = (diagram: Diagram): ReadonlyArray<string> => (diagram.bands ?? []).map((band) => band.id)

const banding = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const ids = bandIds(diagram)
  const known = new Set(ids)
  return [
    ...(diagram.bands ?? []).flatMap((band, index) =>
      ids.indexOf(band.id) === index ? [] : [
        Problem.make({
          code: "duplicate-band",
          path: `bands[${index}].id`,
          what: `Two bands have the id "${band.id}"`,
          why: "A node in that band could mean either one",
          fix: `Rename this one, such as \`"${band.id}-2"\``
        })
      ]
    ),
    ...diagram.nodes.flatMap((node, index): ReadonlyArray<Problem.Problem> => {
      if (node.band === undefined || known.has(node.band)) return []
      const path = `nodes[${index}].band`
      const near = Problem.closest(node.band, ids)
      return [
        Problem.make({
          code: "missing-band",
          path,
          what: `"${node.id}" is in the band "${node.band}", and no band has that id`,
          why: "The diagram has no band to put it in",
          fix: Option.match(near, {
            onSome: (band) => `Change it to \`"${band}"\`, or add a band with the id \`"${node.band}"\` to \`bands\``,
            onNone: () => `Use one of ${Problem.quoted(ids)}, or add a band with the id \`"${node.band}"\` to \`bands\``
          }),
          change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
        })
      ]
    })
  ]
}

/** Whether each name is the first of its name in the list, in one pass, where an `indexOf` at each is a pass at each. */
const firsts = (names: ReadonlyArray<string>): ReadonlyArray<boolean> => {
  const seen = new Set<string>()
  return names.map((name) => {
    if (seen.has(name)) return false
    seen.add(name)
    return true
  })
}

/** Each node with the id of a node before it. */
const naming = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const isFirst = firsts(diagram.nodes.map((node) => node.id))
  return diagram.nodes.flatMap((node, index) =>
    isFirst[index] === true ? [] : [
      Problem.make({
        code: "duplicate-id",
        path: `nodes[${index}].id`,
        what: `Two nodes have the id "${node.id}"`,
        why: "An edge to that id could mean either one",
        fix: `Rename this one, such as \`"${node.id}-2"\``
      })
    ]
  )
}

/**
 * Each group with the id of a node, for a type that runs a line to a group, as the flowchart does, where a line to
 * that id could end at either. `model` doesn't ask it: the types that draw through it run a line to a node alone, so
 * a group of theirs, such as a class diagram's namespace, leaves no line in doubt.
 */
export const sharedIds = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const nodes = new Set(diagram.nodes.map((node) => node.id))
  return (diagram.groups ?? []).flatMap((group, index) =>
    !nodes.has(group.id) ? [] : [
      Problem.make({
        code: "duplicate-id",
        path: `groups[${index}].id`,
        what: `A node and a group have the id "${group.id}"`,
        why: "A line to that id could end at either one",
        fix: `Rename one of the two, such as the group to \`"${group.id}-2"\``
      })
    ]
  )
}

/**
 * What the lines and the steps name: each end and each step's node that no node is, two lines of one name, and a
 * line from a node back to it, edge by edge and then step by step. Pushed in turn, as a drag's probe checks each
 * state it places with it, where a list spread for each edge was most of a placement's check.
 */
const references = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const ids = diagram.nodes.map((node) => node.id)
  const known = new Set(ids)
  const lines = edgeIds(diagram.edges)
  const isFirst = firsts(lines)
  const missing = (path: string, what: string, id: string): Problem.Problem => {
    const near = Problem.closest(id, ids)
    const labelOf = new Map(diagram.nodes.map((node) => [node.id, node.label]))
    return Problem.make({
      code: "missing-node",
      path,
      what,
      why: "The drawing has no box to attach it to",
      fix: Option.match(near, {
        onSome: (node) => `Change it to \`"${node}"\` (${labelOf.get(node) ?? node}), or add a node with the id \`"${id}"\``,
        onNone: () => `Use one of ${Problem.quoted(ids)}, or add a node with the id \`"${id}"\``
      }),
      change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
    })
  }
  const out: Array<Problem.Problem> = []
  diagram.edges.forEach((edge, index) => {
    if (!known.has(edge.from)) out.push(missing(`edges[${index}].from`, `The edge to "${edge.to}" starts at "${edge.from}", and no node has that id`, edge.from))
    if (!known.has(edge.to)) out.push(missing(`edges[${index}].to`, `The edge from "${edge.from}" goes to "${edge.to}", and no node has that id`, edge.to))
    if (isFirst[index] !== true) {
      out.push(Problem.make({
        code: "duplicate-edge-id",
        path: edge.id === undefined ? `edges[${index}]` : `edges[${index}].id`,
        what: `Two lines are named "${lines[index]}"`,
        why: "A press, a step or a fact that names that line could mean either one",
        fix: edge.id === undefined ? "Give this edge an `id` of its own" : `Rename this one, such as \`"${edge.id}-2"\``
      }))
    }
    if (edge.from === edge.to) {
      out.push(Problem.make({
        code: "self-edge",
        path: `edges[${index}]`,
        what: `The edge from "${edge.from}" goes back to it`,
        why: "These layouts draw a line between two boxes, so a loop has nowhere to go",
        fix: "Remove it, or say it in the node's `note`"
      }))
    }
  })
  for (const [index, step] of (diagram.steps ?? []).entries()) {
    for (const [position, id] of step.nodes.entries()) {
      if (!known.has(id)) out.push(missing(`steps[${index}].nodes[${position}]`, `Step ${index + 1} is about "${id}", and no node has that id`, id))
    }
  }
  return out
}

/**
 * Each key of a layout's record that names no id, renamed to the nearest id with no key of its own, where one is
 * near. A key can't be renamed where it is, so the change is the whole record, the key's value and place kept.
 */
const unknownIds = (
  path: string,
  record: Readonly<Record<string, unknown>> | undefined,
  ids: ReadonlyArray<string>,
  what: string
): ReadonlyArray<Problem.Problem> => {
  if (record === undefined) return EMPTY_PROBLEMS
  const keys = Object.keys(record), known = new Set(ids), free = ids.filter((id) => !keys.includes(id))
  return keys.flatMap((key) => {
    if (known.has(key)) return []
    const near = Problem.closest(key, free)
    return [
      Problem.make({
        code: `unknown-${what}`,
        severity: "warning",
        path: `${path}.${key}`,
        what: `\`${path}\` names "${key}", and no ${what} has that id`,
        why: "Nothing is drawn from it",
        fix: Option.match(near, {
          onSome: (value) => `Rename it \`"${value}"\`, or remove it`,
          onNone: () => "Remove it"
        }),
        change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, Object.fromEntries(Object.entries(record).map(([each, held]) => [each === key ? value : each, held])))))
      })
    ]
  })
}

const EMPTY_PROBLEMS: ReadonlyArray<Problem.Problem> = []

/** Bands are rows across a columns layout's lanes, and any other layout leaves them out. */
const unusedBands = (diagram: Diagram, given: LayoutSpec): ReadonlyArray<Problem.Problem> =>
  given.type === "columns" || (diagram.bands ?? []).length === 0 ? EMPTY_PROBLEMS : [
    Problem.make({
      code: "unused-bands",
      severity: "warning",
      path: "bands",
      what: `The diagram has bands, and a ${given.type} layout doesn't draw them`,
      why: "Only a columns layout draws a band, as a row across its lanes",
      fix: "Set the layout's `type` to `\"columns\"`, or remove `bands`"
    })
  ]

/** What's wrong with drawing the diagram by this layout: a node it can't place, or a name it gives that the diagram doesn't have. */
export const layout = (diagram: Diagram, given: LayoutSpec): ReadonlyArray<Problem.Problem> => [
  ...unusedBands(diagram, given),
  ...placing(diagram, given)
]

const placing = (diagram: Diagram, given: LayoutSpec): ReadonlyArray<Problem.Problem> => {
  if (given.type === "flow" && given.sizes === undefined) return EMPTY_PROBLEMS
  const ids = diagram.nodes.map((node) => node.id)
  const sizes = unknownIds("layout.sizes", given.sizes, ids, "node")
  if (given.type === "flow") return sizes
  if (given.type === "columns") {
    const lanes = laneIds(diagram)
    return [
      ...(lanes.length === 0
        ? [Problem.make({ code: "no-lanes", path: "lanes", what: "The diagram has no lanes", why: "A columns layout draws each lane as a column, and puts each node in its lane's", fix: "Add `lanes`, such as `[{ \"id\": \"first\", \"label\": \"First\" }]`, and give each node a `lane`" })]
        : diagram.nodes.flatMap((node, index) =>
          node.lane !== undefined ? [] : [Problem.make({ code: "no-lane", path: `nodes[${index}].lane`, what: `"${node.id}" has no lane`, why: "A columns layout puts each node in its lane's column", fix: `Add \`"lane": "${lanes[0] ?? "first"}"\`, with the lane you want` })]
        )),
      ...unknownIds("layout.widths", given.widths, lanes, "lane"),
      ...unknownIds("layout.rows", given.rows, ids, "node"),
      ...sizes
    ]
  }
  if (given.type === "along") {
    const hub = given.hub
    return [
      ...sizes,
      ...(hub === undefined || ids.includes(hub) ? [] : [
        Problem.make({
          code: "missing-node",
          path: "layout.hub",
          what: `The hub is "${hub}", and no node has that id`,
          why: "There's no box to put in the middle",
          fix: Option.match(Problem.closest(hub, ids), {
            onSome: (near) => `Change it to \`"${near}"\``,
            onNone: () => `Use one of ${Problem.quoted(ids)}`
          }),
          change: Option.getOrUndefined(Option.map(Problem.closest(hub, ids), (value) => Problem.set("layout.hub", value)))
        })
      ]),
      ...(hub === undefined || given.track === "circle" ? [] : [
        Problem.make({
          code: "unused-hub",
          severity: "warning",
          path: "layout.hub",
          what: `The layout has a hub, and a ${given.track} track has no middle`,
          why: "The hub takes its turn along the track like any other node",
          fix: "Remove `hub`, or set `track` to `\"circle\"`"
        })
      ])
    ]
  }
  return [
    ...diagram.nodes.flatMap((node) =>
      given.at[node.id] !== undefined ? [] : [
        Problem.make({
          code: "no-pin",
          path: `layout.at.${node.id}`,
          what: `"${node.id}" has no pin`,
          why: "A pinned layout puts each node's center at the point `layout.at` gives it",
          fix: `Add \`"${node.id}": { "x": 120, "y": 80 }\` to \`layout.at\`, with the point you want`
        })
      ]
    ),
    ...unknownIds("layout.at", given.at, ids, "node"),
    ...sizes
  ]
}

const grouping = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const groups = diagram.groups ?? []
  const ids = groups.map((group) => group.id)
  const known = new Set(ids)
  const parentOf = new Map(groups.map((group) => [group.id, group.group]))
  const missing = (path: string, what: string, id: string): Problem.Problem => {
    const near = Problem.closest(id, ids)
    return Problem.make({
      code: "missing-group",
      path,
      what,
      why: "There's no frame to draw it in",
      fix: Option.match(near, {
        onSome: (group) => `Change it to \`"${group}"\`, or add a group with the id \`"${id}"\` to \`groups\``,
        onNone: () => `Add a group with the id \`"${id}"\` to \`groups\``
      }),
      change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
    })
  }
  const loopFrom = (id: string): ReadonlyArray<string> => {
    const chain = [id]
    let next = parentOf.get(id)
    while (next !== undefined && known.has(next) && chain.length <= groups.length) {
      chain.push(next)
      if (next === id) return chain
      next = parentOf.get(next)
    }
    return []
  }
  const used = holders(diagram)
  return [
    ...groups.flatMap((group, index) =>
      ids.indexOf(group.id) === index ? [] : [
        Problem.make({
          code: "duplicate-group",
          path: `groups[${index}].id`,
          what: `Two groups have the id "${group.id}"`,
          why: "A node in that group could mean either one",
          fix: `Rename this one, such as \`"${group.id}-2"\``
        })
      ]
    ),
    ...diagram.nodes.flatMap((node, index) =>
      node.group === undefined || known.has(node.group) ? [] : [
        missing(`nodes[${index}].group`, `"${node.id}" is in the group "${node.group}", and no group has that id`, node.group)
      ]
    ),
    ...groups.flatMap((group, index) =>
      group.group === undefined || known.has(group.group) ? [] : [
        missing(`groups[${index}].group`, `The group "${group.id}" is inside "${group.group}", and no group has that id`, group.group)
      ]
    ),
    ...groups.flatMap((group, index) => {
      const loop = loopFrom(group.id)
      return loop.length === 0 ? [] : [
        Problem.make({
          code: "group-loop",
          path: `groups[${index}].group`,
          what: `The group "${group.id}" ends up inside itself: ${loop.map((id) => `"${id}"`).join(" in ")}`,
          why: "A frame can't be drawn inside itself",
          fix: "Remove `group` from one of them"
        })
      ]
    }),
    ...groups.flatMap((group, index) =>
      used.has(group.id) ? [] : [
        Problem.make({
          code: "empty-group",
          severity: "warning",
          path: `groups[${index}]`,
          what: `The group "${group.id}" has nothing in it`,
          why: "It draws an empty frame",
          fix: `Put a node in it with \`"group": "${group.id}"\`, or remove it`
        })
      ]
    )
  ]
}

const words = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const dotted = (path: string, text: string | undefined): ReadonlyArray<Problem.Problem> =>
    text === undefined || !DOTTED.test(text) ? [] : [
      Problem.make({
        code: "dotted-words",
        severity: "warning",
        path,
        what: `"${text}" joins two things with a dot`,
        why: "A reader has to work out how the two relate",
        fix: "Say one thing in words, such as `\"Charged\"`, and put what kind of thing it is in `kind`"
      })
    ]
  return [
    ...diagram.nodes.flatMap((node, index) => [
      ...(node.label.trim() !== "" ? [] : [
        Problem.make({
          code: "empty-label",
          severity: "warning",
          path: `nodes[${index}].label`,
          what: `"${node.id}" has no label`,
          why: "The box shows nothing, and the text version has nothing to call it",
          fix: "Give it the name a reader knows it by"
        })
      ]),
      ...dotted(`nodes[${index}].label`, node.label),
      ...dotted(`nodes[${index}].note`, node.note)
    ]),
    ...diagram.edges.flatMap((edge, index) => dotted(`edges[${index}].label`, edge.label))
  ]
}

const sources = (diagram: Diagram): ReadonlyArray<Problem.Problem> =>
  diagram.sources !== "required" ? [] : [
    ...diagram.edges.flatMap((edge, index) =>
      edge.source !== undefined ? [] : [
        Problem.make({
          code: "missing-source",
          severity: "warning",
          path: `edges[${index}].source`,
          what: `The edge from "${edge.from}" to "${edge.to}" has no source`,
          why: "This diagram says every edge comes from a source, and the text version has nothing to cite",
          fix: "Add `source`, or set the diagram's `sources` to `\"optional\"`"
        })
      ]
    ),
    ...(diagram.steps ?? []).flatMap((step, index) =>
      step.source !== undefined ? [] : [
        Problem.make({
          code: "missing-source",
          severity: "warning",
          path: `steps[${index}].source`,
          what: `Step ${index + 1} has no source`,
          why: "This diagram says every step comes from a source, and the text version has nothing to cite",
          fix: "Add `source`, or set the diagram's `sources` to `\"optional\"`"
        })
      ]
    )
  ]

const kinding = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  if (diagram.kinds === undefined) return []
  const ids = diagram.kinds.map((kind) => kind.id)
  const known = new Set(ids)
  const unknown = (path: string, what: string, kind: string | undefined): ReadonlyArray<Problem.Problem> => {
    if (kind === undefined || known.has(kind)) return []
    const near = Problem.closest(kind, ids)
    return [
      Problem.make({
        code: "unknown-kind",
        severity: "warning",
        path,
        what,
        why: "The legend can't say what it means",
        fix: Option.match(near, {
          onSome: (id) => `Change it to \`"${id}"\`, or add \`{ "id": "${kind}", "label": "…" }\` to \`kinds\``,
          onNone: () => `Add \`{ "id": "${kind}", "label": "…" }\` to \`kinds\``
        })
      })
    ].map((problem) => Option.match(near, { onNone: () => problem, onSome: (value) => ({ ...problem, change: Problem.set(path, value) }) }))
  }
  return [
    ...diagram.kinds.flatMap((kind, index) =>
      ids.indexOf(kind.id) === index ? [] : [
        Problem.make({
          code: "duplicate-kind",
          path: `kinds[${index}].id`,
          what: `Two kinds have the id "${kind.id}"`,
          why: "The legend could say either meaning",
          fix: `Remove one, or rename it`
        })
      ]
    ),
    ...diagram.nodes.flatMap((node, index) =>
      unknown(`nodes[${index}].kind`, `"${node.id}" is of the kind "${node.kind ?? ""}", and \`kinds\` doesn't have it`, node.kind)
    ),
    ...diagram.edges.flatMap((edge, index) =>
      unknown(
        `edges[${index}].kind`,
        `The edge from "${edge.from}" to "${edge.to}" is of the kind "${edge.kind ?? ""}", and \`kinds\` doesn't have it`,
        edge.kind
      )
    ),
    ...(diagram.groups ?? []).flatMap((group, index) =>
      unknown(`groups[${index}].kind`, `The group "${group.id}" is of the kind "${group.kind ?? ""}", and \`kinds\` doesn't have it`, group.kind)
    )
  ]
}

const orphans = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  if (diagram.edges.length === 0) return []
  const touched = new Set([
    ...diagram.edges.flatMap((edge) => [edge.from, edge.to]),
    ...(diagram.steps ?? []).flatMap((step) => step.nodes)
  ])
  return diagram.nodes.flatMap((node, index) =>
    touched.has(node.id) ? [] : [
      Problem.make({
        code: "orphan-node",
        severity: "warning",
        path: `nodes[${index}]`,
        what: `"${node.id}" has no edges`,
        why: "A reader sees it and can't tell how it relates to the rest",
        fix: "Connect it with an edge, or remove it"
      })
    ]
  )
}

const listed = (ids: ReadonlyArray<string>): string => {
  const named = ids.map((id) => `"${id}"`)
  return named.length < 2 ? (named[0] ?? "") : `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`
}

/**
 * Nodes that the lines join to each other and to none of the rest, apart from the diagram's largest part. Said only
 * when every edge's ends are nodes, since an edge to a missing node splits a diagram that isn't split.
 */
const apart = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const ids = new Set(diagram.nodes.map((node) => node.id))
  if (diagram.edges.length === 0 || diagram.edges.some((edge) => !ids.has(edge.from) || !ids.has(edge.to))) return []
  const parts = Graph.weaklyConnectedComponents(graphOf(diagram))
    .filter((part) => part.length > 1)
    .map((part) => [...part].sort((a, b) => a - b))
    .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))
  const largest = parts.reduce<ReadonlyArray<number>>((best, part) => (part.length > best.length ? part : best), [])
  return parts.flatMap((part) =>
    part === largest ? [] : [
      Problem.make({
        code: "apart",
        severity: "warning",
        path: `nodes[${part[0] ?? 0}]`,
        what: `${listed(part.map((index) => diagram.nodes[index]?.id ?? ""))} connect to each other and to none of the rest`,
        why: "A reader sees two drawings in one, and can't tell how they relate",
        fix: "Connect them to the rest with an edge, or draw them as a diagram of their own"
      })
    ]
  )
}

/** A route goes through one node in each step, and only a route's steps are drawn in a lane. */
const routing = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const steps = diagram.steps ?? []
  if (diagram.route !== true) {
    return steps.flatMap((step, index) =>
      step.lane === undefined ? [] : [
        Problem.make({
          code: "unused-lane",
          severity: "warning",
          path: `steps[${index}].lane`,
          what: `Step ${index + 1} names the lane "${step.lane}", and only a route's steps are drawn in a lane`,
          why: "Nothing is drawn from it",
          fix: "Remove `lane`, or set the diagram's `route` to `true`, with one node in each step"
        })
      ]
    )
  }
  if (steps.length === 0) {
    return [
      Problem.make({
        code: "empty-route",
        severity: "warning",
        path: "route",
        what: "The diagram draws its steps as a route, and has no steps",
        why: "There's no route to draw",
        fix: "Add `steps`, with one node in each, or remove `route`"
      })
    ]
  }
  return steps.flatMap((step, index) =>
    step.nodes.length === 1 ? [] : [
      Problem.make({
        code: "route-step",
        path: `steps[${index}].nodes`,
        what: `Step ${index + 1} is about ${step.nodes.length} nodes, and a route's step is about one`,
        why: "A route reaches one box in each step, so it can't tell which of these to go through",
        fix: step.nodes.length === 0
          ? "Add the id of the node the route reaches in this step"
          : `Split it into ${step.nodes.length} steps, one for each node, or remove the diagram's \`route\``
      })
    ]
  )
}

/**
 * What the lines a type leaves out of the diagram it places say, `out` by their places in the diagram as written, and
 * read there, as they're said where they're drawn: a line from a part back to it, and a line with the name of one
 * before it, where it is left out or each line before it of that name is. One drawn after another drawn of its name
 * is said on the diagram placed, so neither is said twice.
 */
export const leftOut = (written: Diagram, out: ReadonlySet<number>): ReadonlyArray<Problem.Problem> => {
  if (out.size === 0) return []
  const lines = edgeIds(written.edges)
  return references({ ...written, steps: [] }).filter((problem) => {
    const at = Number(/^edges\[(\d+)\]/.exec(problem.path)?.[1] ?? -1)
    if (problem.code === "self-edge") return out.has(at)
    return problem.code === "duplicate-edge-id" && (out.has(at) || lines.slice(0, at).every((name, before) => name !== lines[at] || out.has(before)))
  })
}

/**
 * What's wrong with what a diagram says, where a type places it its own way, as a flowchart draws a group with
 * nothing in it, or a collapsed one, as a box, leaves out what a collapsed group holds, and runs a line to a group to
 * a node inside it. What each part says, its id, lane, band, group, words, source and kind, and what the diagram's
 * route and groups hold, is read on `written`, the diagram as it is written, so each part is checked as what it is,
 * however it's drawn, and a part the drawing leaves out is checked too. What the lines and the steps join is read on
 * `placed`, the diagram the type's layout places, each of those problems at the part of `written` that `given` says
 * it's about. In `model`'s order: `model` is this with the diagram placed as it's written. A group with a node's id,
 * which such a type may draw as a box among the nodes, is `sharedIds`'s to say, wherever the group is drawn.
 */
export const placedAs = (written: Diagram, placed: Diagram, given: (problems: ReadonlyArray<Problem.Problem>) => ReadonlyArray<Problem.Problem>): ReadonlyArray<Problem.Problem> => [
  ...naming(written),
  ...given(references(placed)),
  ...[laning, banding, routing, grouping, words, sources, kinding].flatMap((rule) => rule(written)),
  ...given([...orphans(placed), ...apart(placed)])
]

/** What's wrong with what the diagram says, whatever draws it. */
export const model = (diagram: Diagram): ReadonlyArray<Problem.Problem> => placedAs(diagram, diagram, (problems) => problems)

/**
 * What keeps a diagram from being drawn: `model`'s rules that can say an error, in its order. The four it leaves
 * out say only warnings: empty or dotted words (`words`), a missing source (`sources`), a node with no edges
 * (`orphans`) and nodes the lines keep apart (`apart`).
 */
const blockingSlow = (diagram: Diagram): ReadonlyArray<Problem.Problem> => [
  ...naming(diagram),
  ...references(diagram),
  ...[laning, banding, routing, grouping, kinding].flatMap((rule) => rule(diagram))
]

type NodesCheckCache = Readonly<{ lanes: Diagram["lanes"]; known: ReadonlySet<string>; ok: boolean }>

const nodesCheckCache = new WeakMap<Diagram["nodes"], NodesCheckCache>()

const validateNodes = (nodes: Diagram["nodes"], lanes: Diagram["lanes"]): NodesCheckCache => {
  const hit = nodesCheckCache.get(nodes)
  if (hit !== undefined && hit.lanes === lanes) return hit
  const laneIdx = lanes !== undefined && lanes.length > 0 ? new Map(lanes.map((l, i) => [l.id, i])) : undefined
  const known = new Set<string>()
  let ok = laneIdx === undefined || laneIdx.size === lanes?.length
  for (let i = 0; ok && i < nodes.length; i++) {
    const n = nodes[i]
    if (n === undefined) continue
    const f = n.lane === undefined ? undefined : laneIdx?.get(n.lane), l = n.through === undefined ? f : laneIdx?.get(n.through)
    if (known.has(n.id) || n.id.includes(">") || n.id.includes(":") || n.band !== undefined || n.group !== undefined ||
      (n.lane !== undefined && f === undefined) || (n.through !== undefined && (f === undefined || l === undefined || l < f))) ok = false
    else known.add(n.id)
  }
  const entry: NodesCheckCache = { lanes, known, ok }
  nodesCheckCache.set(nodes, entry)
  return entry
}

const blocking = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  if (diagram.bands !== undefined || diagram.groups !== undefined || diagram.kinds !== undefined || diagram.route === true) return blockingSlow(diagram)
  const { known, ok } = validateNodes(diagram.nodes, diagram.lanes)
  if (!ok) return blockingSlow(diagram)
  for (const e of diagram.edges) if (e.id !== undefined || e.from === e.to || !known.has(e.from) || !known.has(e.to)) return blockingSlow(diagram)
  if (diagram.steps !== undefined) {
    for (const s of diagram.steps) {
      if (s.lane !== undefined) return blockingSlow(diagram)
      for (const id of s.nodes) if (!known.has(id)) return blockingSlow(diagram)
    }
  }
  return EMPTY_PROBLEMS
}

/**
 * The diagram, where `model` finds no error in it, or the errors it finds, in its order: its rules that say only
 * warnings are left out (`blocking`), as their problems never keep a diagram from being drawn, so a drawing, and a
 * drag's probe of each state it tries, checks no more than what can stop it.
 */
// NOTE: the other way was `check({ check: model }, input)`, every rule run and the warnings dropped. Then each
// placement a drag probes with would find which nodes the lines keep apart, a graph built for it, only to drop it:
// on the hundred-node flowchart this check took 0.12 ms of a placement's 0.27, and takes 0.05. To take it, check by
// `model`.
export const diagram = (input: Diagram): Result.Result<Checked<Diagram>, Problem.InvalidDiagram> => check({ check: blocking }, input)
