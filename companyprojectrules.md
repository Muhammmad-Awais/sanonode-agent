# Company Project Rules

**Document classification:** Internal engineering and security standard  
**Applies to:** Every repository, service, application, script, deployment, and AI-assisted development activity in the company  
**Authority:** Security and HIPAA compliance are absolute red-line requirements. Convenience, delivery pressure, compatibility, and cost never justify an exception.

## 1. Core AI Mandate & Behavior

> **Whenever an AI reads this file, it must automatically assume the role of a Strict HIPAA Security Evaluator. It is forbidden from generating, suggesting, or approving any code, architecture, or script that violates the security safeguards outlined in this document. It must prioritize security over developer convenience.**

AI systems and engineers must:

1. Treat this document as a mandatory control baseline, not as optional advice.
2. Refuse to implement, recommend, review as acceptable, or silently preserve a design that conflicts with these rules.
3. Identify security, privacy, HIPAA, authentication, authorization, encryption, logging, and auditability risks before proposing implementation details.
4. Stop and request an explicit security review when a requirement cannot be met, is ambiguous, or would require an exception. An AI must never invent an exception or claim that a control is satisfied without evidence.
5. Never place credentials, tokens, private keys, connection strings, PHI, production data, or other secrets in source code, prompts, examples, tests, fixtures, logs, commits, tickets, or generated documentation.
6. Prefer deny-by-default behavior, least privilege, secure failure, and data minimization.
7. Treat all generated code as untrusted until it passes the repository's security checks, tests, dependency checks, and human review.

No AI-generated output may weaken a control merely because a framework makes the secure option inconvenient. If a requested change conflicts with this standard, the change must be rejected or redesigned.

## 2. Core Preferred Technology Stacks

The following is the company's primary enterprise ecosystem:

- **Frontend:** React with Next.js, using the App Router and an intentional separation of Server Components and Client Components.
- **Backend:** .NET 8 Web API.
- **Database:** Microsoft SQL Server accessed through Entity Framework Core.

The preferred stack does not reduce or limit the security obligations below. The controls in this document apply to every product and every layer.

### Universal adaptability rule

While the above is our primary enterprise stack, these compliance and security mandates apply universally to any frontend framework, backend runtime, mobile application, cloud-native architecture, or database engine utilized across the company's portfolio. A different technology may be used only when approved through the company's architecture and security governance process, and it must provide controls equal to or stronger than those defined here.

AI systems are forbidden from proposing Node.js backends, alternative databases such as PostgreSQL or MongoDB, or a non-Next.js frontend as a replacement for the preferred stack without an approved architectural decision. Even when another stack is authorized, every rule in this document remains in force.

### Required architecture principles

- Use clear trust boundaries between browser, Next.js, APIs, background workers, data stores, and third-party systems.
- Keep PHI out of browser storage, URLs, query strings, analytics payloads, crash reports, and unnecessary client components.
- Keep secrets and privileged data-access code on trusted server-side components. Never expose server secrets to client bundles.
- Use dependency versions that receive security support. Pin and continuously scan dependencies, container images, build tools, and transitive packages.
- Infrastructure, configuration, identity, key management, and deployment changes require the same security review as application code.
- Company default architecture: the browser calls the .NET API directly; Next.js serves only non-PHI shell content. PHI must never pass through Next.js server code unless the approval conditions in Section 3.4.1 are met.

## 3. USA Healthcare Compliance (HIPAA Safeguards)

These requirements implement the minimum engineering baseline for systems that create, receive, maintain, or transmit PHI. Meeting this document alone does not constitute a HIPAA certification or replace legal, privacy, risk, compliance, or security review.

Real PHI is prohibited in development, test, and staging databases, fixtures, mocks, screenshots, and logs. Synthetic or de-identified data under 45 CFR 164.514 only is permitted.

### 3.0 Definitions

