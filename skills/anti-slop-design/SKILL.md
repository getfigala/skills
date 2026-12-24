---
name: anti-slop-design
description: Design or restyle a web page, app screen, landing page, dashboard or component so that it has a look of its own and does not read as AI-generated, then check it in a real browser before showing it. Use this whenever the user asks for UI, a page, a site, a redesign, "make it look good", "make it look professional", "it looks generic / like AI / like a template", or when you are about to write HTML, CSS, Tailwind or a React/Vue/Svelte component that people will see, even if design is not mentioned. Also use it to extend an existing design system without breaking it.
license: MIT
---

# Anti-slop design

Pages written by a model are usually correct and forgettable: a badge, a big centred heading with one coloured word, two
buttons, three cards with icons, a purple gradient. People recognise the pattern in a second and trust the product less.
The fix has two halves. Decide what this page is before you write CSS, and look at the result in a browser before you say
it is done. Both halves are short. Do not skip the second one: most visible defects (overflow on a phone, unreadable grey
text, a button that wraps) cannot be seen in the code.

## 1. Find out what is already there

Look before you design. Search the project for a design system: CSS variables, a Tailwind theme, a tokens file, a
component folder, Storybook, a brand page, existing screens.

- **There is one:** you are a guest in it. Use its tokens, components, spacing and radius, and match the screens next to
  yours. Do not add a font, a colour or a shadow of your own; new layout rules are fine if they use its values. Where it lacks
  something (no hover style, small tap targets), do your part right with its nearest value, leave the other screens alone, and tell the
  user. Go to step 3, then 4. Skip step 2.
- **There is none, or the user wants a new look:** go to step 2.

## 2. Make four decisions before any CSS

