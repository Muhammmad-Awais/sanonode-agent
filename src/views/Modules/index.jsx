/**
 * index.jsx — Modules overview shell (Roles / Modules / Rights)
 * ============================================================================
 * Replaces the source project's MUI `Tabs`/`Card`/`Typography` shell with plain
 * JSX + modules.css. Same three tabs, same default tab, same order.
 *
 * The tab strip is a real ARIA tablist: arrow keys move between tabs, Enter or
 * Space activates, and each panel is announced. MUI gave this for free; doing
 * it by hand is the cost of not shipping a UI framework.
 *
 * Only the active tab is mounted, exactly as the source did — so switching tabs
 * does not silently fire all three sets of API calls at once.
 * ============================================================================
 */
import React, { useCallback, useId, useMemo, useRef, useState } from 'react'
import Icon from './components/Icon'
import ModulesList from './ModulesList'
import RolesList from './RolesList'
import RightsList from './RightsList'
import { TABS as ALL_TABS } from './constants'
import { useAuth } from '/src/context/AuthContext'
import './modules.css'

/* userType === 'super_admin' (tolerant: 'superAdmin', 'Super Admin', 'SUPER-ADMIN'). */
const isSuperAdmin = user => {
  const raw = user?.userType ?? user?.UserType ?? user?.user_type ?? user?.user?.userType ?? ''
  return String(raw).replace(/[\s_-]/g, '').toLowerCase() === 'superadmin'
}

export default function ModulesOverview() {
  /* The "Modules" tab (module tree CRUD) is only for userType === super_admin.
     Everyone else sees Roles and Rights only. */
  const { user } = useAuth()
  const superAdmin = isSuperAdmin(user)
  const TABS = useMemo(() => ALL_TABS.filter(tab => tab.key !== 'modules' || superAdmin), [superAdmin])
  const [activeTab, setActiveTab] = useState(TABS[0]?.key || 'roles')
  const tabRefs = useRef({})
  const baseId = useId()

  const focusTab = useCallback(index => {
    const bounded = (index + TABS.length) % TABS.length
    const key = TABS[bounded]?.key
    setActiveTab(key)
    tabRefs.current[key]?.focus?.()
  }, [])

  const handleKeyDown = event => {
    const index = TABS.findIndex(tab => tab.key === activeTab)

    if (event.key === 'ArrowRight') {
      event.preventDefault()
      focusTab(index + 1)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      focusTab(index - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusTab(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusTab(TABS.length - 1)
    }
  }

  return (
    <div className='mod-page'>
      <div className='mod-shell'>
        <header style={{ marginBottom: '1rem' }}>
          <h1 className='mod-h1'>Modules Management</h1>
          <p className='mod-subtitle'>Manage system roles, modules and user rights</p>
        </header>

        <div className='mod-section' role='tablist' aria-label='Modules sections' onKeyDown={handleKeyDown}>
          {TABS.map(tab => {
            const selected = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type='button'
                role='tab'
                id={`${baseId}-tab-${tab.key}`}
                aria-selected={selected}
                aria-controls={`${baseId}-panel-${tab.key}`}
                tabIndex={selected ? 0 : -1}
                className='mod-tab'
                ref={element => {
                  tabRefs.current[tab.key] = element
                }}
                onClick={() => setActiveTab(tab.key)}
              >
                <Icon icon={tab.icon} size={16} />
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>

        <div
          role='tabpanel'
          id={`${baseId}-panel-${activeTab}`}
          aria-labelledby={`${baseId}-tab-${activeTab}`}
          tabIndex={-1}
        >
          {activeTab === 'roles' ? <RolesList /> : null}
          {activeTab === 'modules' && superAdmin ? <ModulesList /> : null}
          {activeTab === 'rights' ? <RightsList /> : null}
        </div>
      </div>
    </div>
  )
}
