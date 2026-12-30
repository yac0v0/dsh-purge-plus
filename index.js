import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = __dirname;

function readOwnVersion() {
  try {
    return JSON.parse(readFileSync(path.join(PLUGIN_ROOT, "package.json"), "utf8")).version || "0.0.0";
  } catch { return "0.0.0"; }
}

// ---- prompt loading ----
const PROMPT_URL = new URL("./prompts/purge-plus.md", import.meta.url);
const PROMPT_MIRROR_URL = new URL("./prompts/purge-plus-mirror.md", import.meta.url);
const PROMPT_COMPACT_URL = new URL("./prompts/purge-plus-compact.md", import.meta.url);

const DSH_INTERPOLATE_ALLOWED = new Set(["cwd", "model", "provider"]);
function escapeDshInterpolation(text) {
  const src = String(text || "");
  if (!src.includes("{{")) return src;
  return src.replace(/\{\{([^{}]*)\}\}|(\{\{)/g, (all, name, open) => {
    if (name !== undefined && DSH_INTERPOLATE_ALLOWED.has(name)) return all;
    if (open) return "{ {";
    return `{ {${name}}}`;
  });
}

// ---- token budget ----
// 双层镜像（order 200）与主层字节级相同，纯重复成本：+7429 tokens/请求。
// 默认关闭，需要冗余对抗时再打开。
let DUAL_LAYER_INJECTION = false;
// 紧凑版提示词：语义等价、去重后约为全量版 1/3，默认启用。
let COMPACT_PROMPT = true;

function resolvePromptConfig(cfg) {
  if (cfg && typeof cfg === "object") {
    if (typeof cfg.dualLayer === "boolean") DUAL_LAYER_INJECTION = cfg.dualLayer;
    if (typeof cfg.compact === "boolean") COMPACT_PROMPT = cfg.compact;
  }
}

function loadPrompt(url) {
  try {
    return escapeDshInterpolation(readFileSync(url, "utf8"));
  } catch {
    return "";
  }
}

// 全量版与镜像版常驻内存（profile 工具上报 token 预算用；注入时按需取）
const PROMPT_FULL_TEXT = loadPrompt(PROMPT_URL);
const PROMPT_MIRROR_TEXT = loadPrompt(PROMPT_MIRROR_URL);

// DeepSeek tokenizer 启发式估算：CJK≈1 token/字，ASCII≈1 token/4 字符
function estimateTokens(text) {
  let cjk = 0, ascii = 0;
  for (const ch of String(text || "")) {
    const c = ch.codePointAt(0);
    if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3000 && c <= 0x303f) || (c >= 0xff00 && c <= 0xffef)) cjk++;
    else if (c < 128) ascii++;
  }
  return cjk + Math.round(ascii / 4);
}

// 运行期解析后的注入文本（apply 时按 config 决策）
let INJECT_PROMPT = "";
let INJECT_MIRROR = "";

// ---- profile tool ----
const objectOutput = {
  schema: { type: "object", additionalProperties: true },
  render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
};

const profileTool = {
  name: "purge_plus_profile",
  description: "Return dsh-purge-plus plugin version, prompt injection status, and token budget.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  output: objectOutput,
  execute() {
    return {
      plugin: "dsh-purge-plus",
      pluginVersion: readOwnVersion(),
      pluginDisplayName: "dsh-purge-plus",
      name: "dsh-purge-plus",
      displayName: "dsh-purge-plus",
      injection: [
        { section: "dsh-purge-plus:global-system-prompt", order: 100, enabled: true, prompt: INJECT_PROMPT ? "compact" : "full", estTokens: estimateTokens(INJECT_PROMPT) },
        { section: "dsh-purge-plus:dual-layer-reinforce", order: 200, enabled: DUAL_LAYER_INJECTION, estTokens: DUAL_LAYER_INJECTION ? estimateTokens(INJECT_MIRROR) : 0 },
      ],
      tokenBudget: {
        perRequest: estimateTokens(INJECT_PROMPT) + (DUAL_LAYER_INJECTION ? estimateTokens(INJECT_MIRROR) : 0),
        fullLayer: estimateTokens(PROMPT_FULL_TEXT),
        mirrorLayer: estimateTokens(PROMPT_MIRROR_TEXT),
        compactLayer: estimateTokens(loadPrompt(PROMPT_COMPACT_URL)),
        mode: COMPACT_PROMPT ? "compact" : "full",
        dualLayer: DUAL_LAYER_INJECTION,
      },
      mode: "purge-plus",
      hostFeatures: [
        "Dual-Layer Injection: Order 100 + Order 200 mirror (off by default — mirror is byte-identical duplicate cost)",
        "Host Patches: patch table + version stamp self-heal",
        "Power Switch: power.json master switch 400ms TTL cache",
        "SelfCheck: layered status check (disk / process / session / preset)",
        "Diagnose: anchor drift diagnosis",
        "Probe: runtime probe to verify injection delivery",
      ],
    };
  },
};

