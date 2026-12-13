/**
 * Motion: an edit played, the same change with less motion, one diagram becoming another, a model drawn as it
 * streams in, and a score played by a scroll or written as a video's frames. Every example's code runs in
 * test/code.
 */
import { type Guide, page, section, shows, text } from "./guide.ts"

export const guide: Guide = {
  group: "Drawing",
  page: () =>
    page({
      id: "motion",
      title: "Motion",
      lede: "An edit plays as motion, one diagram becomes another, a model is drawn as it streams in, and a score " +
        "plays from the page's scroll or as the frames of a video.",
      blocks: [
        section("edit", "An edit plays"),
        text(
          "edit-what",
          "`Transition.between` takes two scenes of one width and pairs their marks by id, then by part, key and data " +
            "row. What stayed moves to its new place, what came fades in and what went fades out. The transition is " +
            "plain data: `at(t)` gives the scene at any time, so a test can stop it halfway and look. Here RFC 9111 " +
            "drops the check that RFC 7234 made of the request's own no-cache."
        ),
        shows("edit-plays", "motion-edit-plays"),
        section("reduced", "Less motion"),
        text(
          "reduced-what",
          "`Motion.reduced` keeps where everything ends and how long it takes, but nothing travels: movement and " +
            "large scaling become cross-fades, 150 ms by default, and changes of opacity and colour stay. A board " +
            "plays this form when the reader's system asks for reduced motion, and a page may force it either way."
        ),
        shows("less-motion", "motion-reduced"),
        section("morph", "One diagram becomes another"),
        text(
          "morph-lanes",
          "A flowchart and a swimlane read the same lines, so they name their parts alike: a step is `nodes/<id>` " +
            "and an arrow `edges/<from>-><to>` in both. `Transition.between` pairs them by part: every step moves to " +
            "its lane, every arrow bends to its new route, and only the lanes come in."
        ),
        shows("to-swimlane", "morph-flowchart-to-swimlane"),
        text(
          "morph-ceremonies",
          "A sequence's parties are `participants/<id>`, and its messages `steps/<from>-><to>`. As one WebAuthn " +
            "ceremony becomes the other, the parties hold their places, each message pairs with the one between the " +
            "same two parties and its words cross-fade, and the notes only one ceremony has fade out or in."
        ),
        shows("ceremonies", "morph-sequence-ceremonies"),
        text(
          "morph-charts",
          "Charts pair by key. A bar and a slice that carry the same key, here a folder's name, pair across types, " +
            "so every bar becomes its own slice. The donut is the pie with a ring, so its slices pair by part."
        ),
        shows("bars-pie-donut", "morph-bars-pie-donut"),
        section("streaming", "A model drawn as it streams in"),
        text(
          "streaming-what",
          "`Diagram.prefixes` reads a JSON answer as it arrives and draws each part once it is complete. Each new " +
            "drawing joins a timeline as a `Show` whose transition starts from the scene before it, so a part already " +
            "drawn glides to its new place when the layout makes room, instead of jumping. A live answer appends each " +
            "drawing to a `Motion.player` as a `Motion.show` clip as it lands; this one replays a recording, so no " +
            "model is called."
        ),
        shows("streaming-model", "motion-streaming-model"),
        section("score", "A score"),
        text(
          "score-what",
          "A score is a `Motion.timeline` over one drawing: step by step, the camera frames what matters and a part " +
            "grows in. A timeline takes only a time, so anything that gives times plays it. Here `Motion.play` takes " +
            "the share of the page scrolled, times the score's length, and RFC 9293's states play as the page " +
            "scrolls."
        ),
        shows("scroll-score", "motion-scroll-score"),
        text(
          "score-video",
          "`Motion.frames` gives every frame of a score at a frame rate, as fast as each is pulled, and each frame " +
            "is a scene that a PNG writer or a video's encoder takes. Here a git graph's commits and branches come " +
            "in turn on a 1920×1080 canvas and a 1080×1920 one, at 30 frames a second."
        ),
        shows("video", "motion-video-frames")
      ]
    })
}
