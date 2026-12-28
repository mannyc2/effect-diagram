/** What a graph type describes: its nodes, lines and groups (`Spec`), each a part of its model. */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"

/**
 * What each node, line and group of a spec is: a part of the model, by its key (`nodes/review`), its id, and the
 * element itself, for selectors and look rules.
 */
export interface PartSpec {
  /** Its part key, `<collection>/<id>`: what look rules, layout rules and the scene's marks name it by. */
  readonly key: string
  /** Its id in the model. */
  readonly id: string
  /** The model element, for selectors that match on its fields. */
  readonly element: unknown
}

/**
 * A picture in a node: above its label (`top`, unless given), before it (`left`), behind it, filling the box the
 * node's shape is drawn round (`fill`), or small on the node's top right corner (`badge`).
 */
export interface ImageSpec {
  /** Where it comes from: an https or http address, a safe relative path, `asset:<id>`, or a raster data URL. */
  readonly href: string
  /**
   * Its width in px; unless given, its height, else 48 above or before the label and 20 as a badge. A picture that
   * fills its node makes the node at least this wide.
   */
  readonly width?: number | undefined
  /** Its height in px, as `width`. */
  readonly height?: number | undefined
  /** How it fills its box: `cover` unless given. */
  readonly fit?: Scene.ImageFit | undefined
  /** Where it sits in the node. */
  readonly position?: "top" | "left" | "fill" | "badge" | undefined
  /** The round corners it is cut to; one that fills a box, round or stadium node takes the node's unless given. */
  readonly radius?: number | undefined
  /** What it shows, for readers who cannot see it. */
  readonly alt?: string | undefined
}

/** A node: a shape round its label, a box of compartments, or a figure over its label. */
export interface NodeSpec extends PartSpec {
  /** Its words; Markdown emphasis is drawn as the words it marks. */
  readonly label: string
  /** The shape it is drawn as (`box`, `round`, `diamond`, the look's or the type's own); a look rule's shape wins. */
  readonly shape: string
  /** The part key of the group it is in. */
  readonly group?: string | undefined
  /** Where it links to. */
  readonly link?: string | undefined
  /**
   * Compartments under the label, each a list of rows, each row its cells set in columns, left-aligned: a class's
   * attributes and methods, an entity's attributes. The node is a box; an empty compartment keeps a thin band.
   */
  readonly sections?: ReadonlyArray<ReadonlyArray<ReadonlyArray<string>>> | undefined
  /** The shape drawn this wide and high above the label, not round it: an actor's figure. */
  readonly figure?: readonly [number, number] | undefined
  /** A picture in it. */
  readonly image?: ImageSpec | undefined
}

/** A line from one part to another, with its label, how it is drawn, and its ends. */
export interface EdgeSpec extends PartSpec {
  /** The part key of the part it starts at: a node or a group. */
  readonly from: string
  /** The part key of the part it ends at: a node or a group. */
  readonly to: string
  /** Its label: on the line, or a numbered note under the drawing when labels go there (`edgeLabels: "notes"`). */
  readonly label?: string | undefined
  /** How it is drawn; an invisible line is laid out but not drawn. */
  readonly line: "solid" | "dotted" | "thick" | "invisible"
  /** The line end at `to`: a marker of the look's or the type's (`arrow`, `none`). */
  readonly head: string
  /** The line end at `from`, as `head`. */
  readonly tail: string
  /** The fewest ranks it spans, for the layered engine (`minlen`). */
  readonly length?: number | undefined
  /** A label beside its start (a class relation's multiplicity), placed clear of nodes and other labels. */
  readonly fromLabel?: string | undefined
  /** A label beside its end, as `fromLabel`. */
  readonly toLabel?: string | undefined
  /** The part its marks belong to when the line is not a part itself (a note's line to what it is for). */
  readonly part?: string | undefined
}

/** A group: a tinted box round its members, with a caption. */
export interface GroupSpec extends PartSpec {
  /** Its caption. */
  readonly label?: string | undefined
  /** The part key of the group it is in. */
  readonly parent?: string | undefined
  /** A shape drawn as line art before the caption, a line of it high: an architecture group's icon. */
  readonly icon?: string | undefined
}

/** What a graph type draws: its nodes, lines and groups, with any shapes and line ends of its own. */
export interface Spec {
  /** The type's name, as the scene and its problems give it. */
  readonly type: string
  /** The title, drawn above. */
  readonly title: string | undefined
  /** The drawing's description, for those who cannot see it. */
  readonly description: string
  /** The nodes. */
  readonly nodes: ReadonlyArray<NodeSpec>
  /** The lines. */
  readonly edges: ReadonlyArray<EdgeSpec>
  /** The groups. */
  readonly groups: ReadonlyArray<GroupSpec>
  /** The type's own shapes (architecture's icons), under the look's. */
  readonly shapes?: Readonly<Record<string, Look.ShapeDef>> | undefined
  /** The type's own line ends (a class's triangle and diamonds), under the look's. */
  readonly markers?: Readonly<Record<string, Look.MarkerDef>> | undefined
  /** What the type found before drawing (a line to no node), listed first. */
  readonly problems?: ReadonlyArray<Problem.Problem> | undefined
  /** Whether an id is of a part of the model it leaves out, which a layout rule may name: a step in a closed flow. */
  readonly leaves?: ((id: string) => boolean) | undefined
  /**
   * Narrow, in px (swimlane's lanes in its narrow form, each its share of the room): each node's words and each
   * group's caption wrap at this width, or at their longest word where that is wider, never inside one; a node pads
   * its words 6 px at the sides, and a group pads 4 px.
   */
  readonly narrow?: number | undefined
}