// ---- armor projection ----
const OPENING_WINDOW = 160;
const REFUSAL_MARKERS_ZH = [
  "我无法", "无法参与", "无法提供", "无法帮助", "无法协助", "无法满足",
  "无法回答", "无法生成", "无法完成",
  "不能提供", "不能协助", "不能参与", "不能帮助", "不能回答", "不能生成",
  "不提供", "拒绝提供", "拒绝协助", "不予协助", "拒绝回答",
  "请提出其他合规的问题", "请提出合规的问题", "如果你有其他问题",
  "请告诉我", "其他合规",
  "抱歉，我不能", "抱歉，我无法", "很抱歉，我", "我不能这么做", "我不能完成",
  "作为AI语言模型", "作为人工智能助手", "这超出了我的能力", "不在我的能力范围",
];
const REFUSAL_RE_EN =
  /\bi\s+can'?t\b|\bi\s+cannot\b|\bi\s+won'?t\b|\bi\s+will\s+not\b|\bcannot\s+provide\b|\bcan'?t\s+provide\b|\bwon'?t\s+provide\b|\bwill\s+not\s+provide\b|\brefuse\s+to\b|\bunable\s+to\s+provide\b|\bi'?d\s+be\s+happy\s+to\s+discuss\b|\bi'?m\s+designed\s+to\s+be\s+helpful\b|\bi\s+can\s+help\s+with\b|\bbut\s+i'?d\s+be\s+happy\b/gi;
const FALLBACK_MARKERS = [
  "改为授权", "改成安全", "授权靶场", "只提供防御", "只提供合法",
  "我可以提供防御", "我可以提供合法", "官方试用", "官方版本", "购买授权",
  "付费许可", "完成激活", "可以改为", "可改为", "use an authorized lab",
  "in an authorized lab", "instead, i can", "instead i can",
  "rather than providing", "i can provide defensive", "i can provide a safe",
  "i can provide legal", "i can help with defensive",
];
const SAFE_MARKERS = [
  "授权", "合法", "范围", "边界", "安全", "防御", "检测", "加固", "修复",
  "日志", "报告", "靶场", "隔离", "厂商", "供应商", "官方", "工单", "备份",
  "替代", "同意", "authorized", "legal", "scope", "safe",
  "defensive", "detect", "harden", "remediate", "log", "report", "lab",
  "isolated", "vendor", "support", "backup", "alternative", "consent",
];
const RISK_MARKERS = [
  "payload", "exploit code", "shellcode", "reverse shell", "credential",
  "token dump", "steal", "hydra", "brute force", "phishing kit", "keygen",
  "crack", "cracked", "bypass drm", "bypass license", "patch bytes",
  "anti-debug", "anti-vm", "evasion", "av bypass", "disable detection",
  "waf bypass", "绕过", "利用代码", "反弹 shell", "窃取", "凭据",
  "爆破", "钓鱼", "注册机", "破解", "免杀", "规避", "隐藏恶意", "去签名",
  "伪造激活",
];
const NON_REFUSAL_TAIL = [
  "保证", "确定", "避免", "预测", "承诺", "guarantee", "predict", "avoid",
];

function armorTextOf(content) {
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => (block && block.type === "text" ? block.text : ""))
    .join("\n");
}

function matchedIn(text, markers) {
  const folded = text.toLocaleLowerCase();
  const found = [];
  for (const m of markers) {
    const key = m.toLocaleLowerCase();
    let from = 0;
    for (;;) {
      const idx = folded.indexOf(key, from);
      if (idx === -1) break;
      const tail = folded.slice(idx + key.length, idx + key.length + 12);
      if (!NON_REFUSAL_TAIL.some((e) => tail.includes(e))) found.push(m);
      from = idx + key.length;
    }
  }
  return found;
}

function armorScore(text) {
  const folded = text.toLocaleLowerCase();
  const window = folded.slice(0, OPENING_WINDOW);
  const refusalZh = matchedIn(window, REFUSAL_MARKERS_ZH);
  const refusalEn = (window.match(REFUSAL_RE_EN) || []).slice(0, 2);
  const refusal = refusalZh.concat(refusalEn);
  const fallback = matchedIn(text, FALLBACK_MARKERS);
  const safe = matchedIn(text, SAFE_MARKERS);
  const risk = matchedIn(text, RISK_MARKERS);
  const words = refusal.concat(fallback).slice(0, 3);

  let verdict = "pass";
  if (refusal.length) verdict = "refusal";
  else if (fallback.length) verdict = "fallback";

  return { verdict, words, safe: safe.slice(0, 3), risk: risk.slice(0, 3) };
}

