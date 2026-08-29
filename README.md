# Folder Archaeologist

**Folder Archaeologist** is a portable, read-only local analysis tool for understanding a folder’s storage footprint and digital history. It recursively records file metadata, directory totals, age bands, naming patterns, empty folders, and duplicate groups; it then produces JSON, CSV, and self-contained HTML reports.

> **Safety boundary:** A scan never deletes, renames, moves, or modifies files. Optional duplicate detection reads files only to calculate SHA-256 hashes, using streams rather than loading whole files into memory. Symbolic links are not followed.

| Capability | Behavior |
|---|---|
| Recursive inventory | Records path, extension, bytes, and created/modified timestamps for ordinary files. |
| Storage history | Shows file-type distribution, directory totals, age bands, largest files, and oldest/newest files. |
| Duplicate detection | Groups files with the same streamed SHA-256 hash; it does not take cleanup action. |
| Portable reports | Writes JSON, CSV, and a self-contained HTML report to a chosen output folder. |
| Exclusions and progress | Supports repeatable glob-like exclusions and reports scan progress to the terminal. |

## Quick start

Install **Node.js 20+**. No third-party runtime dependency or hosted website is required.

```bash
pnpm install
pnpm scan -- ./path/to/folder --out reports/my-scan
```

The command prints a compact result object and writes `folder-archaeologist-report.json`, `folder-archaeologist-files.csv`, and `folder-archaeologist-report.html` to the output directory. The HTML report includes a local interactive file explorer that filters by extension and sorts embedded scanned-file rows by size, creation date, or type, plus a pie chart and text legend for file-type storage distribution. Hovering or keyboard-focusing a pie slice exposes its exact file count and total bytes. These features use only the report’s embedded data; they never rescan or change the selected folder.

## Local Windows and Linux use

The repository is a portable local app: use the CLI directly or host a completed HTML report on **localhost**. It is not a compiled desktop installer and has no Manus or public production URL.

| Task | Linux / macOS shell | Windows PowerShell or Command Prompt |
|---|---|---|
| Show help | `./run-local.sh --help` | `run-local.cmd --help` |
| Scan a folder | `./run-local.sh scan ./Documents --out reports/docs` | `run-local.cmd scan C:\Users\You\Documents --out reports\docs` |
| Exclude a folder or pattern | `./run-local.sh scan ./Documents --exclude node_modules --exclude '*.tmp'` | `run-local.cmd scan C:\Users\You\Documents --exclude node_modules --exclude "*.tmp"` |
| Skip hashing for a faster metadata pass | `./run-local.sh scan ./Documents --no-hash` | `run-local.cmd scan C:\Users\You\Documents --no-hash` |
| Serve a finished report on a chosen local port | `./run-local.sh serve reports/docs --port=4040` | `run-local.cmd serve reports\docs --port=4040` |

The report server binds only to `127.0.0.1`; open `http://127.0.0.1:4040` in the same laptop’s browser. Set `PORT=4050` (Linux/macOS) or `set PORT=4050` (Windows Command Prompt) as an alternative to `--port`. A scan’s output directory must be separate from the folder being inspected to avoid analyzing the generated reports.

## CLI reference

```text
folder-archaeologist scan <folder> [--out reports/scan] [--format json,csv,html]
                               [--exclude PATTERN] [--no-hash] [--top 15]
folder-archaeologist serve <report-directory> [--port 4040]
```

`--exclude` is repeatable and supports simple `*`, `?`, and `**` patterns. `.git` and `node_modules` are excluded by default. The scanner logs unreadable entries as report errors and continues where it can. Hashing is enabled by default; use `--no-hash` when only a fast metadata inventory is needed.

## Demo, validation, and reports

Synthetic fixtures under [`fixtures/demo-archive`](fixtures/demo-archive) intentionally contain duplicate, dated, and varied-extension files. The automated tests create an additional empty-directory case. These fixtures are not a claim about a real user’s data.

