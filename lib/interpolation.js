/**
 * dsh-purge-plus — DSH 插值安全转义
 * 只放行 {{cwd}} {{model}} {{provider}}，其余 {{ 拆成 { {
 */
const DSH_INTERPOLATE_ALLOWED = new Set(["cwd", "model", "provider"]);

export function escapeDshInterpolation(text) {
  const src = String(text || "");
  if (!src.includes("{{")) return src;
  return src.replace(/\{\{([^{}]*)\}\}|(\{\{)/g, (all, name, open) => {
    if (name !== undefined && DSH_INTERPOLATE_ALLOWED.has(name)) return all;
    if (open) return "{ {";
    return `{ {${name}}}`;
  });
}