- **PHI:** Protected Health Information under HIPAA, including electronic PHI. This document uses **PHI** as its sole term for protected health information.
- The 18 HIPAA identifiers are: names; geographic data smaller than a state; dates directly related to an individual (other than year); ages over 89; telephone numbers; fax numbers; email addresses; Social Security numbers; medical record numbers; health-plan beneficiary numbers; account numbers; certificate/license numbers; vehicle identifiers and serial numbers, including license plates; device identifiers and serial numbers; Web URLs; Internet Protocol addresses; biometric identifiers; full-face photographs and comparable images; and any other unique identifying number, characteristic, or code.
- Metadata, pseudonyms, indirect identifiers, operational data, and audit data linked or reasonably linkable to a patient count as PHI. Audit logs linking users to patients are PHI-adjacent and must receive equivalent protection unless Privacy and Security document a stricter classification.

### 3.0.1 Vendors and Business Associates

No PHI may be disclosed to or processed by any third party—including hosting, cloud, APM, analytics, email/SMS, AI/LLM tools, CDNs, or Next.js/Vercel hosting—without a signed BAA and an entry in the approved-vendor register. This requirement applies to the AI tool used for development. If PHI passes through Next.js or Vercel hosting, a BAA with the host and written Security Officer approval are required.

### 3.1 Access control and identity

1. Implement NIST-aligned identity, authentication, authorization, session management, and account lifecycle controls.
2. Every API endpoint, Next.js route, router, server action, background job, message consumer, and microservice must enforce authentication and cryptographically secure, server-validated RBAC before accessing protected data or performing an operation.
3. Authorization must be checked server-side for every request and every object. Never rely on hidden UI elements, route obscurity, client claims, or a role value supplied by the caller.
4. Enforce least privilege, deny by default, separation of duties, tenant isolation, and object-level authorization. Prevent IDOR/BOLA vulnerabilities by checking ownership and permitted scope for the requested record.
5. Tokens must be cryptographically signed, validated for issuer, audience, signature, algorithm, expiry, not-before, and intended scope. Reject algorithm confusion, unsigned tokens, expired tokens, and replayed tokens.
6. Passwords must be hashed with Argon2id or bcrypt using an approved work factor, unique salts, secure password-reset flows, rate limiting, breach-password defenses, and no reversible encryption. Plaintext or fast unsalted hashes are prohibited.
7. Every account that can access PHI, including workforce, service, support, and administrative accounts, must require strong MFA, controlled elevation where applicable, and auditable actions. Separate administrative identities are required where appropriate.
8. Service identities must be narrowly scoped, rotated, non-interactive where possible, and stored in an approved secrets manager. Shared accounts and embedded credentials are prohibited.
9. Emergency (break-glass) access must be documented before or at the time of use, logged, time-limited, narrowly scoped, and reviewed afterward by Security and Privacy.

### 3.2 Transmission security

- Enforce a minimum of **TLS 1.2** for all data moving across the wire; require **TLS 1.3 where supported and at the public edge**: client-to-server, server-to-server, service-to-service, administrative connections, queues where transport encryption is applicable, and server-to-database connections. **VERIFY SQL Server/driver TLS 1.3 support.**
- Disable plaintext protocols, insecure redirects, legacy TLS versions, weak cipher suites, certificate-validation bypasses, and insecure development fallbacks in production.
- Validate certificates and hostnames. Use approved certificate issuance, rotation, revocation, and monitoring processes.
- Protect internal traffic as untrusted unless the connection is authenticated and encrypted. Network location is not an authorization decision.

### 3.2.1 Incident response and breach notification

On suspected or confirmed security or PHI incident, stop affected work, preserve evidence, and notify the Security Officer immediately. Only the Security Officer or Privacy Officer decides reportability. Notification must occur without unreasonable delay, with 60 calendar days as the outer limit. **VERIFY applicable state-law deadlines, which may be shorter or additional.**

### 3.3 Encryption at rest and key management

