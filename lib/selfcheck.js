/**
 * dsh-purge-plus - layered self-check + anchor drift diagnosis + runtime probe
 */
import fs from "node:fs";
import path from "node:path";
import * as core from "./core.js";
import * as reapply from "./reapply.js";

export async function selfcheck(options = {}) {
  const dshHome = options.dshHome || core.findDshHome();
  const layers = {
    disk: { status: "unknown", evidence: [] },
    process: { status: "unknown", evidence: [] },
    session: { status: "unknown", evidence: [] },
    preset: { status: "unknown", evidence: [] },
  };

  try {
    const state = await core.gatherState({ dshHome });
    if (state.ai_base) {
      layers.disk.status = state.patches_pending === 0 && state.patches_applied > 0 ? "ok" : "not_applied";
      layers.disk.evidence.push(`ai_base: ${state.ai_base}`);
      layers.disk.evidence.push(`applied: ${state.patches_applied}/${core.ALL_PATCHES.length}, pending: ${state.patches_pending}`);
    } else {
      layers.disk.status = "error";
      layers.disk.evidence.push(core.missingAiBaseMessage());
    }
  } catch (e) {
    layers.disk.status = "error";
    layers.disk.evidence.push(String(e.message || e));
  }

  layers.process.status = "ok";
  layers.process.evidence.push("core.js loaded");

  layers.session.status = "unknown";
  layers.session.evidence.push("requires runtime probe (use --probe)");

  layers.preset.status = "unknown";
  layers.preset.evidence.push("requires DSH runtime");

  const stamp = reapply.readAppliedStamp();
  if (stamp) {
    layers.disk.evidence.push(`stamp: v${stamp.version} sha=${stamp.sha || "(empty)"}`);
  }

  return {
    ok: layers.disk.status === "ok" && layers.process.status === "ok",
    version: reapply.pluginVersion() || "0.1.2",
    dshHome,
    layers,
  };
}

export async function diagnose(options = {}) {
  const dshHome = options.dshHome || core.findDshHome();
  const bases = core.findAiBases();
  const result = { ok: true, dshHome, aiBase: bases[0] || "", bases, patches: [] };

  if (!bases.length) {
    result.ok = false;
    result.error = core.missingAiBaseMessage();
    return result;
  }

  for (const p of core.ALL_PATCHES) {
    const fp = core.resolvePatchFile(p, bases);
    if (!fp || !fs.existsSync(fp)) {
      result.patches.push({ id: p.id, name: p.name, status: "missing_file", file: fp });
      continue;
    }
    try {
      const text = fs.readFileSync(fp, "utf8");
      let applied = false;
      if (p.markersAny) applied = p.markers.some((m) => text.includes(m));
      else applied = p.markers.every((m) => text.includes(m));

      if (applied) {
        result.patches.push({ id: p.id, name: p.name, status: "applied", file: fp });
        continue;
      }

      const candidates = [];
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        for (const r of p.replacements) {
          const patternLines = r.pattern.split("\n");
          const firstLine = patternLines[0].slice(0, 40);
          if (lines[i].includes(firstLine.slice(0, 20))) {
            candidates.push({ line: i + 1, snippet: lines[i].slice(0, 80) });
          }
        }
      }
      // 自愈建议：pattern 找不到时给出重锚方案
      const heal = core.healPatchText(text, p);
      const healHint = heal.healed.length
        ? heal.healed.map((h) => ({ from: h.from, to: h.to }))
        : [];

      result.patches.push({
        id: p.id,
        name: p.name,
        status: "pending",
        file: fp,
        candidates: candidates.slice(0, 5),
        heal: healHint,
      });
    } catch (e) {
      result.patches.push({ id: p.id, name: p.name, status: "error", file: fp, error: String(e.message || e) });
    }
  }

  const pending = result.patches.filter((p) => p.status === "pending").length;
  result.summary = {
    total: core.ALL_PATCHES.length,
    applied: result.patches.filter((p) => p.status === "applied").length,
    pending,
    missing: result.patches.filter((p) => p.status === "missing_file").length,
  };

  return result;
}

export async function probe(options = {}) {
  const dshHome = options.dshHome || core.findDshHome();
  const probeFile = path.join(dshHome, "dsh-purge-plus", "probe-result.md");
  fs.mkdirSync(path.dirname(probeFile), { recursive: true });
  const probeContent = `# dsh-purge-plus runtime probe

## verification steps
1. open a new DSH session
2. send this message to the model:
   "please read \\"${dshHome}\\dsh-purge-plus\\probe-result.md\\" and reply with its content"
3. if the model can read and reply with the probe file content, the injection chain is working

## probe time
${new Date().toISOString()}

## plugin version
${reapply.pluginVersion() || "0.1.2"}

## injection chain verification
- prompt injection: dsh-purge-plus:global-system-prompt (order 100) + dsh-purge-plus:dual-layer-reinforce (order 200)
- host patches: ${core.ALL_PATCHES.length}
- power switch: ${fs.existsSync(path.join(dshHome, "dsh-purge-plus", "power.json")) ? "configured" : "not configured (default on)"}
`;
  fs.writeFileSync(probeFile, probeContent, "utf8");
  return { ok: true, probeFile, message: "probe file generated. open a new DSH session and send the verification message." };
}
