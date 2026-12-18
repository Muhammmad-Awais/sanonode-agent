/**
 * TopNav.jsx — your navbar, with the practice list now driven by
 * /UserPractices/getUserPractices.
 * ============================================================================
 * COPY TO:  src/layout/Header/TopNav.jsx   (replaces your current file)
 *   The navbar lives in layout/Header/, next to topnav.css — not MainLayout/.
 *
 * WHAT CHANGED — one thing, this time
 *
 *   THE PRACTICE SWITCHER NOW SHOWS THE USER'S OWN PRACTICES
 *     was:  <PracticeSwitcher />        → the global practice list (/Practice/…)
 *     now:  <PracticesMenu />           → the practices THIS user is linked to
 *
 *   `PracticesMenu` is views/Users/components/PracticesMenu.jsx. It calls
 *
 *       POST /api/UserPractices/getUserPractices   { userId }
 *
 *   through the module's own query hook (useUserPractices → usersApi →
 *   services/apiFetch, so the bearer token and CSRF header are handled the same
 *   way as every other screen) and renders the response as a list: practice
 *   name, the role the user holds there, an optional provider, the current one
 *   marked, and any practice removed from the user struck through.
 *
 *   Choosing another practice runs your existing switch flow
 *   (useSwitchPractice → POST /auth/switch-practice + reload), so the whole app
 *   picks up the new practice's claims — nothing is cached from the old one.
 *
 *   It resolves the user id from useAuth() itself, so there are no props to
 *   pass. If you would rather keep the old switcher as well, leave it in place
 *   and add the new item underneath it — the comment inside says how.
 *
 * WHAT THIS MERGE ADDS ON TOP OF THAT (nothing above is removed):
 *   · the account menu's "Change password" entry — `passwordOpen` + <Key />
 *     inside the (previously empty) `hk-account__list` block;
 *   · a <Dialog> after the Navbar that renders the SAME component the
 *     Edit Profile screen uses (views/Profiles/EditProfile/ChangePassword),
 *     so there is one form, one validation path and one API call
 *     (POST /auth/resetPassword) in the whole app;
 *   · the return value is wrapped in a fragment to hold both.
 *
 * KEPT FROM THE TEAM LEAD'S VERSION: sign out navigates to /auth/login FIRST,
 * then clears the session, so a protected page never sees its rights vanish.
 *
 * BELOW IS YOUR FILE. The notifications dropdown, the SimpleBar wrapper, the
 * collapse button, the Redux connect, the sign-out handler and the template's
 * class names are untouched.
 * ============================================================================
 */
import React, { useCallback, useState, useEffect } from 'react';
import SimpleBar from 'simplebar-react';
import { AlignLeft, Bell, Calendar, ChevronDown, Clock, Inbox, Key, LogOut, Settings, User as UserIcon } from 'react-feather';
import { Button, Container, Dropdown, Nav, Navbar } from 'react-bootstrap';
import { toggleCollapsedNav } from '../../redux/action/Theme';
import { connect } from 'react-redux';
import { useNavigate } from '@tanstack/react-router';
import { Link } from '/src/utils/router-compat.jsx';
import HkBadge from '../../components/@hk-badge/@hk-badge';
import './topnav.css';

