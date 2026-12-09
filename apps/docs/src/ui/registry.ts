/**
 * Every component's spec, which /design draws a page for. test/design.test.ts fails when a module in src/ui has a
 * spec this list leaves out, so nothing can be made that /design does not show.
 */
import * as Array from "effect/Array"
import * as String from "effect/String"
import { spec as Article } from "./Article.ts"
import { spec as Button } from "./Button.ts"
import { spec as CardGrid } from "./CardGrid.ts"
import { spec as CodeBlock } from "./CodeBlock.ts"
import { type Group, groups, type Spec } from "./Design.ts"
import { spec as DocsLayout } from "./DocsLayout.ts"
import { spec as ExampleCard } from "./ExampleCard.ts"
import { spec as Figure } from "./Figure.ts"
import { spec as Footer } from "./Footer.ts"
import { spec as GuideCard } from "./GuideCard.ts"
import { spec as Hero } from "./Hero.ts"
import { spec as Icon } from "./Icon.ts"
import { spec as Kbd } from "./Kbd.ts"
import { spec as Logo } from "./Logo.ts"
import { spec as Masonry } from "./Masonry.ts"
import { spec as Navbar } from "./Navbar.ts"
import { spec as Note } from "./Note.ts"
import { spec as Page } from "./Page.ts"
import { spec as Preview } from "./Preview.ts"
import { spec as Prose } from "./Prose.ts"
import { spec as Room } from "./Room.ts"
import { spec as SearchField } from "./SearchField.ts"
import { spec as Section } from "./Section.ts"
import { spec as SideNav } from "./SideNav.ts"
import { spec as Table } from "./Table.ts"
import { spec as TabNav } from "./TabNav.ts"
import { spec as Tabs } from "./Tabs.ts"
import { spec as Toc } from "./Toc.ts"
import { spec as Token } from "./Token.ts"
import { spec as TypeIcon } from "./TypeIcon.ts"

/** Every spec, by group in /design's order, then by name. */
export const specs: ReadonlyArray<Spec> = [
  Article,
  Button,
  CardGrid,
  CodeBlock,
  DocsLayout,
  ExampleCard,
  Figure,
  Footer,
  GuideCard,
  Hero,
  Icon,
  Kbd,
  Logo,
  Masonry,
  Navbar,
  Note,
  Page,
  Preview,
  Prose,
  Room,
  SearchField,
  Section,
  SideNav,
  Table,
  TabNav,
  Tabs,
  Toc,
  Token,
  TypeIcon
].sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || String.localeCompare(a.name, b.name))

/** The specs of a group, in order. */
export const inGroup = (group: Group): ReadonlyArray<Spec> => Array.filter(specs, (s) => s.group === group)
