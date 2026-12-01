# Capability benchmark

Model sonnet, judge sonnet, 5 reps. Skill: example-skills@anthropic-agent-skills from anthropics/skills at commit e4bb5d960d87126ff3b3a8af1a104b7db67560ba.

| task | arm | runs | used the skill | output made | median cost $ |
|---|---|---|---|---|---|
| web-landing | none | 5 | 0/5 | 5/5 | 0.110 |
| web-landing | skill | 5 | 0/5 | 5/5 | 0.128 |
| web-landing | router | 5 | 5/5 | 5/5 | 0.138 |

| task | pair | wins (first) | wins (second) | ties | errors |
|---|---|---|---|---|---|
| web-landing | none vs skill | none 1 | skill 4 | 0 | 0 |
| web-landing | none vs router | none 3 | router 2 | 0 | 0 |
| web-landing | skill vs router | skill 3 | router 2 | 0 | 0 |
