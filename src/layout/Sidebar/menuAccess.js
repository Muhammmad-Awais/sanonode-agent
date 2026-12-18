/**
 * menuAccess.js — "which page may this user open?" from the same menu the
 * sidebar renders, so the two can never disagree.
 *
 * COPY TO: next to Sidebar.jsx (same folder).
 */
import { SidebarMenu } from './SidebarMenu';

/** Rights check against a plain `right` map: exact key first, then case-insensitive. */
export const makeHasRight = (rights) => {
    const map = rights && typeof rights === 'object' ? rights : {};
    const lowered = Object.fromEntries(
        Object.entries(map).map(([key, value]) => [key.toLowerCase(), value])
    );
    return (key) =>
        Object.prototype.hasOwnProperty.call(map, key)
            ? map[key] === true
            : lowered[String(key).toLowerCase()] === true;
};

/** Every clickable menu item, in the order the sidebar shows them. */
const leaves = (() => {
    const out = [];
    const walk = (items = []) =>
        items.forEach((item) => {
            if (Array.isArray(item.childrens)) walk(item.childrens);
            else if (item.path && item.right) out.push(item);
        });
    SidebarMenu.forEach((group) => walk(group.contents));
    return out;
})();

/** True when the map holds at least one key, i.e. rights have actually loaded. */
export const hasLoadedRights = (rights) =>
    Boolean(rights && typeof rights === 'object' && Object.keys(rights).length);

/** The first menu page (top to bottom) whose right is true, or null. */
export const getFirstAllowedPath = (rights) => {
    const hasRight = makeHasRight(rights);
    return leaves.find((item) => hasRight(item.right))?.path || null;
};

/** The menu item that owns `pathname` (/patients/12 → Patients), or null for unlisted routes. */
export const findMenuItemForPath = (pathname) =>
    leaves
        .filter((item) => pathname === item.path || pathname.startsWith(`${item.path}/`))
        .sort((a, b) => b.path.length - a.path.length)[0] || null;

/**
 * Where to send the user if the page they are on is not allowed, else null.
 * Unlisted routes (profile, 404…) are left alone; "/" is treated as "no page yet".
 */
export const getRedirectForPath = (pathname, rights) => {
    if (!hasLoadedRights(rights)) return null; // still loading — never redirect on empty rights

    const hasRight = makeHasRight(rights);
    const item = findMenuItemForPath(pathname);
    const blocked = pathname === '/' || (item && !hasRight(item.right));
    if (!blocked) return null;

    const target = getFirstAllowedPath(rights);
    return target && target !== pathname ? target : null;
};