Write them down as a short comment at the top of the stylesheet, so that later edits (yours or anyone's) follow them.

1. **Subject.** What is this about, for whom, and what does the visitor want to do in the first ten seconds? Take the
   design's material from there: the tools, documents, colours, shapes and words of that trade. A bakery's price board, a
   train timetable, a lab report and a climbing topo are four different pages. If your idea would fit any other company
   by swapping the logo, it is not an idea yet.
2. **One picture.** The largest thing on the first screen should show the product doing its job, or the real content: the
   actual schedule, the actual chart, the actual table with believable rows. Build it in HTML, CSS or SVG. If the honest
   answer is "there is nothing to show", a strong typographic page beats a stock illustration.
3. **Type.** One family used well is enough: two at most. Choose by the subject's character, and name the reason. Set four
   sizes, not nine. Fonts from another company's server slow the page and tell that company who visits: put the font file next to the
   page, or use a good system stack. Large text gets tighter tracking and a line-height near 1.05-1.15; body text is 16-18px, line-height
   1.5-1.65, at most about 70 characters a line.
4. **Colour.** One ground, one ink, one accent that marks the thing to press or notice, and neutrals that lean slightly
   toward the ground. Pick the hue from the subject. Decide the light and dark grounds separately.

A dark theme is worth building when the product has one, when people use it at night or for hours, or when the user asks. A landing page does
not need it.

If the user asked for ideas, offer two or three clearly different directions in a sentence each, not three shades of the same one. If they
asked for the page, choose, build it, and name the idea in your message, so that they can turn it down.

## 3. Build it, with this floor

These are the things that make a page read as generated. Each one can be right in some design; used by default, together,
they are the giveaway. If you break one, have a reason from step 2.

**Layout**
- No badge or small uppercase label above every heading. One per page is plenty.
- No row of three equal cards with an icon, a two-word title and a grey sentence. Ask what the three things are: a list, a
  table, a sequence, a comparison or one sentence usually says it better.
- Do not centre everything. Text people read is left-aligned. Centre a short line when there is a reason.
- Sections should differ in structure, not repeat one template with the picture on the other side.
- No card inside a card inside a card. Group with space and alignment first, a border second, a filled box last.

**Surface**
- One radius scale, and small: 4-12px for controls and panels. Pill shapes are for tags and toggles, not for every button.
- No glass blur, glow, gradient text, gradient blobs or grid background unless the subject asks for it.
- One shadow style, used only where something floats. A panel lying on the page needs none.
- No emoji as icons. Use one icon set at one stroke width, or no icon. An icon that says nothing new is noise.
- Purple-to-blue gradients, dark navy with neon, and cream with terracotta and a serif are the current defaults of
  generated pages. Arrive at a palette from the subject and you will not land on them by accident.

**Words**
- The heading says what it is or does. "Invoices from your bank feed, matched overnight" beats "Finance, reimagined".
- Buttons say what happens: "Create invoice", not "Get started" three times.
- No invented numbers, customers, logos, reviews or awards. Where the real thing is missing, leave it out or write
  "example" next to it, and tell the user.
- A picture of the product also claims what the product does. List for the user what you assumed (statuses, uploads, who gets which mail).
- Never show success for something that did not happen. While there is no backend, a button says that it is not connected yet, or it is not there.
  A link whose address you do not know gets one obvious placeholder, named in your message.
- Look at the user's own facts too. Dates that cannot be right and prices that can be read in two ways go into your message, not silently into the page.

**States and people**
- Hover, focus-visible, active, disabled, loading, empty and error states exist for everything you can press or fill in.
  An empty state says what will appear here and gives the first step.
- Contrast is at least 4.5:1 for text and 3:1 for large text and for the edges of controls. Light grey on white fails.
- Tap targets are at least 44px on touch screens (24px is the hard minimum).
- Motion is short (150-250 ms for controls), changes `transform` and `opacity`, and stops under `prefers-reduced-motion`.
  Content is visible without waiting for a scroll animation.
- Real content is longer than sample content. Try the long name, the German label, the empty list and 200 rows.

**Tailwind and component kits:** the default theme of a kit is what everybody has. Set the project's own font, radius,
neutral ramp and accent in the theme first, then use the components. Do not leave `indigo-600`, `rounded-2xl` and
`shadow-xl` as they come.

## 4. Look at it

Run the checker on the running page. It needs Node 20.10 or later and an installed Chrome, Chromium or Edge; it installs
nothing and sends nothing anywhere. `<skill>` is the folder of this file.

```bash
node <skill>/scripts/check-ui.mjs http://localhost:3000
node <skill>/scripts/check-ui.mjs ./index.html --widths 1440,390 --dark          # --dark only if there is a dark theme
node <skill>/scripts/check-ui.mjs ./billing.html --click "#cancel" --click "#confirm"   # what opens after a click
```

It writes a screenshot per width (into a temporary folder, or `--out`) and prints two lists: **defects** (sideways scroll on a phone, text at the edge
of the window, contrast below the minimum, tiny tap targets, missing alt text or labels, clipped text, console errors) and **habits** (pill buttons,
gradient text, blur, glow, too many font sizes or radii, label-above-heading repeated, equal card rows, emoji as icons).

It sees the page as it opens. So run it with `--click` for each menu, dialog and error state that you built, and try sliders, forms and keyboard use yourself.

Then do the part a script cannot do: **open the screenshots and look at them**, the phone one first. Ask:

- What is the one thing I would remember? If nothing, the picture from step 2 is too small or too generic.
- Cover the logo. Could this be any other company?
- Is there a hole, a lonely last card, a heading that breaks after one word, a button that wraps, text on a busy ground?
- Does it match the screens around it, if this is an existing product?

Fix every defect. For each habit, either change it or keep it with the reason. Run the checker once more. If no browser is available, say so
plainly and give the user the command, rather than claiming that the page was checked.

## 5. Hand it over

Tell the user in a few lines: the idea and where it came from (or that you followed the existing system), what you checked (widths, states, how
many defects remain), what you assumed about the product, and what is still a sample or a placeholder. Show the screenshots if you can.

## Reference

Read [references/directions.md](references/directions.md) when you have to invent a direction and no idea has come from the subject after a
minute, or the one you have could be used for any other company. It has a method for getting from a subject to a layout, with worked examples.
