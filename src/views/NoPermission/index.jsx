import React from 'react'
import { Lock, Shield, UserX } from 'react-feather'
import { useAuth } from '../../context/AuthContext'
import './noPermission.css'

// Shown when the signed-in user has no module rights.
export default function NoPermission() {
  const { user } = useAuth()
  const name = (user?.fullName || '').trim().split(/\s+/)[0] || 'There'
  const practice = user?.defaultPracticeName || user?.practiceName || ''

  return (
    <main className="np-page">
      <div className="np-inner">
        <div className="np-brand" aria-label="SanoNode">
          <span className="np-brand__mark" aria-hidden="true" />
          <span>SanoNode</span>
        </div>

        <section className="np-card" aria-labelledby="np-title">
          <div className="np-icon" aria-hidden="true">
            <Shield size={27} strokeWidth={1.7} />
            <span className="np-icon__lock"><Lock size={13} strokeWidth={2.2} /></span>
          </div>

          <div className="np-eyebrow">
            <span className="np-eyebrow__dot" aria-hidden="true" />
            Access restricted
          </div>

          <h1 id="np-title" className="np-title">
            {name}, you don't have any permissions yet
          </h1>
          <p className="np-subtitle">
            Your account is signed in, but your administrator hasn't granted your
            role access to any modules yet.
          </p>

          <div className="np-meta" aria-label="Account details">
            <div className="np-meta__row">
              <span className="np-meta__icon"><UserX size={17} aria-hidden="true" /></span>
              <span className="np-meta__content">
                <span className="np-meta__label">Signed in as</span>
                <strong>{user?.email || '—'}</strong>
              </span>
            </div>
            {practice ? (
              <div className="np-meta__row">
                <span className="np-meta__icon"><Lock size={17} aria-hidden="true" /></span>
                <span className="np-meta__content">
                  <span className="np-meta__label">Practice</span>
                  <strong>{practice}</strong>
                </span>
              </div>
            ) : null}
          </div>

          <p className="np-contact">Contact your administrator</p>
          <p className="np-footnote">
            Once your administrator assigns rights, sign out and sign back in for
            them to take effect.
          </p>
        </section>
      </div>
    </main>
  )
}
