/**
 * A trackpad's pinch of 1.5x as headless Chrome 151 sends it to a page (`Input.synthesizePinchGesture` from a
 * touchpad, m2's `ui-events.md`, row 14): 16 Control+wheel events at one point, each with these `deltaY` px, in order.
 * Chrome encodes a pinch's scale `s` as Control+wheel deltas summing to `-100 ln s`. These sum to -40.546500 px against
 * `-100 ln 1.5` = -40.546511, and the largest is 4.78 px.
 */
export const TRACKPAD_PINCH: ReadonlyArray<number> = [
  -1.63693368434906,
  -4.780291557312012,
  -1.726584553718567,
  -2.8348588943481445,
  -2.9674389362335205,
  -2.8763227462768555,
  -2.752169370651245,
  -2.7261533737182617,
  -2.62247371673584,
  -2.5566563606262207,
  -3.8101890087127686,
  -1.229952335357666,
  -2.3022499084472656,
  -2.3024826049804688,
  -2.276407480239868,
  -1.14533531665802
]
