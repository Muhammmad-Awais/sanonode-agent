import React, { useEffect, useMemo, useState } from 'react';
import { Nav } from 'react-bootstrap';
import SimpleBar from 'simplebar-react';
import { connect } from 'react-redux';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useWindowWidth } from '@react-hook/window-size';
import classNames from 'classnames';
import { ChevronDown, ChevronRight } from 'tabler-icons-react';

import { toggleCollapsedNav } from '../../redux/action/Theme';
import { NavLink, isRouteActive } from '/src/utils/router-compat.jsx';
import { useAuth } from '/src/context/AuthContext';

import SidebarHeader from './SidebarHeader';
import { SidebarMenu } from './SidebarMenu';
import { getRedirectForPath } from './menuAccess';

/**
 * Every leaf menu item must have an allowed `right`.
 * A parent is visible only when at least one child is allowed.
 */
const filterMenuByRights = (menu, hasRight) => {
    const filterItems = (items = []) =>
        items.reduce((visible, item) => {
            if (Array.isArray(item.childrens)) {
                const childrens = filterItems(item.childrens);

                if (childrens.length > 0) {
                    visible.push({ ...item, childrens });
                }

                return visible;
            }

            // Missing or denied right → hide the item.
            if (item.right && hasRight(item.right)) {
                visible.push(item);
            }

            return visible;
        }, []);

    return menu
        .map((group) => ({
            ...group,
            contents: filterItems(group.contents),
        }))
        .filter((group) => group.contents.length > 0);
};

