import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runAction } from "../src/index.mjs";

function makeTempWorkspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "onyxcine-action-"));
}

test("markdown mode reads input-file, writes PDF, and writes GITHUB_OUTPUT", async () => {
  const ws = makeTempWorkspace();
  try {
    fs.writeFileSync(path.join(ws, "RELEASE.md"), "# Release v1.2.0\n\n- Added edge PDF rendering\n", "utf8");
    const outputFile = path.join(ws, "github-output.txt");
    fs.writeFileSync(outputFile, "", "utf8");

    const seen = [];
    const logs = [];
    const fakePdf = Buffer.from("%PDF-1.7\n1 0 obj\n%%EOF\n");

    const res = await runAction({
      env: {
        GITHUB_ACTIONS: "true",
        GITHUB_WORKSPACE: ws,
        GITHUB_OUTPUT: outputFile,
        "INPUT_API-KEY": "onyx_secret_12345",
        INPUT_MODE: "markdown",
        "INPUT_INPUT-FILE": "RELEASE.md",
        INPUT_TITLE: "Release v1.2.0",
        "INPUT_BRAND-NAME": "Onyxcine",
        "INPUT_OUTPUT-PATH": "out/release.pdf",
      },
      log: (line) => logs.push(line),
      fetch: async (url, init) => {
        seen.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization });
        return new Response(fakePdf, {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "X-Onyxcine-Render-Ms": "412",
            "X-Onyxcine-Credits-Remaining": "49",
          },
        });
      },
    });

    assert.equal(logs[0], "::add-mask::onyx_secret_12345");
    assert.equal(seen[0].url, "https://onyxcine.com/api/v1/pdf");
    assert.equal(seen[0].auth, "Bearer onyx_secret_12345");
    assert.equal(seen[0].body.title, "Release v1.2.0");
    assert.equal(seen[0].body.brandName, "Onyxcine");
    assert.equal(res.filePath, "out/release.pdf");
    assert.equal(res.bytes, fakePdf.byteLength);
    assert.equal(res.renderMs, "412");
    assert.equal(res.creditsRemaining, "49");
    assert.equal(fs.existsSync(path.join(ws, "out/release.pdf")), true);

    const ghOut = fs.readFileSync(outputFile, "utf8");
    assert.match(ghOut, /file-path<<ghadelimiter_[0-9a-f]+\nout\/release\.pdf\n/);
    assert.match(ghOut, /render-ms<<ghadelimiter_[0-9a-f]+\n412\n/);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("template mode retries once on 503 Retry-After and saves invoice PDF", async () => {
  const ws = makeTempWorkspace();
  try {
    let calls = 0;
    const sleeps = [];
    const invoiceBytes = Buffer.from("%PDF-1.7\ninvoice\n");

    const res = await runAction({
      env: {
        GITHUB_WORKSPACE: ws,
        "INPUT_API-KEY": "onyx_test_key",
        INPUT_MODE: "template",
        INPUT_TEMPLATE: "invoice",
        INPUT_CONTENT: JSON.stringify({ invoiceNumber: "INV-2026-01", total: 149 }),
        "INPUT_OUTPUT-PATH": "artifacts/inv.pdf",
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetch: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response("busy", { status: 503, headers: { "Retry-After": "3" } });
        }
        return new Response(invoiceBytes, {
          status: 200,
          headers: { "Content-Type": "application/pdf", "X-Onyxcine-Render-Ms": "505" },
        });
      },
    });

    assert.equal(calls, 2);
    assert.deepEqual(sleeps, [3000]);
    assert.equal(res.filePath, "artifacts/inv.pdf");
    assert.equal(res.bytes, invoiceBytes.byteLength);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("og-card mode posts to /api/v1/screenshot with png image type", async () => {
  const ws = makeTempWorkspace();
  try {
    let seenEndpoint = "";
    let seenBody = null;
    const pngStub = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

    const res = await runAction({
      env: {
        GITHUB_WORKSPACE: ws,
        "INPUT_API-KEY": "onyx_og_key",
        INPUT_MODE: "og-card",
        INPUT_TEMPLATE: "og-card",
        INPUT_CONTENT: JSON.stringify({ title: "Onyxcine PDF Action v1.0" }),
        "INPUT_IMAGE-TYPE": "png",
        "INPUT_OUTPUT-PATH": "public/og.png",
      },
      fetch: async (url, init) => {
        seenEndpoint = url;
        seenBody = JSON.parse(init.body);
        return new Response(pngStub, { status: 200, headers: { "Content-Type": "image/png" } });
      },
    });

    assert.equal(seenEndpoint, "https://onyxcine.com/api/v1/screenshot");
    assert.equal(seenBody.template, "og-card");
    assert.deepEqual(seenBody.options, { type: "png" });
    assert.equal(res.contentType, "image/png");
    assert.equal(res.filePath, "public/og.png");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("security guards block SSRF, insecure base-url, path traversal, and redact api-key", async () => {
  const ws = makeTempWorkspace();
  try {
    await assert.rejects(
      () =>
        runAction({
          env: {
            GITHUB_WORKSPACE: ws,
            "INPUT_API-KEY": "onyx_secret",
            INPUT_MODE: "url",
            INPUT_URL: "http://127.0.0.1/admin",
          },
          fetch: async () => {
            throw new Error("should not call fetch");
          },
        }),
      /blocked local or private host/,
    );

    await assert.rejects(
      () =>
        runAction({
          env: {
            GITHUB_WORKSPACE: ws,
            "INPUT_API-KEY": "onyx_secret",
            INPUT_MODE: "markdown",
            INPUT_CONTENT: "# Hi",
            "INPUT_BASE-URL": "http://onyxcine.com",
          },
        }),
      /must use https:\/\//,
    );

    await assert.rejects(
      () =>
        runAction({
          env: {
            GITHUB_WORKSPACE: ws,
            "INPUT_API-KEY": "onyx_secret",
            INPUT_MODE: "markdown",
            INPUT_CONTENT: "# Hi",
            "INPUT_OUTPUT-PATH": "../../escape.pdf",
          },
        }),
      /must stay inside the workspace/,
    );

    await assert.rejects(
      () =>
        runAction({
          env: {
            GITHUB_WORKSPACE: ws,
            "INPUT_API-KEY": "onyx_top_secret_999",
            INPUT_MODE: "markdown",
            INPUT_CONTENT: "# Hi",
          },
          fetch: async () =>
            new Response(JSON.stringify({ message: "Bad token onyx_top_secret_999" }), { status: 401 }),
        }),
      (err) => {
        assert.equal(err.message.includes("onyx_top_secret_999"), false);
        assert.match(err.message, /\[REDACTED\]/);
        return true;
      },
    );
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("action.yml declares required Marketplace metadata and node20 runtime", () => {
  const yml = fs.readFileSync(new URL("../action.yml", import.meta.url), "utf8");
  assert.match(yml, /^name:\s+"Onyxcine PDF & OG Image Generator"/m);
  assert.match(yml, /^description:\s+"/m);
  assert.match(yml, /^branding:\r?\n\s+icon:\s+"file-text"\r?\n\s+color:\s+"blue"/m);
  assert.match(yml, /using:\s+"node20"/);
  assert.match(yml, /main:\s+"src\/index\.mjs"/);
});
