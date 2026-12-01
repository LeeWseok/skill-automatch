---
name: room
description: Show or change this session's skill-automatch state (category, active efficiency rules). Arguments - set <category>, add|remove <skill>, off, on, reset.
argument-hint: "[set <category> | add <skill> | remove <skill> | off | on | reset]"
disable-model-invocation: true
---
The skill-automatch hook already handled this command and put its result in your context between `ROOM-STATUS` and `END-ROOM-STATUS`.

Reply with exactly the lines between those two markers, as a plain list, and nothing else. Do not run any tool.

If there is no `ROOM-STATUS` block in your context, reply: "skill-automatch's hook did not run, so nothing changed. Check that Node.js 18+ is on PATH and the plugin is enabled."
