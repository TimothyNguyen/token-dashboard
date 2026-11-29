export const meta = {
  name: 'token_dashboard_ui_refresh',
  description:
    'Full UI and branding refresh of the Token Dashboard static frontend: graph refresh, rename to "Token Dashboard", Omnigent-style typography, and component polish with verification.',
};

const REPO = '/Users/timothy/Desktop/token-dashboard';
const STATIC = `${REPO}/src/token_dashboard/static`;
const INDEX = `${STATIC}/index.html`;
const THEMES = `${STATIC}/themes.css`;

const RULES = `
HARD RULES
- Work only inside ${REPO}. Never touch opspace or other repos.
- ${INDEX} is ~30,198 lines / 1.7 MB. NEVER rewrite it wholesale and never print large ranges. Use python/sed scripts with exact, anchored replacements; after each edit print only counts and the lines you touched.
- Preserve behaviour: no removed features, no renamed JS globals used by tests (e.g. tokenDashboardPath, tokenDashboardAnimations, __tokenDashboardFlatpickrCssLoaded), no dropped i18n dictionaries (zh/ja/ko/es/pt).
- Keep code identifiers unchanged: python package token_dashboard, CLI token-dashboard, service string "token_dashboard", env prefix TOKEN_DASHBOARD_, CSS class names, localStorage keys unless a test explicitly expects the new brand.
- Do not edit CHANGELOG files or release-notes JSON.
- Verify with the repo venv: ${REPO}/.venv/bin/pytest. Known pre-existing failures you must NOT "fix": tests/web/test_overview_active_time.py (3), tests/parsers/*, tests/speed/*, tests/usage/*.
`;

const inventory = await parallel([
  () =>
    agent(
      `Recon: BRANDING inventory in ${REPO}.

Read-only. Do not edit files.

Report, with file:line and exact current string:
1. Every user-facing occurrence of the brand in the UI surface: ${INDEX} (title, headings, alt text, aria-labels, toasts, empty states, settings copy), ${STATIC}/manifest.webmanifest, ${STATIC}/theme-config.js, ${STATIC}/sw.js, ${STATIC}/release-notes*.json (list only, do not change), and python user-facing strings that reach the browser or CLI (src/token_dashboard/api.py FastAPI title, error messages; cli.py/cli_help.py).
2. Which occurrences are CODE IDENTIFIERS that must stay (service="token_dashboard", class names, env vars, module names).
3. Which tests assert any of those strings: grep tests/ for the brand and list file:line + assertion text, marking each as "user-facing assertion" (must be updated with the rename) or "identifier assertion" (must stay).
4. i18n: which dictionaries contain the brand and where.

Output a compact table plus a "SAFE RENAME SET" list of exact old→new string pairs. Target brand is "Token Dashboard" (with a space).`,
      { label: 'branding-recon' },
    ),
  () =>
    agent(
      `Recon: TYPOGRAPHY inventory in ${REPO}.

Read-only. Do not edit files.

Report with file:line:
1. Every font declaration in ${INDEX} and ${THEMES}: the Google Fonts <link>, preconnect tags, tailwind.config fontFamily block, all --font-* CSS variables (including CJK and CJK-mono chains), @font-face blocks, and any hard-coded font stacks (e.g. ui-monospace,SFMono-Regular in inline styles).
2. Every place font sizes/weights/line-heights are defined for headings, body text, labels, tables, KPI values, and mono metrics; note which use Tailwind utilities vs CSS rules.
3. Where numbers and token/cost values are rendered (classes like .mono, .servers-kpi .v) and whether font-variant-numeric: tabular-nums is applied.
4. Which tests assert font stacks or font-related markup: grep tests/web for "font", "Fira", "Noto", "ui-monospace", "--font".

Target system (from Omnigent): sans = ui-sans-serif, system-ui, sans-serif plus emoji fallbacks with CJK appended; mono = "Geist Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace plus CJK mono. No Google Fonts network dependency.

Output a precise edit plan: which exact strings/variables to replace, and which must be preserved for CJK vendoring.`,
      { label: 'typography-recon' },
    ),
  () =>
    agent(
      `Recon: COMPONENT + THEME inventory in ${REPO}.

Read-only. Do not edit files.

Report with file:line and the CSS variable/selector used:
1. Cards/surfaces (.surface, .card, glass), buttons (.btn, .btn-primary, .btn-ghost, .tab-btn), inputs (.ui-input), tables (compare/session tables), chart containers (.chart and Chart.js config in the inline JS), tooltips, badges, toasts.
2. Theme system: html.dark[data-ui-theme="..."] palettes in ${THEMES}, the list of themes, the --color-* token set per theme, and where theme-config.js picks a theme.
3. Spacing/radius/shadow scale currently used, and obvious inconsistencies (e.g. mixed radii 6/8/10/12, mixed paddings) with counts.
4. Responsive rules: @media breakpoints in use and any layout that breaks under them.
5. Dark-mode gaps: hard-coded hex colors inside component rules that bypass tokens.

Output a prioritized polish plan (P0 contrast/consistency, P1 hierarchy/spacing, P2 delight), each item naming the exact selector and the token to use. Keep it implementable with CSS-only or class-level edits.`,
      { label: 'component-recon' },
    ),
]);

