/**
 * Speech: the mouth shaping the words, not only opening with the voice. A word's spelling gives its mouth shapes, its
 * visemes, read well enough at 100 to 300 pixels tall: digraphs (th, sh, ch, ph, oo, ee, ou, ow...), a silent e and
 * a silent gh, and a list of the common words English doesn't spell as it says them. A timed word spreads its shapes
 * over its time, the vowels holding longer than the closures, each blended into the next over about 40 ms; the voice's
 * loudness scales how far it opens; and between words the mouth is the pose's own. Every function is pure, so a film
 * seeks to any time.
 *
 * @since 0.1.0
 */
import { clamp, lerp, smooth } from "./Motion.ts"
import type * as Rig from "./Rig.ts"

/**
 * A mouth shape: `rest`, a little open, as most consonants leave it; `closed`, the lips pressed, for m, b and p; `open`,
 * the jaw dropped, for a; `wide`, the corners pulled back over the teeth, for e and i; `round`, the lips drawn into an
 * O, for o, u and w; and `teeth`, the upper teeth on the lower lip, for f, v and th.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Viseme = "rest" | "closed" | "open" | "wide" | "round" | "teeth"

/**
 * The mouth numbers a shape sets: how far it opens, how round and how wide it is, and how much of the teeth show.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Mouth = Readonly<{ open: number; round: number; wide: number; teeth: number }>

/**
 * Each shape's numbers, at full voice. Each reads apart from the others at the size a film shows the character: a
 * small dark opening, a line, a tall opening, a wide one with the teeth over the dark, an O, and the teeth filling
 * the opening as they rest on the lip.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const VISEMES: Readonly<Record<Viseme, Mouth>> = {
  rest: { open: 0.25, round: 0.15, wide: -0.05, teeth: 0 },
  closed: { open: 0, round: 0, wide: -0.15, teeth: 0 },
  open: { open: 1, round: 0.15, wide: 0.1, teeth: 0.15 },
  wide: { open: 0.65, round: 0, wide: 1, teeth: 0.5 },
  round: { open: 0.85, round: 1, wide: -0.2, teeth: 0 },
  teeth: { open: 0.4, round: 0, wide: -0.05, teeth: 1 }
}

/**
 * How words are spoken, in seconds: each shape blends into the next over `blend`; a gap between two words shorter
 * than `gap` keeps the mouth on the last shape, and a longer one lets it go back to the pose's own; a closure holds
 * for at least `hold`, and any shape for at least `least`, where the word is long enough.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const SPEECH = { blend: 0.04, gap: 0.1, hold: 0.06, least: 0.035 } as const

/**
 * A word with its time, as a timeline gives it: when it starts and ends, in seconds, and what it says.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Word = Readonly<{ t: number; end: number; text: string }>

/** One sound of a word: its shape, how long it holds against the others, and how far it opens, as a share of the shape's. */
type Phone = Readonly<{ viseme: Viseme; weight: number; strength: number; round?: number | undefined }>

const VOWEL = 2.4
const SHORT = 2
const GLIDE = 1.5

const isVowel = (c: string | undefined): boolean => c !== undefined && "aeiou".includes(c)

/** Common words English doesn't spell as it says them, each spelled as the rules below read it. */
const SAID_AS: Readonly<Record<string, string>> = {
  a: "uh",
  the: "thuh",
  i: "igh",
  im: "ighm",
  ive: "ighv",
  id: "ighd",
  ill: "ighl",
  to: "too",
  do: "doo",
  who: "hoo",
  two: "too",
  you: "yoo",
  your: "yor",
  youre: "yor",
  one: "wun",
  once: "wuns",
  of: "uv",
  said: "sed",
  says: "sez",
  are: "ar",
  was: "wuz",
  what: "wut",
  whats: "wuts",
  were: "wur",
  there: "thair",
  theyre: "thair",
  their: "thair",
  where: "wair",
  is: "iz",
  isnt: "iznt",
  any: "enny",
  many: "menny",
  every: "evry",
  everyone: "evrywun",
  could: "kood",
  would: "wood",
  should: "shood",
  through: "throo",
  though: "tho",
  four: "for",
  eye: "igh",
  eyes: "ighz",
  height: "hite",
  whole: "hole",
  design: "dezine",
  doing: "dooing",
  madeup: "maydup",
  cheque: "chek",
  svg: "esveejee",
  put: "poot",
  push: "poosh",
  pull: "pool",
  full: "fool"
}

