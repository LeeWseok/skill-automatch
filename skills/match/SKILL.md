---
name: match
description: Find the skill that best fits what you are working on. Uses an installed skill if one fits; otherwise searches about 74,000 public skills and suggests the best ones without installing anything.
argument-hint: "[what you need]"
disable-model-invocation: true
---
The skill-automatch hook already ran the match and put its result in your context between `ROOM-STATUS` and `END-ROOM-STATUS`.

1. Tell the user the result in a few lines: what was applied (or that nothing was), and any close or weak matches.
2. If the block contains a `catalog search` line, do what it says right away: run the skill-automatch:find-skill skill and show the results. Present every result as an unreviewed suggestion with its source repository. Never install a skill or plugin; installing is the user's decision.

If there is no `ROOM-STATUS` block in your context, reply: "skill-automatch's hook did not run, so nothing was matched. Check that Node.js 18+ is on PATH and the plugin is enabled."
