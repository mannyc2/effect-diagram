import { Optic } from "effect"
import { type Mark, Picture } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import type { Example } from "./Example.ts"

// Dragology's nodes and noodles: nodes with ports, and wires whose ends sit on ports or lie free. A wire's end
// snaps to the nearest port of its kind, and lies where it's dropped once it's far from every port; a wire with
// both ends free is deleted when dropped. A port with no wire drags a new wire out of it. A node drags anywhere,
// and dropped on the bin in the corner it's deleted and the wires on it come loose.

export type WireEnd =
  | Readonly<{ type: "on-port"; nodeId: string; port: string }>
  | Readonly<{ type: "free"; x: number; y: number }>

export type EndKey = "from" | "to"

type Free = Extract<WireEnd, { type: "free" }>
const isFree = (end: WireEnd): end is Free => end.type === "free"

export type Node = Readonly<{ type: string; x: number; y: number }>
export type Wire = Readonly<{ from: WireEnd; to: WireEnd }>

export type State = Readonly<{
  nodes: Readonly<Record<string, Node>>
  wires: Readonly<Record<string, Wire>>
}>

const NODE_W = 90
const NODE_HEADER = 20
const PORT_SPACING = 22
const PORT_R = 5

type NodeType = Readonly<{ label: string; inputs: ReadonlyArray<string>; outputs: ReadonlyArray<string> }>

const NODE_TYPES: Readonly<Record<string, NodeType>> = {
  mix: { label: "Mix", inputs: ["a", "b"], outputs: ["out"] },
  filter: { label: "Filter", inputs: ["in"], outputs: ["out"] },
  output: { label: "Output", inputs: ["in"], outputs: [] }
}

const NO_TYPE: NodeType = { label: "?", inputs: [], outputs: [] }

const typeOf = (type: string): NodeType => NODE_TYPES[type] ?? NO_TYPE

/** The bin a node is dropped on to delete it, in the bottom right corner. */
export const BIN = { x: 440, y: 144, width: 48, height: 44 } as const

const nodeHeight = (type: string): number => {
  const kind = typeOf(type)
  return NODE_HEADER + Math.max(kind.inputs.length, kind.outputs.length, 1) * PORT_SPACING + 6
}

const portY = (count: number, index: number, height: number): number =>
  NODE_HEADER + (height - NODE_HEADER - count * PORT_SPACING) / 2 + PORT_SPACING / 2 + index * PORT_SPACING

/** A port's place from its node's top left corner. */
const localPortPos = (type: string, port: string): Mark.Point => {
  const kind = typeOf(type)
  const height = nodeHeight(type)
  const out = kind.outputs.indexOf(port)
  if (out >= 0) return { x: NODE_W, y: portY(kind.outputs.length, out, height) }
  return { x: 0, y: portY(kind.inputs.length, kind.inputs.indexOf(port), height) }
}

/** A port's place on the page, or undefined where its node is gone. */
export const portPos = (state: State, nodeId: string, port: string): Mark.Point | undefined => {
  const node = state.nodes[nodeId]
  if (node === undefined) return undefined
  const local = localPortPos(node.type, port)
  return { x: node.x + local.x, y: node.y + local.y }
}

/** Where a wire's end is on the page. */
export const endPos = (state: State, end: WireEnd): Mark.Point | undefined =>
  end.type === "on-port" ? portPos(state, end.nodeId, end.port) : { x: end.x, y: end.y }

/** The first of w0, w1, w2 and so on that no wire has. */
export const nextWireId = (state: State): string => {
  let index = 0
  while (`w${index}` in state.wires) index++
  return `w${index}`
}

const allPorts = (state: State, side: "in" | "out"): ReadonlyArray<Readonly<{ nodeId: string; port: string }>> =>
  Object.entries(state.nodes).flatMap(([nodeId, node]) => {
    const kind = typeOf(node.type)
    return (side === "in" ? kind.inputs : kind.outputs).map((port) => ({ nodeId, port }))
  })

/** The id of a wire's end, and of a node and of its ports. A node's ports are its parts, so they float with it. */
export const endId = (wireId: string, key: EndKey): string => `wire-${wireId}-${key}`
export const nodePart = (id: string): string => `node-${id}`
export const portPart = (id: string, side: "in" | "out", port: string): string => `node-${id}:${side}-${port}`

const isConnected = (state: State, id: string, side: "in" | "out", port: string): boolean =>
  Object.values(state.wires).some((wire) => {
    const end = side === "in" ? wire.to : wire.from
    return end.type === "on-port" && end.nodeId === id && end.port === port
  })

// ---------------------------------------------------------------------------------------------- changes

const withEnd = (state: State, wireId: string, key: EndKey, end: WireEnd): State => {
  const wire = state.wires[wireId]
  return wire === undefined ? state : { ...state, wires: { ...state.wires, [wireId]: { ...wire, [key]: end } } }
}

/** The state with a wire gone. */
export const withoutWire = (state: State, wireId: string): State => {
  const { [wireId]: _gone, ...wires } = state.wires
  return { ...state, wires }
}

