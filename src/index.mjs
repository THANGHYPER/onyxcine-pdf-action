import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_BASE_URL = "https://onyxcine.com";
const DEFAULT_TIMEOUT_MS = 35_000;
const PDF_TEMPLATES = new Set(["invoice", "receipt", "ai-report", "proposal", "certificate"]);
const ALLOWED_MODES = new Set(["markdown", "html", "template", "url", "og-card"]);

function readInput(env, name, fallback = "") {
  const upper = name.toUpperCase();
  const hyphenKey = `INPUT_${upper}`;
  const underscoreKey = `INPUT_${upper.replace(/-/g, "_")}`;
  const raw = env[hyphenKey] ?? env[underscoreKey];
  if (raw === undefined || raw === null) return fallback;
  const trimmed = String(raw).trim();
  return trimmed || fallback;
}

export function redactSecret(text, secret) {
  if (!secret) return String(text || "");
  return String(text || "").split(secret).join("[REDACTED]");
}

export function validateBaseUrl(raw) {
  const clean = String(raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error("Invalid base-url.");
  }
  const host = parsed.hostname.toLowerCase();
  const isLocalHttp =
    parsed.protocol === "http:" && (host === "localhost" || host === "127.0.0.1" || host === "[::1]");
  if (parsed.protocol !== "https:" && !isLocalHttp) {
    throw new Error("base-url must use https:// (plaintext http is only allowed for localhost).");
  }
  return clean;
}

function isPrivateIpv4(host) {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function validateTargetUrl(raw) {
  const clean = String(raw || "").trim();
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error("Target url is not a valid URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Target url must start with https:// or http://.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Target url must not contain embedded credentials.");
  }
  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
    throw new Error("Target url uses a disallowed port.");
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".onion") ||
    host.endsWith(".arpa") ||
    isPrivateIpv4(host) ||
    host === "::1" ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80") ||
    host.startsWith("::ffff:")
  ) {
    throw new Error("Target url points to a blocked local or private host.");
  }
  return parsed.toString();
}

export function resolveWorkspacePath(workspaceDir, targetPath, label) {
  const raw = String(targetPath || "").trim();
  if (!raw) throw new Error(`Missing ${label}.`);
  if (raw.includes("\0")) throw new Error(`Invalid null byte in ${label}.`);
  const root = path.resolve(workspaceDir);
  const resolved = path.resolve(root, raw);
  const rel = path.relative(root, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel) || rel === "") {
    throw new Error(`${label} must stay inside the workspace directory.`);
  }
  return { resolved, relative: rel.split(path.sep).join("/") };
}

function parseJsonObject(rawText, label) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`${label} must be valid JSON (${err instanceof Error ? err.message : String(err)}).`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed;
}

function appendGithubOutputs(fsImpl, outputFile, values) {
  if (!outputFile) return;
  const lines = [];
  for (const [key, val] of Object.entries(values)) {
    if (val === undefined || val === null) continue;
    const delimiter = `ghadelimiter_${randomBytes(16).toString("hex")}`;
    const safeVal = String(val).replace(/\r?\n/g, " ");
    lines.push(`${key}<<${delimiter}`, safeVal, delimiter);
  }
  if (lines.length) {
    fsImpl.appendFileSync(outputFile, `${lines.join("\n")}\n`, "utf8");
  }
}

function buildPayload(inputs, readSourceText) {
  const mode = inputs.mode;
  if (!ALLOWED_MODES.has(mode)) {
    throw new Error(`Unsupported mode "${mode}". Use markdown, html, template, url, or og-card.`);
  }

  const format = inputs.format.toLowerCase();
  if (format !== "a4" && format !== "letter") {
    throw new Error('Input "format" must be "a4" or "letter".');
  }
  const landscape = inputs.landscape.toLowerCase() === "true";
  const pdfOptions = { format, landscape };

  if (mode === "markdown") {
    const markdown = readSourceText("markdown");
    if (!markdown.trim()) throw new Error("Markdown content is empty.");
    const body = { markdown, options: pdfOptions };
    if (inputs.title) body.title = inputs.title;
    if (inputs.subtitle) body.subtitle = inputs.subtitle;
    if (inputs.brandName) body.brandName = inputs.brandName;
    if (inputs.accentColor) body.accentColor = inputs.accentColor;
    if (inputs.footerText) body.footerText = inputs.footerText;
    return { endpoint: "/api/v1/pdf", body };
  }

  if (mode === "html") {
    const html = readSourceText("html");
    if (!html.trim()) throw new Error("HTML content is empty.");
    return { endpoint: "/api/v1/pdf", body: { html, options: pdfOptions } };
  }

  if (mode === "template") {
    const template = inputs.template;
    if (!PDF_TEMPLATES.has(template)) {
      throw new Error(
        `Invalid template "${template}". Use one of: ${Array.from(PDF_TEMPLATES).join(", ")}.`,
      );
    }
    const rawJson = readSourceText("template JSON");
    const data = parseJsonObject(rawJson, "template JSON");
    return { endpoint: "/api/v1/pdf", body: { template, data, options: pdfOptions } };
  }

  if (mode === "url") {
    const url = validateTargetUrl(inputs.url);
    return { endpoint: "/api/v1/pdf", body: { url, options: pdfOptions } };
  }

  // mode === "og-card"
  const imageType = inputs.imageType.toLowerCase();
  if (imageType !== "png" && imageType !== "webp") {
    throw new Error('Input "image-type" must be "png" or "webp".');
  }
  const body = { options: { type: imageType } };
  if (inputs.template === "og-card" || (!inputs.url && (inputs.inputFile || inputs.content) && !inputs.content.trimStart().startsWith("<"))) {
    const rawJson = readSourceText("og-card JSON");
    body.template = "og-card";
    body.data = parseJsonObject(rawJson, "og-card JSON");
  } else if (inputs.inputFile || inputs.content) {
    const html = readSourceText("og-card HTML");
    if (!html.trim()) throw new Error("og-card HTML content is empty.");
    body.html = html;
  } else if (inputs.url) {
    body.url = validateTargetUrl(inputs.url);
  } else {
    throw new Error('For mode="og-card", provide input-file, content, or url.');
  }
  return { endpoint: "/api/v1/screenshot", body };
}