/** Words whose ow is said as in how. */
const OW_AS_IN_HOW = new Set(["how", "now", "down", "town", "brown", "cow", "wow", "allow", "power", "flower", "tower", "crowd", "owl", "vowel", "shower"])

/** Whether the e at `i` is silent: a final e after a vowel earlier in the word, or the e of a final es or ed that adds no syllable. */
const silentE = (w: string, i: number): boolean => {
  if (w[i] !== "e" || !/[aeiouy]/.test(w.slice(0, Math.max(0, i - 1)))) return false
  if (i === w.length - 1) return true
  if (i !== w.length - 2) return false
  const before = w.slice(0, i)
  // An es after a hiss or a soft g or c is said: boxes, stages, faces.
  if (w[i + 1] === "s") return !/(s|z|x|ch|sh|g|c)$/.test(before)
  if (w[i + 1] === "d") return !/[td]$/.test(before)
  return false
}

/** Whether the vowel at `i` is long by an e after one consonant, silent or a final es: time, pose, rules and stages. */
const magic = (w: string, i: number): boolean => {
  const next = w[i + 1]
  if (next === undefined || isVowel(next) || next === "w" || next === "x" || next === "y" || w[i + 2] !== "e") return false
  return silentE(w, i + 2) || (i + 4 === w.length && w[i + 3] === "s")
}

/** The sounds of a word spelled in lower-case letters, by its spelling. */
const phonesOfSpelling = (w: string): ReadonlyArray<Phone> => {
  const out: Array<Phone> = []
  const push = (viseme: Viseme, weight: number, strength = 1, round?: number): void => {
    out.push(round === undefined ? { viseme, weight, strength } : { viseme, weight, strength, round })
  }
  const end = w.length
  let i = 0
  while (i < end) {
    const c = w[i] ?? ""
    const starts = (s: string): boolean => w.startsWith(s, i)
    const next = w[i + 1]
    // The sounds spelled in more than one letter.
    if (starts("tion") || starts("sion")) {
      push("round", 1.1, 0.5)
      push("open", SHORT, 0.55)
      push("rest", 0.7)
      i += 4
      continue
    }
    if (starts("tch")) {
      push("round", 1.1, 0.5)
      i += 3
      continue
    }
    if (starts("igh")) {
      push("open", GLIDE)
      push("wide", GLIDE)
      i += 3
      continue
    }
    if (starts("ough")) {
      push("round", VOWEL)
      i += 4
      continue
    }
    if (starts("ph") || starts("th")) {
      push("teeth", 1.2)
      i += 2
      continue
    }
    if (starts("sh") || starts("ch")) {
      push("round", 1.1, 0.5)
      i += 2
      continue
    }
    if (starts("wh")) {
      push("round", 1)
      i += 2
      continue
    }
    if ((starts("wr") || starts("kn") || starts("gn")) && i === 0) {
      i += 1
      continue
    }
    if (starts("ck") || starts("ng")) {
      push("rest", 0.8)
      i += 2
      continue
    }
    if (starts("qu")) {
      push("rest", 0.7)
      push("round", 1, 0.6)
      i += 2
      continue
    }
    if (starts("gh")) {
      if (i === 0) push("rest", 0.7)
      i += 2
      continue
    }
    if (starts("mb") && i + 2 === end) {
      push("closed", 1.1)
      i += 2
      continue
    }
    switch (c) {
      case "a": {
        if (starts("ai") || starts("ay")) {
          push("wide", VOWEL)
          i += 2
        } else if (starts("au") || starts("aw")) {
          push("round", VOWEL, 1.1)
          i += 2
        } else if (magic(w, i)) {
          push("wide", VOWEL)
          i += 1
        } else {
          push("open", i === end - 1 && end > 1 ? GLIDE : SHORT, i === end - 1 ? 0.7 : 1)
          i += 1
        }
        continue
      }
      case "e": {
        if (starts("ee") || starts("ea") || starts("ei") || starts("ey")) {
          push("wide", VOWEL)
          i += 2
        } else if (starts("ew") || starts("eu")) {
          push("round", VOWEL)
          i += 2
        } else if (starts("er") && !isVowel(w[i + 2])) {
          push("round", SHORT, 0.45)
          i += 2
        } else if (silentE(w, i)) {
          i += 1
        } else {
          push("wide", SHORT)
          i += 1
        }
        continue
      }
      case "i": {
        if (starts("ie")) {
          if (i + 2 === end) {
            push("open", GLIDE)
            push("wide", GLIDE)
          } else push("wide", VOWEL)
          i += 2
        } else if (starts("ir") && !isVowel(w[i + 2])) {
          push("round", SHORT, 0.45)
          i += 2
        } else if (magic(w, i) || (i === end - 1 && end <= 3)) {
          push("open", GLIDE)
          push("wide", GLIDE)
          i += 1
        } else {
          push("wide", SHORT)
          i += 1
        }
        continue
      }
      case "o": {
        if (starts("oo")) {
          push("round", VOWEL)
          i += 2
        } else if (starts("ous") && i + 3 === end) {
          // A final ous is barely said, as in suspicious.
          push("open", SHORT, 0.55)
          i += 2
        } else if (starts("ou")) {
          if (starts("ould") || starts("oup") || i + 2 === end) push("round", VOWEL)
          else {
            push("open", GLIDE)
            push("round", GLIDE)
          }
          i += 2
        } else if (starts("ow")) {
          if (OW_AS_IN_HOW.has(w) || OW_AS_IN_HOW.has(w.replace(/s$/, ""))) {
            push("open", GLIDE)
            push("round", GLIDE)
          } else push("round", VOWEL)
          i += 2
        } else if (starts("oa") || (starts("oe") && i + 2 === end)) {
          push("round", VOWEL)
          i += 2
        } else if (starts("oi") || starts("oy")) {
          push("round", GLIDE)
          push("wide", GLIDE)
          i += 2
        } else if (starts("or") || magic(w, i) || i === end - 1 || /^o(st|ld|lt|ll)$/.test(w.slice(i))) {
          push("round", VOWEL)
          i += 1
        } else {
          // A short o, as in stop and box: open, a little round.
          push("open", SHORT, 0.85, 0.3)
          i += 1
        }
        continue
      }
      case "u": {
        if (w[i - 1] === "g" && isVowel(next)) {
          i += 1
        } else if (starts("ue") || starts("ui")) {
          push("round", VOWEL)
          i += 2
        } else if (starts("ur") && !isVowel(w[i + 2])) {
          push("round", SHORT, 0.45)
          i += 2
        } else if (magic(w, i)) {
          push("round", VOWEL)
          i += 1
        } else {
          // A short u, as in but and up: a little open.
          push("open", SHORT, 0.65)
          i += 1
        }
        continue
      }
      case "y": {
        if (i === 0) push("wide", 1)
        else if (i === end - 1) {
          if (end <= 3 || /^(fly|try|dry|why|sky|shy|cry|apply|reply)$/.test(w)) {
            push("open", GLIDE)
            push("wide", GLIDE)
          } else push("wide", SHORT)
        } else if (magic(w, i)) {
          push("open", GLIDE)
          push("wide", GLIDE)
        } else push("wide", SHORT)
        i += 1
        continue
      }
      case "m":
      case "b":
      case "p":
        push("closed", 1.1)
        break
      case "f":
      case "v":
        push("teeth", 1.2)
        break
      case "w":
        push("round", 1)
        break
      case "h":
        // A breath before a vowel; after one, nothing.
        if (isVowel(next)) push("rest", 0.5)
        break
      default:
        push("rest", c === "x" ? 1 : 0.7)
    }
    // A double consonant is one sound.
    i += next === c ? 2 : 1
  }
  return merged(out)
}