/** The state with a node gone, and every wire end that was on it lying free where its port was. */
export const withoutNode = (state: State, id: string): State => {
  const { [id]: _gone, ...nodes } = state.nodes
  const loosen = (end: WireEnd): WireEnd => {
    if (end.type !== "on-port" || end.nodeId !== id) return end
    const at = endPos(state, end) ?? { x: 0, y: 0 }
    return { type: "free", x: at.x, y: at.y }
  }
  const wires = Object.fromEntries(Object.entries(state.wires).map(([wireId, wire]) => [wireId, { from: loosen(wire.from), to: loosen(wire.to) }]))
  return { nodes, wires }
}

// ---------------------------------------------------------------------------------------------- drawing

const wireMarks = (state: State, wireId: string, wire: Wire): ReadonlyArray<Mark.Mark> => {
  const from = endPos(state, wire.from)
  const to = endPos(state, wire.to)
  if (from === undefined || to === undefined) return []
  const dx = Math.max(Math.abs(to.x - from.x) * 0.4, 30)
  const end = (key: EndKey, at: Mark.Point, value: WireEnd): Mark.Mark => {
    const isFree = value.type === "free"
    const r = isFree ? 6 : PORT_R
    return {
      id: endId(wireId, key),
      role: "wire-end",
      of: ["wires", wireId, key],
      shape: { type: "ellipse", cx: at.x, cy: at.y, rx: r, ry: r },
      fill: isFree ? "line-faint" : "none",
      stroke: isFree ? "line" : "none",
      ...(isFree ? { strokeWidth: 1 } : {}),
      press: true
    }
  }
  return [
    {
      id: `wire-path-${wireId}`,
      role: "wire",
      of: ["wires", wireId],
      shape: { type: "path", segments: [["M", from.x, from.y], ["C", from.x + dx, from.y, to.x - dx, to.y, to.x, to.y]] },
      fill: "none",
      stroke: "line",
      strokeWidth: 2
    },
    end("from", from, wire.from),
    end("to", to, wire.to)
  ]
}

const nodeMarks = (id: string, node: Node): ReadonlyArray<Mark.Mark> => {
  const height = nodeHeight(node.type)
  return [
    {
      id: nodePart(id),
      role: "node",
      of: ["nodes", id],
      shape: { type: "box", x: node.x, y: node.y, width: NODE_W, height, radius: 5 },
      fill: "bg",
      stroke: "line",
      strokeWidth: 1.2,
      press: true
    },
    {
      id: `${nodePart(id)}:header`,
      role: "node-header",
      of: ["nodes", id],
      shape: { type: "path", segments: [["M", node.x, node.y + NODE_HEADER], ["L", node.x + NODE_W, node.y + NODE_HEADER]] },
      stroke: "line-faint"
    },
    {
      id: `${nodePart(id)}:label`,
      role: "node-label",
      of: ["nodes", id, "type"],
      shape: { type: "text", x: node.x, y: node.y + 1, width: NODE_W, height: NODE_HEADER },
      fill: "fg",
      words: Picture.words(typeOf(node.type).label, { size: 11, weight: 600 })
    }
  ]
}

const portMarks = (state: State, id: string, node: Node): ReadonlyArray<Mark.Mark> => {
  const kind = typeOf(node.type)
  return (["in", "out"] as const).flatMap((side) =>
    (side === "in" ? kind.inputs : kind.outputs).flatMap((port): ReadonlyArray<Mark.Mark> => {
      const local = localPortPos(node.type, port)
      const at = { x: node.x + local.x, y: node.y + local.y }
      const connected = isConnected(state, id, side, port)
      const words = Picture.words(port, { size: 9, align: side === "in" ? "start" : "end" })
      const labelX = side === "in" ? at.x + PORT_R + 4 : at.x - PORT_R - 4 - 40
      return [
        {
          id: portPart(id, side, port),
          role: "port",
          of: ["nodes", id, side, port],
          shape: { type: "ellipse", cx: at.x, cy: at.y, rx: PORT_R, ry: PORT_R },
          fill: side === "in" ? "series-1" : "series-2",
          stroke: "bg",
          strokeWidth: 1.5,
          // An open port is paler, and it's the one a reader presses: a wire's end on a port takes its press.
          ...(connected ? {} : { opacity: 0.4, press: true })
        },
        {
          id: `${portPart(id, side, port)}:label`,
          role: "port-label",
          of: ["nodes", id, side, port],
          shape: { type: "text", x: labelX, y: at.y - words.height / 2, width: 40, height: words.height },
          fill: "muted",
          words
        }
      ]
    })
  )
}

export const draw = (state: State): Mark.Picture => {
  const nodes = Object.entries(state.nodes)
  const bin: Mark.Mark = {
    id: "bin",
    role: "bin",
    of: [],
    shape: { type: "box", ...BIN, radius: 6 },
    fill: "raised",
    stroke: "line",
    dash: "dashed",
    words: Picture.words("Bin", { size: 11 }),
    ink: "muted"
  }
  return {
    title: "Nodes and noodles",
    width: 500,
    height: 200,
    // Wires are drawn over the nodes, and ports over the wires, as the original's layers put them.
    marks: [
      bin,
      ...nodes.flatMap(([id, node]) => nodeMarks(id, node)),
      ...Object.entries(state.wires).flatMap(([id, wire]) => wireMarks(state, id, wire)),
      ...nodes.flatMap(([id, node]) => portMarks(state, id, node))
    ]
  }
}

