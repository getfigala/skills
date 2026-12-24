---
name: plain-writing
description: Write or edit text that people will read, so that it is clear, specific and sounds like its author instead of a language model, in English, Hungarian, German or any other language. Use this whenever the user asks for website copy, button and error texts, a README, documentation, release notes, a blog post, an email, a product description or a translation, says "make it sound human", "less AI", "simplify this", "shorten this", or when you are about to write more than two sentences for the interface of an app. Also use it to check a finished text. It keeps every fact, number and link.
license: MIT
---

# Plain writing

Readers do not mind that a tool helped. They mind text that says little, says it three times, and could be about anything. So say something definite, in the words that this
author would use, and then stop.

This skill makes no promise about "AI detectors": they are unreliable in both directions, and writing for them makes the text worse. If the text goes to a place that forbids
generated text, tell the user, and offer notes instead of a finished text.

## 1. Before writing

- **Who reads it, and what do they do next?** If you cannot tell, ask one question. For an interface the answer is almost always "they want to get on with it".
- **Collect the facts**, with numbers, names, dates and limits. If there are no facts, better wording will not help: ask for them, or write less. Never fill the gap with a claim.
- **Find the voice.** Read two or three texts of the same author or product: how long are the sentences, do they say "we", are they dry or warm, formal or informal address? Follow that,
  also where it is not your taste. If there is none, write like a knowledgeable colleague explains something across a table.

## 2. Writing

1. **The answer first.** The first sentence carries the news, the decision or the instruction. No warm-up, no "In today's world", no announcement of what the text will do.
2. **Name the thing.** "The export takes up to ten minutes" instead of "Exports may take some time". A number, a name or an example in every paragraph, or ask whether the paragraph is needed.
3. **Verbs and people.** "We delete backups after 30 days", not "Backup retention is limited to a period of 30 days".
4. **Say what it is.** Leave out the figure "not just X, but Y" and its relatives: state Y. If the reader really believes X, one plain correction is fine.
5. **One word for one thing.** If it is a "project" in the menu, it is a "project" everywhere. Do not change words for the sake of variety.
6. **No inflation.** Cut seamless, robust, powerful, effortless, comprehensive, cutting-edge, unlock, elevate, leverage, and sentences about how important the topic is. If the claim matters, give the evidence.
7. **Do not add a third.** Models like groups of three. List as many things as there are.
8. **Vary the shape** because the content varies: a short sentence for the point, a longer one for a connection. A row of short fragments for drama. Like this. Is a habit, not a style.
9. **Structure only when it helps.** Steps get numbers, things to compare get a table, reasons get sentences. Not every point needs a bold label and a colon. Headings in sentence case, telling the point.
10. **Stop at the end.** No summary of what was just said, no "In conclusion", no closing offer.

**Interface texts**

- Button: a verb and its object, the same words as in the title of the dialog. "Delete project", not "OK" or "Yes".
- Error: what happened, what it means for them, what to do now. "The card was declined. Nothing was charged. Try another card or ask your bank." No "Oops", no blame, no code without a sentence.
- Empty state: what will be here, and the first step. Confirmation: what cannot be undone, with the name of the thing.
- Leave room: German and Hungarian labels are often a third longer than English ones. Never build sentences from pieces in code, because word order and endings differ.

## 3. Other languages

Write in the language, do not translate the English sentence. Read [references/languages.md](references/languages.md) before writing Hungarian or German: forms of address, quotation marks, numbers, and the phrases
that give a translated text away. For other languages apply the same questions: which form of address, which quotation marks, which decimal sign, which English turns of phrase does nobody say here?

## 4. Editing someone's text

The author's meaning outranks your taste. Keep every fact, number, name, link and quotation, and also the careful words ("about", "probably", "in our test"), because they carry meaning. Keep good
sentences exactly as they are. Change the least that makes it clear. If something looks wrong, do not correct it silently: say so.

## 5. Check

`<skill>` is the folder of this file; Node 20 or later, nothing to install, nothing leaves the computer.

```bash
node <skill>/scripts/check-text.mjs text.md                       # finds the language by itself, or: --lang hu
node <skill>/scripts/check-text.mjs new.md --original old.md      # also: which numbers, links, names and code were lost or added
```

It marks places to look at: stock phrases, "not X but Y", long dashes, groups of three, repeated openings, mixed forms of address, wrong quotation marks, very long sentences. It is a list for your judgement, not a score:
keep what is right in its place. Anything under **lost** or **added** after an edit has to be explained or put back.

Then read the text once more as the reader. Could a competitor put the same sentence on its page? Then it says nothing yet. Is there a sentence that nobody would miss? Take it out.

Hand over the text itself first, and after it, briefly, what you were not sure about: facts that you could not check, and places where you chose for the author.
