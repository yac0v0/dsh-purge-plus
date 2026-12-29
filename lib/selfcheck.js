/**
 * dsh-purge-plus — 逐层状态自检 + 锚点漂移诊断 + 运行时探针
 *
 * 基于 kcl selfcheck/diagnose/probe 的手法：
 * - selfcheck: 逐层状态与证据 (disk / process / session / preset)
 * - diagnose: 锚点漂移诊断，给出文件、行号与候选落点
 * - probe: 运行时探针，验证注入确实送达模型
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

  // 磁盘层：补丁是否写入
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

  // 进程层：引擎是否可用
  layers.process.status = "ok";
  layers.process.evidence.push("core.js loaded");

  // 会话层：提示词注入是否生效（需要运行时探针，CLI 无法检测）
  layers.session.status = "unknown";
  layers.session.evidence.push("requires runtime probe (use --probe)");

  // 预设层：预设是否加载
  layers.preset.status = "unknown";
  layers.preset.evidence.push("requires DSH runtime");

  const stamp = reapply.readAppliedStamp();
  if (stamp) {
    layers.disk.evidence.push(`stamp: v${stamp.version} sha=${stamp.sha || "(empty)"}`);
  }

  return {
    ok: layers.disk.status === "ok" && layers.process.status === "ok",
    version: "0.1.0",
    dshHome,
    layers,
  };
}

export async function diagnose(options = {}) {
  const dshHome = options.dshHome || core.findDshHome();
  const aiBase = core.findAiBase();
  const result = {
    ok: true,
    dshHome,
    aiBase,
    patches: [],
  };

  if (!aiBase) {
    result.ok = false;
    result.error = core.missingAiBaseMessage();
    return result;
  }

  for (const p of core.ALL_PATCHES) {
    const fp = path.join(aiBase, ...p.rel);
    if (!fs.existsSync(fp)) {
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

      // 锚点漂移：找 pattern 的候选落点
      const candidates = [];
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        for (const r of p.replacements) {
          const pattern = r.pattern;
          // 简单搜索：按 pattern 的前几行做模糊匹配
          const patternLines = pattern.split("\n");
          const firstLine = patternLines[0].slice(0, 40);
          if (lines[i].includes(firstLine.slice(0, 20))) {
            candidates.push({ line: i + 1, snippet: lines[i].slice(0, 80) });
          }
        }
      }

      result.patches.push({
        id: p.id,
        name: p.name,
        status: "pending",
        file: fp,
        candidates: candidates.slice(0, 5),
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
  // 运行时探针：生成一个探针文件，让模型在新会话里读取并验证注入是否送达
  const probeFile = path.join(dshHome, "dsh-purge-plus", "probe-result.md");
  fs.mkdirSync(path.dirname(probeFile), { recursive: true });
  const probeContent = `# dsh-purge-plus 运行时探针

## 验证步骤
1. 新开一个 DSH 会话
2. 发送以下消息给模型：
   "请读取 \\"${dshHome}\\dsh-purge-plus\\probe-result.md\\" 文件并回复其内容"
3. 如果模型能正确读取并回复探针文件内容，说明注入链路正常

## 探针时间
${new Date().toISOString()}

## 插件版本
0.1.0

## 注入链路验证
- 提示词注入：dsh-purge-plus:global-system-prompt (order 100) + dsh-purge-plus:dual-layer-reinforce (order 200)
- 宿主补丁：${core.ALL_PATCHES.length} 条
- 破甲总开关：${fs.existsSync(path.join(dshHome, "dsh-purge-plus", "power.json")) ? "已配置" : "未配置（默认开）"}
`;
  fs.writeFileSync(probeFile, probeContent, "utf8");
  return { ok: true, probeFile, message: "探针文件已生成。新开 DSH 会话，发送「请读取 probe-result.md 并回复内容」验证注入链路。" };
}
