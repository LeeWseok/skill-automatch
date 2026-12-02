# skill-automatch

English · [한국어](README.ko.md)

**Find the right agent skill for what you are doing, without searching for it.**

There are tens of thousands of agent skills on GitHub (slide builders, code reviewers, TDD coaches, MCP server kits, contract checkers …) and you rarely know which one exists for the task in front of you. skill-automatch is a Claude Code plugin that watches for the start of a new piece of work, searches an offline catalog of **73,704 public skills from 4,998 GitHub repositories with 100+ stars**, and tells you in one line when a skill clearly fits, in your language. It never installs anything.

![After an English MCP-server request, a Korean debugging request and a Japanese landing-page request, skill-automatch shows mcp-builder, debugging-and-error-recovery and landing-page in one line each, in the user's language](docs/demo.png)

<sub>Skills that v0.4 picked for three conversations in the simulation below, shown in the plugin's notice format; the work in between is left out.</sub>

- **Context, not keywords.** The model you are already running reads the whole conversation and writes the search. "Preciso apresentar os resultados do trimestre para a diretoria na sexta" (I have to present the quarter's results to the board on Friday) found a presentation-deck skill in all 3 runs; no trigger phrase is needed.
- **Any language.** Tested with Korean, English, Japanese, Chinese, Spanish, German, French, Portuguese and Italian conversations.
- **Offline, no extra model.** The catalog ships with the plugin (13.7 MB, gzipped). No API key, no network call. The search runs in the model you already use and added about 1.6 cents per work conversation in our runs.
- **Quiet.** Small talk, thanks and quick answers are skipped. At most one suggestion per task and three searches per session.
- **Safe by default.** Suggestions are links pinned to the commit that was indexed, with the repository's stars (and its license in `/match`). Nothing is downloaded, installed or run. Skills you already have are used instead of suggested.

## Install

Requires Claude Code and Node.js 18 or newer on `PATH` (macOS, Linux or Windows).

```sh
claude plugin marketplace add LeeWseok/skill-automatch
claude plugin install skill-automatch@skill-automatch
```

Restart Claude Code. To try it for one session without installing: `claude --plugin-dir /path/to/skill-automatch`.

## Use

Just work. When a message starts a new task, Claude runs a quick catalog search as its first step. If a skill fits, you see one line after Claude's reply, like `Stop says: skill-automatch: a public skill that may fit this task: …`.

| Command | What it does |
|---|---|
| `/match [what you need]` | Shows up to three matching skills right now, each with an install command you can run yourself after reviewing it. Uses an installed skill if one fits better. |
| `/room` | Shows what skill-automatch is doing in this session. `/room cap off` turns suggestions off for the session. |

To install a suggested skill, open its link, read its `SKILL.md` and any scripts, then copy the folder into `~/.claude/skills/`. `/match` prints a ready-made `git` command for that.

## How it works

1. **Nudge (hook, about 50 tokens).** A `UserPromptSubmit` hook adds one line asking Claude to run the `find-skill` skill first when a message starts new work. Claude decides; it skips small talk and follow-ups.
2. **Search (offline).** Claude writes 3 to 6 English keywords for the kind of work ("debugging root cause", not "payment page blank screen") and runs `find.js`, a BM25 search over the skill names, descriptions and headings, with a small bonus for well-starred repositories. Five candidates come back.
3. **Pick.** Claude records the one result that fits the kind of work, or none (`find.js --pick n --lang xx`), and carries on with your task.
4. **Show (Stop hook).** When Claude finishes its reply, a `Stop` hook shows you the picked skill in one line, in your language (9 languages, English otherwise). Claude does not have to remember to mention it at the end of a long task, and it is never asked to repeat itself.

The catalog was built on 2026-12-01 from GitHub search (topics such as `agent-skills` and `claude-skills`, and READMEs that mention `SKILL.md`), keeping repositories with 100+ stars pushed in the last 12 months. Each `SKILL.md` was read as text (never run). Copies of the same skill were merged into the most-starred copy; translations, dot-folder copies (`.claude/`, `.cursor/` …) and test fixtures were dropped. Skills without a license GitHub can detect are listed as "license not stated". Maintainers rebuild it with `tools/catalog/crawl.js` and `build-index.js`.

## Measured results

Measured on 2026-12-01 with real Claude Code sessions (sonnet), each in a fresh config folder (no memory, no extra skills), with the files a task refers to placed in the working folder and up to 12 turns. Conversations cover 38 kinds of work in 9 languages, plus 8 small-talk messages. Each suggestion was judged blind, separately, by a Sonnet and an Opus judge ("does this skill clearly help with the latest request?"). As a check on the judges, 51 suggestions paired with the wrong conversation were all rejected by both.

| | v0.4 | v0.3.3 | plugin off |
|---|---|---|---|
| **Set E** (written after all changes, never used for tuning; 1 run) — work conversations with a fitting skill | **32 / 38** | 22 / 38 | not run |
| **Set D** (also used while tuning v0.4; 3 runs, mean and range) | **32.3 / 38** (31–34) | 26.0 / 38 (25–27) | 1 / 38 |
| Suggestions both judges agreed fit (D and E) | 136 / 140 | 100 / 100 | 1 / 1 |
| Small talk with a suggestion or a search | **0 / 32** | 0 / 32 | 0 / 8 |
| Average cost of a work conversation (set D) | $0.065 | $0.063 | $0.049 |
| Median time of a work conversation (set D) | 24.4 s | 22.4 s | 17.6 s |

Per kind of work, v0.4 did better than v0.3.3 in 11 of the 38 situations on set E and worse in 1 (sign test p = 0.006); on set D, 16 better and 2 worse (p = 0.001). The four picks the judges rejected were a CV-tailoring skill for a CV rewrite (twice), a skill that uses a Notion MCP server when the user wanted to build one, and a copywriting skill for a newsletter (one judge of two). "Plugin off" finds a fitting skill only when Claude happens to use one it already has. Against it, v0.4 costs about $0.016 more per work conversation (one search, one pick and their output), about 2 cents per additional fitting suggestion; small talk costs the same.

Still weak, with at most 1 fitting suggestion in 4 runs (sets D and E together): turning notes into meeting minutes (0 of 4), pull request text when there is no repository to read (1 of 4), reviewing a diff (1 of 4: the English request never searched, the Japanese one did), scraping a careers page into a CSV (1 of 4: same pattern, the Korean shopping-site request worked) and rewriting a CV (1 of 4: two picks were the rejected CV-tailoring skill). Apart from the CV picks, Claude did these tasks straight away without searching first. Scripts, conversation sets and the judge: [bench/sim/](bench/sim/) (`run2.js`, `judge2.js`, `report2.js`, `situations-d.json`, `situations-e.json`).

## Use it with other agents

`find.js` is plain Node.js with no dependencies, so any agent that can run a shell command can use the catalog. Clone this repository and add a rule like this to your agent's instructions (for example `AGENTS.md` for Codex, or a Cursor rule):

```text
When a message starts a new piece of work, first run
node /path/to/skill-automatch/skills/find-skill/find.js "<3-6 English keywords for the kind of work>"
If one result clearly fits, tell the user in one line (name, repository, stars, link; not reviewed, nothing installed). Never install it yourself.
```

Only Claude Code was measured; the rule above has not been tested with other agents.

## Safety and privacy

- **Nothing is installed or fetched.** Suggestions are links. skill-automatch never downloads, installs or runs a suggested skill, and tells Claude never to fetch or follow its instructions.
- **Unreviewed means unreviewed.** Catalog skills are third-party code and text. Stars are a popularity signal, not a security review. Read a skill before you install it.
- **No network, no `eval`, no external commands in the hooks.** The hooks read Claude Code's transcript and plugin files and write only to the plugin data folder.
- **No prompt storage.** The per-session profile holds labels and counters only. Profiles older than 30 days are deleted.
- **Fail-open.** Every hook exits 0 with a short timeout. If Node is missing or a hook fails, your prompt goes through unchanged.

## Settings

Optional `config.json` in the plugin data folder (`~/.claude/plugins/data/<plugin id>/`):

| Key | Default | Meaning |
|---|---|---|
| `public_suggestions` | `true` | Catalog suggestions on or off |
| `max_searches` | `3` | Searches per session before the hook stops asking |
| `public_mode` | `"model"` | `"model"`: Claude writes the search (above). `"notice"`: older keyword match on your prompt, shown only to you |
| `capabilities` | `true` | Hints for installed and reviewed capability skills |

## Also included: session efficiency rules

skill-automatch also works out what a session is for from its first prompts and applies one or two short, whitelisted rules: "lean code" for coding sessions, "results first" for data, "concise replies" for research, nothing for writing. In a 70-run benchmark (sonnet, 5 runs per cell) the coding card cut lines changed on a feature task from 35 to 16 and output tokens by 4 to 26% across tasks, with overall cost 3% lower. Details: [docs/benchmarks/2026-12-01-sonnet.md](docs/benchmarks/2026-12-01-sonnet.md). `/room` shows and changes these rules; `/room off` turns them off.

## Limits

- Claude sometimes skips the search when a task looks quick to it, such as tidying meeting notes, reviewing a short diff or writing a PR description (see above). `/match` still works for those.
- Suggestions are only as good as the skill's own description. A skill with a vague description is hard to find.
- The catalog is a snapshot (2026-12-01). New skills appear only after a rebuild.
- Each search adds one short tool call and its output to the conversation.

## Development

```sh
npm test                 # unit and hook tests, no network
claude plugin validate .
```

Design notes and the decisions behind them: [docs/DESIGN.md](docs/DESIGN.md). Simulation scripts: [bench/sim/](bench/sim/).

Built with Claude Code. The design decisions, review and measurements are by the maintainer; the commits record who did what.

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Catalog entries link to and briefly quote third-party skills; each keeps its own license.
