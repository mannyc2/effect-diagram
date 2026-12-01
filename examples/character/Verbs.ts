/**
 * Parcel's body: the act kit's verbs (`Verbs` at effect-diagram/score/act), each acted by a box. The contract, its
 * specs and its scripts are the kit's; Parcel decides only how he looks doing each, and a page answering the touches
 * with real input cannot tell him from another body.
 *
 * @since 0.1.0
 */
import type { Verbs } from "../../src/score/act/index.ts"
import * as Moves from "./Moves.ts"
import type * as P from "./Perform.ts"
import type * as Rig from "./Rig.ts"

/**
 * Parcel's body: each verb acted by a box. Press is the slam, poke the corner's jab, grab the flaps' bite (the tape
 * where the jaw does not reach), pull the
 * tape's grapple, push the shove, carry the swallow and unpack, read the label's scanner beam, type the beam on the
 * caret, reach the climb by the tape, wait the perch, react the cheer, the shrug or the bump, leave the shipping, and
 * arrive the drop.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const parcel = {
  travel: Moves.travel,
  press: Moves.slam,
  poke: Moves.poke,
  grab: Moves.grab,
  pull: Moves.grapple,
  push: Moves.shove,
  carry: Moves.carry,
  read: Moves.scan,
  type: Moves.typing,
  reach: Moves.climb,
  wait: Moves.perch,
  react: Moves.react,
  leave: Moves.ship,
  arrive: Moves.arrive
} satisfies Verbs.Body<P.Actor, Rig.Model, P.Frame, P.Contact>
