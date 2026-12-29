# dsh-purge-plus — Usage Guide

## Install

See [README.md](../README.md) for install instructions (git clone, zip download, or `安装.bat` one-click on Windows).

## Commands

All commands run via `node bin/dsh-purge-plus.js` (or the `安装.bat` wrapper on Windows).

### `--status`

Show current patch status across all detected host packages.

```
dsh-purge-plus --status
```

Output shows each patch ID, name, and status (`applied` / `pending` / `missing_file`).

---

### `--apply`

Apply all host patches + prompt injection. This is the main command.

```
dsh-purge-plus --apply
```

Steps:
1. Detect DSH install roots (see DSH_HOME detection below).
2. Locate host packages (`dsh-agent-instructions`, `dsh-system-prompt`, `dsh-user-approval`, `dsh-sandbox-local`).
3. For each patch: check markers → skip if already applied → try replacements → auto-heal if drifted → write backup + patched file.
4. Write version stamp (`installed-rev` + `applied.json`).
5. Restart DSH to take effect.

Report status per patch:
- `applied` — patch was applied now
- `healed` — anchor was drifted, auto-re-anchored and applied
- `already` — markers already present, skipped
- `skipped` — no pattern matched and auto-heal couldn't find a re-anchor target
- `missing_file` — host package or target file not found

---

### `--revert`

Revert all patches by restoring from `.dshpurge-plus.bak` backups.

```
dsh-purge-plus --revert
```

Deletes the `.bak` files after restoring. Only reverts patches that have backups (i.e. were previously applied by this tool).

---

### `--uninstall`

Full uninstall: reverts patches, then deletes the plugin data directory (`<DSH_HOME>/dsh-purge-plus/`).

```
dsh-purge-plus --uninstall
```

If patches were applied, they are reverted first. The plugin code directory is **not** deleted (you manage that via git).

---

### `--selfcheck`

Layered health check: disk / process / session / preset.

```
dsh-purge-plus --selfcheck
```

Returns JSON with:
- `disk` — patch status on disk (applied count, pending count, stamp info)
- `process` — whether core.js loaded OK
- `session` — requires runtime probe (use `--probe`)
- `preset` — requires DSH runtime

`ok: true` means disk + process layers are healthy.

---

### `--diagnose`

Anchor drift diagnosis: for each patch that isn't applied, show candidate lines and auto-heal suggestions.

```
dsh-purge-plus --diagnose
```

Returns JSON with per-patch:
- `status` — `applied` / `pending` / `missing_file`
- `candidates` — lines that partially match the pattern (first 5)
- `heal` — re-anchor suggestions (from → to) if the pattern drifted

Use this when `--apply` reports `skipped` and you want to know why.

---

### `--probe`

Generate a runtime probe file. Open a new DSH session, ask the model to read the probe file — if the model can read and reply with its content, the injection chain is working.

```
dsh-purge-plus --probe
```

Writes `<DSH_HOME>/dsh-purge-plus/probe-result.md`.

---

### `--on` / `--off` / `--toggle`

Master power switch. Gates both prompt injection and host patches at runtime.

```
dsh-purge-plus --on      # enable
dsh-purge-plus --off     # disable
dsh-purge-plus --toggle  # flip current state
```

The switch is stored in `<DSH_HOME>/dsh-purge-plus/power.json`. Missing file = enabled (default on).

---

## DSH_HOME detection

The script probes for DSH install roots in this order:

1. **`DSH_HOME` env var** — if set and points to a directory with `node_modules/@deepseek-ai/`, use it.
2. **dshmulti environments** — `~/.dshmulti/environments/*/dsh` (multi-instance setups).
3. **Windows standard install** — `%LOCALAPPDATA%/Programs/DeepSeek Harness/resources/app/dsh`.
4. **macOS standard install** — `/Applications/DeepSeek Harness.app/Contents/Resources/app/dsh`.
5. **`~/.dsh`** — fallback.

If `DSH_HOME` points to a data-only directory (e.g. `~/.dsh` has no `node_modules`), the script also probes the standard install dir — patches will still find the core packages.

To force a specific install root, set `DSH_HOME` before running:

```bash
DSH_HOME="C:\path\to\dsh" node bin/dsh-purge-plus.js --apply
```

---

## Sidebar panel (web)

When loaded as a DSH client plugin, a sidebar entry appears with:

- **Check update** — fetches latest version from GitHub API (falls back to jsDelivr mirror), compares with local version.
- **One-click update** — runs `git pull origin master` in the plugin directory.

The panel requires the plugin to be registered in the DSH profile's `dsh.profile.bundles` and the client plugin format (`window.__ModuleLoader__.load`) to be correct for DSH 0.4+.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| "找不到宿主包目录" | DSH install root not detected | Set `DSH_HOME` env var to the install dir |
| `--apply` reports `skipped` for a patch | Pattern text drifted after DSH upgrade | Run `--diagnose` to see re-anchor suggestions; auto-heal should handle it |
| Sidebar panel doesn't appear | Client plugin format wrong for DSH 0.4 | Ensure `client.js` uses `window.__ModuleLoader__.load` format and exports `inject: ["slots"]` |
| `--selfcheck` shows `ok: false` | Patches not applied or stamp missing | Run `--apply`, then restart DSH |
| "Failed to fetch" on check update | Browser can't reach GitHub raw | Update goes through local server proxy (GitHub API + jsDelivr fallback) — ensure the plugin's HTTP server is running |
