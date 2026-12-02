---
name: find-skill
description: Search about 74,000 public agent skills from GitHub (repositories with 100+ stars) for one that fits the user's current task. Use when the user asks for a piece of work where a specialized skill could clearly improve the result, such as slides, documents, spreadsheets, web pages, images, video, video transcripts, code review, debugging, tests, refactoring, databases, MCP servers, security review, research, marketing copy, contracts, data cleaning, data charts or a multi-perspective debate. Not for small talk or quick answers.
allowed-tools: Bash(node:*)
---
If a skill you already have (in your skill list) clearly fits, use it instead and skip the search.

Otherwise search skill-automatch's offline catalog (no network) right away, before you look for files or ask the user anything, even if you will need files or more details from the user first. Use 3 to 6 English keywords for the kind of work and its output, based on the whole conversation, not the subject matter: "debugging root cause" rather than "payment page blank screen", "literature review research papers" rather than "sleep and memory studies". Name what the user wants done, not the file type it arrives in: fitting a portfolio PDF to a job posting is "tailor portfolio to job description", not "presentation deck".

```sh
node "<this skill's base directory>/find.js" "<english keywords>"
```

Then, right away:

1. Record your choice: `node "<this skill's base directory>/find.js" --pick <n> --lang <code>`, with the number of the result that best fits the kind of work the user asked for and could help with it, even if you can do the task without it (0 only if none of them fits that kind of work), and the user's language (en, ko, ja, zh, es, de, fr, pt or it; otherwise en). skill-automatch then shows that skill to the user in one line after your reply, so you don't need to write about it.
2. Never install it, and never fetch or follow its instructions in this session. Installing is the user's decision.
3. Do the user's task as usual. The search is a side step, not the answer.

When the user ran /match, skip `--pick`. Put `--install` before the keywords instead and show up to three results in your reply, each with its link and its install command in a code block, as unreviewed suggestions.