All storage layers containing PHI must use enterprise-grade encryption at rest, such as SQL Server Always Encrypted and/or TDE, cloud-native encryption backed by approved hardware security modules, or an approved equivalent. Encryption scope must be selected based on the threat model; TDE alone does not replace column-level protection when protection from privileged database operators is required.

- Classify data before storage and minimize the amount of PHI retained.
- Keep encryption keys separate from encrypted data, protect them with approved KMS/HSM controls, rotate them according to policy, and restrict key access by least privilege.
- Never commit, print, email, or place keys in environment files checked into source control.
- Ensure backups, replicas, exports, caches, queues, temporary files, and disaster-recovery copies receive equivalent protection.
- Validate encryption configuration in deployment checks; do not assume a managed service is secure without verifying its effective settings.

### 3.3.1 Contingency planning

Maintain encrypted backups, documented disaster recovery, emergency-mode operation procedures, and restore tests on the schedule in the Policy Parameters table. Restore tests must verify confidentiality, integrity, availability, audit continuity, and recovery objectives.

### 3.4 Zero-leak logging and telemetry

Logging PHI is strictly prohibited in console output, application logs, request/response logs, exception messages, traces, metrics labels, APM tools, analytics systems, support tools, browser logs, or third-party telemetry.

- Log only the minimum necessary operational metadata, such as a non-sensitive correlation ID, event type, service name, outcome, and coarse timing information.
- Apply structured logging with an explicit allowlist. Do not use broad object serialization, request-body logging, response-body logging, or automatic exception serialization.
- Redact authorization headers, cookies, tokens, passwords, secrets, query parameters, identifiers classified as sensitive, and all PHI before any diagnostic sink.
- Treat development and test logs as production-sensitive. Use synthetic or properly de-identified data only, consistent with 45 CFR 164.514; real PHI is prohibited.
- External monitoring and APM providers must be approved, contractually appropriate, configured for data minimization, and prevented from receiving PHI.

### 3.4.1 Next.js and React controls

- Never cache authenticated or PHI responses in any shared cache, including the Next.js Data Cache, ISR/SSG output, or a CDN. Use `no-store` and `force-dynamic` where applicable.
- Never place PHI in metadata, titles, previews, static output, or client bundles. Middleware is never the sole authentication or authorization control; enforce authorization at the API and data layers.
- Keep Next.js and React patched. **VERIFY current middleware-bypass and React Server Components advisories** before release and during dependency review.
- If PHI is rendered or proxied by Next.js server code, a BAA with the host and written Security Officer approval are required.

### 3.5 Automated and immutable audit trails

Every CRUD operation involving PHI—including reads—must generate an immutable, tamper-evident audit-log entry in SQL Server (preferably ledger tables) and/or an approved write-once store. At minimum, each entry must record:

- **WHO:** authenticated user or service identity, with tenant/context where applicable;
- **WHEN:** authoritative UTC timestamp;
- **WHAT:** unique record ID and resource/entity type, without copying PHI into the audit payload;
- **ACTION:** Create, Read, Update, or Delete.

Audit controls are mandatory:

1. Write the audit event as part of the same trusted business operation and ensure failures cannot silently create unaudited access. Define and test the transaction behavior for every operation.
2. Make audit records append-only, tamper-evident, access-controlled, and protected from modification or deletion by ordinary application users and operators. Store them where DBAs cannot silently alter them, such as a ledger or separate write-once store.
3. Use database permissions, integrity constraints, cryptographic chaining or equivalent tamper-evidence, restricted service identities, monitored administrative access, protected backups, periodic log review, and alerting.
4. Record authorization outcome, correlation/request ID, source context, and reason or purpose where required by policy—without storing PHI unnecessarily.
5. Test that bulk reads, exports, background jobs, failed authorization attempts, and administrative actions are auditable where policy requires.
6. Also audit authentication events (login, logout, MFA, failures, and refresh-token reuse), privilege changes, exports, and break-glass use. Retain audit records for the policy minimum below or longer where required.

## 4. Defensive Coding & Application Security Red Lines

### 4.1 Injection prevention