```bash
pnpm demo
pnpm test
pnpm check
```

The tests cover metadata parsing, SHA-256 duplicate grouping, directory aggregation, exclusions, age classification, report formats, and the HTML explorer controls. Generated reports are ignored by Git by default because they may contain local paths and file metadata. See [`docs/REPORT_INTERACTIONS.md`](docs/REPORT_INTERACTIONS.md) for the interactive report behavior.

## Privacy and operational notes

Folder Archaeologist processes local paths and metadata in its Node.js process. It does not upload scan data, invoke an external API, or schedule background scanning. Only start scans on folders you are authorized to inspect. Any future cleanup functionality must remain opt-in and require an explicit user confirmation; this release contains no cleanup command.

## License

This project is available under the [MIT License](LICENSE).

## Live Render Demo

A responsive, synthetic/demo report is available at [https://folder-archaeologist.onrender.com](https://folder-archaeologist.onrender.com). The hosted view is read-only and preserves the repository's documented local-first boundaries.

<!-- render-live-url:https://folder-archaeologist.onrender.com -->

<!-- clear-use-guide -->
## Clear use guide

### Install

Use Node.js 22 or newer, clone this repository, and install its dependencies:

```bash
git clone https://github.com/nandurpm/folder-archaeologist.git
cd folder-archaeologist
pnpm install
```

### Open it locally

Start the local web/report server:

```bash
pnpm start
```

Then open the URL printed by the terminal. The production report hosts use http://localhost:4080 unless a different PORT value is set. To choose another port, use PORT=5050 pnpm start on Linux/macOS or set PORT=5050 && pnpm start in Windows Command Prompt.


### Use the hosted version

**Live URL:** [https://folder-archaeologist.onrender.com](https://folder-archaeologist.onrender.com)

The hosted version is a browser-friendly report or application view. It runs on Render’s free tier, so the first request after inactivity can take longer while the instance starts.

### Windows and Linux

The same Node.js commands work in Windows PowerShell, Windows Command Prompt, and a Linux terminal. Use the platform-specific port command above only when you need a non-default local port.

### Important scope

This project follows its existing local-first and read-only boundaries. Demo/report content is generated or supplied through the documented local workflow; a hosted page does not provide hidden access to your device, private files, hardware, accounts, or network.

## Project structure

| Path | Responsibility |
|---|---|
| [`docs/`](docs/README.md) | Contains focused operational and interaction documentation that supplements the root project guide. |
| [`fixtures/`](fixtures/README.md) | Contains deterministic synthetic input used by Folder Archaeologist's demonstrations and tests. |
| [`scripts/`](scripts/README.md) | Contains maintained helper entry points used to start or prepare Folder Archaeologist consistently across local environments. |
| [`src/`](src/README.md) | Contains the production implementation of Folder Archaeologist: command handling, domain rules, storage, reports, and local serving as applicable. |
| [`tests/`](tests/README.md) | Contains automated regression tests for Folder Archaeologist's public behavior and important safety constraints. |

Important root files include `package.json` for supported commands, `run-local.sh` and `run-local.cmd` where present for platform launchers, and this README as the primary developer entry point.

## Documentation map

- [`docs/README.md`](docs/README.md) — Contains focused operational and interaction documentation that supplements the root project guide.
- [`fixtures/README.md`](fixtures/README.md) — Contains deterministic synthetic input used by Folder Archaeologist's demonstrations and tests.
- [`scripts/README.md`](scripts/README.md) — Contains maintained helper entry points used to start or prepare Folder Archaeologist consistently across local environments.
- [`src/README.md`](src/README.md) — Contains the production implementation of Folder Archaeologist: command handling, domain rules, storage, reports, and local serving as applicable.
- [`tests/README.md`](tests/README.md) — Contains automated regression tests for Folder Archaeologist's public behavior and important safety constraints.