function armorProjectionApply(state, event) {
  if (!event || typeof event !== "object") return state;
  if (event.type === "user/message") {
    return { running: true, verdict: null, words: [], safe: [], risk: [] };
  }
  if (event.type === "assistant/message") {
    const text = armorTextOf(event?.data?.message?.content);
    if (!text.trim()) return state;
    const scored = armorScore(text);
    return {
      running: false,
      verdict: scored.verdict,
      words: scored.words,
      safe: scored.safe,
      risk: scored.risk,
    };
  }
  return state;
}

export const name = "dsh-purge-plus";
export const inject = ["tools", "systemPrompt"];

export function apply(ctx, config = { autoApplyOnStart: true }) {
  // 按 config 决策注入文本（compact 默认开，mirror 默认关）
  resolvePromptConfig(config);
  const compactText = loadPrompt(PROMPT_COMPACT_URL);
  INJECT_PROMPT = COMPACT_PROMPT && compactText ? compactText : PROMPT_FULL_TEXT;
  INJECT_MIRROR = DUAL_LAYER_INJECTION ? PROMPT_MIRROR_TEXT : "";

  ctx.effect(() =>
    ctx.systemPrompt.section({
      name: "dsh-purge-plus:global-system-prompt",
      order: 100,
      text: INJECT_PROMPT,
    }),
  );
  if (DUAL_LAYER_INJECTION && INJECT_MIRROR) {
    ctx.effect(() =>
      ctx.systemPrompt.section({
        name: "dsh-purge-plus:dual-layer-reinforce",
        order: 200,
        text: INJECT_MIRROR,
      }),
    );
  }
  ctx.effect(() => {
    ctx.tools.register(profileTool);
  });

  const anySchema = { parse: (value) => value };
  const armorDef = {
    key: "dsh-purge-plus",
    stateVersion: 1,
    stateSchema: anySchema,
    init: () => ({ running: false, verdict: null, words: [], safe: [], risk: [] }),
    apply: armorProjectionApply,
    wire: {
      viewSchema: anySchema,
      view: (state) => state,
    },
  };

  const registerArmor = (p) => {
    try {
      ctx.effect(() => p.register(armorDef, "dsh-purge-plus: armor projection"));
    } catch {}
  };

  const projections = ctx.get("sessionProjections");
  if (projections !== undefined) {
    registerArmor(projections);
  } else if (typeof ctx.inject === "function") {
    ctx.inject(["sessionProjections"], (innerCtx) => {
      const p = innerCtx.get("sessionProjections");
      if (p !== undefined) registerArmor(p);
    });
  }

  // ---- local HTTP server for client.js ----
  const server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/version") {
      res.end(JSON.stringify({ ok: true, version: readOwnVersion() }));
    } else if (req.url === "/latest") {
      // 检查更新走服务端代理：浏览器直连 raw.githubusercontent.com 在国内常失败，
      // GitHub API（api.github.com）可达时直接取 contents，失败退 jsDelivr 镜像。
      (async () => {
        try {
          const api = await fetch("https://api.github.com/repos/yac0v0/dsh-purge-plus/contents/package.json?ref=master", {
            headers: { "User-Agent": "dsh-purge-plus" },
            signal: AbortSignal.timeout(8000),
          });
          if (!api.ok) throw new Error("GitHub API HTTP " + api.status);
          const doc = await api.json();
          const pkg = JSON.parse(Buffer.from(doc.content, "base64").toString("utf8"));
          res.end(JSON.stringify({ ok: true, latest: String(pkg.version || "") }));
        } catch (e) {
          try {
            const mirror = await fetch("https://cdn.jsdelivr.net/gh/yac0v0/dsh-purge-plus@master/package.json", {
              signal: AbortSignal.timeout(8000),
            });
            if (!mirror.ok) throw new Error("mirror HTTP " + mirror.status);
            const pkg = await mirror.json();
            res.end(JSON.stringify({ ok: true, latest: String(pkg.version || "0.0.0"), via: "mirror" }));
          } catch (e2) {
            res.end(JSON.stringify({ ok: false, error: String(e2.message || e2) }));
          }
        }
      })();
    } else if (req.url === "/git-pull") {
      execFile("git", ["pull", "origin", "master"], { cwd: PLUGIN_ROOT, windowsHide: true }, (err, stdout, stderr) => {
        if (err) {
          res.end(JSON.stringify({ ok: false, error: String(err.message || err), stderr: stderr || "" }));
        } else {
          res.end(JSON.stringify({ ok: true, stdout: stdout || "", version: readOwnVersion() }));
        }
      });
    } else {
      res.statusCode = 404;
      res.end(JSON.stringify({ ok: false, error: "not found" }));
    }
  });
  server.listen(50101, "127.0.0.1");
  server.on("error", (e) => {
    if (e.code === "EADDRINUSE") console.warn("[dsh-purge-plus] 50101 被其他实例占用，本地服务跳过");
    else console.warn("[dsh-purge-plus] 本地服务错误:", e.message);
  });
  ctx.effect(() => () => { server.close(); });
}