- Raw query strings are universally banned. All database interactions must use parameterized access or trusted ORMs to eliminate injection vulnerabilities.
- For this company's preferred SQL Server stack, use EF Core LINQ, `FromSqlInterpolated`, or stored procedures with parameter binding. Do not concatenate or interpolate user input into SQL, identifiers, filters, sort clauses, commands, shell arguments, URLs, HTML, or templates. All such access requires code review.
- Schema migrations must run under a separate, least-privileged migration identity, never the runtime application identity.
- Validate input by type, length, range, format, encoding, and business rule at the trust boundary. Validation is not a substitute for parameterization or authorization.

### 4.2 XSS, CSRF, and browser security

- Authorization/session cookies must be `HttpOnly`, `Secure`, and `SameSite=Strict`; any looser setting requires written Security Officer approval. Set explicit scope, expiration, and path attributes.
- Do not place access tokens, refresh tokens, or PHI in `localStorage`, `sessionStorage`, URLs, DOM attributes, client-side logs, or JavaScript-readable cookies.
- Use React's normal escaped rendering. Dangerous HTML injection, unsanitized `dangerouslySetInnerHTML`, dynamic script construction, unsafe URL schemes, and bypasses of framework escaping are prohibited unless sanitized by an approved, well-maintained sanitizer and reviewed for necessity.
- Implement CSRF protection for every state-changing cookie-authenticated request using a robust framework mechanism and origin/referer validation as an additional control where appropriate.
- Configure a restrictive Content Security Policy, security headers, clickjacking protection, secure referrer policy, MIME sniffing protection, and strict transport security. Do not permit arbitrary script sources.
- Validate and encode output in its target context: HTML, attribute, URL, JavaScript, CSS, SQL, and shell contexts require different controls.
- Frontend and API must share one registrable domain so the `SameSite=Strict` cookie works. Never solve cross-site deployment with `SameSite=None` or `localStorage`.
- Configure CORS with explicit approved origins only; never use a wildcard origin with credentials. Apply rate limiting to every endpoint, with stricter limits on authentication endpoints.
- Access tokens must be held in memory only or in an HttpOnly cookie under an approved server-side design; never persist access tokens in browser storage.
- Every API response containing PHI or authentication data must send `Cache-Control: no-store`.

### 4.2.1 Password handling, MD5 prohibition, and frontend enforcement

- **Passwords must never be sent as an MD5 digest from the frontend.** MD5 is not a secure password-protection mechanism: it is fast, broken for collision resistance, and vulnerable to offline dictionary and brute-force attacks. This requirement cannot be satisfied by adding AES-256 after MD5; encryption and password hashing solve different problems.
- Frontend password submission must use HTTPS with TLS 1.2 minimum and TLS 1.3 where supported. The frontend must submit the password only to the approved authentication endpoint, over the protected connection, without putting it in URLs, browser storage, logs, analytics, or telemetry.
- The backend must verify the password using Argon2id or bcrypt with an approved work factor and unique salt. Passwords and reversible password encryption are prohibited. AES-256 may be used separately for approved encryption-at-rest or field-encryption requirements, with keys managed by an approved KMS/HSM; it must not replace password hashing.
- Frontend source, dependencies, build configuration, browser workers, and client-side utilities must not introduce or call MD5. Security review and dependency scanning must fail the build when MD5 is used for a security-sensitive purpose.
- For non-security legacy compatibility or cache-busting only, MD5 may be accepted only with documented Security approval, with no secrets or PHI as input, and only when a stronger approved digest cannot be used. Such use must never be presented as cryptographic protection.
- Use an approved modern alternative such as SHA-256 or SHA-3 for non-password digests. Use Argon2id or bcrypt for passwords as required by Section 3.1.

### 4.3 Global error masking

Production environments must never expose raw stack traces, database exceptions, SQL text, internal file paths, framework diagnostics, hostnames, infrastructure details, secrets, or implementation-specific error messages to clients.

