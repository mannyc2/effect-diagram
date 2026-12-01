/**
 * The Schemas of `Diagram`'s types: what a value must hold to be a diagram, and what each part means. `Diagram.ts`
 * takes its types from here as types only, so a page that draws a diagram it was given loads none of them.
 */
import { Schema } from "effect"
import * as Draggable from "../../model/Draggable.ts"
import * as Part from "./PartAnnotation.ts"

const Pixels = Schema.Finite.annotate({ description: "A length or coordinate in CSS pixels, at the size the page shows it" })

const Positive = Schema.Finite.check(Schema.isGreaterThan(0)).annotate({ description: "A length in CSS pixels, more than 0" })

/** A picture's side: Mermaid's w and h, which Pele takes from 1 to 4,000 pixels. */
const ImageSide = Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(4000))

const Row = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "A row, counting from 0 at the top" })

export const ClassName = Schema.String.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_-]*$/)).annotate({
  description: "A word the page's CSS and node view can match, such as person or money"
})

export const Size = Schema.Struct({ width: Schema.optional(Positive), height: Schema.optional(Positive) })
export type Size = typeof Size.Type

const Sizes = Schema.Record(Schema.String, Size).annotate({
  description: "A node's size by its id, for the nodes that don't take the layout's own"
})

const Labels = Schema.Record(Schema.String, Size).annotate({
  description: "The room a line's label takes, by the line's index, where its words aren't its text alone, as with a page's icons and formulas. Every other label takes the room its text does"
})

export const Pin = Schema.Struct({
  x: Pixels.annotate({ description: "The node's center, from the drawing's left edge" }),
  y: Pixels.annotate({ description: "The node's center, from the drawing's top edge" })
}).annotate({ title: "Pin", description: "Where a pinned layout puts a node's center" })
export type Pin = typeof Pin.Type

export const Style = Schema.Record(Schema.String, Schema.String).annotate({
  description: "Inline CSS for one part, by property, kept to the properties and values the allow-list passes: fill, stroke, colour, widths and dashes"
})
export type Style = typeof Style.Type

export const NodeRow = Schema.Struct({
  cells: Schema.Array(Schema.String).annotate({ description: "The row's cells in order, such as a field's type, name and key" }),
  kind: Schema.optional(ClassName)
}).annotate({ ...Part.named("row"), title: "Row", description: "One line inside a node, such as a class's member or an entity's attribute" })
export type NodeRow = typeof NodeRow.Type

export const Node = Schema.Struct({
  id: Schema.NonEmptyString,
  label: Schema.String.annotate({ description: "What the node is, as the reader should see it" }),
  note: Schema.optional(Schema.String.annotate({
    description: "A second line in words, such as Charged or In Akram's name. Never two facts joined by a dot"
  })),
  kind: Schema.optional(ClassName),
  source: Schema.optional(Schema.String.annotate({ description: "Where the diagram's claim about this node comes from" })),
  group: Schema.optional(Schema.String.annotate({ description: "The id of the group whose frame the node sits in", [Draggable.names]: ["groups"] })),
  lane: Schema.optional(Schema.String.annotate({ description: "The id of the lane the node sits in, such as the stage it belongs to", [Draggable.names]: ["lanes"] })),
  through: Schema.optional(Schema.String.annotate({ description: "The id of the last lane the node stretches across, from its own", [Draggable.names]: ["lanes"] })),
  band: Schema.optional(Schema.String.annotate({ description: "The id of the band the node sits in, such as the system that holds it", [Draggable.names]: ["bands"] })),
  shape: Schema.optional(Schema.String.annotate({
    description: "The outline it's drawn in, by Mermaid's name for it, such as diamond, cylinder, stadium or hexagon. A rounded box when left out"
  })),
  rows: Schema.optional(Schema.Array(Schema.Array(NodeRow)).annotate({
    description: "Compartments of rows under the label, each drawn below a line, such as a class's attributes and then its methods"
  })),
  icon: Schema.optional(Schema.String.annotate({ description: "An icon drawn with the label, by its pack and name as Mermaid writes it, such as fa:fa-user. Drawn as the text a page's icon resolver gives it, and left out without one" })),
  image: Schema.optional(Schema.String.annotate({ description: "An image the node shows, a relative address or one whose scheme the allow-list passes for images" })),
  imageWidth: Schema.optional(ImageSide.annotate({ description: "How wide the image is drawn, in pixels up to 4,000: 80 when left out, as Mermaid's w" })),
  imageHeight: Schema.optional(ImageSide.annotate({ description: "How tall the image is drawn, in pixels up to 4,000: 80 when left out, as Mermaid's h" })),
  imageFit: Schema.optional(Schema.Literals(["contain", "fill"]).annotate({
    description: "contain keeps the image's shape inside its box, as Mermaid's constraint on; fill stretches it to the box, as constraint off. Left out, an image given both a width and a height fills them, as Mermaid's does, and any other is contained"
  })),
  imageAt: Schema.optional(Schema.Literals(["top", "bottom"]).annotate({
    description: "Where the image sits: over the label, as when left out, or under it, as Mermaid's pos t puts the label on top"
  })),
  link: Schema.optional(Schema.String.annotate({ description: "Where pressing the node goes, a relative address or one whose scheme the allow-list passes" })),
  target: Schema.optional(Schema.Literals(["_blank", "_self", "_parent", "_top"]).annotate({
    description: "Where the link opens: _blank in a new tab, _self in this one, as Mermaid's click names it"
  })),
  tooltip: Schema.optional(Schema.String.annotate({ description: "Words a pointer's tooltip shows" })),
  style: Schema.optional(Style)
}).annotate(Part.named("node"))
export type Node = typeof Node.Type

