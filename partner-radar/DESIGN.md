# Design

A working tool (an "operate" surface): the team is in a task, so the interface should
disappear into it. Familiar structure, high density, one distinctive idea.

## Whose it is

It is a tool for Capzy's team, so it inherits Capzy's identity rather than inventing one.
The typefaces, palette, heading weight and the shapes of buttons and fields were measured
on capzy.com (home, partners and sign-in pages) on 28 December 2026.

| Role | Face | Used for |
| --- | --- | --- |
| Display | Sora 800, tracking -0.03em | Page and section headings, scores |
| Display | Sora 600 | Buttons, as on Capzy's site |
| Text | Instrument Sans | Everything else |
| Record | IBM Plex Mono | Company numbers and registered names: data from the register, set as a record |

The type scale is fixed (0.75 / 0.8125 / 0.9375 / 1.125 / 1.375 / 1.75 rem), not fluid: a
tool is read at one size. Numbers are tabular everywhere. Prose is capped at `--measure`.

## Colour

Restrained, with the colour doing jobs:

- **Ink** `#012c1c` is the shell (top bar) and the primary text.
- **Lime** `#a1f400` marks the one thing selected or the one primary action. It is only
  ever a fill behind ink text, never text on a light ground.
- **Paper** `#f7f5f0` is the ground, with white surfaces on it, exactly as on Capzy's
  site. Lines and quiet fills are Capzy's green-tinted neutrals (`#dde3e0`, `#eaeeec`).
- **Gold** `#e7a93b` means one thing: a company that already borrows.
- Three greens of falling strength stand for the three kinds of link: verified, care of,
  same address.

Tokens live in `src/app/globals.css`.

## The one distinctive idea

**The book, one mark per company.** A practice's clients are drawn as a field of small
plates grouped by sector, gold where the company already borrows. It is the model made
visible, and each mark opens the company's record, so the picture is also the evidence.
Highlighting (in Capzy's industries, already borrowing, verified) dims the rest.

Everything else is deliberately standard: a top bar, a ranked list, a detail pane.

## Shapes

Primary buttons are lime pills with ink text. Fields are white with a 1px line and an
11px radius. Cards are white with a 16px radius and a 1px line; the sign-in card follows
Capzy's own (22px, soft shadow, no line).

## Layout

The front page is the choice of city: a plain table, each row a city. Inside a city it is
master and detail, like a mail client: the list stays put and scrolls on its own while
the pane changes. Under 900px it becomes one column, the list on the city page and the
dossier on its own.

Below the table of cities, the front page lists the cities that are described but not
run, each with a Run button for team members. A run shows as one white card above the
list: the steps the machine reports, the one under way, and a clock. It never shows more
certainty than it has.

The city menu in the top bar is the one overlay. It drops from its button and grows from
that corner; on a phone it hangs from the bar and spans it. Closed, it is out of reach of
the pointer and the keyboard as well as the eye. Escape closes it and returns focus.

## Motion

Motion shows state and nothing else. Nothing animates on page load, and moving between
practices is instant because it is done dozens of times.

| What | How |
| --- | --- |
| Buttons | `scale(0.97)` on press, 160ms, `--ease-out` |
| Hover | Background colour, 150ms, behind `@media (hover: hover) and (pointer: fine)` |
| "Copied" | The two labels cross-fade with 2px of blur and 4px of travel, 150ms |
| Highlighting the book | Opacity, 150ms |
| City menu | Opacity and `scale(0.97)` from the button's corner, 150ms, `--ease-out`; opacity only under reduced motion |
| A run in progress | The step under way turns (900ms, linear); done steps fill. No bar and no percentage: the page does not know how much is left. Static under reduced motion |
| Team changes | Applied at once and undone if the database refuses; no animation |
| Loading | Skeleton blocks shaped like the content; a slow pulse, off under reduced motion |

Transitions name their properties (never `all`), and movement is removed under
`prefers-reduced-motion`.

## Rules worth keeping

- A selected row is a full tint, not a stripe down one side.
- Icons are authored SVG in one stroke weight, not text glyphs.
- No modal anywhere. No card inside a card.
- Registered names appear exactly as registered wherever they are shown as a fact; the
  readable form is for prose and drafts.
- Dates are absolute. Counts agree with their nouns.

## Checking

`npx impeccable detect http://localhost:3000/liverpool` runs clean on the overview, a
dossier, the method page and sign-in, at desktop and phone widths. Two exceptions are
recorded in `.impeccable/config.json`, both because the brand is the client's: the text
face (Instrument Sans) and the paper ground, which the detector reads as a default cream.
