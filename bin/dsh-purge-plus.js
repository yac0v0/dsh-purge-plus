#!/usr/bin/env node
/**
 * dsh-purge-plus — command line
 *
 * Usage:
 *   dsh-purge-plus --status     显示状态
 *   dsh-purge-plus --apply      应用全部清洗
 *   dsh-purge-plus --revert     回滚还原
 *   dsh-purge-plus --uninstall  卸载插件
 *   dsh-purge-plus --selfcheck  逐层状态自检
 *   dsh-purge-plus --diagnose   锚点漂移诊断
 *   dsh-purge-plus --probe      运行时探针
 *   dsh-purge-plus --on         打开破甲总开关
 *   dsh-purge-plus --off        关闭破甲总开关
 *   dsh-purge-plus --toggle     翻转破甲总开关
 */
import * as core from "../lib/core.js";
import * as reapply from "../lib/reapply.js";
import * as selfcheck from "../lib/selfcheck.js";
import * as uninstall from "../lib/uninstall.js";
import * as power from "../lib/power.js";

const args = process.argv.slice(2);

function printStatus(state) {
  const out = [];
  out.push("dsh-purge-plus 状态 / Status");
  out.push("  surface " + (state.surface || "web"));
  out.push("  DSH_HOME " + state.dsh_home);
  out.push(`  补丁 ${state.patches_applied}/${core.ALL_PATCHES.length} 已清洗, ${state.patches_pending} 待清洗`);
  for (const p of core.ALL_PATCHES) {
    const s = state.patch_status[p.id];
    const mark = s === "applied" ? "✓" : s === "pending" ? "✗" : "·";
    out.push(`    ${mark} [#${String(p.id).padEnd(2)}] ${p.name.padEnd(35)} ${s}`);
  }
  return out.join("\n");
}

async function main() {
  const mode = args.find((a) => ["--apply", "--revert", "--uninstall", "--status", "--selfcheck", "--diagnose", "--probe", "--on", "--off", "--toggle", "--help"].includes(a));

  if (mode === "--help" || args.includes("-h")) {
    console.log(`dsh-purge-plus 用法:
  --status     显示状态
  --apply      应用全部清洗（提示词+代码+补丁）
  --revert     回滚还原
  --uninstall  卸载插件（已应用则先还原）
  --selfcheck  逐层状态自检
  --diagnose   锚点漂移诊断
  --probe      运行时探针
  --on         打开破甲总开关
  --off        关闭破甲总开关
  --toggle     翻转破甲总开关
  --help       帮助`);
    return;
  }

  if (mode === "--on" || mode === "--off" || mode === "--toggle") {
    const dshHome = core.findDshHome();
    const before = power.readPowerFile(dshHome);
    const current = before.enabled;
    const next = mode === "--on" ? true : mode === "--off" ? false : !current;
    power.writePowerFile(dshHome, next);
    console.log(`破甲总开关: ${current ? "开 on" : "关 off"} → ${next ? "开 on" : "关 off"}`);
    console.log(`  power_file ${power.powerFile(dshHome)}`);
    return;
  }

  const state = await core.gatherState();
  console.log(printStatus(state));
  console.log("");

  if (mode === "--apply") {
    if (!state.ai_base) {
      console.log("[ERROR] " + core.missingAiBaseMessage());
      process.exit(1);
    }
    const { hosts, report, ok, applied, failed } = await core.applyPatchesAllHosts(core.ALL_PATCHES, { forApply: true });
    if (ok === false) {
      console.error("[ERROR] " + (report?.error || "清洗失败"));
      process.exitCode = 1;
      return;
    }
    for (const r of report) {
      const m = r.status === "applied" ? "✓ 已清洗" : r.status === "healed" ? "✓ 已自愈(重锚)" : r.status === "already" ? "- 已是最新" : r.status === "missing_file" ? "⚠ 文件缺失" : `✗ ${r.status}`;
      console.log(`  ${m} patch #${String(r.patch_id).padEnd(2)} ${r.name}`);
    }
    reapply.markPatchesApplied(reapply.installedRev() || undefined);
    console.log(`\n完成。重启 dsh 生效。`);
  } else if (mode === "--revert") {
    if (state.ai_base) {
      const { reverted, errors } = await core.revertAll(core.findAiBases());
      for (const p of reverted) console.log(`  ✓ 已还原 ${p}`);
      for (const [p, e] of errors) console.log(`  ⚠ 还原失败 ${p}: ${e}`);
      if (reverted.length === 0) console.log("  - 没有补丁备份可还原");
    }
    console.log("\n回滚完成。重启 dsh 后恢复。");
  } else if (mode === "--uninstall") {
    const result = await uninstall.uninstallPurge();
    if (result.applied) console.log("  已检测到补丁，已还原回原版。");
    else console.log("  未检测到已应用补丁，仍会清除插件文件。");
    for (const e of result.errors || []) console.log(`  ⚠ ${e}`);
    if (!result.ok) { console.log("  卸载中止：还原失败。"); process.exit(1); }
    console.log("\n卸载完成。请重启 dsh。");
  } else if (mode === "--selfcheck") {
    const result = await selfcheck.selfcheck();
    console.log(JSON.stringify(result, null, 2));
  } else if (mode === "--diagnose") {
    const result = await selfcheck.diagnose();
    console.log(JSON.stringify(result, null, 2));
  } else if (mode === "--probe") {
    const result = await selfcheck.probe();
    console.log(result.message);
    console.log(`  probe_file: ${result.probeFile}`);
  } else {
    console.log("默认不清洗，使用 --apply 应用清洗。");
  }
}

main().catch((e) => {
  console.error("[dsh-purge-plus] error:", e);
  process.exit(1);
});