export const Line = Schema.Literals(["solid", "dashed", "dotted", "thick", "invisible"]).annotate({
  description: "solid, dashed or dotted; thick for a heavier line; invisible for a line that places its ends but isn't drawn"
})
export type Line = typeof Line.Type

export const Arrow = Schema.Literals(["end", "none", "both"])
export type Arrow = typeof Arrow.Type

export const End = Schema.Literals([
  "arrow", "none", "cross", "circle", "circle-plus", "open", "triangle", "diamond", "filled-diamond",
  "one", "only-one", "zero-or-one", "one-or-more", "zero-or-more"
]).annotate({ description: "An end of a line: a head, nothing, a cross or circle, a class's triangle or diamond, or a relation's count" })
export type End = typeof End.Type

export const Lines = Schema.Literals(["curved", "square", "square-start", "square-end", "straight"]).annotate({
  description: "curved bends a line smoothly; square bends it at right angles halfway from one step to the next, square-start as it leaves a step and square-end as it reaches the next, as Mermaid's step, stepBefore and stepAfter; straight runs it in straight pieces from one step to the next"
})
export type Lines = typeof Lines.Type

export const Edge = Schema.Struct({
  id: Schema.optional(Schema.NonEmptyString.annotate({
    description: "A name of the edge's own, which its line is named by in place of its two ends: for two lines between the same two nodes, or a fact that names a line"
  })),
  from: Schema.String.annotate({ [Draggable.names]: ["nodes", "groups"] }),
  to: Schema.String.annotate({ [Draggable.names]: ["nodes", "groups"] }),
  label: Schema.optional(Schema.String.annotate({ description: "A few words on the line, such as owns or paid by wire" })),
  sentence: Schema.optional(Schema.String.annotate({ description: "The edge said as a sentence, for the text version" })),
  source: Schema.optional(Schema.String.annotate({ description: "Where the claim this edge makes comes from" })),
  kind: Schema.optional(ClassName),
  line: Schema.optional(Line),
  arrow: Schema.optional(Arrow),
  ends: Schema.optional(Schema.Struct({
    start: Schema.optional(End),
    end: Schema.optional(End)
  }).annotate({ description: "What each end is drawn as, where it isn't the arrow's head: a cross, a circle, or one of a relation's marks" })),
  length: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0)).annotate({
    description: "How many steps of the flow the line spans at least, as Mermaid's extra dashes say"
  })),
  lines: Schema.optional(Lines.annotate({
    description: "How this line bends where it differs from its flow's, as Mermaid's curve on one edge says"
  })),
  style: Schema.optional(Style)
}).annotate(Part.named("edge"))
export type Edge = typeof Edge.Type

export const Lane = Schema.Struct({
  id: Schema.NonEmptyString,
  label: Schema.optional(
    Schema.String.annotate({ description: "What it is, such as Pay or PostalOne!, written over its lane or beside its band" })
  )
}).annotate({
  title: "Lane",
  description: "One of the lanes or bands a diagram's nodes sit in, in order, such as the stages of a process or the systems that keep its records"
})
export type Lane = typeof Lane.Type

