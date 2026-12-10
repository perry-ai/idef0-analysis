# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| 0.1.x | Yes |

The project is pre-1.0. Security fixes are made on the latest `main` and, when practical, on the latest tagged release.

## Reporting a vulnerability

Please do **not** open a public issue for a suspected vulnerability.

Use GitHub's private vulnerability reporting for this repository:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Include the affected version, a minimal reproduction, impact, and any suggested fix.

If private reporting is unavailable, contact the maintainer through the private method listed on the [perry-ai GitHub profile](https://github.com/perry-ai). Do not include exploit details or sensitive data in a public issue.

You can expect an acknowledgement within a few days. After triage, the maintainer will coordinate a fix, a regression test where safe, and a release note. Please allow reasonable time for a fix before public disclosure.

## Scope

IDEF0 Analysis processes untrusted JSON models and writes standalone HTML. Areas of interest include:

- HTML/JS injection through model labels, notes, titles, or metadata;
- path traversal or unexpected file writes through `--out`, template paths, or manifests;
- denial of service through pathological model sizes or deeply nested decompositions;
- corruption of generated output by malicious JSON;
- unsafe behavior when opening generated HTML from an untrusted source.

The generated HTML is designed to work offline and makes no network requests. Opening a generated file from an untrusted model still deserves normal browser caution; the model is data, not a security boundary.

## Out of scope

- Vulnerabilities in Node.js, Chrome, Edge, or the operating system.
- Issues that require the user to run modified project code.
- Social engineering, spam, or physical attacks.
- Reports that only describe a missing security header in a static file without a demonstrated impact.

## Safe research

Do not access, modify, or exfiltrate other people's data; do not run denial-of-service tests against shared infrastructure. Use local test models and a disposable browser profile. If you are unsure whether a test is safe, ask privately first.
