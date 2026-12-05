---
description: Analyze the codebase and build an interactive knowledge graph (Understand Anything)
---

# /understand

Analyze the current project and produce `.understand-anything/knowledge-graph.json` — the same format as [Understand Anything](https://github.com/Lum1104/Understand-Anything).

## Quick workflow

1. **Analyze** — follow the full pipeline in the bundled skill at `src/understand/skills/understand/SKILL.md` (copied from Understand-Anything). It scans files, extracts structure with tree-sitter, runs LLM batches for summaries, and writes the graph to `.understand-anything/`.
2. **Explore** — press **Ctrl+Shift+G** or click the **Network** icon in the title bar to open the embedded dashboard with the same visualization as Understand Anything (structural graph, domain view, search, path finder, code preview).

## Options

- `--full` — force full rebuild
- `--language ru` — generate summaries in Russian (also affects dashboard UI language)
- `--auto-update` / `--no-auto-update` — toggle auto-update on commit

## Output location

```
<project>/.understand-anything/
  knowledge-graph.json   ← main structural graph
  domain-graph.json      ← optional business-domain view
  meta.json
  config.json
  diff-overlay.json      ← optional git diff impact
```

## Scripts (deterministic phases)

Bundled in Februus at `src/understand/skills/understand/`:

- `scan-project.mjs` — file enumeration + language detection
- `extract-structure.mjs` — tree-sitter structural extraction
- `compute-batches.mjs` — batch planning for LLM analysis

Core library: `packages/understand-anything/core/` (@understand-anything/core).

## After analysis

Tell the user to open the graph: **Ctrl+Shift+G** or `/graph` in chat.