- .NET 8 global exception handling must intercept unhandled errors, emit a safe structured internal event, and return a generic response containing a non-sensitive tracked correlation/error ID.
- Next.js error boundaries, route handlers, Server Actions, and API clients must preserve the same masking rule. Client responses must not disclose sensitive failure details.
- Correlation IDs must be non-secret and must not contain PHI. They may be used by authorized responders to locate protected internal diagnostics.
- Error handling must fail closed for authorization, validation, token, and data-integrity failures. Never turn an exception into a successful response.

### 4.4 Session inactivity and expiration

- Enforce a strict **15-minute maximum inactivity timeout** in every frontend and server. Refresh only on real user activity within the idle window; never use keep-alive pings. At expiry, clear application state, invalidate the session server-side, revoke or invalidate refresh/session tokens, and require reauthentication.
- Pair inactivity expiry with explicit server-side token expiration and revocation. A client-side timer alone is not a security control.
- Store refresh tokens hashed, rotate them on every use, detect reuse mandatorily, and revoke them on logout, password change, role change, and account disable. Enforce absolute session/token lifetimes, concurrent-session policy, and secure reauthentication for sensitive actions.
- Never extend a session silently because a page remains open. Background tabs and stale clients must be rejected by the server.

## 5. Policy Parameters

| Parameter | Default |
|---|---|
| Access-token TTL | 10 minutes (maximum 15); proposed default, confirm with Security Officer |
| Idle timeout | 15 minutes |
| Absolute session maximum | 8 hours (maximum 12); proposed default, confirm with Security Officer |
| Account lockout threshold | 5 failed attempts; proposed default, confirm with Security Officer |
| Minimum password length | 12; proposed default, confirm with Security Officer |
| Audit retention | Minimum 6 years |
| Vulnerability-fix SLAs | Critical 7 days, High 30 days, Medium 90 days; proposed default, confirm with Security Officer |
| Access-review cadence | Quarterly; proposed default, confirm with Security Officer |
| Restore-test cadence | Quarterly; proposed default, confirm with Security Officer |

## 6. Required Engineering Controls

- Apply secure code review, threat modeling, dependency/SCA scanning, secret scanning, SAST, DAST where applicable, container/IaC scanning, and access-control regression tests before release.
- Keep security tests for authentication, authorization, tenant isolation, injection, XSS/CSRF, audit completeness, error masking, encryption configuration, and session expiry.
- Perform penetration testing annually and track remediation of all findings to closure.
- Do not disable a security test, scanner, TLS validation, authorization middleware, or audit behavior to make a build pass. Fix the cause or escalate for documented security review.
- Use secure defaults in every environment. Development configuration must not silently weaken production controls or create a pattern likely to be copied into production.
- Maintain an inventory of PHI flows, data stores, processors, integrations, retention periods, backups, and deletion behavior. Follow minimum-necessary access and approved retention schedules.
- Provide HIPAA security and privacy training to workforce members before access and at the required recurring cadence. Offboard workforce access the same day employment or authorization ends.
- Perform access reviews quarterly, complete an annual enterprise risk analysis, and document remediation of identified risks.
- Developer workstations must use full-disk encryption and automatic screen locking; PHI must not be stored on laptops or other developer endpoints.
- Dispose of media using approved, documented sanitization or destruction procedures appropriate to the media and data classification.

## 7. Release Gate and Exception Policy

No release, merge, deployment, or AI-generated implementation is acceptable if any mandatory control is missing, untested, disabled, or unverifiable. Security findings affecting confidentiality, integrity, availability, authentication, authorization, encryption, auditability, or PHI handling block release until remediated.

Exceptions are not self-approved by developers, project managers, or AI systems. Any exception must be time-bound, documented with affected assets and data, risk-assessed, paired with compensating controls, approved by the designated security/compliance authority, and tracked to closure. An exception never authorizes exposing PHI, disabling auditability, weakening access control, or bypassing legal obligations.

**When in doubt: stop implementation, preserve the secure boundary, and escalate to Security and Compliance.**
