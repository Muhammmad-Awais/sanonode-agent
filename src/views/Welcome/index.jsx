import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Lock } from 'react-feather'

import { PageHeader } from '../../components/sn'
import { useAuth } from '../../context/AuthContext'
import { SidebarMenu } from '../../layout/Sidebar/SidebarMenu'
import usePracticeRows from '../Users/components/usePracticeRows'
import './welcome.css'

/**
 * Welcome — the landing page after sign-in (and for `/`).
 *
 * Replaces the hard redirect to /dashboard: a user whose `Dashboard_view`
 * right is false must never be dropped onto a page they cannot use. This page
 * needs NO right at all. It greets the user, shows the current practice and
 * lists shortcuts to every module the signed-in user is allowed to open — the
 * same `right:` keys and the same filter the sidebar uses, so both always agree.
 */

const greeting = () => {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

/** Flatten SidebarMenu into [{ name, path, icon, right, group }] leaf links. */
const flattenMenu = (menu = []) =>
  menu.flatMap(group =>
    (group.contents || []).flatMap(item =>
      item.childrens
        ? item.childrens.map(child => ({ ...child, group: item.name }))
        : [{ ...item, group: '' }]
    )
  )

export default function Welcome() {
  const { user, rights, hasRight, isBootstrapping } = useAuth()
  const practices = usePracticeRows()

  const allowed = useMemo(
    () => flattenMenu(SidebarMenu).filter(item => item.path && (!item.right || hasRight(item.right))),
    [rights, hasRight] // eslint-disable-line react-hooks/exhaustive-deps
  )

  const firstName = (user?.fullName || '').trim().split(/\s+/)[0] || 'there'
  const practiceName = practices.currentRow?.name || ''
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

  return (
    <div className="sn-page wlc">
      <PageHeader title={`${greeting()}, ${firstName}`} subtitle={today} />

      <section className="sn-card wlc-hero" aria-label="Your session">
        <div className="wlc-hero__text">
          <p className="wlc-hero__eyebrow">Welcome to SanoNode</p>
          <h2 className="wlc-hero__title">
            {practiceName ? (
              <>
                You are working in <strong>{practiceName}</strong>
              </>
            ) : (
              'Choose a practice from the top bar to get started'
            )}
          </h2>
          <p className="wlc-hero__hint">
            Use the shortcuts below or the menu on the left. What you see here is exactly what your role allows
            {user?.email ? <> · signed in as <b>{user.email}</b></> : null}.
          </p>
        </div>
      </section>

      <section className="sn-card" aria-labelledby="wlc-modules">
        <div className="sn-card__head">
          <h2 className="sn-card__title" id="wlc-modules">
            Your modules
          </h2>
          <span className="wlc-count">
            {isBootstrapping ? 'Loading…' : `${allowed.length} available`}
          </span>
        </div>
        <div className="sn-card__body">
          {isBootstrapping ? (
            <div className="sn-skeleton" role="status" aria-live="polite">
              {[0, 1, 2].map(index => (
                <span key={index} className="sn-skeleton__row" aria-hidden="true" />
              ))}
            </div>
          ) : allowed.length ? (
            <ul className="wlc-grid">
              {allowed.map(item => (
                <li key={item.path}>
                  <Link to={item.path} className="wlc-tile">
                    <span className="wlc-tile__icon" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="wlc-tile__body">
                      <span className="wlc-tile__name">{item.name}</span>
                      {item.group ? <span className="wlc-tile__group">{item.group}</span> : null}
                    </span>
                    <ArrowRight size={16} className="wlc-tile__arrow" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="sn-empty wlc-empty" role="status">
              <Lock size={22} aria-hidden="true" />
              <p className="sn-empty__text">
                No modules are enabled for your role in {practiceName || 'this practice'} yet. Please contact your
                administrator.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
