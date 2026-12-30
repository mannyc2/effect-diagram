/** `Text.wrap`: where lines break. Every width here is one unit a character, so each line is worked out by hand. */
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { length, one } from "./fixtures.ts"

const lines = (text: string, maxWidth?: number) => Text.wrap({ text, font: one, maxWidth }, length)

describe("what Text.wrap keeps as it is", () => {
  const whole: ReadonlyArray<readonly [string, string, number | undefined, ReadonlyArray<string>]> = [
    ["a text without a width", "a   b  c", undefined, ["a   b  c"]],
    ["a line that just fits, with its spaces", " a  b ", 6, [" a  b "]],
    ["a line over by less than a hundredth", "ab cd", 4.995, ["ab cd"]],
    ["no text", "", 3, [""]],
    ["a new line of any kind", "a\r\nb\nc\rd", undefined, ["a", "b", "c", "d"]],
    ["an empty line between two", "a\n\nb", 3, ["a", "", "b"]]
  ]
  for (const [name, text, max, expected] of whole) {
    it(`keeps ${name}`, () => {
      expect(lines(text, max)).toEqual(expected)
    })
  }

  it("is the same function with the width given first", () => {
    expect(Text.wrap(length)({ text: "aa bb", font: one, maxWidth: 2 })).toEqual(["aa", "bb"])
  })
})

describe("how Text.wrap fills lines", () => {
  it("breaks at spaces", () => {
    expect(lines("aa bb cc", 4)).toEqual(["aa", "bb", "cc"])
  })

  it("breaks a line over by more than a hundredth", () => {
    expect(lines("ab cd", 4.98)).toEqual(["ab", "cd"])
  })

  it("drops the spaces where it breaks", () => {
    expect(lines("  aaa   bbb  ", 4)).toEqual(["aaa", "bbb"])
  })

  it("makes one empty line of a line of spaces too wide", () => {
    expect(lines("a\n      \nb", 4)).toEqual(["a", "", "b"])
  })

  it("takes the narrowest width that needs no more lines", () => {
    // Filled in turn at 5 it is "a b c" and "d"; two lines also come out of 3.
    expect(lines("a b c d", 5)).toEqual(["a b", "c d"])
  })

  it("balances a longer paragraph without adding a line", () => {
    // At 12 "aaa bbbb cc" is filled first; two lines also come out of 8, and at 7 it would take three.
    expect(lines("aaa bbbb cc ddd", 12)).toEqual(["aaa bbbb", "cc ddd"])
  })

  const after: ReadonlyArray<readonly [string, string]> = [
    ["a hyphen", "-"],
    ["a slash", "/"],
    ["an en dash", "–"],
    ["an em dash", "—"],
    ["an underscore", "_"],
    ["a colon", ":"],
    ["a comma", ","],
    ["a semicolon", ";"],
    ["a bar", "|"],
    ["an ideographic space", "\u3000"]
  ]
  for (const [name, mark] of after) {
    it(`breaks after ${name}, which stays on its line`, () => {
      expect(lines(`abcd${mark}efgh`, 6)).toEqual([`abcd${mark}`, "efgh"])
    })
  }

  for (const [name, mark] of after) {
    it(`keeps a word with ${name} whole when words are to stay whole`, () => {
      const text = `abcd${mark}efg hi`
      expect(lines(text, 8)).toEqual([`abcd${mark}`, "efg hi"])
      expect(Text.wrap({ text, font: one, maxWidth: 8, whole: true }, length)).toEqual([`abcd${mark}efg`, "hi"])
    })
  }

  it("cuts a word too wide for its line though words are to stay whole", () => {
    expect(Text.wrap({ text: "ab-cdefghij", font: one, maxWidth: 8, whole: true }, length)).toEqual([
      "ab-cdef-",
      "ghij"
    ])
  })

  it("puts no space between the parts of one word", () => {
    expect(lines("ab-cd-ef", 6)).toEqual(["ab-", "cd-ef"])
  })

  it("puts the next word after the end of a cut one, if it fits", () => {
    expect(lines("abcdefghij kl", 8)).toEqual(["abcdefg-", "hij kl"])
  })

  it("starts a new line for a word that fits a line but not the rest of this one", () => {
    expect(lines("ab cdefghij", 8)).toEqual(["ab", "cdefghij"])
  })
})

