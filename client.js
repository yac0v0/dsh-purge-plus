/**
 * dsh-purge-plus — 侧栏面板：检查更新 + 一键更新
 */
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, "..");
const GITHUB_API = "https://api.github.com/repos/yac0v0/dsh-purge-plus/releases/latest";
const GITHUB_RAW = "https://raw.githubusercontent.com/yac0v0/dsh-purge-plus/master/package.json";

function readOwnVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, "package.json"), "utf8")).version || "0.0.0";
  } catch { return "0.0.0"; }
}

function parseVer(s) {
  return String(s || "").replace(/^v/i, "").split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
}

function isNewer(latest, current) {
  const a = parseVer(latest);
  const b = parseVer(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const va = a[i] || 0, vb = b[i] || 0;
    if (va !== vb) return va > vb;
  }
  return false;
}

async function checkLatest() {
  try {
    const res = await fetch(GITHUB_RAW, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const pkg = await res.json();
    return { ok: true, latest: String(pkg.version || ""), url: GITHUB_API };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

async function gitPull() {
  return new Promise((resolve) => {
    execFile("git", ["pull", "origin", "master"], { cwd: PLUGIN_ROOT, windowsHide: true }, (err, stdout, stderr) => {
      if (err) resolve({ ok: false, error: String(err.message || err), stdout, stderr });
      else resolve({ ok: true, stdout, stderr });
    });
  });
}

export function apply(ctx) {
  // 注册侧栏面板
  ctx.effect(() => {
    const panel = ctx.ui?.slot?.({
      id: "dsh-purge-plus-panel",
      title: "dsh-purge-plus",
      icon: "shield",
      order: 100,
    });
    if (!panel) return;

    panel.setContent(`
      <div style="padding:12px;font-family:system-ui;">
        <h3 style="margin:0 0 12px;">dsh-purge-plus <span style="color:#888;font-size:13px;">v${readOwnVersion()}</span></h3>
        <div style="margin-bottom:12px;">
          <button id="dshpp-check" style="width:100%;padding:8px;background:#2563eb;color:#fff;border:none;border-radius:6px;cursor:pointer;">检查更新</button>
        </div>
        <div id="dshpp-status" style="margin-bottom:12px;font-size:13px;color:#666;">点击检查更新</div>
        <div style="margin-bottom:12px;">
          <button id="dshpp-update" style="width:100%;padding:8px;background:#16a34a;color:#fff;border:none;border-radius:6px;cursor:pointer;display:none;">一键更新</button>
        </div>
        <div id="dshpp-result" style="font-size:12px;color:#444;white-space:pre-wrap;max-height:200px;overflow-y:auto;"></div>
      </div>
    `);

    panel.on("click", async (e) => {
      const btn = e.target?.id;
      if (btn === "dshpp-check") {
        const status = panel.content.querySelector("#dshpp-status");
        const updateBtn = panel.content.querySelector("#dshpp-update");
        const result = panel.content.querySelector("#dshpp-result");
        status.textContent = "正在检查...";
        updateBtn.style.display = "none";
        const current = readOwnVersion();
        const check = await checkLatest();
        if (!check.ok) {
          status.textContent = "检查失败: " + check.error;
          result.textContent = "";
          return;
        }
        if (isNewer(check.latest, current)) {
          status.innerHTML = `发现新版本: <b>${check.latest}</b> (当前 ${current})`;
          updateBtn.style.display = "block";
        } else {
          status.textContent = `已是最新版本 (${current})`;
        }
      }
      if (btn === "dshpp-update") {
        const status = panel.content.querySelector("#dshpp-status");
        const result = panel.content.querySelector("#dshpp-result");
        status.textContent = "正在更新...";
        const r = await gitPull();
        if (r.ok) {
          status.textContent = "更新完成，重启 DSH 生效";
          result.textContent = r.stdout;
        } else {
          status.textContent = "更新失败";
          result.textContent = r.error + "\n" + (r.stderr || "");
        }
      }
    });
  });
}
