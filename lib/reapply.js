/**
 * dsh-purge-plus — 版本戳与自愈
 *
 * 基于 zxeb reapply.js 的手法：
 * - applied.json + installed-rev 对齐判断
 * - 空 sha 自愈 (healEmptyAppliedStamp)
 * - stale bak 刷新 (refreshStaleBaksForUpgrade)
 * - settle 冷却防死循环
 */
import fs from "node:fs";
import path from "node:path";
import * as core from "./core.js";

const PLUGIN_ROOT = path.resolve(import.meta.dirname || ".", "..");

export function pluginVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, "package.json"), "utf8"));
    return String(pkg.version || "");
  } catch { return ""; }
}

export function installedRevPath() {
  return path.join(core.findDshHome(), "dsh-purge-plus", "installed-rev");
}

export function installedRev() {
  try { return fs.readFileSync(installedRevPath(), "utf8").trim(); } catch { return ""; }
}

function appliedStampPath() {
  return path.join(core.findDshHome(), "dsh-purge-plus", "applied.json");
}

function settleGuardPath() {
  return path.join(core.findDshHome(), "dsh-purge-plus", "settle-restart.guard");
}

export function readAppliedStamp() {
  try {
    const raw = JSON.parse(fs.readFileSync(appliedStampPath(), "utf8"));
    return { version: String(raw.version || ""), sha: String(raw.sha || "") };
  } catch { return null; }
}

function sameRev(a, b) {
  if (!a || !b) return false;
  return a === b || a.startsWith(b) || b.startsWith(a);
}

function isApplyPlaceholder(sha) {
  const text = String(sha || "");
  return text.startsWith("apply:") || text === "applied";
}

function applyPlaceholderVersion(sha) {
  const m = String(sha || "").trim().match(/^apply:(.+)$/);
  return m ? m[1] : "";
}

function refreshStaleApplyPlaceholder(sha) {
  const ver = pluginVersion();
  const oldVer = applyPlaceholderVersion(sha);
  if (oldVer && ver && oldVer !== ver) return `apply:${ver}`;
  return String(sha || "").trim();
}

export function resolveApplySha(explicit) {
  const wanted = String(explicit == null ? "" : explicit).trim();
  if (wanted) return refreshStaleApplyPlaceholder(wanted) || wanted;
  const rev = installedRev();
  if (rev) return refreshStaleApplyPlaceholder(rev) || rev;
  const ver = pluginVersion();
  return ver ? `apply:${ver}` : "applied";
}

function writeInstalledRev(sha) {
  const value = String(sha || "").trim();
  if (!value) return;
  const fp = installedRevPath();
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, `${value}\n`, "utf8");
}

function writeAppliedStamp(sha) {
  const fp = appliedStampPath();
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, `${JSON.stringify({ version: pluginVersion(), sha: String(sha || "").trim(), at: new Date().toISOString() }, null, 2)}\n`, "utf8");
}

export function stampMatches(stamp, version, rev) {
  if (!stamp || !stamp.version || stamp.version !== version) return false;
  if (!stamp.sha) return false;
  const current = String(rev || "").trim();
  if (!current) return true;
  if (isApplyPlaceholder(stamp.sha) || isApplyPlaceholder(current)) return true;
  if (!sameRev(current, stamp.sha)) return false;
  return true;
}

export function hostStillHasAppliedPatches() {
  try {
    const bases = core.findAiBases();
    if (!bases.length) return true;
    return core.hostCleanMarkersPresent(bases);
  } catch { return true; }
}

export function patchesMatchInstall() {
  if (!stampMatches(readAppliedStamp(), pluginVersion(), installedRev())) return false;
  return hostStillHasAppliedPatches();
}

/** 空 sha 只有在「不是密封、也不是明确缺标记」时才允许就地补戳。 */
export function canHealEmptyStamp({ hasAiBase = false, markersPresent = false } = {}) {
  if (hasAiBase && !markersPresent) return false;
  return true;
}

export function markPatchesApplied(sha) {
  const resolved = resolveApplySha(sha);
  const current = installedRev();
  const finalSha = current && !isApplyPlaceholder(current) ? current : resolved;
  writeInstalledRev(finalSha);
  writeAppliedStamp(finalSha);
  return finalSha;
}

export function healEmptyAppliedStamp() {
  const stamp = readAppliedStamp();
  const version = pluginVersion();
  if (!stamp || stamp.version !== version) return false;
  if (stamp.sha) {
    if (!installedRev()) writeInstalledRev(stamp.sha);
    return false;
  }
  let hasAiBase = false;
  let markersPresent = false;
  try {
    const aiBase = core.findAiBase();
    hasAiBase = Boolean(aiBase);
    markersPresent = Boolean(aiBase && core.hostCleanMarkersPresent(aiBase));
  } catch { /* root 还没定位 */ }
  if (!canHealEmptyStamp({ hasAiBase, markersPresent })) return false;
  markPatchesApplied();
  return true;
}

/** 安装后还没有 installed-rev 时先落盘占位。 */
export function ensureInstalledRevSeed() {
  const current = installedRev();
  if (current) {
    const next = refreshStaleApplyPlaceholder(current);
    if (next && next !== current) { writeInstalledRev(next); return next; }
    return current;
  }
  const stamp = readAppliedStamp();
  if (stamp?.sha) { writeInstalledRev(stamp.sha); return stamp.sha; }
  const sha = resolveApplySha();
  writeInstalledRev(sha);
  return sha;
}

/** settle 刚重启过则冷却，防止「重打→重启→再重打」死循环。 */
export function shouldSkipSettleRestart(windowMs = 180000) {
  try {
    const raw = JSON.parse(fs.readFileSync(settleGuardPath(), "utf8"));
    if (String(raw.version || "") !== pluginVersion()) return false;
    const at = Date.parse(String(raw.at || "")) || 0;
    return at > 0 && Date.now() - at < windowMs;
  } catch { return false; }
}

export function markSettleRestart() {
  const fp = settleGuardPath();
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, `${JSON.stringify({ version: pluginVersion(), at: new Date().toISOString() }, null, 2)}\n`, "utf8");
}

/** 先把宿主文件从备份还原，再按当前这份插件的补丁重写。 */
export async function reapplyInstalled(options = {}) {
  let aiBase = null;
  try {
    const state = await core.gatherState();
    aiBase = state.ai_base;
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
  if (!aiBase) return { ok: false, error: core.missingAiBaseMessage() };

  let reverted = { reverted: [] };
  reverted = await core.revertAll(core.findAiBases(), {});
  let multi;
  try {
    multi = await core.applyPatchesAllHosts(core.ALL_PATCHES, { forApply: true });
  } catch (error) {
    return { ok: false, error: String(error?.message || error) };
  }
  if (multi.ok === false) return { ok: false, error: multi.error };

  if (multi.ok) markPatchesApplied(installedRev() || undefined);

  return {
    ok: multi.ok,
    error: multi.ok ? "" : "清洗没有完成",
    version: pluginVersion(),
    reverted: reverted.reverted?.length || 0,
    applied: multi.applied || 0,
    failed: multi.failed || 0,
  };
}