describe("how Text.wrap cuts a word too wide for its line", () => {
  const cuts: ReadonlyArray<readonly [string, string, number, ReadonlyArray<string>]> = [
    ["leaves a word of five characters whole", "Track", 3, ["Track"]],
    ["cuts a word of six, three and three", "abcdef", 4, ["abc-", "def"]],
    ["leaves a word whole where three and a hyphen do not fit", "abcdef", 3, ["abcdef"]],
    ["cuts after as many characters as fit with the hyphen", "abcdefghij", 5, ["abcd-", "efg-", "hij"]],
    ["finds the cut in a long word", String.repeat("a", 30), 20, [
      `${String.repeat("a", 19)}-`,
      String.repeat("a", 11)
    ]],
    ["never leaves one or two characters for the last line", "abcdefgh", 7, ["abcde-", "fgh"]],
    ["cuts before a full stop, with no hyphen", "abcd.efgh", 6, ["abcd", ".efgh"]],
    ["cuts before an opening bracket", "abcde(fgh)", 7, ["abcde", "(fgh)"]],
    ["cuts before a capital after a small letter", "OrderedCollectionPage", 18, ["OrderedCollection", "Page"]],
    ["takes the last such place that fits", "abcDefGhijklmnop", 8, ["abcDef", "Ghijklm-", "nop"]],
    ["passes over such a place fewer than three characters in", "abCdefghij", 6, ["abCde-", "fghij"]],
    ["counts such a place in characters, not UTF-16 units", "😀😀😀😀.abcd", 6, ["😀😀😀😀", ".abcd"]],
    ["never splits a character of two UTF-16 units", String.repeat("😀", 8), 5, [
      `${String.repeat("😀", 4)}-`,
      String.repeat("😀", 4)
    ]],
    ["cuts Korean with no hyphen", "가나다라마바사아", 5, ["가나다라마", "바사아"]]
  ]
  for (const [name, text, max, expected] of cuts) {
    it(name, () => {
      expect(lines(text, max)).toEqual(expected)
    })
  }

  it("measures a long word by its length, not by its square", () => {
    const measured = (n: number): number => {
      let total = 0
      Text.wrap({ text: String.repeat("a", n), font: one, maxWidth: 30 }, (s) => {
        total += s.length
        return s.length
      })
      return total
    }
    // Eight times the letters: about eight times the work, where cutting the rest anew for each line takes 64 times.
    expect(measured(8000) / measured(1000)).toBeLessThan(12)
  })
})

describe("Text.wrap in Chinese, Japanese and Korean", () => {
  const cases: ReadonlyArray<readonly [string, string, number, ReadonlyArray<string>]> = [
    ["breaks Chinese between any two characters", "春眠不觉晓处处闻啼鸟", 5, ["春眠不觉晓", "处处闻啼鸟"]],
    ["breaks Japanese between kana and kanji alike", "データを読み込んで", 5, ["データを読", "み込んで"]],
    ["keeps a Latin word beside Chinese whole", "打开Settings页面", 8, ["打开", "Settings", "页面"]],
    ["starts no line with a closing mark", "你好，世界。", 3, ["你好，", "世界。"]],
    ["ends no line with an opening mark", "他说「好」", 4, ["他说", "「好」"]],
    ["breaks after an ideographic space, not before it", "東京\u3000太郎", 3, ["東京\u3000", "太郎"]],
    ["keeps a voiced mark on its kana", "か\u3099き\u3099く\u3099", 3, ["か\u3099", "き\u3099", "く\u3099"]],
    ["keeps a halfwidth voiced mark on its kana", "ｶ\uff9eｷ\uff9e", 3, ["ｶ\uff9e", "ｷ\uff9e"]],
    ["keeps a variation selector on its character", "葛\u{e0100}城\u{e0100}", 3, ["葛\u{e0100}", "城\u{e0100}"]],
    ["takes no Latin word for Chinese by its middle dot", "N·m", 2, ["N·m"]],
    ["ends Korean lines at its spaces", "안녕하세요 세계 여러분", 5, ["안녕하세요", "세계", "여러분"]]
  ]
  for (const [name, text, max, expected] of cases) {
    it(name, () => {
      expect(lines(text, max)).toEqual(expected)
    })
  }

  it("holds the marks' places at every width", () => {
    const made = Array.flatMap(Array.range(2, 12), (max) => lines("你好，世界。他说「再见」、然后走了！", max))
    expect(Array.filter(made, (line) => /^[，。」、！]|「$|-$/.test(line))).toEqual([])
  })
})
