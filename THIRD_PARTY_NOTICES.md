# Third-party notices

skill-automatch contains no code or text copied from other projects. Its rule cards (`rules/*.md`) were written for this project in its own words. The projects below inspired some of the cards, and `whitelist.json` points to them at a reviewed commit so users can install the originals themselves.

| Card | Inspired by | License | Reviewed commit |
|---|---|---|---|
| `lean-code` | [ponytail](https://github.com/DietrichGebert/ponytail) by Dietrich Gebert | MIT | `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10` |
| `concise` | [caveman](https://github.com/JuliusBrussee/caveman) by Julius Brussee | Apache-2.0 (since 3.0.0) | `41d4d9afb04a62a4ced3285326998b44895493b1` |
| `results-first` | none | - | - |

"Caveman" is a trademark of Julius Brussee. skill-automatch is not affiliated with or endorsed by either project, and does not use their names for its own cards.

skill-automatch never installs these projects. When one is already installed, skill-automatch uses it instead of its own card (see README).

If a future version copies any text or code from these projects, the original copyright notice and license (for Apache-2.0, the full license text and any NOTICE content) must be added here.

## Skill catalog

`catalog/index.json.gz` lists public skills found on GitHub. For each skill it stores the skill's name, repository, path, the commit that was read, the repository's star count and license as reported by GitHub, the first 160 characters of the skill's description, and search terms taken from its name, description and headings. The descriptions are the skill authors' own words and remain under their own licenses; skills whose repository has no license GitHub can detect are marked "license not stated". No skill code or full skill text is included.

Skill authors who want their skill removed from the catalog can open an issue in this repository; it is added to `catalog/exclude.txt` and dropped from the next build.
