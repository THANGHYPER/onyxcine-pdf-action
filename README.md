# Onyxcine PDF & OG Image GitHub Action

Zero-dependency GitHub Action (`node20`) to generate print-ready commercial PDFs (`Markdown`, `HTML`, `URL`, or typed JSON templates) and `1200x630` Open Graph cards in CI/CD without Puppeteer, Chromium binaries, or Docker Gotenberg containers.

- **GitHub Marketplace (Official Action):** [Onyxcine PDF & OG Image Generator](https://github.com/marketplace/actions/onyxcine-pdf-og-image-generator)
- **Playground & API Keys (`50 free renders/mo`, no card, code `FOUNDING15` for 15% off direct plans):** [https://onyxcine.com/pdf](https://onyxcine.com/pdf)
- **RapidAPI Hub (1-Click PayPal / Card Billing):** [https://rapidapi.com/StudioOnyxcine/api/onyxcine-pdf-og-image-api](https://rapidapi.com/StudioOnyxcine/api/onyxcine-pdf-og-image-api)
- **API Reference:** [https://onyxcine.com/pdf/docs](https://onyxcine.com/pdf/docs)
- **Serverless Bundle & Latency Benchmark:** [https://onyxcine.com/pdf/benchmark](https://onyxcine.com/pdf/benchmark)

## Quick Start

### 1. Generate a Release Notes PDF on Every Tag

```yaml
name: Build Release Notes PDF
on:
  push:
    tags: ["v*"]

jobs:
  release-pdf:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Render Release PDF
        id: pdf
        uses: THANGHYPER/onyxcine-pdf-action@v1
        with:
          api-key: ${{ secrets.ONYXCINE_PDF_API_KEY }}
          mode: markdown
          input-file: CHANGELOG.md
          title: Release Notes
          brand-name: Acme Cloud
          output-path: dist/release-notes.pdf

      - uses: actions/upload-artifact@v4
        with:
          name: release-notes-pdf
          path: ${{ steps.pdf.outputs.file-path }}
```

### 2. Generate a Typed Commercial Invoice PDF from JSON

```yaml
      - uses: THANGHYPER/onyxcine-pdf-action@v1
        with:
          api-key: ${{ secrets.ONYXCINE_PDF_API_KEY }}
          mode: template
          template: invoice
          input-file: billing/invoice-data.json
          output-path: dist/invoice.pdf
```

### 3. Generate a 1200x630 OG Image Card on Push

```yaml
      - uses: THANGHYPER/onyxcine-pdf-action@v1
        with:
          api-key: ${{ secrets.ONYXCINE_PDF_API_KEY }}
          mode: og-card
          template: og-card
          image-type: png
          content: |
            {
              "eyebrow": "RELEASE NOTES",
              "title": "Onyxcine PDF Action v1.0",
              "subtitle": "Zero-Puppeteer PDFs & OG cards in GitHub Actions",
              "domain": "onyxcine.com/pdf"
            }
          output-path: public/og-release.png
```

## Inputs

| Input | Default | Description |
|---|---|---|
| `api-key` | *(required)* | Onyxcine PDF Bearer API key (`50` free/mo at `https://onyxcine.com/pdf#api-keys`) |
| `mode` | `markdown` | `markdown`, `html`, `template`, `url`, or `og-card` |
| `input-file` | — | Workspace-relative file path for Markdown, HTML, or JSON |
| `content` | — | Inline Markdown, HTML, or JSON string when `input-file` is omitted |
| `url` | — | Public HTTPS/HTTP URL (`mode=url` or `mode=og-card`) |
| `template` | — | `invoice`, `receipt`, `ai-report`, `proposal`, `certificate`, or `og-card` |
| `title` / `subtitle` / `brand-name` / `accent-color` / `footer-text` | — | Optional styling overrides for `mode=markdown` |
| `format` | `a4` | `a4` or `letter` |
| `landscape` | `false` | `true` or `false` |
| `image-type` | `png` | `png` or `webp` (`mode=og-card`) |
| `output-path` | `dist/onyxcine-output.pdf` | Workspace-relative output file path |
| `base-url` | `https://onyxcine.com` | Onyxcine API origin (`https://` required) |
| `timeout-ms` | `35000` | Request timeout in milliseconds |

## Outputs

| Output | Description |
|---|---|
| `file-path` | Workspace-relative path of the saved PDF or OG image |
| `bytes` | File size in bytes |
| `content-type` | HTTP `Content-Type` returned by Onyxcine |
| `render-ms` | Server-side render time in milliseconds |
| `credits-remaining` | Remaining monthly/pack credits after render |

## Security & Ecosystem

- Zero external npm runtime dependencies (`node20` built-ins only).
- Automatically masks `api-key` in GitHub Actions logs (`::add-mask::`), redacts keys from error output, blocks SSRF/private IP URLs, and restricts file reads/writes inside `$GITHUB_WORKSPACE`.
- Companion MIT packages: [`onyxcine-pdf-mcp`](https://github.com/THANGHYPER/onyxcine-pdf-mcp) · [`n8n-nodes-onyxcine-pdf`](https://github.com/THANGHYPER/n8n-nodes-onyxcine-pdf) · [`onyxcine-pdf`](https://github.com/THANGHYPER/onyxcine-pdf) · [`nextjs-invoice-pdf-templates`](https://github.com/THANGHYPER/nextjs-invoice-pdf-templates).
