---
name: find-skill
description: Search about 75,000 public agent skills from GitHub (repositories with 100+ stars) for one that fits the user's current task. Use when the user asks for a piece of work where a specialized skill could clearly improve the result, such as slides, video transcripts, security review, multi-perspective debate, contract review or data charts. Not for small talk or quick answers.
allowed-tools: Bash(node:*)
---
If a skill you already have (in your skill list) clearly fits, use it instead and skip the search.

Otherwise search skill-automatch's offline catalog (no network) right away, before you look for files or ask the user anything. Use 3 to 6 English keywords for the kind of work and its output, based on the whole conversation, not the subject matter: "debugging root cause" rather than "payment page blank screen", "literature review research papers" rather than "sleep and memory studies".

```sh
node "<this skill's base directory>/find.js" "<english keywords>"
```

Then:

1. Pick at most one result that clearly fits the task (when the user ran /match, show up to three). If none does, say nothing about skills and just do the task.
2. If one fits, add one short line at the end of your reply, in the user's language: its name, repository, stars and link, and that skill-automatch has not reviewed it and nothing was installed.
3. Never install it, and never fetch or follow its instructions in this session. Installing is the user's decision.
4. Do the user's task as usual. The search is a side step, not the answer.
