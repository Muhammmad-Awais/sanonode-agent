# Issue #1 — Manual sign-in after forced password change

## Current status

**Frontend draft revised to the user's final flow. Backend verification and security approval remain blocking. Do not deploy this package as a complete security fix.**

This document supersedes the earlier automatic-reauthentication design. There is no automatic login after password change in the revised implementation.

## Required flow

1. User manually signs in.
2. If the login response requires a password reset (`resetPassord` or `resetPassword` is true), replace the sign-in box with the inline Change Password box. Do not navigate to Dashboard.
3. User enters current password, new password and confirmation, then presses **Save**.
4. Existing `authApi.resetPassword` posts `userName`, `currentPassword`, `newPassword`, and `resetPassword: true` to `/auth/resetPassword` using the existing transport. Passwords are runtime inputs only; never hard-code them in examples or fixtures.
5. Require the documented response `success === true`. Invalid or failed responses do not trigger success or Dashboard navigation.
6. Clear password component state, request server logout, and always clear local session state. Return directly to the sign-in form with an empty password and a success notice. No extra Done click and no automatic reauthentication.
7. User manually enters the new password and signs in.
8. Only when the server no longer reports reset required does normal login navigate to `/` (Dashboard). If it still reports true, show Change Password again. The frontend never changes the server flag to false itself.

**Two different flags/contexts:** `resetPassword: true` in the reset endpoint REQUEST selects the documented operation. The account's stored reset requirement must become false on successful password change, so the later LOGIN RESPONSE reports false. The client cannot implement that database change.

## Replacement files in the review package

Preserve each path under your project root:

1. `src/services/authStorage.js`
2. `src/context/AuthContext.jsx`
3. `src/views/Profiles/EditProfile/useChangePassword.js`
4. `src/views/Profiles/EditProfile/ChangePassword.jsx`
5. `src/views/Profiles/EditProfile/change-password.css`
6. `src/views/Authentication/LogIn/Login/Login.jsx`
7. `src/routes/_app.jsx`

Use the files in the latest manual-login package, not the earlier automatic-login draft. Review and test in a non-production branch before merging. The package contains only these source replacements plus documentation and a mock-only test; it is not an entire runnable application.

The existing `authApi.js` already sends `resetPassword: true`; it is not replaced in this package. The client expects the documented boolean `success: true` response. If the real endpoint uses another response contract, verify and adapt it explicitly; do not infer success from an arbitrary object.

## What changed

- `authStorage.js`: recognizes both live typo and corrected reset flag spellings, exposes the requirement in snapshots, synchronizes CSRF memory on token update.
- `AuthContext.jsx`: exposes the reset requirement; makes empty `can()` calls deny access; includes the earlier 15-minute frontend inactivity draft and activity-triggered token renewal rather than proactive polling. Its session lifecycle controls remain subject to the blockers below.
- `useChangePassword.js`: retains eight-character minimum per the user's stated Security Officer approval; adopts late username prefill; requires explicit reset success; clears form secrets; requests logout and clears local state for password changes from all entry points; never calls login.
- `ChangePassword.jsx`: adds standalone inline dialog styling support and a configurable Save label; forwards success metadata. Card/bare variants remain available, but successful changes now end the local session rather than preserving it.
- `change-password.css`: warm inline dialog panel, header divider, close button and responsive layout; no fixed backdrop.
- `Login.jsx`: swaps the card for forced-reset sessions after password/passkey sign-in or on a restored session; Save success returns directly to Sign In; Cancel requests logout; clears entered login password after attempts settle.
- `_app.jsx`: prevents app layout and Outlet rendering while anonymous or reset-restricted, then redirects to `/auth/login`.

## Checks executed on the revised files

- Repository ESLint configuration, all six changed JS/JSX files: **zero errors and zero warnings**.
- `node --check`: auth storage and password hook passed.
- esbuild: changed JSX and CSS parsed successfully.
- Reset flag helper: **41 assertions passed**.
- Mock-only React hook checks passed for:
  - Successful reset: reset request, logout request, local clear, success callback, with no automatic login.
  - Empty/malformed success response: no logout or success callback.
  - Reset rejection: no success callback.
  - Logout rejection after confirmed reset: local session still cleared; no automatic login.