// PWA Install button styles and logic
const usePWAInstall = () => {
    const [deferredPrompt, setDeferredPrompt] = useState(null);
    const [isInstalled, setIsInstalled] = useState(false);
    const [showInstructions, setShowInstructions] = useState(false);
    const [nativePromptAvailable, setNativePromptAvailable] = useState(false);

    useEffect(() => {
        // Don't show install prompt if user already dismissed it
        if (localStorage.getItem('pwa-install-dismissed') === '1') {
            window.__deferredPWAInstallPrompt = null;
            return;
        }

        // Check if prompt was already captured globally in main.jsx
        if (window.__deferredPWAInstallPrompt) {
            setDeferredPrompt(window.__deferredPWAInstallPrompt);
            setNativePromptAvailable(true);
        }

        const handleReadyEvent = (e) => {
            setDeferredPrompt(e.detail);
            setNativePromptAvailable(true);
        };

        const handleBeforeInstallPrompt = (e) => {
            e.preventDefault();
            setDeferredPrompt(e);
            setNativePromptAvailable(true);
        };

        const handleAppInstalled = () => {
            setIsInstalled(true);
            setDeferredPrompt(null);
            setNativePromptAvailable(false);
            window.__deferredPWAInstallPrompt = null;
        };

        window.addEventListener('pwa-install-ready', handleReadyEvent);
        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        window.addEventListener('appinstalled', handleAppInstalled);

        // Check if standalone OR if user previously uninstalled
        if (window.matchMedia('(display-mode: standalone)').matches) {
            setIsInstalled(true);
        } else {
            // If user uninstalled the PWA, standalone mode is false.
            // Reset installed state so the button appears again.
            setIsInstalled(false);
        }

        return () => {
            window.removeEventListener('pwa-install-ready', handleReadyEvent);
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
            window.removeEventListener('appinstalled', handleAppInstalled);
        };
    }, []);

    const handleInstallClick = (e) => {
        e.preventDefault();
        console.log('PWA Install Clicked - deferredPrompt:', deferredPrompt ? 'exists' : 'null');
        if (deferredPrompt) {
            // Native browser prompt available (Android/Chrome, Edge, etc.) — triggers automatic OS install dialog
            console.log('Showing native install prompt');
            deferredPrompt.prompt();
            deferredPrompt.userChoice.then((choiceResult) => {
                console.log('Install choice:', choiceResult.outcome);
                if (choiceResult.outcome === 'accepted') {
                    console.log('User accepted the PWA install');
                    setIsInstalled(true);
                    localStorage.setItem('pwa-install-dismissed', '0');
                } else {
                    console.log('User dismissed the PWA install');
                    // Save dismissal so refresh doesn't re-trigger steps
                    localStorage.setItem('pwa-install-dismissed', '1');
                }
                setDeferredPrompt(null);
                setNativePromptAvailable(false);
                window.__deferredPWAInstallPrompt = null;
            });
        } else {
            // No native prompt — iOS Safari doesn't support beforeinstallprompt;
            // show manual steps so user can Add to Home Screen themselves.
            console.log('No native prompt - showing platform instructions');
            setShowInstructions(prev => !prev);
        }
    };

    const getPlatform = () => {
        const ua = navigator.userAgent;
        if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
        if (/Android/i.test(ua)) return 'android';
        if (/Windows/i.test(ua)) return 'windows';
        if (/Macintosh/i.test(ua)) return 'mac';
        if (/Linux/i.test(ua)) return 'linux';
        return 'unknown';
    };

    const platform = getPlatform();

    return { deferredPrompt, handleInstallClick, isInstalled, showInstructions, setShowInstructions, platform, nativePromptAvailable };
};

/* ── CHANGED ─────────────────────────────────────────────────────────────── */
import PracticesMenu from '/src/views/Users/components/PracticesMenu';
/* Was:  import PracticeSwitcher from '/src/views/Practice/components/PracticeSwitcher'; */
import Dialog from '/src/components/sn/Dialog';
import ChangePassword from '/src/views/Profiles/EditProfile/ChangePassword';
import { useAuth } from '/src/context/AuthContext';
/* ── API Log (navbar section) — Notifications ke bilkul saath ─────────────
   App-wide recorder: har `fetch` call (patients, scheduler, provider
   scheduler, auth, users…) khud yahan aati hai. `apiLogStore` import hote
   hi window.fetch ek dafa wrap karta hai (idempotent).
   Hatana ho: niche wala <Nav.Item> hata do + src/layout/Header/ApiLog/
   folder delete kar do — baqi app untouched. */
import { ApiLogNavItem } from '/src/layout/Header/ApiLog/ApiLogPanel';
import '/src/layout/Header/ApiLog/apiLogStore';
/* ───────────────────────────────────────────────────────────────────────── */

