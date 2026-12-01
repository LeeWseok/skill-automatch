---
name: match
description: Find the installed skill that best fits what you describe and use it for this session. If none fits, suggests unverified external candidates without installing anything.
argument-hint: "[what you need]"
disable-model-invocation: true
---
The skill-automatch hook already ran the match and put its result in your context between `ROOM-STATUS` and `END-ROOM-STATUS`.

1. Tell the user the result in a few lines: what was applied (or that nothing was), and any close or weak matches.
2. If the block contains an `external search` line, offer to run that exact command. Run it only if the user agrees. Present every result as an unverified suggestion with its source repository. Never install a skill or plugin; installing is the user's decision.

If there is no `ROOM-STATUS` block in your context, reply: "skill-automatch's hook did not run, so nothing was matched. Check that Node.js 18+ is on PATH and the plugin is enabled."
