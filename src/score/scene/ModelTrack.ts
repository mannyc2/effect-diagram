/**
 * A diagram's model as a track of a scene: today's score, unchanged, for one model of one type. Its cues are a score's
 * cues, each on its own channel, the model, its light, the camera or a contact, so two of them play at once as a
 * score's do; its lengths are a score's; and each cue applied is folded onto the score's timeline so far at the time
 * the scene gave it (`Score.extend`), so the track's state is the score's timeline and its frame is `Score.frame`'s. A
 * score with one model track is the score itself, and folding it takes as long as resolving it, unless a cue starts
 * before one the track has applied, as one on another channel written after it may, which resolves it again.
 *
 * @since 0.1.0
 */
import * as Type from "../../draw/Type.ts"
import * as Cue from "../Cue.ts"
import * as Score from "../Score.ts"
import * as Track from "./Track.ts"

/**
 * A model's track at a time: the score's timeline so far, and the frame it shows then.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type State<Model> = Readonly<{ timeline: Score.Timeline<Model>; frame: Score.Frame }>

/** A cue as the score holds it: at the times the scene gave it, so the score resolves no anchor of its own. */
const timed = (cue: Cue.Cue, span: Track.Span): Cue.Cue => {
  const { id: _id, ...rest } = cue
  const length = span.lands - span.start
  return rest._tag === "Follow" ? { ...rest, at: { ms: span.start }, until: { ms: span.end }, align: "starts" } : { ...rest, at: { ms: span.start }, align: "starts", duration: length }
}

/**
 * A model's track: a score of a type, its cues aside, folded cue by cue as the scene times them, with the score's
 * own options, a drawing of the model's own or a drag's performer.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make = <Model>(module: Type.Module<Model>, score: Omit<Score.Score<Model>, "cues">, options: Score.Options<Model> = {}): Track.Track<State<Model>, Cue.Cue> => {
  // A scene lasts past the score's last change so far, so the score's time isn't held at that change's end.
  const first = Score.resolve(module, { ...score, cues: [], duration: Infinity }, options)
  return {
    decode: Track.decoder(Cue.Cue),
    start: { timeline: first, frame: Score.frame(first, 0) },
    channel: (cue) => Cue.channelOf(cue),
    length: (_from, cue, input) => {
      if (cue._tag !== "Follow") return { lead: cue.duration ?? Cue.LENGTH[cue._tag], tail: 0 }
      const until = input.time(cue.until, `${input.path}/until`)
      return { lead: 0, tail: until === undefined ? 0 : Math.max(0, until - input.anchor) }
    },
    apply: (from, cue, span, input) => {
      const index = from.timeline.score.cues.length
      const timeline = Score.extend(module, from.timeline, timed(cue, span), options)
      // The score's problems with this cue, at its path in the scene.
      const own = `/cues/${index}`
      const problems = timeline.problems.flatMap((problem) => (problem.path === own || problem.path.startsWith(`${own}/`) ? [{ ...problem, path: `${input.path}${problem.path.slice(own.length)}` }] : []))
      if (!timeline.changes.some((change) => change.index === index)) return { problems }
      return { to: { timeline, frame: Score.frame(timeline, span.end) }, problems }
    },
    at: (step, ms) => ({ ...step.to, frame: Score.frame(step.to.timeline, ms) }),
    // A look's moves and a hand-held camera go on after a change ends, so a score's frame is never known to rest.
    rests: () => Infinity
  }
}