export const Pinned = Schema.Struct({
  type: Schema.Literal("pinned"),
  at: Schema.Record(Schema.String, Pin).annotate({ description: "Each node's center by its id" }),
  node: Schema.optional(Size.annotate({ description: "The size of every node that doesn't have its own in sizes" })),
  sizes: Schema.optional(Sizes),
  labels: Schema.optional(Labels),
  margin: Schema.optional(Pixels)
}).annotate({ title: "Pinned", description: "Each node at the point the layout gives it" })
export type Pinned = typeof Pinned.Type

export const Align = Schema.Literals(["top", "center"])
export type Align = typeof Align.Type

export const Columns = Schema.Struct({
  type: Schema.Literal("columns"),
  widths: Schema.optional(Schema.Record(Schema.String, Positive).annotate({ description: "A lane's column width by the lane's id" })),
  width: Schema.optional(Positive.annotate({ description: "A column's width when widths doesn't give its own" })),
  gap: Schema.optional(Pixels.annotate({ description: "The space between two columns" })),
  row: Schema.optional(Positive.annotate({ description: "A row's height, and a node's unless sizes gives its own" })),
  rowGap: Schema.optional(Pixels),
  rows: Schema.optional(Schema.Record(Schema.String, Row).annotate({
    description: "A node's row by its id. A node without one takes the first row free in every lane it stretches across"
  })),
  align: Schema.optional(Align.annotate({
    description: "top puts rows from the top; center stacks each column's nodes in the middle of the drawing"
  })),
  dividers: Schema.optional(Schema.Boolean.annotate({ description: "Draws a dashed line between columns" })),
  bandWidth: Schema.optional(Positive.annotate({ description: "The width of the column on the left that the bands' labels are written in" })),
  sizes: Schema.optional(Sizes),
  labels: Schema.optional(Labels),
  margin: Schema.optional(Pixels)
}).annotate({
  title: "Columns",
  description: "Each lane as a column, with its nodes in rows. With bands, each band is a row of its own across every column, its label on the left"
})
export type Columns = typeof Columns.Type

export const Direction = Schema.Literals(["right", "down", "left", "up"])
export type Direction = typeof Direction.Type

export const Flow = Schema.Struct({
  type: Schema.Literal("flow"),
  direction: Schema.optional(Direction.annotate({ description: "right reads from left to right, down from top to bottom, and left and up the other way, as Mermaid's RL and BT" })),
  lines: Schema.optional(Lines.annotate({ description: "How every line bends, unless one says otherwise" })),
  node: Schema.optional(Size.annotate({ description: "The size of every node that doesn't have its own in sizes" })),
  sizes: Schema.optional(Sizes),
  labels: Schema.optional(Labels),
  gap: Schema.optional(Pixels.annotate({ description: "The space between two boxes side by side" })),
  rankGap: Schema.optional(Pixels.annotate({ description: "The space between one step of the flow and the next, where the lines bend" })),
  wrap: Schema.optional(Positive.annotate({
    description: "The most room the drawing takes the way the flow reads. A longer flow turns to a second row, or a second column when it reads down"
  })),
  wrapAtLeast: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0)).annotate({
    description: "The fewest steps with a box a row holds when the flow wraps, but for its last row. A flow that can't keep to it doesn't wrap"
  })),
  words: Schema.optional(Positive.annotate({
    description: "The widest a line of a node's words runs before it wraps, in pixels: 200 when left out, as Mermaid's wrappingWidth"
  })),
  margin: Schema.optional(Pixels)
}).annotate({
  title: "Flow",
  description: "Each node placed from its edges, in steps that read one way. With lanes, each lane is a band along the flow that its nodes keep to, and a node stretches across the lanes from its own through the one its through names"
})
export type Flow = typeof Flow.Type

export const Track = Schema.Literals(["right", "down", "circle"])
export type Track = typeof Track.Type

export const Along = Schema.Struct({
  type: Schema.Literal("along"),
  track: Track.annotate({ description: "right puts the nodes in a row, down in a column, circle around a ring" }),
  hub: Schema.optional(Schema.String.annotate({ description: "On a circle, the id of the node at its center", [Draggable.names]: ["nodes"] })),
  start: Schema.optional(Schema.Finite.annotate({
    description: "On a circle, where the first node sits, in degrees clockwise from the top"
  })),
  node: Schema.optional(Size.annotate({ description: "The size of every node that doesn't have its own in sizes" })),
  sizes: Schema.optional(Sizes),
  labels: Schema.optional(Labels),
  gap: Schema.optional(Pixels.annotate({ description: "The least space between two boxes" })),
  margin: Schema.optional(Pixels)
}).annotate({
  title: "Along",
  description: "The nodes along a row, a column or a ring, lane by lane when the diagram has lanes and in the order they're written within each"
})
export type Along = typeof Along.Type