- React's test renderer emits its upstream deprecation notice; this is not a repository lint warning.

The mocks prove client branching only. No authenticated server calls, browser interaction tests, screenshots, full Vite build, dependency audit, route-loader tests, server invalidation tests, or idle/sleep/race-condition tests were executed. Only a subset of application source was supplied.

## Security release blockers — still unresolved

### Server logout/revocation contract

The existing `authApi.logout()` catches network/HTTP failures, clears local session in `finally`, and resolves `true` regardless. Its comment says old JWTs remain accepted until expiry. This is an unresolved server contract, not verified evidence about the deployed backend.

The revised flow deliberately performs no automatic login, but returning to Sign In and clearing memory does NOT prove that prior access/refresh tokens have been invalidated. Backend password change must invalidate prior sessions as required by Company Project Rules §4.4. Do not claim that awaiting logout proves revocation.

### Strict idle and refresh races

The earlier AuthContext draft requests logout at the inactivity boundary, but the existing logout function clears memory only after network work settles. Therefore exact immediate local locking is not proven. In-flight refresh responses can also save a session after logout unless a generation/cancellation barrier prevents it. Server idle enforcement, absolute session lifetime, reload behavior and refresh reuse detection are unverified. Background/request-driven refresh paths need review as well.

### Render guard versus authorization

The `_app` component guard blocks layout/Outlet mounting. It does not stop independent TanStack loaders, beforeLoad hooks or preloads by itself. The protected route files were not supplied. Backend protected endpoints and hubs must reject reset-restricted sessions independently of the browser UI. Client guards are not security boundaries.

### Account binding, audit, policy and DTO controls

Backend change-password must bind the target to the authenticated identity and verify the current password. The editable username field must not permit changing another account. Verify MFA, rate limiting, cookie flags, CSRF, no-store responses, immutable auth audit events, tenant isolation and signed JWT validation. Previously reported secret-bearing backend DTOs must be fixed at the server boundary.

Eight characters is preserved per the user's stated Security Officer approval. Retain the actual approved policy-exception record because the supplied company standard otherwise specifies twelve characters. This document is not that approval record.

## Required backend behavior

On a successful authenticated reset, the server should perform the password update, clear the account's reset requirement, invalidate prior sessions/tokens, and record the audit event consistently. It must return success only when the required operation has completed. A later manual login with the old password must fail; with the new password it must issue a fresh session and return reset required = false. Refresh using the old session must fail. A restricted session must not read PHI before the reset.

## Files needed to complete verification

Provide sanitized source only, with no real user records, PHI, credentials, hashes, cookies, tokens or connection strings:

1. Controllers/actions for `/auth/login`, `/auth/resetPassword`, `/auth/logout`, `/auth/refresh` and relevant DTOs.
2. Their authentication/session services and refresh-token persistence/revocation code.
3. JWT validation and the authorization/session policies enforcing forced-reset and inactivity restrictions.
4. For route-level verification: a representative protected TanStack route with its loaders/beforeLoad hooks and any shared authorization helper. Reuse the supplied main bootstrap if unchanged.

Security Officer/backend review and integration tests are still required before release. The revised frontend resolves the requested UI sequence, not the unverified server controls.

## Acceptance test checklist

- Login with reset required false: Dashboard opens normally.
- Login with reset required true (including live `resetPassord` spelling): Change Password replaces Sign In; Dashboard does not render.
- Restored restricted session: same reset box appears.
- Save with invalid current password, mismatch or short password: stays on form; no Dashboard navigation.
- Successful Save: request contains operation flag true; returns to Sign In with empty password and success notice; no automatic login.
- Old password fails subsequent manual login.
- New password succeeds; response reset requirement false; Dashboard opens.
- If backend still returns true, reset box appears again instead of bypassing it.
- Cancel/close signs out locally and requests server logout.
- Direct protected URL and loader/preload attempts cannot fetch protected data before reset.
- Old access and refresh credentials are rejected after reset/logout; reload cannot resurrect the old session.
- In-flight refresh, browser sleep, multiple tabs and idle boundary behave according to policy.
