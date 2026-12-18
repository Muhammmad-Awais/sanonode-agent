/**
 * main.jsx — CHANGED: one line, so the 401 handler can reach the router.
 * ============================================================================
 * COPY TO:  src/main.jsx   (adds two lines to the file you already have)
 *
 * The 401 handler in query/queryClient.js has to navigate to /login, but the
 * router is created here, before React exists. Handing it over explicitly keeps
 * that file free of a circular import:
 *
 *     import { setQueryRouter } from './query/queryClient'
 *     ...
 *     setQueryRouter(router)          // right after createRouter()
 *
 * Nothing else changes. The chunk-reload listeners, the preload option and the
 * Redux provider stay exactly as they are.
 * ============================================================================
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import { createRouter } from '@tanstack/react-router'
import App from './App.jsx'
import { routeTree } from './routeTree.gen.ts'
import './styles/scss/style.scss';
import { Provider } from 'react-redux';
import store from './redux/store';
import { setQueryRouter } from './query/queryClient';

// After a new deploy, old cached index.html asks for JS chunks that no longer exist.
// Reload once so the browser picks up the new HTML + hashed assets.
const CHUNK_RELOAD_KEY = 'chunk-reload';

function isChunkLoadError(error) {
    const message = String(error?.message || error || '');
    return (
        /Loading chunk [\w.-]+ failed/i.test(message) ||
        /Failed to fetch dynamically imported module/i.test(message) ||
        /Importing a module script failed/i.test(message) ||
        /error loading dynamically imported module/i.test(message)
    );
}

window.addEventListener('error', (event) => {
    if (!isChunkLoadError(event.error || event.message)) return;
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1') return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
    window.location.reload();
});

window.addEventListener('unhandledrejection', (event) => {
    if (!isChunkLoadError(event.reason)) return;
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1') return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
    window.location.reload();
});

const router = createRouter({
    routeTree,
    defaultPreload: 'intent',
    defaultOnCatch: (error) => {
        if (isChunkLoadError(error) && sessionStorage.getItem(CHUNK_RELOAD_KEY) !== '1') {
            sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
            window.location.reload();
        }
    },
});

// THE ONLY ADDITION: let the 401 handler navigate.
setQueryRouter(router);

ReactDOM.createRoot(document.getElementById('root')).render(
    <Provider store={store}>
        <App router={router} />
    </Provider>
);

// Global PWA install prompt capture
window.__deferredPWAInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
    // Don't trigger install prompt again if user already dismissed it
    if (localStorage.getItem('pwa-install-dismissed') === '1') return;
    e.preventDefault();
    window.__deferredPWAInstallPrompt = e;
    window.dispatchEvent(new CustomEvent('pwa-install-ready', { detail: e }));
});

// Register Service Worker for PWA
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch((err) => {
            console.log('SW registration failed: ', err);
        });
    });
}