const [branding, typography, components] = inventory;

phase('Graph');

const graph = await agent(
  `Refresh the code knowledge graph for ${REPO} so later work can navigate structure.

Run: cd ${REPO} && graphify update .
If that fails because no graph exists, run: cd ${REPO} && graphify . 
Then read graphify-out/GRAPH_REPORT.md (first 120 lines) and report:
- whether graphify-out was created/updated, file counts, build commit,
- the top god nodes and communities relevant to the web UI (static/index.html, themes.css, api.py, tests/web).

Do not modify source files. Report command output tails only.`,
  { label: 'graph-refresh' },
);

phase('Rename');

const rename = await agent(
  `Implement the BRANDING rename to "Token Dashboard" (with a space) across the user-facing UI.

${RULES}

Renaming brief from recon:
${branding}

${graph}

Steps:
1. Apply only the SAFE RENAME SET (user-facing strings). Use anchored python replacements; assert each old string exists before replacing and report the replacement count.
2. Update ${STATIC}/manifest.webmanifest name and short_name, the <title>, header/brand lockups, alt text, aria-labels, install prompts, and python user-facing messages that surface in the UI or CLI error text.
3. Leave every identifier untouched (module, CLI, service string, env prefix, CSS classes, JS globals, localStorage keys) unless the recon explicitly proved a test expects a changed one.
4. Update test assertions that check user-facing brand text, and only those.
5. Re-run: ${REPO}/.venv/bin/pytest -q -p no:cacheprovider tests/web tests/release tests/api tests/companion --ignore=tests/web/test_overview_active_time.py
   and fix regressions caused by this rename.

Report: old→new pairs with counts, files touched, test result counts, and any occurrence you deliberately left alone with the reason.`,
  { label: 'branding-implement' },
);

phase('Typography');

const typographyImpl = await agent(
  `Implement the TYPOGRAPHY migration for ${REPO}.

${RULES}

Typography brief from recon:
${typography}

Previous stage (branding) result for context:
${rename}

Target:
- Remove the Google Fonts dependency (Fira Sans / Fira Code / Noto Sans SC <link> and preconnect) from ${INDEX}; keep the vendored CJK font placeholder mechanism intact.
- --font-sans: ui-sans-serif, system-ui, sans-serif with emoji fallbacks and the existing --font-cjk chain appended.
- --font-mono: "Geist Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, var(--font-cjk-mono), var(--font-cjk), monospace.
- Mirror the tailwind.config fontFamily entries to the same stacks.
- Heading scale: consistent weights (600 for section headings, 650-700 for hero/KPI), tightened line heights, body text 13-14px with 1.5 line height, labels 11-12px uppercase tracking 0.04em.
- All numeric/token/cost surfaces use the mono stack with font-variant-numeric: tabular-nums.
- Replace hard-coded font stacks with the variables.

Apply with anchored edits, then run:
${REPO}/.venv/bin/pytest -q -p no:cacheprovider tests/web tests/release tests/api --ignore=tests/web/test_overview_active_time.py

Report: variables replaced, selectors adjusted, any test that asserted the old stack and how you updated it, test counts.`,
  { label: 'typography-implement' },
);

