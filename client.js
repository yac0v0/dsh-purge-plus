/**
 * dsh-purge-plus — 侧栏面板：检查更新 + 一键更新
 *
 * DSH 0.4 客户端插件格式：window.__ModuleLoader__.load 包装（CommonJS factory），
 * 裸 ESM import 格式不会被 runner 加载，侧栏条目就出不来。
 */
window.__ModuleLoader__.load({
  id: "dsh-purge-plus",
  factory: (require) => {
    const React = require("react");
    const { useState, useEffect } = React;
    const h = React.createElement;

    const GITHUB_RAW = "https://raw.githubusercontent.com/yac0v0/dsh-purge-plus/master/package.json";
    const LOCAL_API = "http://127.0.0.1:50101";

    function parseVer(s) {
      return String(s || "").replace(/^v/i, "").split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
    }

    function isNewer(latest, current) {
      const a = parseVer(latest), b = parseVer(current);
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
        return { ok: true, latest: String(pkg.version || "") };
      } catch (e) { return { ok: false, error: String(e.message || e) }; }
    }

    async function callLocalApi(path) {
      try {
        const res = await fetch(`${LOCAL_API}${path}`, { signal: AbortSignal.timeout(15000) });
        return await res.json();
      } catch (e) { return { ok: false, error: String(e.message || e) }; }
    }

    const PAGE_KEY = "dsh-purge-plus";

    /** 侧栏条目图标（0.4 起 panellist 注册的是图标组件）。 */
    function PanelIcon() {
      return h("span", { style: { fontSize: "15px", lineHeight: 1, fontWeight: 700 } }, "P+");
    }

    function SuitePanel() {
      const [version, setVersion] = useState("");
      const [status, setStatus] = useState("加载中...");
      const [hasUpdate, setHasUpdate] = useState(false);
      const [result, setResult] = useState("");

      useEffect(() => {
        callLocalApi("/version").then((r) => {
          if (r.ok) { setVersion(r.version); setStatus("点击检查更新"); }
          else { setStatus("无法连接本地服务"); }
        });
      }, []);

      async function handleCheck() {
        setStatus("正在检查...");
        setHasUpdate(false);
        setResult("");
        const check = await checkLatest();
        if (!check.ok) { setStatus("检查失败: " + check.error); return; }
        if (isNewer(check.latest, version)) {
          setStatus(`发现新版本: ${check.latest} (当前 ${version})`);
          setHasUpdate(true);
        } else {
          setStatus(`已是最新版本 (${version})`);
        }
      }

      async function handleUpdate() {
        setStatus("正在更新...");
        setResult("");
        const r = await callLocalApi("/git-pull");
        if (r.ok) {
          setStatus("更新完成，重启 DSH 生效");
          setResult(r.stdout || "git pull 成功");
          setVersion(r.version || version);
          setHasUpdate(false);
        } else {
          setStatus("更新失败");
          setResult(r.error + "\n" + (r.stderr || ""));
        }
      }

      return h("div", { style: { padding: "12px", fontFamily: "system-ui" } },
        h("h3", { style: { margin: "0 0 12px" } },
          "dsh-purge-plus ",
          h("span", { style: { color: "#888", fontSize: "13px" } }, "v" + version)
        ),
        h("div", { style: { marginBottom: "12px" } },
          h("button", {
            onClick: handleCheck,
            style: { width: "100%", padding: "8px", background: "#2563eb", color: "#fff", border: "none", borderRadius: "6px", cursor: "pointer" }
          }, "检查更新")
        ),
        h("div", { style: { marginBottom: "12px", fontSize: "13px", color: "#666" } }, status),
        hasUpdate ? h("div", { style: { marginBottom: "12px" } },
          h("button", {
            onClick: handleUpdate,
            style: { width: "100%", padding: "8px", background: "#16a34a", color: "#fff", border: "none", borderRadius: "6px", cursor: "pointer" }
          }, "一键更新")
        ) : null,
        result ? h("div", {
          style: { fontSize: "12px", color: "#444", whiteSpace: "pre-wrap", maxHeight: "200px", overflowY: "auto" }
        }, result) : null
      );
    }

    function apply(ctx) {
      // 0.4 架构：面板内容注册到 main keyed slot（key 与侧栏条目 id 一致），
      // sidebar.panellist 只注册图标条目。
      ctx.slots.inject("main", () =>
        ctx.slots.register({
          name: "main",
          key: PAGE_KEY,
        }, SuitePanel)
      );
      ctx.slots.inject("sidebar.panellist", () =>
        ctx.slots.register({
          name: "sidebar.panellist",
          id: PAGE_KEY,
          order: 30,
          label: "purge-plus",
      }, PanelIcon)
      );
    }

    var module = { exports: {} };
    var exports = module.exports;
    exports.apply = apply;
    exports.inject = ["slots"];
    exports.name = "dsh-purge-plus";
    return module.exports;
  },
});