const Sidebar = ({ navCollapsed, toggleCollapsedNav }) => {
    const [openMenus, setOpenMenus] = useState(new Set());

    const windowWidth = useWindowWidth();
    const { rights } = useAuth();

    const pathname = useRouterState({
        select: (state) => state.location.pathname,
    });

    /*
     * Decide from the `rights` object itself, not from a `hasRight` callback.
     * The callback is a stable function that reads the store behind the scenes,
     * so the memo could never tell that a practice switch had replaced the
     * rights. Depending on `rights` means: new practice → new map → new menu.
     * Matching is exact first, then case-insensitive (the API's spelling is
     * inconsistent: `Patient_view`, `add_patient`, `form_builder`).
     */
    const visibleMenu = useMemo(() => {
        const map = rights && typeof rights === 'object' ? rights : {};
        const lowered = Object.fromEntries(
            Object.entries(map).map(([key, value]) => [key.toLowerCase(), value])
        );
        const hasRight = (key) =>
            Object.prototype.hasOwnProperty.call(map, key)
                ? map[key] === true
                : lowered[String(key).toLowerCase()] === true;

        return filterMenuByRights(SidebarMenu, hasRight);
    }, [rights]);

    /*
     * If the page the user is on is not allowed for this practice (typically
     * /dashboard right after a practice switch), go to the first menu item they
     * ARE allowed to open — top to bottom, same order as the sidebar.
     * Does nothing until the rights have loaded, so a refresh never bounces.
     */
    const navigate = useNavigate();
    useEffect(() => {
        const target = getRedirectForPath(pathname, rights);
        if (!target) return;

        Promise.resolve(navigate({ to: target, replace: true })).finally(() => {
            /*
             * The router has moved (the page and the sidebar highlight are the
             * new one) but the address bar can still show the old path — seen
             * when the redirect lands while the first /dashboard load is still
             * settling. If so, write the real path into the URL ourselves.
             * Same entry (replaceState), so Back does not return to /dashboard.
             */
            if (typeof window === 'undefined') return;
            if (window.location.pathname !== target) {
                if (import.meta.env?.DEV) {
                    console.warn(
                        `[sidebar] router went to ${target} but the URL still says ` +
                            `${window.location.pathname}; syncing it. Check router history setup.`
                    );
                }
                window.history.replaceState(window.history.state, '', `${target}${window.location.search}`);
            }
        });
    }, [pathname, rights, navigate]);

    const toggleMenu = (key) => {
        setOpenMenus((previous) => {
            const next = new Set(previous);

            if (next.has(key)) {
                next.delete(key);
            } else {
                next.add(key);
            }

            return next;
        });
    };

    const handleLinkClick = () => {
        if (windowWidth <= 1199) {
            toggleCollapsedNav(false);
        }
    };

    const backDropToggle = () => {
        toggleCollapsedNav(!navCollapsed);
    };

    const renderIcon = (item) => (
        <span
            className={classNames('nav-icon-wrap', {
                'position-relative': item.iconBadge,
            })}
        >
            {item.iconBadge && item.iconBadge}

            <span className="svg-icon">
                {item.icon}
            </span>
        </span>
    );

    const renderLabel = (item) => (
        <>
            <span
                className={classNames('nav-link-text', {
                    'position-relative': item.badgeIndicator,
                })}
            >
                {item.name}
                {item.badgeIndicator && item.badgeIndicator}
            </span>

            {item.badge && item.badge}
        </>
    );

    const renderMenuArrow = (isOpen) => (
        <span aria-hidden="true" style={{ marginLeft: 'auto', flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
            {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </span>
    );

    const renderChildren = (items, parentKey, childrenId, isOpen) => (
        <ul
            id={childrenId}
            className={classNames('nav flex-column nav-children collapse', {
                show: isOpen,
            })}
        >
            {items.map((item, index) => {
                const itemKey = `${parentKey}-${item.id || item.path || index}`;
                const hasChildren =
                    Array.isArray(item.childrens) &&
                    item.childrens.length > 0;

                const isOpen = openMenus.has(itemKey);
                const childrenId = `sidebar-children-${encodeURIComponent(itemKey)}`;

                return (
                    <li className="nav-item" key={itemKey}>
                        {hasChildren ? (
                            <>
                                {item.path ? (
                                    <Nav.Link
                                        as={NavLink}
                                        to={item.path}
                                        aria-expanded={isOpen}
                                        aria-controls={childrenId}
                                        onClick={() => toggleMenu(itemKey)}
                                        style={{ display: 'flex', alignItems: 'center' }}
                                    >
                                        {renderIcon(item)}
                                        {renderLabel(item)}
                                        {renderMenuArrow(isOpen)}
                                    </Nav.Link>
                                ) : (
                                    <Nav.Link
                                        as="button"
                                        type="button"
                                        aria-expanded={isOpen}
                                        aria-controls={childrenId}
                                        onClick={() => toggleMenu(itemKey)}
                                        style={{
                                            width: '100%',
                                            textAlign: 'left',
                                            display: 'flex',
                                            alignItems: 'center',
                                        }}
                                    >
                                        {renderIcon(item)}
                                        {renderLabel(item)}
                                        {renderMenuArrow(isOpen)}
                                    </Nav.Link>
                                )}

                                {renderChildren(
                                    item.childrens,
                                    itemKey,
                                    childrenId,
                                    isOpen
                                )}
                            </>
                        ) : (
                            <Nav.Link
                                as={NavLink}
                                to={item.path}
                                onClick={handleLinkClick}
                            >
                                {renderIcon(item)}
                                {renderLabel(item)}
                            </Nav.Link>
                        )}
                    </li>
                );
            })}
        </ul>
    );

    return (
        <>
            <div className="hk-menu">
                <SidebarHeader />

                <SimpleBar className="nicescroll-bar">
                    <div className="menu-content-wrap">
                        {visibleMenu.length === 0 && (
                            <div className="px-4 py-3 text-muted fs-7">
                                No menu items are available for your role in this practice.
                            </div>
                        )}
                        {visibleMenu.map((group, groupIndex) => (
                            <React.Fragment
                                key={`${group.group || 'group'}-${groupIndex}`}
                            >
                                <div className="menu-group">
                                    {group.group && (
                                        <div className="nav-header">
                                            <span>{group.group}</span>
                                        </div>
                                    )}

                                    {group.contents.map((item, itemIndex) => {
                                        const itemKey =
                                            `${groupIndex}-${item.id || item.path || itemIndex}`;

                                        const hasChildren =
                                            Array.isArray(item.childrens) &&
                                            item.childrens.length > 0;

                                        const isOpen = openMenus.has(itemKey);
                                        const childrenId =
                                            `sidebar-children-${encodeURIComponent(itemKey)}`;

                                        const isActive =
                                            item.path &&
                                            isRouteActive(
                                                pathname,
                                                item.path
                                            );

                                        return (
                                            <Nav
                                                bsPrefix="navbar-nav"
                                                className="flex-column"
                                                key={itemKey}
                                            >
                                                <Nav.Item
                                                    className={classNames({
                                                        active: isActive,
                                                    })}
                                                >
                                                    {hasChildren ? (
                                                        <>
                                                            <Nav.Link
                                                                as="button"
                                                                type="button"
                                                                aria-expanded={isOpen}
                                                                aria-controls={childrenId}
                                                                onClick={() =>
                                                                    toggleMenu(itemKey)
                                                                }
                                                                style={{
                                                                    width: '100%',
                                                                    textAlign: 'left',
                                                                    display: 'flex',
                                                                    alignItems: 'center',
                                                                }}
                                                            >
                                                                {renderIcon(item)}
                                                                {renderLabel(item)}
                                                                {renderMenuArrow(isOpen)}
                                                            </Nav.Link>

                                                            {renderChildren(
                                                                item.childrens,
                                                                itemKey,
                                                                childrenId,
                                                                isOpen
                                                            )}
                                                        </>
                                                    ) : group.group ===
                                                      'Documentation' ? (
                                                        <a
                                                            className="nav-link"
                                                            href={item.path}
                                                        >
                                                            {renderIcon(item)}
                                                            {renderLabel(item)}
                                                        </a>
                                                    ) : (
                                                        <Nav.Link
                                                            as={NavLink}
                                                            exact={true}
                                                            activeClassName="active"
                                                            to={item.path}
                                                            onClick={handleLinkClick}
                                                        >
                                                            {renderIcon(item)}
                                                            {renderLabel(item)}
                                                        </Nav.Link>
                                                    )}
                                                </Nav.Item>
                                            </Nav>
                                        );
                                    })}
                                </div>

                                <div className="menu-gap" />
                            </React.Fragment>
                        ))}
                    </div>
                </SimpleBar>
            </div>

            <div
                className="hk-menu-backdrop"
                onClick={backDropToggle}
            />
        </>
    );
};

const mapStateToProps = ({ theme }) => ({
    navCollapsed: theme.navCollapsed,
});

export default connect(mapStateToProps, { toggleCollapsedNav })(Sidebar);