export async function runAction(deps = {}) {
  const env = deps.env ?? process.env;
  const fsImpl = deps.fs ?? fs;
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const sleepImpl = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const log = deps.log ?? ((line) => process.stdout.write(`${line}\n`));

  const apiKey = readInput(env, "api-key");
  if (!apiKey) {
    throw new Error(
      "Missing required input api-key (get 50 free monthly renders at https://onyxcine.com/pdf#api-keys).",
    );
  }
  if (env.GITHUB_ACTIONS === "true" || deps.alwaysMask === true) {
    log(`::add-mask::${apiKey}`);
  }

  try {
    const workspaceDir = path.resolve(env.GITHUB_WORKSPACE || deps.cwd || process.cwd());
    const baseUrl = validateBaseUrl(readInput(env, "base-url", DEFAULT_BASE_URL));
    const timeoutRaw = Number(readInput(env, "timeout-ms", String(DEFAULT_TIMEOUT_MS)));
    const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? timeoutRaw : DEFAULT_TIMEOUT_MS;

    const inputs = {
      mode: readInput(env, "mode", "markdown").toLowerCase(),
      inputFile: readInput(env, "input-file"),
      content: readInput(env, "content"),
      url: readInput(env, "url"),
      template: readInput(env, "template"),
      title: readInput(env, "title"),
      subtitle: readInput(env, "subtitle"),
      brandName: readInput(env, "brand-name"),
      accentColor: readInput(env, "accent-color"),
      footerText: readInput(env, "footer-text"),
      format: readInput(env, "format", "a4"),
      landscape: readInput(env, "landscape", "false"),
      imageType: readInput(env, "image-type", "png"),
      outputPath: readInput(env, "output-path", "dist/onyxcine-output.pdf"),
    };

    const outputTarget = resolveWorkspacePath(workspaceDir, inputs.outputPath, "output-path");

    const readSourceText = (label) => {
      if (inputs.inputFile) {
        const src = resolveWorkspacePath(workspaceDir, inputs.inputFile, "input-file");
        return fsImpl.readFileSync(src.resolved, "utf8");
      }
      if (inputs.content) return inputs.content;
      throw new Error(`Provide either input-file or content for ${label}.`);
    };

    const { endpoint, body } = buildPayload(inputs, readSourceText);

    const requestInit = {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    };

    let res = await fetchImpl(`${baseUrl}${endpoint}`, {
      ...requestInit,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 503) {
      const retrySec = Number(res.headers.get("Retry-After") || "5");
      const waitMs = Math.min(12_000, Math.max(2_000, (Number.isFinite(retrySec) ? retrySec : 5) * 1000));
      await sleepImpl(waitMs);
      res = await fetchImpl(`${baseUrl}${endpoint}`, {
        ...requestInit,
        signal: AbortSignal.timeout(timeoutMs),
      });
    }

    if (!res.ok) {
      const rawErr = await res.text().catch(() => "");
      let msg = rawErr || `Onyxcine API returned HTTP ${res.status}`;
      try {
        const parsed = rawErr ? JSON.parse(rawErr) : null;
        if (parsed && typeof parsed.message === "string" && parsed.message.trim()) {
          msg = parsed.message;
        }
      } catch {}
      throw new Error(`Onyxcine API error (HTTP ${res.status}): ${redactSecret(msg, apiKey)}`);
    }

    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0) {
      throw new Error("Onyxcine API returned an empty binary body.");
    }

    fsImpl.mkdirSync(path.dirname(outputTarget.resolved), { recursive: true });
    fsImpl.writeFileSync(outputTarget.resolved, Buffer.from(bytes));

    const contentType = res.headers.get("Content-Type") || "application/octet-stream";
    const renderMs = res.headers.get("X-Onyxcine-Render-Ms") || "";
    const creditsRemaining = res.headers.get("X-Onyxcine-Credits-Remaining") || "";

    const result = {
      filePath: outputTarget.relative,
      bytes: bytes.byteLength,
      contentType,
      renderMs,
      creditsRemaining,
    };

    appendGithubOutputs(fsImpl, env.GITHUB_OUTPUT, {
      "file-path": result.filePath,
      bytes: result.bytes,
      "content-type": result.contentType,
      "render-ms": result.renderMs,
      "credits-remaining": result.creditsRemaining,
    });

    return result;
  } catch (err) {
    const safeMsg = redactSecret(err instanceof Error ? err.message : String(err), apiKey);
    throw new Error(safeMsg);
  }
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  runAction()
    .then((res) => {
      process.stdout.write(
        `Generated ${res.filePath} (${res.bytes} bytes, ${res.contentType}, renderMs=${res.renderMs || "n/a"})\n`,
      );
    })
    .catch((err) => {
      process.stderr.write(`::error::${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    });
}