/** The same shape twice running made one, as long as the longer and a quarter of the shorter. */
const merged = (phones: ReadonlyArray<Phone>): ReadonlyArray<Phone> =>
  phones.reduce<Array<Phone>>((out, phone) => {
    const last = out[out.length - 1]
    if (last === undefined || last.viseme !== phone.viseme || last.round !== phone.round) return [...out, phone]
    out[out.length - 1] = { ...last, weight: Math.max(last.weight, phone.weight) + 0.25 * Math.min(last.weight, phone.weight), strength: Math.max(last.strength, phone.strength) }
    return out
  }, [])

/** A word's letters, lower-case, with no marks: what the rules read. */
const lettersOf = (word: string): string => word.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")

const phoneCache = new Map<string, ReadonlyArray<Phone>>()

/** A word's sounds: as English says it where the list has it, and by its spelling otherwise; a word of no letters is one open sound. */
const phonesOf = (word: string): ReadonlyArray<Phone> => {
  const letters = lettersOf(word)
  const known = phoneCache.get(letters)
  if (known !== undefined) return known
  const phones = letters === "" ? [] : phonesOfSpelling(SAID_AS[letters] ?? letters)
  const out = phones.length === 0 ? [{ viseme: "open" as const, weight: SHORT, strength: 0.6 }] : phones
  if (phoneCache.size < 4096) phoneCache.set(letters, out)
  return out
}

