/**
 * The cast: each member one set of values for the design table, so recasting a scene changes the design and keeps
 * the pose. The members are mailpieces, sorted as the Postal Service sorts mail, by shape: a letter, a flat, a
 * parcel and a soft pack, with a small and a large box beside the parcel.
 *
 * @since 0.1.0
 */
import { Drag } from "../../src/drag/index.ts"
import * as Rig from "./Rig.ts"

/**
 * How a member carries its weight when it lands: `bouncy` springs back quickly, `heavy` lands deep and slow and
 * shakes the ground, and `flutter`, a card, lands light and rocks as paper settles. `Motion.MOVES` gives each one's
 * numbers.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Move = "bouncy" | "heavy" | "flutter"

/**
 * A cast member: its key, its name, a line on what it is, a line on what sets its silhouette apart, how it lands,
 * and its value for every row of the design table.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Member = Readonly<{ key: string; label: string; about: string; silhouette: string; move: Move; design: Readonly<Record<string, number | string>> }>

const face = (eyes: Readonly<{ size: number; tall: number; apart: number; height: number; pupil: number }>, brows: Readonly<{ length: number; weight: number; gap: number }>, mouth: Readonly<{ width: number; height: number }>) => ({
  "eyes.size": eyes.size,
  "eyes.tall": eyes.tall,
  "eyes.apart": eyes.apart,
  "eyes.height": eyes.height,
  "eyes.pupil": eyes.pupil,
  "brows.length": brows.length,
  "brows.weight": brows.weight,
  "brows.gap": brows.gap,
  "mouth.width": mouth.width,
  "mouth.height": mouth.height
})

/**
 * The cast, the parcel first: it is the house character, as Doug is Hill's.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const CAST: ReadonlyArray<Member> = [
  {
    key: "parcel",
    label: "Parcel",
    about: "Anything thicker than a flat, or stiff, or lumpy, is a parcel.",
    silhouette: "A deep box nearly as wide as it is tall, taped across the top, its label on its side.",
    move: "bouncy",
    design: {
      "body.w": 0.85, "body.h": 0.95, "body.d": 0.72, "body.round": 0.1, "body.puff": 0, "body.size": 1, "body.yaw": 0.42, "body.pitch": 0.3,
      ...face({ size: 0.13, tall: 1.3, apart: 0.3, height: 0.28, pupil: 0.5 }, { length: 0.17, weight: 0.04, gap: 0.09 }, { width: 0.24, height: -0.2 }),
      "hands.size": 0.21, "hands.spread": 0.22, "postage.kind": "label", "postage.tape": 1
    }
  },
  {
    key: "letter",
    label: "Letter",
    about: "A letter is at most 6⅛ inches high, 11½ long and ¼ thick.",
    silhouette: "A card, wider than it is tall and almost no depth, stamped at its corner.",
    move: "flutter",
    design: {
      "body.w": 1.05, "body.h": 0.55, "body.d": 0.03, "body.round": 0.04, "body.puff": 0, "body.size": 0.95, "body.yaw": 0.36, "body.pitch": 0.12,
      ...face({ size: 0.1, tall: 1.2, apart: 0.3, height: 0.2, pupil: 0.55 }, { length: 0.13, weight: 0.03, gap: 0.07 }, { width: 0.18, height: -0.38 }),
      "hands.size": 0.17, "hands.spread": 0.15, "postage.kind": "stamp", "postage.tape": 0
    }
  },
  {
    key: "flat",
    label: "Flat",
    about: "A flat, a large envelope, is at most 12 inches high, 15 long and ¾ thick.",
    silhouette: "A tall card with a little depth: an envelope stood on end.",
    move: "flutter",
    design: {
      "body.w": 0.9, "body.h": 1.15, "body.d": 0.06, "body.round": 0.03, "body.puff": 0.1, "body.size": 1, "body.yaw": 0.38, "body.pitch": 0.14,
      ...face({ size: 0.12, tall: 1.25, apart: 0.3, height: 0.06, pupil: 0.5 }, { length: 0.15, weight: 0.035, gap: 0.09 }, { width: 0.22, height: -0.32 }),
      "hands.size": 0.19, "hands.spread": 0.18, "postage.kind": "stamp", "postage.tape": 0
    }
  },
  {
    key: "soft-pack",
    label: "Soft pack",
    about: "A padded or poly mailer, priced as a parcel by its size.",
    silhouette: "Soft, rounded corners and sides that bow out; thin brows.",
    move: "bouncy",
    design: {
      "body.w": 0.8, "body.h": 1, "body.d": 0.4, "body.round": 0.45, "body.puff": 0.35, "body.size": 0.95, "body.yaw": 0.4, "body.pitch": 0.18,
      ...face({ size: 0.14, tall: 1.15, apart: 0.3, height: 0.26, pupil: 0.55 }, { length: 0.14, weight: 0.025, gap: 0.1 }, { width: 0.22, height: -0.2 }),
      "hands.size": 0.2, "hands.spread": 0.2, "postage.kind": "label", "postage.tape": 0
    }
  },
  {
    key: "small-box",
    label: "Small box",
    about: "A small parcel: the cube the cast's youngest is cut from.",
    silhouette: "Size: a small cube with big eyes set low.",
    move: "bouncy",
    design: {
      "body.w": 0.7, "body.h": 0.7, "body.d": 0.7, "body.round": 0.12, "body.puff": 0, "body.size": 0.78, "body.yaw": 0.45, "body.pitch": 0.32,
      ...face({ size: 0.17, tall: 1.2, apart: 0.26, height: 0.12, pupil: 0.6 }, { length: 0.13, weight: 0.03, gap: 0.08 }, { width: 0.2, height: -0.34 }),
      "hands.size": 0.2, "hands.spread": 0.16, "postage.kind": "label", "postage.tape": 1
    }
  },
  {
    key: "large-box",
    label: "Large box",
    about: "A large parcel, the boss of the sorting floor.",
    silhouette: "Width and depth; the heaviest brows, sitting low over small eyes.",
    move: "heavy",
    design: {
      "body.w": 1.15, "body.h": 0.92, "body.d": 0.9, "body.round": 0.06, "body.puff": 0, "body.size": 0.96, "body.yaw": 0.4, "body.pitch": 0.28,
      ...face({ size: 0.1, tall: 1, apart: 0.32, height: 0.22, pupil: 0.55 }, { length: 0.24, weight: 0.075, gap: 0.04 }, { width: 0.3, height: -0.24 }),
      "hands.size": 0.24, "hands.spread": 0.12, "postage.kind": "label", "postage.tape": 1
    }
  }
]

/**
 * The cast with more members after it, as a studio holds the ones a reader saves: each extra whose key is new joins
 * at the end, and one whose key is taken takes that member's place.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const including = (extra: ReadonlyArray<Member>, cast: ReadonlyArray<Member> = CAST): ReadonlyArray<Member> => {
  const byKey = new Map(cast.map((each) => [each.key, each]))
  for (const each of extra) byKey.set(each.key, each)
  return [...byKey.values()]
}

/**
 * A cast member by its key, from the cast or one a studio holds.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const member = (key: string, cast: ReadonlyArray<Member> = CAST): Member | undefined => cast.find((each) => each.key === key)

/**
 * The model with a member's values written over every design row, its pose kept.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const recastAs = (model: Rig.Model, chosen: Member): Rig.Model => {
  let out: Rig.Model = { ...model, name: chosen.label, cast: chosen.key }
  for (const row of Rig.DESIGN) {
    const value = chosen.design[row.key]
    if (value !== undefined) out = Drag.setAt(out, Rig.pathOf(row.key), value)
  }
  return out
}

/**
 * How the member a model was cast as lands, from the cast or one a studio holds: `bouncy` for a key it doesn't have.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const moveOf = (model: Rig.Model, cast: ReadonlyArray<Member> = CAST): Move => member(model.cast, cast)?.move ?? "bouncy"

/**
 * The model recast as the member with this key, its pose kept: the engine's `who`. A key the cast doesn't have
 * leaves the model as it is.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const recast = (model: Rig.Model, key: string, cast: ReadonlyArray<Member> = CAST): Rig.Model => {
  const chosen = member(key, cast)
  return chosen === undefined ? model : recastAs(model, chosen)
}

/**
 * What a new member says of itself: its key, its name, a line on what it is, a line on its silhouette, and how it
 * lands, `bouncy` when left out.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Words = Readonly<{ key: string; label: string; about: string; silhouette?: string | undefined; move?: Move | undefined }>

/**
 * A new member made from a model's design as it stands, as a studio saves its sliders: every design row's value read
 * from the model, and its pose left behind. Recast as it, any model takes that design.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const fromModel = (model: Rig.Model, words: Words): Member => ({
  key: words.key,
  label: words.label,
  about: words.about,
  silhouette: words.silhouette ?? "",
  move: words.move ?? "bouncy",
  design: Object.fromEntries(
    Rig.DESIGN.flatMap((row): ReadonlyArray<readonly [string, number | string]> => {
      const value = Drag.getAt(model, Rig.pathOf(row.key))
      return typeof value === "number" || typeof value === "string" ? [[row.key, value]] : []
    })
  )
})

const hand = (side: "left" | "right"): Rig.Model["hands"]["left"] => ({ side, x: 0, y: -0.25, turn: 0.1, curl: 0.3, point: 0, thumb: 0.3, front: 0, scale: 0 })

/**
 * A character at rest: every pose row at its resting value, with a member's design.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make = (key: string, cast: ReadonlyArray<Member> = CAST): Rig.Model => {
  const blank: Rig.Model = {
    name: "",
    cast: "",
    body: { w: 0.85, h: 0.95, d: 0.72, round: 0.1, puff: 0, size: 1, yaw: 0.42, pitch: 0.22, lean: 0, turn: 0, nod: 0, squash: 1, hop: 0, tip: 0, rack: 0, bulge: 0, sag: 0, spin: 0 },
    dents: { left: 0, right: 0 },
    postage: { kind: "label", tape: 1 },
    flaps: { left: { side: "left", open: 0, swing: 0 }, right: { side: "right", open: 0, swing: 0 } },
    tape: { reach: 0, x: 0, y: 0, slack: 0 },
    eyes: { size: 0.13, tall: 1.3, apart: 0.3, height: 0.28, pupil: 0.5, lid: 0, gazeX: 0, gazeY: 0, left: { side: "left", open: 1 }, right: { side: "right", open: 1 } },
    brows: { length: 0.17, weight: 0.04, gap: 0.09, angle: 0, left: { side: "left", raise: 0 }, right: { side: "right", raise: 0 } },
    mouth: { width: 0.24, height: -0.2, open: 0, smile: 0.25, round: 0, wide: 0, teeth: 0 },
    hands: { size: 0.21, spread: 0.22, left: hand("left"), right: hand("right") },
    beam: { on: 0, x: 0, y: 0, spread: 0.6 }
  }
  let out = recast(blank, key, cast)
  for (const row of Rig.POSE) out = Drag.setAt(out, Rig.pathOf(row.key), row.rest)
  return out
}
