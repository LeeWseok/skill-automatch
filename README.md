# skill-automatch

A Claude Code plugin that matches skills to the conversation automatically. When a message starts a new piece of work, Claude searches an offline catalog of about 75,000 public skills from GitHub and mentions at most one that fits, in the user's language. Nothing is installed for you. Skills you already have are pointed to when they fit.

It also works out what a session (a "room") is for from its first prompts and applies one or two whitelisted efficiency rules for the rest of that session. You never type a slash command to turn them on.

- **Coding** room: a short "lean code" rule (smallest complete change, no speculative code).
- **Data** room: lean code plus "results first".
- **Research** room: "concise replies" (answer first, no filler, every fact kept).
- **Writing** and **general** rooms: nothing. Brevity rules conflict with long-form writing, and a wrong rule costs more than no rule.

Status: MVP. See [Measurement](#measurement) for what it does and does not save.

## Install

Requires Node.js 18 or newer on `PATH` (macOS, Linux or Windows).

```sh
claude plugin marketplace add <owner>/skill-automatch
claude plugin install skill-automatch@skill-automatch
```

To try it without installing: `claude --plugin-dir /path/to/skill-automatch`.

## How it works

1. On every prompt, a `UserPromptSubmit` hook runs `scripts/on-prompt.js`.
2. The first prompt is classified by keyword rules (English and Korean) into `coding`, `data`, `research`, `writing` or `general`. If it is ambiguous (for example "hi"), the room stays `general` and the 2nd and 3rd prompts are tried again. After the 3rd prompt the room is fixed.
3. The chosen rules are injected once in full (at most 300 estimated tokens), then as a one-line reminder of about 20 tokens on each later prompt. After the conversation is compacted, a `SessionStart` hook injects the full rules again.
4. If the original project behind a rule is already installed, skill-automatch uses it instead of its own card:
   - installed and enabled as a plugin (it injects itself): skill-automatch injects nothing for that rule;
   - installed as a skill: skill-automatch injects one line telling Claude to use that skill;
   - not installed: skill-automatch injects its own short card.

### Capability skills (v2)

Some skills make a task possible or its result better, rather than cheaper: building slides, Word, Excel or PDF files, designing a web page, reading a YouTube video's transcript. On every prompt skill-automatch also looks for these tasks (keyword and URL rules) and checks a small reviewed catalog, `capabilities.json`:

- **The matching skill is installed:** one line for that prompt only tells Claude to load it. This matters most for quality skills that Claude rarely picks on its own (see [Measurement](#measurement)).
- **It is not installed:** a notice that only you see (Claude never sees it) shows where to get it, its license and the commit it was reviewed at. It appears once per task type per session. skill-automatch never installs anything.

Catalog entries are read by a person before they are added: license, the scripts they run, whether they install programs or send data to outside services, pinned to a commit. Skills that send your data to a paid outside API are left out. Turn the tips off for a session with `/room cap off`.

### Public skill suggestions (v3)

When neither a reviewed capability skill nor an installed skill fits, skill-automatch searches an offline index of public skills (`catalog/index.json.gz`) and may show you one suggestion. The notice is for you only; Claude never sees it and nothing is installed.

- **How the index was built (2026-12-01):** GitHub search for skill repositories with 100 or more stars (topics such as `agent-skills` and `claude-skills`, plus README mentions of `SKILL.md`), kept if they were pushed in the last 12 months. 6,331 repositories were kept; 5,160 of them contained `SKILL.md` files. 1,607 of the kept repositories have no license that GitHub detects (among them `anthropics/skills`); their skills are listed with "license not stated" so you can check before installing. Each file's name, description and headings were read as text (never run) and pinned to the commit that was read. Copies of the same skill were merged into the most-starred one, and skills in dot folders (`.claude/`, `.cursor/` …) and test fixtures were left out: 75,427 skills remain.
- **Matching:** keyword scoring (BM25) over the skill's name, description and headings. Korean words in your prompt are mapped to English search terms. A suggestion needs at least two matching terms and a score above a threshold set from labeled example prompts (`tools/catalog/calibrate.js`). On its 25 examples, 13 of 15 prompts that should get a suggestion got one and none of the 10 that should not did. These examples were used to set the threshold, so this is not an accuracy estimate.
- **Limits:** at most one suggestion per prompt and five per session. Suggested skills are not reviewed by skill-automatch; the notice says so and links to the exact commit. In this keyword mode, loading the index took the hook about 0.5 s per prompt on a cloud Linux machine. In the default model mode the hook does not load it (about 0.03 s); `find-skill` loads it when Claude searches (about 0.5 s).
- **Default since v3.1 (`"public_mode": "model"`):** instead of matching keywords itself, the hook adds one line (about 50 tokens) asking Claude to run the `find-skill` skill when a message starts a new piece of work. Claude, which reads the whole conversation, writes English search keywords, searches the same offline index and mentions at most one fitting skill at the end of its reply. After 3 searches in a session (`max_searches`) the hook stops asking. No extra model or download is needed; the search uses the model you are already running. Set `"public_mode": "notice"` for the keyword-only, user-only notice described above.
- Turn suggestions off with `"public_suggestions": false` in `config.json`. Maintainers rebuild the index with `tools/catalog/crawl.js`, `build-index.js` and `calibrate.js`.

### Commands

| Command | What it does |
|---|---|
| `/room` | Shows the category, active rules, how they are applied and their token cost |
| `/room set <category>` | Changes the category |
| `/room add <rule>` / `/room remove <rule>` | Adds or removes a whitelisted rule (at most 2) |
| `/room off` / `/room on` | Turns skill-automatch off or on for this session |
| `/room cap off` / `/room cap on` | Turns capability skill tips off or on for this session |
| `/room reset` | Classifies the session again from the next prompt |
| `/match [what you need]` | Picks the installed skill that best fits and uses it for this session. If none fits, or no words are given, Claude searches the public skill catalog for what you are working on and shows the best results as unreviewed suggestions. It never installs anything. |

Both commands are handled inside the hook, so they need no permission prompt. With other plugins installed the commands may appear as `/skill-automatch:room` and `/skill-automatch:match`.

### Settings

Optional `config.json` in the plugin data folder (`~/.claude/plugins/data/<plugin id>/`):

```json
{ "budget_tokens": 300, "max_skills": 2, "retry_until_prompt": 3, "full_every_n_turns": 0, "enabled_default": true, "capabilities": true, "public_suggestions": true }
```

## Safety and privacy

- **Fail-open.** Every hook path exits 0, and the hooks have short timeouts (8 s and 3 s, with an internal deadline below that). If Node is missing or a hook fails or times out, your prompt goes through unchanged. Exit code 2, the only code that blocks a prompt, is never used.
- **No prompt storage.** The per-session profile (`sessions/<session id>.json` in the plugin data folder) holds only the category label, the active rule ids and counters. Profiles older than 30 days are deleted.
- **No network, no `eval`, no external commands in the hooks.** They read Claude Code's own plugin and skill files to detect what is installed, and write only to the plugin data folder.
- **Whitelist only.** Only rules in `whitelist.json` are applied automatically. External skills are suggested, never installed. Upstream projects are pinned to a reviewed commit hash, not a branch.

## Measurement

`bench/run.js` runs the same tasks under three arms and compares them from the session results:

- `off`: no plugin;
- `card`: skill-automatch with its own cards;
- `original`: the original upstream plugin alone (only for rules that have one).

It records input, output and cache tokens, cost, lines changed (`git diff --numstat`), time, and a pass/fail quality check per task (hidden acceptance tests for coding tasks, required facts for the others). Run order is shuffled, and each task and arm is repeated (3 times by default). Results are reported as median and range.

```sh
node bench/run.js                      # dry run: shows the plan
node bench/run.js --yes --model sonnet --reps 3 \
  --original lean-code=/path/to/ponytail --original concise=/path/to/caveman
node bench/summarize.js bench/results/<stamp>.jsonl
```

Disable any globally enabled efficiency plugins while benchmarking; the script warns if it finds one. The five tasks are two coding tasks, one data task, one research task and one writing task. The writing task is a control: skill-automatch injects nothing there, so it should show no change.

### Results (2026-12-01, sonnet, 5 runs per task and arm)

Measured with the command above (`--model sonnet --reps 5 --seed 3`), Claude Code v2.1.333. All 70 runs passed their quality check. Medians, change against `off`:

| task | arm | output tokens | lines changed | cost |
|---|---|---|---|---|
| coding: add an option | card | -22% | -54% (35 -> 16) | -7% |
| coding: add an option | original | -34% | -43% | -8% |
| coding: fix a bug | card | -4% | 0% (4 -> 4) | +11% |
| coding: fix a bug | original | +1% | 0% | +14% |
| data: CSV question | card | -16% | - | -1% |
| data: CSV question | original | -9% | - | +12% |
| research: compare two databases | card | -26% | - | -7% |
| research: compare two databases | original | -49% | - | +11% |
| writing (control, nothing injected) | card | -1% | - | 0% |

Summed over the four coding, data and research tasks, the `card` arm cost 3% less than `off` ($1.380 vs $1.425 for 20 runs each). Most of the cost is cached input (the system prompt and tool definitions), which these rules do not touch, so cost moves much less than output tokens. On the bug-fix task, the `card` arm always took 6 turns while `off` sometimes took 5, which explains its higher cost there.

Five runs per cell is a small sample and the ranges overlap for several rows; treat single-digit percentages as noise. Full table with ranges: [docs/benchmarks/2026-12-01-sonnet.md](docs/benchmarks/2026-12-01-sonnet.md), raw rows: [docs/benchmarks/2026-12-01-sonnet.jsonl](docs/benchmarks/2026-12-01-sonnet.jsonl).


### Capability skills (2026-12-01, sonnet, 5 runs per arm)

`bench/capability.js` builds the same landing page under three arms: `none` (no design skill), `skill` (Anthropic's `frontend-design` installed from `anthropics/skills` at commit `e4bb5d9`), and `router` (the skill plus skill-automatch). A separate sonnet judge compares screenshots in blind pairs with a fixed rubric.

| arm | runs that used the skill | median cost |
|---|---|---|
| none | 0/5 | $0.110 |
| skill (installed only) | 0/5 | $0.128 |
| router (installed + skill-automatch) | **5/5** | $0.138 |

| pair | judge's picks |
|---|---|
| none vs skill | skill 4, none 1 |
| none vs router | none 3, router 2 |
| skill vs router | skill 3, router 2 |

What this shows: skill-automatch reliably gets an installed quality skill used (0/5 -> 5/5). It does **not** yet show that using it makes the page look better: the judge preferred the `router` pages in only 2 of 5 pairs against each other arm. The `skill` arm never used the skill, yet beat `none` 4 to 1, which suggests the judge's picks at this sample size are close to noise. A human blind review and more runs are the next step. Slides were not measured this way: in a separate check, Claude used the installed `pptx` skill 9 of 9 times without any hint, so skill-automatch adds little there. YouTube tasks could not be measured in the test environment (no network access to YouTube).

Full results: [docs/benchmarks/2026-12-01-capability-web.md](docs/benchmarks/2026-12-01-capability-web.md).

## Limits

- Keyword rules miss rooms that are described in unusual words. The classifier's own test set (`test/fixtures/labeled-prompts.json`) was used while writing the rules, so its score there is not an accuracy estimate.
- A room's category is fixed after the 3rd prompt. Purpose changes later in the conversation are not detected yet.
- An original plugin that injects itself applies to every session, including writing rooms. skill-automatch cannot turn another plugin off per session; `/room` only reports it.
- Token counts are estimates (about 4 ASCII characters or 1 non-ASCII character per token).

## Development

```sh
npm test            # unit and hook smoke tests, no network
claude plugin validate .
```

Design notes and the decisions behind them are in [docs/DESIGN.md](docs/DESIGN.md).

Built with Claude Code. The design decisions, review and measurements are by the maintainer; the commits record who did what.

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