/**
 * A word's mouth shapes, in order, from its spelling: `visemesOf("stamp")` is rest, open, closed (st, a, mp), and
 * `visemesOf("five")` is teeth, open, wide, teeth (the i said as in eye, the e silent).
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const visemesOf = (word: string): ReadonlyArray<Viseme> => phonesOf(word).map((phone) => phone.viseme)

/**
 * One shape's place in a spoken word: the shape, and when it starts and ends, in seconds.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Slot = Readonly<{ viseme: Viseme; t: number; end: number }>

/** Each sound's length in a word `dur` long: its share by weight, a closure at least `hold` and any sound at least `least` where the word has room. */
const lengthsOf = (phones: ReadonlyArray<Phone>, dur: number): ReadonlyArray<number> => {
  const least = phones.map((phone) => (phone.viseme === "closed" ? SPEECH.hold : SPEECH.least))
  const floor = least.reduce((sum, value) => sum + value, 0)
  const total = phones.reduce((sum, phone) => sum + phone.weight, 0)
  if (floor >= dur) return phones.map((phone) => (dur * phone.weight) / total)
  // Each sound's floor first, and the rest of the time shared by weight over what the floors already give.
  const shared = phones.map((phone) => (dur * phone.weight) / total)
  const short = shared.map((length, at) => length < (least[at] ?? 0))
  const fixed = short.reduce((sum, isShort, at) => sum + (isShort ? (least[at] ?? 0) : 0), 0)
  const freeWeight = phones.reduce((sum, phone, at) => sum + (short[at] === true ? 0 : phone.weight), 0)
  return phones.map((phone, at) => (short[at] === true ? (least[at] ?? 0) : freeWeight === 0 ? 0 : ((dur - fixed) * phone.weight) / freeWeight))
}

type Timed = Readonly<{ t: number; end: number; mouth: Mouth; share: number; viseme: Viseme }>

const shapeOf = (phone: Phone): Mouth => {
  const base = VISEMES[phone.viseme]
  return { ...base, open: base.open * phone.strength, round: phone.round ?? base.round }
}

const slotCache = new WeakMap<Word, ReadonlyArray<Timed>>()

/** A word's sounds laid over its time, each with the mouth it makes. */
const timedOf = (word: Word): ReadonlyArray<Timed> => {
  const known = slotCache.get(word)
  if (known !== undefined) return known
  const phones = phonesOf(word.text)
  const dur = Math.max(0.02, word.end - word.t)
  const lengths = lengthsOf(phones, dur)
  let at = word.t
  const out = phones.map((phone, index): Timed => {
    const start = at
    at = index === phones.length - 1 ? word.t + dur : at + (lengths[index] ?? 0)
    return { t: start, end: at, mouth: shapeOf(phone), share: 1, viseme: phone.viseme }
  })
  slotCache.set(word, out)
  return out
}

/**
 * A timed word's shapes, each with when it starts and ends: its time shared out by weight, so the vowels hold longer
 * than the closures.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const slotsOf = (word: Word): ReadonlyArray<Slot> => timedOf(word).map(({ viseme, t, end }) => ({ viseme, t, end }))

const REST: Mouth = VISEMES.closed

/** The index of the last word that starts at or before t, or -1: the words sorted by their start. */
const lastStarted = (words: ReadonlyArray<Word>, t: number): number => {
  let [low, high] = [0, words.length - 1]
  let found = -1
  while (low <= high) {
    const mid = (low + high) >> 1
    if ((words[mid]?.t ?? Infinity) <= t) {
      found = mid
      low = mid + 1
    } else high = mid - 1
  }
  return found
}

/** The shapes of the words about `index` laid end to end, a rest between two words a gap apart and before and after them all. */
const spanAbout = (words: ReadonlyArray<Word>, index: number): ReadonlyArray<Timed> => {
  const out: Array<Timed> = []
  const from = Math.max(0, index - 1)
  const to = Math.min(words.length - 1, index + 1)
  const first = words[from]
  if (first !== undefined && from === 0) out.push({ t: -Infinity, end: first.t, mouth: REST, share: 0, viseme: "rest" })
  for (let at = from; at <= to; at++) {
    const word = words[at]
    if (word === undefined) continue
    const following = words[at + 1]
    // Where the next word starts before this one ends, this one stops there.
    const own = timedOf(word)
    const slots = following === undefined || following.t >= (own[own.length - 1]?.end ?? word.end)
      ? own
      : own.filter((slot) => slot.t < following.t).map((slot) => (slot.end > following.t ? { ...slot, end: following.t } : slot))
    const gap = following === undefined ? Infinity : following.t - (slots[slots.length - 1]?.end ?? word.end)
    if (gap < SPEECH.gap && at < to) {
      // A short gap: the last shape holds until the next word starts.
      const last = slots[slots.length - 1]
      out.push(...slots.slice(0, -1))
      if (last !== undefined && following !== undefined) out.push({ ...last, end: Math.max(last.end, following.t) })
    } else {
      out.push(...slots)
      const end = slots[slots.length - 1]?.end ?? word.end
      out.push({ t: end, end: at < to && following !== undefined ? following.t : Infinity, mouth: REST, share: 0, viseme: "rest" })
    }
  }
  return out
}