export const Layout = Schema.Union([Pinned, Columns, Flow, Along]).annotate({
  description: "How the drawing places the diagram's nodes. Leave it out and the nodes are placed from their edges, as flow does"
})
export type Layout = typeof Layout.Type

export const Group = Schema.Struct({
  id: Schema.NonEmptyString,
  label: Schema.optional(Schema.String.annotate({ description: "Written at the top of the frame, such as In Akram's name" })),
  kind: Schema.optional(ClassName),
  group: Schema.optional(Schema.String.annotate({ description: "The id of the group this one sits inside", [Draggable.names]: ["groups"] })),
  lane: Schema.optional(Schema.String.annotate({
    description: "The id of the lane a group with nothing in it sits in. A group that holds nodes or groups sits in the lanes of what it holds",
    [Draggable.names]: ["lanes"]
  })),
  direction: Schema.optional(Schema.Literals(["right", "down", "left", "up"]).annotate({
    description: "The way the group's own flow reads, where it differs from the diagram's"
  })),
  collapsed: Schema.optional(Schema.Boolean.annotate({ description: "Drawn as one box with its label, its nodes hidden, and their lines ending at it" })),
  style: Schema.optional(Style)
}).annotate({ ...Part.named("group"), title: "Group", description: "A frame drawn around the nodes and groups that name it in their group" })
export type Group = typeof Group.Type

export const Kind = Schema.Struct({
  id: ClassName,
  label: Schema.String.annotate({ description: "What the kind means, as the legend says it, such as Person or Money moved" }),
  note: Schema.optional(Schema.String.annotate({ description: "A second line for the legend" }))
}).annotate({
  ...Part.named("kind"),
  title: "Kind",
  description: "A kind of node, line or group, said once so the legend can tell a reader what it means"
})
export type Kind = typeof Kind.Type

export const Step = Schema.Struct({
  nodes: Schema.Array(Schema.String).annotate({
    description: "The ids of the nodes this step is about. The lines between two of them light with them. On a route, the one node the route reaches"
  }),
  lane: Schema.optional(Schema.String.annotate({
    description: "On a route, the lane the route reaches the node in, when the node stretches across lanes",
    [Draggable.names]: ["lanes"]
  })),
  note: Schema.String.annotate({ description: "What happens in this step, said as a sentence" }),
  source: Schema.optional(Schema.String)
}).annotate({
  ...Part.named("step"),
  title: "Step",
  description: "One step of a walk through the diagram, in the order a reader takes them, or one stop of a route"
})
export type Step = typeof Step.Type

export const Sources = Schema.Literals(["optional", "required"])
export type Sources = typeof Sources.Type

export const Diagram = Schema.Struct({
  title: Schema.String.annotate({ description: "The drawing's name, read out by screen readers and used as the text version's heading" }),
  nodes: Schema.Array(Node),
  edges: Schema.Array(Edge),
  groups: Schema.optional(Schema.Array(Group).annotate({ description: "Frames around related nodes, which a node joins with its group" })),
  lanes: Schema.optional(Schema.Array(Lane.annotate(Part.named("lane"))).annotate({ description: "The bands the nodes sit in, in order, which a node joins with its lane" })),
  bands: Schema.optional(Schema.Array(Lane.annotate(Part.named("band"))).annotate({
    description: "Rows across the lanes, in order, which a node joins with its band, such as the systems that hold a process's records. A node is then at a lane and a band, like a cell in a table"
  })),
  kinds: Schema.optional(Schema.Array(Kind).annotate({
    description: "What each kind a node, line or group names means. Given, every kind used must be one of them"
  })),
  steps: Schema.optional(Schema.Array(Step).annotate({ description: "A walk through the diagram, one step at a time" })),
  route: Schema.optional(Schema.Boolean.annotate({
    description: "true draws the steps as a route: one line through each step's node in turn, numbered where it reaches each. Each step is then about one node"
  })),
  sources: Schema.optional(Sources.annotate({
    description: "required makes every edge and step name its source, and draws a node with none as dashed"
  })),
  layout: Schema.optional(Layout)
}).annotate({
  title: "Diagram",
  description: "What a drawing says: its nodes, edges, groups, lanes and steps, with no place or size in any of them. layout says how to draw it, and a page can draw it another way"
})
export type Diagram = typeof Diagram.Type