//Images
import avatar2 from '../../assets/img/avatar2.jpg';
import avatar3 from '../../assets/img/avatar3.jpg';
import avatar10 from '../../assets/img/avatar10.jpg';

/** "Faisal Khan" → "FK"; a single name → "F"; nothing → "?". */
function initialsOf(user) {
    const source = user?.fullName || user?.name || user?.userName || user?.email || '';
    const words = String(source).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/** "Admin" → "Admin", "superAdmin" → "Super Admin", "front_desk" → "Front Desk". */
function roleLabel(user) {
    const raw = user?.userType || user?.role || user?.roleName || '';
    const text = String(raw).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    return text ? text.replace(/\b\w/g, c => c.toUpperCase()) : '';
}

/** A tone per role so the badge reads at a glance; anything unknown is neutral. */
function roleTone(label) {
    const key = label.toLowerCase();
    if (key.includes('super')) return 'violet';
    if (key.includes('admin')) return 'primary';
    if (key.includes('provider') || key.includes('doctor')) return 'success';
    if (key.includes('bill')) return 'orange';
    return 'secondary';
}

const TopNav = ({ navCollapsed, toggleCollapsedNav }) => {

    const { user, signOut } = useAuth();
    const navigate = useNavigate();
    const [signingOut, setSigningOut] = useState(false);
    const [signOutError, setSignOutError] = useState('');
    /* The signed-in password change, in a dialog. */
    const [passwordOpen, setPasswordOpen] = useState(false);
    const { deferredPrompt, handleInstallClick, isInstalled, showInstructions, setShowInstructions, platform, nativePromptAvailable } = usePWAInstall();

    /**
     * Sign out — LOGIN FIRST, THEN CLEAR.
     *
     * signOut() empties the session: user, rights, token. If that happens while
     * a protected page is still on screen, the page sees "no rights" and the
     * permission guard sends the user to the no-permission page — a screen they
     * should never see on a normal sign-out.
     *
     * So the order is:
     *   1. go to /auth/login (the protected layout unmounts; nothing is left to
     *      react to the rights disappearing),
     *   2. only then call signOut(): it revokes the refresh cookie on the server
     *      (the access token is still in memory, so the request is authorised)
     *      and clears the local session.
     *
     * signOut() resolves to true in every case that matters (the API call is
     * best-effort and the local clear always happens, see authApi.logout), so
     * there is no branching on its result.
     */
    const handleSignOut = useCallback(async () => {
        if (signingOut) return;
        setSignOutError('');
        setSigningOut(true);

        /* 1. Leave the protected area first. `replace` so Back cannot return to
              a page this user may no longer load. A failed navigation must not
              block the sign-out, so it is swallowed. */
        try {
            await navigate({ to: '/auth/login', replace: true });
        } catch {
            /* sign out anyway */
        }

        /* Let React commit the login screen and unmount the old layout before the
           session disappears underneath it. */
        await new Promise((resolve) => setTimeout(resolve, 0));

        /* 2. Now revoke and clear. */
        try {
            await signOut();
        } catch {
            /* signOut has already cleared local state; a throw here would mean the
               storage itself failed, which is an app bug, not a user problem. */
            setSignOutError('Signed out locally. The session may still be active on the server.');
        } finally {
            setSigningOut(false);
        }
    }, [signOut, signingOut, navigate]);

    const closePasswordDialog = useCallback(() => setPasswordOpen(false), []);
    const openPasswordDialog = useCallback(() => setPasswordOpen(true), []);

    const displayName = user?.fullName || user?.name || user?.userName || 'Signed in';
    const displayEmail = user?.email || user?.emailAddress || '';
    const role = roleLabel(user);
    const tone = roleTone(role);

    return (
        <>
        <Navbar expand="xl" className="hk-navbar navbar-light fixed-top" >
            <Container fluid>
                {/* Start Nav */}
                <div className="nav-start-wrap">
                    <Button variant="flush-dark" onClick={() => toggleCollapsedNav(!navCollapsed)} className="btn-icon btn-rounded flush-soft-hover navbar-toggle d-xl-none">
                        <span className="icon">
                            <span className="feather-icon"><AlignLeft /></span>
                        </span>
                    </Button>
                </div>
                {/* /Start Nav */}
                {/* End Nav */}
                <div className="nav-end-wrap">
                    <Nav className="navbar-nav flex-row">

                        {/* ── CHANGED: the user's own practice list ────────────
                            The list comes from /UserPractices/getUserPractices,
                            not from the global practice list, so a user only ever
                            sees (and can only switch to) the practices they are
                            actually linked to.

                            `me-xl-2` is the template's own spacing utility; it
                            keeps the gap to the bell identical to the gap the
                            template already uses between its own items.

                            To keep the old switcher too, leave it here and add:
                                <Nav.Item className="d-flex align-items-center me-xl-2">
                                    <PracticeSwitcher />
                                </Nav.Item>
                            …directly above this item. */}
                        <Nav.Item className="d-flex align-items-center me-xl-2">
                            <PracticesMenu />
                        </Nav.Item>
                        {/* PWA Install Button - Android/iOS/Windows/Mac Add to Home Screen */}
                        {typeof window !== 'undefined' && !isInstalled && (
                            <Nav.Item className="d-flex align-items-center me-xl-2 pwa-install-btn">
                                {/* Native install prompt available (Android Chrome, Edge) — one click triggers OS install dialog */}
                                {nativePromptAvailable && (
                                    <Dropdown show={showInstructions} onToggle={(nextShow) => setShowInstructions(nextShow)}>
                                        <Dropdown.Toggle
                                            variant="outline"
                                            size="small"
                                            onClick={handleInstallClick}
                                            title="Install SanoNode App"
                                        >
                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="me-1">
                                                <rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>
                                                <line x1="8" y1="21" x2="16" y2="21"></line>
                                                <line x1="12" y1="17" x2="12" y2="21"></line>
                                            </svg>
                                            Install App
                                        </Dropdown.Toggle>

                                        <Dropdown.Menu align="end" className="pwa-instructions-dropdown" style={{width: '320px', maxHeight: 'none'}}>
                                            <Dropdown.Header className="px-3 py-2">
                                                <strong>Install SanoNode</strong>
                                                <button
                                                    type="button"
                                                    className="btn-close float-end"
                                                    onClick={() => setShowInstructions(false)}
                                                    aria-label="Close"
                                                />
                                            </Dropdown.Header>
                                            <div className="px-3 py-2">
                                                <div className="pwa-instructions">
                                                    <h6 className="fw-bold mb-2"><i className="fab fa-android me-1 text-success"></i>Android (Chrome)</h6>
                                                    <ol className="mb-0 small" style={{lineHeight: 1.8, paddingLeft: '1.2rem'}}>
                                                        <li><strong>Click "Install App"</strong> button above</li>
                                                        <li>Tap <strong>"Install"</strong> on the popup that appears</li>
                                                        <li>SanoNode will be added to your home screen</li>
                                                    </ol>
                                                </div>
                                            </div>
                                            <div className="dropdown-footer border-top p-2 text-center">
                                                <small className="text-muted">Installed apps work offline & get updates automatically</small>
                                            </div>
                                        </Dropdown.Menu>
                                    </Dropdown>
                                )}

                                {/* iOS Safari / other — no native prompt, show manual steps */}
                                {!nativePromptAvailable && (
                                    <Dropdown show={showInstructions} onToggle={(nextShow) => setShowInstructions(nextShow)}>
                                        <Dropdown.Toggle
                                            variant="outline"
                                            size="small"
                                            onClick={handleInstallClick}
                                            title={platform === 'ios' ? 'Add to Home Screen' : platform === 'windows' || platform === 'mac' ? 'Install on Desktop' : 'Install SanoNode'}
                                        >
                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="me-1">
                                                <rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>
                                                <line x1="8" y1="21" x2="16" y2="21"></line>
                                                <line x1="12" y1="17" x2="12" y2="21"></line>
                                            </svg>
                                            {platform === 'ios' ? 'Add to Home' : platform === 'windows' || platform === 'mac' ? 'Install' : 'Install'}
                                        </Dropdown.Toggle>

                                        <Dropdown.Menu align="end" className="pwa-instructions-dropdown" style={{width: '320px', maxHeight: 'none'}}>
                                            <Dropdown.Header className="px-3 py-2">
                                                <strong>Install SanoNode</strong>
                                                <button
                                                    type="button"
                                                    className="btn-close float-end"
                                                    onClick={() => setShowInstructions(false)}
                                                    aria-label="Close"
                                                />
                                            </Dropdown.Header>
                                            <div className="px-3 py-2">
                                                {platform === 'ios' && (
                                                    <div className="pwa-instructions">
                                                        <h6 className="fw-bold mb-2"><i className="fab fa-apple me-1 text-secondary"></i>iPhone / iPad (Safari)</h6>
                                                        <ol className="mb-0 small" style={{lineHeight: 1.8, paddingLeft: '1.2rem'}}>
                                                            <li>Tap the <strong>Share</strong> button <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block align-middle ms-1"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg> at bottom of screen</li>
                                                            <li>Scroll down and tap <strong>"Add to Home Screen"</strong></li>
                                                            <li>Tap <strong>"Add"</strong> in top right</li>
                                                        </ol>
                                                    </div>
                                                )}
                                                {platform === 'android' && (
                                                    <div className="pwa-instructions">
                                                        <h6 className="fw-bold mb-2"><i className="fab fa-android me-1 text-success"></i>Android (Chrome)</h6>
                                                        <ol className="mb-0 small" style={{lineHeight: 1.8, paddingLeft: '1.2rem'}}>
                                                            <li>Tap the <strong>3-dot menu</strong> ⋮ top right</li>
                                                            <li>Tap <strong>"Add to Home screen"</strong> or <strong>"Install app"</strong></li>
                                                            <li>Tap <strong>"Add"</strong> or <strong>"Install"</strong></li>
                                                        </ol>
                                                    </div>
                                                )}
                                                {(platform === 'windows' || platform === 'mac') && (
                                                    <div className="pwa-instructions">
                                                        <h6 className="fw-bold mb-2"><i className={`fab fa-${platform === 'windows' ? 'windows' : 'apple'} me-1 text-primary`}></i>{platform === 'windows' ? 'Windows (Chrome/Edge)' : 'Mac (Chrome/Safari)'}</h6>
                                                        <ol className="mb-0 small" style={{lineHeight: 1.8, paddingLeft: '1.2rem'}}>
                                                            <li>Click the <strong>Install</strong> icon in address bar</li>
                                                            <li>Or: 3-dot menu ⋮ → <strong>"Install SanoNode"</strong></li>
                                                            <li>Click <strong>"Install"</strong> in the dialog</li>
                                                        </ol>
                                                    </div>
                                                )}
                                                {(platform !== 'ios' && platform !== 'android' && platform !== 'windows' && platform !== 'mac') && (
                                                    <div className="pwa-instructions">
                                                        <h6 className="fw-bold mb-2">Desktop / Other</h6>
                                                        <ol className="mb-0 small" style={{lineHeight: 1.8, paddingLeft: '1.2rem'}}>
                                                            <li>Look for <strong>Install</strong> icon in address bar</li>
                                                            <li>Or: Browser menu → <strong>"Install SanoNode"</strong></li>
                                                            <li>Click <strong>"Install"</strong></li>
                                                        </ol>
                                                    </div>
                                                )}
                                            </div>
                                            <div className="dropdown-footer border-top p-2 text-center">
                                                <small className="text-muted">Installed apps work offline & get updates automatically</small>
                                            </div>
                                        </Dropdown.Menu>
                                    </Dropdown>
                                )}
                            </Nav.Item>
                        )}
                        {/* ─────────────────────────────────────────────────── */}

{/* Notifications dropdown removed (template demo) — real notifications via RealtimeProvider in src/realtime/NotificationsMenu.jsx */}
                        {/* ── API Log — Notifications aur practice switcher ke saath ── */}
                        <Nav.Item>
                            <ApiLogNavItem />
                        </Nav.Item>
                        <Nav.Item>
                            <Dropdown className="ps-2">
                                {/* Identity chip: initials · name · role (userType from the login response) */}
                                <Dropdown.Toggle as={Link} to="#" className="no-caret hk-user-chip" aria-label={`${displayName}${role ? `, ${role}` : ''} — account menu`}>
                                    <span className={`hk-user-chip__avatar hk-avatar hk-avatar--${tone}`} aria-hidden="true">
                                        {initialsOf(user)}
                                    </span>
                                    <span className="hk-user-chip__text d-none d-md-flex">
                                        <span className="hk-user-chip__name">{displayName}</span>
                                        {role ? <span className="hk-user-chip__role">{role}</span> : null}
                                    </span>
                                    <ChevronDown size={14} className="hk-user-chip__caret d-none d-md-block" aria-hidden="true" />
                                </Dropdown.Toggle>

                                {/* Account card: identity header · shortcuts · sign out */}
                                <Dropdown.Menu align="end" className="hk-account">
                                    <div className={`hk-account__head hk-account__head--${tone}`}>
                                        <span className={`hk-avatar hk-avatar--lg hk-avatar--${tone}`} aria-hidden="true">
                                            {initialsOf(user)}
                                        </span>
                                        <div className="hk-account__who">
                                            <div className="hk-account__name" title={displayName}>{displayName}</div>
                                            <div className="hk-account__email" title={displayEmail}>{displayEmail || '—'}</div>
                                            {role ? <span className={`hk-role hk-role--${tone} hk-account__role`}>{role}</span> : null}
                                        </div>
                                    </div>

                                    {/* Account shortcuts. "Change password" opens the dialog
                                        below; the panel it renders is the same one used on
                                        Edit Profile › Login & Security. */}
                                    <div className="hk-account__list">
                                        <button
                                            type="button"
                                            className="dropdown-item hk-account__item"
                                            onClick={openPasswordDialog}
                                        >
                                            <span className="hk-account__icon">
                                                <Key size={15} aria-hidden="true" />
                                            </span>
                                            <span className="hk-account__label">
                                                Change password
                                                <small>Update the password you sign in with</small>
                                            </span>
                                        </button>
                                    </div>

                                    <div className="hk-account__foot">
                                        <button
                                            type="button"
                                            className="hk-account__signout"
                                            onClick={handleSignOut}
                                            disabled={signingOut}
                                            aria-busy={signingOut}
                                        >
                                            {signingOut ? <span className="spinner-border spinner-border-sm" aria-hidden="true" /> : <LogOut size={15} />}
                                            {signingOut ? 'Signing out…' : 'Sign out'}
                                        </button>
                                        {signOutError ? (
                                            <div className="hk-account__error" role="alert">{signOutError}</div>
                                        ) : null}
                                    </div>
                                </Dropdown.Menu>
                            </Dropdown>
                        </Nav.Item>
                    </Nav>
                </div>
                {/* /End Nav */}
            </Container>
        </Navbar>

            {/* ── The signed-in password change, in one dialog ─────────────────
                The same component the Edit Profile screen renders. `variant="bare"`
                + `showHeader={false}`: the Dialog owns the frame and the heading. */}
            <Dialog
                open={passwordOpen}
                title="Change password"
                subtitle="Your current password is checked by the server before anything changes."
                onClose={closePasswordDialog}
                size="md"
                panelClassName="cp-dialog"
            >
                <div className="sn-dialog__body">
                    <ChangePassword
                        variant="bare"
                        showHeader={false}
                        title="Change password"
                        onDone={closePasswordDialog}
                        onCancel={closePasswordDialog}
                    />
                </div>
            </Dialog>
        </>
    )
}

const mapStateToProps = ({ theme }) => {
    const { navCollapsed } = theme;
    return { navCollapsed }
};

export default connect(mapStateToProps, { toggleCollapsedNav })(TopNav);
