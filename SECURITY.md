# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `2.0.x` | Yes |
| `< 2.0` | No (upgrade to `2.0.x`) |

---

## Reporting a Vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Instead, report potential vulnerabilities privately using **GitHub Security Advisories**:

1. Navigate to the repository's **Security** tab: `https://github.com/nimagh05/DocSearch/security/advisories/new`.
2. Include a clear description of the vulnerability, affected component/version, reproduction steps or proof-of-concept, and potential impact.

You can expect an initial acknowledgment within **7 days**. Once a fix is verified and ready for release, we will coordinate disclosure and credit reporters who wish to be acknowledged.

---

## Security Architecture Highlights

DocSearch incorporates the following defense-in-depth controls by default:

- **SQL-Enforced Collection ACLs:** Every retrieval and document query filters inside PostgreSQL (`collection_id = ANY(@allowed)`). Non-members receive `404 resource.not_found` rather than `403` to prevent resource ID enumeration.
- **Upload Validation & Safe Storage:** Uploads accept PDF files only (`application/pdf` extension + `%PDF-` magic-byte header validation), enforce configurable size limits (`Storage:MaxUploadMb` with Kestrel headroom), sanitize file names, and persist files under generated GUID storage paths.
- **Two-Layer Rate Limiting:** Auth endpoints enforce both per-`IP:account` brute-force limits and global per-IP anti-spraying limits; `/api/v1/ask`, `/api/v1/ask/stream`, and document uploads enforce per-user quotas returning RFC 7807 `429 rate.limited` with `Retry-After`.
- **Strict CORS & Proxy Boundaries:** `Cors:AllowedOrigins` requires explicit origins (no `AllowAnyOrigin` with credentials). Reverse proxy header forwarding (`X-Forwarded-For` / `X-Forwarded-Proto`) is restricted to loopback or explicitly configured `Network:TrustedProxyCidrs` (`ForwardLimit=1`).
- **Loopback-Default Container Bindings:** `docker-compose.yml` binds host ports to `127.0.0.1` by default (`BIND_HOST=127.0.0.1`).
- **Prompt Injection & Safe Rendering:** Document excerpts are isolated as untrusted data inside the prompt boundary; answers are rendered safely without `innerHTML` or HTML execution.
- **Zero-Storage Embeddable Widget:** `<docsearch-widget>` renders inside a Shadow DOM (`all: initial`), keeps injected JWTs in private JS memory only, and avoids `localStorage`, `sessionStorage`, and external CDNs.
- **Dependency & Secret Hygiene:** `Directory.Packages.props` enables `CentralPackageTransitivePinningEnabled=true`; CI executes automated secret scanning and `dotnet list package --vulnerable --include-transitive`.