// ---------------------------------------------------------------------------------------------- dragging

/** A wire's end: onto the nearest port of its kind, or free once it's 20 pixels from every one. */
const endDrag = (state: State, wireId: string, key: EndKey): Drag.Spec<State> | undefined => {
  const wire = state.wires[wireId]
  const at = wire === undefined ? undefined : endPos(state, wire[key])
  if (wire === undefined || at === undefined) return undefined
  const snaps = allPorts(state, key === "to" ? "in" : "out").map(({ nodeId, port }) =>
    Drag.fixed(withEnd(state, wireId, key, { type: "on-port", nodeId, port })))
  const loose = withEnd(state, wireId, key, { type: "free", x: at.x, y: at.y })
  const looseWire = loose.wires[wireId]
  const end = Optic.id<State>().key("wires").at(wireId).key(key).refine(isFree)
  const free = Drag.vary(loose, [end.key("x"), end.key("y")])
  const isBare = looseWire !== undefined && looseWire.from.type === "free" && looseWire.to.type === "free"
  return Drag.closest(snaps).pipe(Drag.whenFar(isBare ? free.pipe(Drag.onDrop(withoutWire(loose, wireId))) : free, { gap: 20 }))
}

/** A new wire out of an open port, its other end held from the start. */
const newWire = (state: State, id: string, side: "in" | "out", port: string): Drag.Spec<State> | undefined => {
  const at = portPos(state, id, port)
  if (at === undefined || isConnected(state, id, side, port)) return undefined
  const wireId = nextWireId(state)
  const fixed: WireEnd = { type: "on-port", nodeId: id, port }
  const free: WireEnd = { type: "free", x: at.x, y: at.y }
  const next: State = { ...state, wires: { ...state.wires, [wireId]: side === "out" ? { from: fixed, to: free } : { from: free, to: fixed } } }
  return Drag.follow(next, endId(wireId, side === "out" ? "to" : "from"))
}

/** A node: anywhere, or onto the bin, which deletes it. */
const nodeDrag = (state: State, id: string): Drag.Spec<State> | undefined => {
  if (state.nodes[id] === undefined) return undefined
  const node = Optic.id<State>().key("nodes").at(id)
  // The bin comes first, so a pointer over it takes the bin where the node could also follow it there.
  return Drag.closest([
    Drag.dropTarget("bin", withoutNode(state, id)).pipe(Drag.floating()),
    Drag.vary(state, [node.key("x"), node.key("y")])
  ])
}

const END = /^wire-(.+)-(from|to)$/
const PORT = /^node-([^:]+):(in|out)-(.+)$/
const NODE = /^node-([^:]+)$/

export const drag = (state: State, part: string): Drag.Spec<State> | undefined => {
  const end = END.exec(part)
  if (end !== null) return endDrag(state, end[1] ?? "", end[2] === "from" ? "from" : "to")
  const port = PORT.exec(part)
  if (port !== null) return newWire(state, port[1] ?? "", port[2] === "in" ? "in" : "out", port[3] ?? "")
  const node = NODE.exec(part)
  return node === null ? undefined : nodeDrag(state, node[1] ?? "")
}

const isFinitePoint = (x: number, y: number): boolean => Number.isFinite(x) && Number.isFinite(y)

/** A wire's end on a port that's there, of the right kind: a wire's from end on an output, its to end on an input. */
const isEndOk = (state: State, end: WireEnd, side: "in" | "out"): boolean => {
  if (end.type === "free") return isFinitePoint(end.x, end.y)
  const node = state.nodes[end.nodeId]
  if (node === undefined) return false
  const kind = typeOf(node.type)
  return (side === "in" ? kind.inputs : kind.outputs).includes(end.port)
}

export const example: Example<State> = {
  id: "nodes-and-noodles",
  title: "Nodes and noodles",
  says: "Drag a wire's end onto a port, a new wire out of an open port, or a node anywhere; drop a node on the bin to delete it.",
  uses: ["Closest", "Fixed", "WhenFar", "Vary", "OnDrop", "Follow", "DropTarget", "Floating"],
  initial: {
    nodes: {
      A: { type: "mix", x: 20, y: 30 },
      B: { type: "filter", x: 200, y: 10 },
      C: { type: "output", x: 380, y: 40 }
    },
    wires: {
      w1: { from: { type: "on-port", nodeId: "A", port: "out" }, to: { type: "on-port", nodeId: "B", port: "in" } },
      w2: { from: { type: "on-port", nodeId: "B", port: "out" }, to: { type: "free", x: 340, y: 130 } }
    }
  },
  draw,
  drag,
  check: (state) =>
    Object.values(state.nodes).every((node) => NODE_TYPES[node.type] !== undefined && isFinitePoint(node.x, node.y))
    && Object.values(state.wires).every((wire) => isEndOk(state, wire.from, "out") && isEndOk(state, wire.to, "in"))
}
