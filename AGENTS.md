# Repository Guidelines

## Project Structure & Module Organization
- `index.html`: single-page UI shell and DOM anchors for controls, stats, and log list.
- `js/app.js`: app state, event wiring, filtering flow, component tree rendering, and modal behavior.
- `js/parser.js`: streaming log parser, log/transaction models, regex patterns, and filtering logic.
- `js/utils.js`: shared helpers (`parseTime`, `debounce`, `EventEmitter`, `VirtualList`, etc.).
- `css/styles.css`: all layout and visual styles.
- Root docs (`requirement.md`, `DESIGN_SUMMARY.md`) capture product goals and design notes.

## Build, Test, and Development Commands
- `python3 -m http.server 8000`: run locally at `http://localhost:8000` for browser testing.
- `npx eslint js/*.js` (if installed): lint JavaScript for common issues.
- `npx prettier --check "**/*.{js,css,html,md}"` (if installed): verify formatting.

This project is a static frontend app; there is no bundling or compile step.

## Coding Style & Naming Conventions
- Use 4-space indentation and semicolons in JavaScript to match existing files.
- Prefer `camelCase` for functions/variables, `PascalCase` for classes, and `UPPER_SNAKE_CASE` for enums/constants (for example `LogType`).
- Keep parsing logic and regex updates in `js/parser.js`; keep UI-only behavior in `js/app.js`.
- Use descriptive IDs/classes in HTML/CSS (`componentTree`, `log-list`, `filter-panel`).

## Testing Guidelines
- No automated test suite is currently checked in; validate changes with manual browser testing.
- Test with realistic large logs (for example `uvs_run_axi3_master_wr_rd_reorder_test.log`) and verify:
  - parsing completion and progress updates,
  - level/time/component/keyword filtering,
  - virtual list scroll performance,
  - multiline and transaction detail rendering.
- For parser changes, include at least one sample log snippet in the PR description showing expected behavior.

## Commit & Pull Request Guidelines
- Current history is minimal (`Synch to Trae version`), so use clear, imperative commit subjects going forward (for example `Fix component tree reset after filter clear`).
- Keep commits focused: parser, UI, and styling changes should be split when practical.
- PRs should include:
  - concise summary of behavior changes,
  - manual test steps and results,
  - screenshots/GIFs for UI updates,
  - linked issue or requirement context when available.

## Security & Configuration Tips
- Keep processing client-side; do not add server upload requirements.
- Avoid introducing dependencies that require admin/sudo installation.
