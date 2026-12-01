import * as ChainOfLinks from "./chainOfLinks.ts"
import type * as Example from "./Example.ts"
import * as ListsInLists from "./listsInLists.ts"
import * as NodesAndNoodles from "./nodesAndNoodles.ts"
import * as ReorderableList from "./reorderableList.ts"
import * as RotaryDial from "./rotaryDial.ts"
import * as Slider from "./slider.ts"
import * as Switch from "./switch.ts"
import * as ThreeWaySwitch from "./threeWaySwitch.ts"
import * as Timeline from "./timeline.ts"

/**
 * Dragology's examples rebuilt on the library, in the order the paper's study and demos take them.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const EXAMPLES: ReadonlyArray<Example.Any> = [
  Switch.example,
  ThreeWaySwitch.example,
  ReorderableList.example,
  Slider.example,
  RotaryDial.example,
  Timeline.example,
  ListsInLists.example,
  NodesAndNoodles.example,
  ChainOfLinks.example
]
