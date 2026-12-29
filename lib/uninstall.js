/**
 * dsh-purge-plus — 卸载（先还原再删）
 */
import fs from "node:fs";
import path from "node:path";
import * as core from "./core.js";

export function wasApplied(state) {
  if (!state) return false;
  if (state.has_backup) return true;
  if (Number(state.patches_applied) > 0) return true;
  return false;
}

export async function uninstallPurge() {
  const state = await core.gatherState();
  const applied = wasApplied(state);
  const dshHome = state.dsh_home || core.findDshHome();
  const report = { ok: true, applied, reverted: false, needRestart: true, patches: null, errors: [] };

  try {
    if (state.ai_bases?.length) {
      report.patches = await core.revertAll(state.ai_bases);
      if (applied) report.reverted = true;
    }
  } catch (e) {
    report.errors.push(`revert patches: ${e.message || e}`);
  }

  if (applied && (report.patches?.errors?.length || report.errors.some((e) => /^revert patches:/.test(e)))) {
    report.ok = false;
    report.needRestart = false;
    return report;
  }

  // 清理插件数据目录
  const dataDir = path.join(dshHome, "dsh-purge-plus");
  try {
    if (fs.existsSync(dataDir)) fs.rmSync(dataDir, { recursive: true, force: true });
  } catch (e) {
    report.errors.push(`cleanup data dir: ${e.message || e}`);
  }

  return report;
}