phase('Polish');

const polish = await agent(
  `Implement COMPONENT POLISH for ${REPO}.

${RULES}

Polish brief from recon:
${components}

Typography stage result:
${typographyImpl}

Do:
1. P0: dark-mode contrast and token adherence — replace hard-coded hex colors in component rules with --color-* tokens; ensure every theme's surface/border/text pairs meet contrast.
2. P0: unify radius/shadow/border tokens across .surface/.card/.btn/.ui-input/table containers; no mixed radii for the same element class.
3. P1: visual hierarchy — consistent section spacing scale, table row height + sticky header + zebra striping, button height/focus-ring consistency, chart grid/axis colors driven by tokens and legible in dark mode.
4. P1: responsive — consistent breakpoints, no horizontal overflow at 768/1024 widths, KPI grids collapse sanely.
5. P2: micro-polish (hover/active transitions, tab underline, badge shapes) only where it costs no behaviour change.

Constraints: CSS and class-level changes only; do not alter JS logic, data flow, or i18n. Keep total diff proportionate: no mass reformatting.

Then run:
${REPO}/.venv/bin/pytest -q -p no:cacheprovider tests/web tests/release tests/api tests/companion --ignore=tests/web/test_overview_active_time.py

Report: selectors changed per category, tokens introduced (name + value + purpose), test counts.`,
  { label: 'polish-implement' },
);

phase('Verify');

const [verify, review] = await parallel([
  () =>
    agent(
      `Verify the completed UI refresh for ${REPO}.

${RULES}

Run and report exact output tails:
1. cd ${REPO} && .venv/bin/pytest -q -p no:cacheprovider tests/web tests/release tests/api tests/companion --ignore=tests/web/test_overview_active_time.py
2. cd ${REPO} && .venv/bin/pytest -q -p no:cacheprovider tests/web/test_cjk_font_stacks.py tests/web/test_vendor_assets.py tests/web/test_i18n_languages.py tests/release/test_version_surfaces.py
3. cd ${REPO} && grep -c 'TokenDashboard' src/token_dashboard/static/index.html; grep -rn 'Fira' src/token_dashboard/static | head
4. cd ${REPO} && .venv/bin/python -c "import token_dashboard, token_dashboard.api; print('import ok')"
5. cd ${REPO} && git diff --stat | tail -5

Then state a verdict: PASS only if (a) no new failures versus the known baseline, (b) no Fira references remain, (c) user-facing brand reads "Token Dashboard", (d) imports work. List anything failing with file:line.

Do not edit files in this stage; report only.`,
      { label: 'verify-tests' },
    ),
  () =>
    agent(
      `Independent review of the UI refresh diff in ${REPO}.

Read-only. Inspect with: cd ${REPO} && git diff --stat && git diff -U0 -- src/token_dashboard/static/manifest.webmanifest src/token_dashboard/api.py | head -120
and targeted reads of changed regions in src/token_dashboard/static/index.html and themes.css (never dump the whole file; use grep -n and sed ranges).

Check and report each as PASS/FAIL with evidence:
1. No feature or markup block was deleted (line counts per file did not drop materially; no removed element ids or JS functions used by tests).
2. i18n dictionaries for zh/ja/ko/es/pt are intact (same key counts as before the change — verify by grep of a few keys).
3. Branding is consistent: UI shows "Token Dashboard"; identifiers still token_dashboard / token-dashboard / TOKEN_DASHBOARD_.
4. Typography: no Google Fonts requests remain, mono stack applied to metric values, tabular-nums present.
5. Dark mode: every touched component rule uses tokens, no new hard-coded hex.
6. Diff hygiene: no unrelated files, no mass whitespace churn, no leftover debug code.

Output a short findings list with file:line and a final verdict.`,
      { label: 'review-diff' },
    ),
]);

return {
  branding,
  typography,
  components,
  graph,
  rename,
  typographyImpl,
  polish,
  verify,
  review,
};