const blended = (a: Timed, b: Timed, k: number): Readonly<{ mouth: Mouth; share: number }> => ({
  mouth: { open: lerp(a.mouth.open, b.mouth.open, k), round: lerp(a.mouth.round, b.mouth.round, k), wide: lerp(a.mouth.wide, b.mouth.wide, k), teeth: lerp(a.mouth.teeth, b.mouth.teeth, k) },
  share: lerp(a.share, b.share, k)
})

/**
 * The mouth at a time: the shape spoken, its opening scaled by the voice, and `share`, how far it takes the place of
 * the pose's own mouth, 1 in a word and 0 between words; and `viseme`, the shape whose time it is.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Spoken = Readonly<{ mouth: Mouth; share: number; viseme: Viseme }>

/**
 * The mouth the words make at time `t`, at a loudness from 0 to 1: each word's shapes over its time, each blended
 * into the next over `SPEECH.blend`, the opening scaled from 0.45 of the shape's in a whisper to all of it at full
 * voice, and between words a rest whose share is 0, so the pose's own mouth shows. The words sorted by their start,
 * as a timeline gives them.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const mouthAt = (words: ReadonlyArray<Word>, t: number, loudness = 1): Spoken => {
  const index = lastStarted(words, t)
  const span = spanAbout(words, Math.max(0, index))
  const here = span.findIndex((slot) => t >= slot.t && t < slot.end)
  const at = here === -1 ? 0 : here
  const slot = span[at]
  if (slot === undefined) return { mouth: REST, share: 0, viseme: "rest" }
  const half = (a: Timed | undefined, b: Timed | undefined): number =>
    a === undefined || b === undefined ? 0 : Math.min(SPEECH.blend / 2, (a.end - a.t) / 2, (b.end - b.t) / 2)
  const [before, after] = [span[at - 1], span[at + 1]]
  const [inHalf, outHalf] = [half(before, slot), half(slot, after)]
  const shaped = before !== undefined && inHalf > 0 && t < slot.t + inHalf
    ? blended(before, slot, smooth((t - (slot.t - inHalf)) / (2 * inHalf)))
    : after !== undefined && outHalf > 0 && t > slot.end - outHalf
    ? blended(slot, after, smooth((t - (slot.end - outHalf)) / (2 * outHalf)))
    : { mouth: slot.mouth, share: slot.share }
  const voice = clamp(Number.isFinite(loudness) ? loudness : 0, 0, 1)
  const gain = 0.45 + 0.7 * Math.pow(voice, 0.7)
  return { mouth: { ...shaped.mouth, open: Math.min(1, shaped.mouth.open * gain) }, share: shaped.share, viseme: slot.viseme }
}

/**
 * The model saying the words at time `t`: its mouth blended from the pose's toward the shape spoken by the share
 * `mouthAt` gives, its smile kept, a little less in an O. Between words, and with no words, the model as it was. Use
 * it in place of `Motion.talk`, with the same loudness: `Speech.speak(model, timeline.words, t, Motion.loudnessAt(...))`.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const speak = (model: Rig.Model, words: ReadonlyArray<Word>, t: number, loudness = 1): Rig.Model => {
  const { mouth, share } = mouthAt(words, t, loudness)
  if (share <= 0) return model
  const m = model.mouth
  const k = clamp(share, 0, 1)
  return {
    ...model,
    mouth: {
      ...m,
      open: clamp(lerp(m.open, mouth.open, k), 0, 1),
      round: clamp(lerp(m.round, mouth.round, k), 0, 1),
      wide: clamp(lerp(m.wide, mouth.wide, k), -1, 1),
      teeth: clamp(lerp(m.teeth, mouth.teeth, k), 0, 1),
      smile: clamp(m.smile * (1 - 0.4 * mouth.round * k), -1, 1)
    }
  }
}
