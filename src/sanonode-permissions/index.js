/**
 * sanonode-permissions — the ONE place that knows the right keys.
 *
 * Keys are spelled exactly as the API returns them in the `right` map of the
 * login / refresh / switch-practice responses (they are built from the module
 * names in Modules → Rights). Conventions the backend already uses:
 *
 *   <Module>_view      see the screen / section          e.g. Patient_view
 *   add_<module>       create (and, today, also edit)    e.g. add_patient
 *   delete_<module>    delete / deactivate               e.g. delete_patient
 *
 * New keys introduced by the client follow the same pattern and add:
 *
 *   edit_<module>      edit an existing record
 *   export_<module>    download / print a list
 *
 * Every key marked NEW below must be added as a module in Modules → Rights
 * (same spelling) before it is granted; until then hasRight() is false and the
 * control is hidden. Matching is case-insensitive.
 *
 * Usage:
 *   import { PERMISSIONS, usePermissions } from '/src/sanonode-permissions'
 *   const { can } = usePermissions()
 *   {can(PERMISSIONS.patients.add) && <button>New Patient</button>}
 */
import { useCallback } from 'react'
import { useAuth } from '../context/AuthContext'

export const PERMISSIONS = Object.freeze({
  login: 'login',
  dashboard: { view: 'Dashboard_view' },

  patients: {
    view: 'Patient_view',
    add: 'add_patient',
    edit: 'edit_patient', // NEW
    delete: 'delete_patient',
    export: 'export_patient', // NEW
    advancedFilter: 'Patient_filter_view', // NEW — the advanced rule panel
    viewAll: 'view_all', // patients of every provider / practice, not only mine
    detailSettings: null // personal column preference — never gated
  },
  demographics: {
    view: 'Demographics_view',
    add: 'add_demographics',
    edit: 'edit_demographics', // NEW
    delete: 'delete_demographics'
  },
  patientInsurance: {
    // the "…1" keys are PATIENT insurance (policies on a patient record)
    view: 'Insurance_view1',
    add: 'add_insurance1',
    edit: 'edit_insurance1', // NEW
    delete: 'delete_insurance1'
  },
  authorizations: {
    view: 'Authorization_view', // NEW
    add: 'add_authorization', // NEW
    edit: 'edit_authorization', // NEW
    delete: 'delete_authorization' // NEW
  },
  eligibility: {
    view: 'Eligibility_view', // NEW — see the panel / history
    check: 'add_eligibility' // NEW — press "Check eligibility"
  },
  documents: {
    view: 'Document_view',
    add: 'add_document',
    edit: 'edit_document', // NEW
    delete: 'delete_document'
  },
  clinical: {
    view: 'Clinical_view',
    add: 'add_clinical',
    edit: 'edit_clinical', // NEW
    delete: 'delete_clinical',
    report: 'clinical_report'
  },
  scheduler: {
    view: 'Scheduler_view',
    add: 'add_scheduler',
    edit: 'edit_scheduler', // NEW
    delete: 'delete_scheduler'
  },
  claims: {
    view: 'Claim_view',
    add: 'add_claim',
    edit: 'edit_claim', // NEW
    delete: 'delete_claim',
    export: 'export_claim' // NEW
  },
  payments: {
    view: 'Payment_view',
    add: 'add_payment', // NEW
    edit: 'edit_payment', // NEW
    delete: 'delete_payment' // NEW
  },
  insurance: {
    // payer master list under Settings
    view: 'Insurance_view',
    add: 'add_insurance',
    edit: 'edit_insurance', // NEW
    delete: 'delete_insurance'
  },
  tasks: {
    view: 'Task_view', // NEW
    add: 'add_task', // NEW
    edit: 'edit_task', // NEW (also resolve / reopen)
    delete: 'delete_task', // NEW
    assign: 'assign_task', // NEW — pick another user in "Assign To"; without it tasks are self-assigned
    viewAll: 'Task_view_all' // NEW — "Assigned To: Everyone / other users"
  },
  providers: {
    view: 'Provider_view',
    add: 'add_provider',
    edit: 'edit_provider', // NEW
    delete: 'delete_provider'
  },
  diagnosis: {
    view: 'Diagnosis_view',
    add: 'add_diagnosis',
    edit: 'edit_diagnosis', // NEW
    delete: 'delete_diagnosis'
  },
  procedures: {
    view: 'Procedure_view',
    add: 'add_procedure',
    edit: 'edit_procedure', // NEW
    delete: 'delete_procedure'
  },
  facilities: {
    view: 'Facilities_view',
    add: 'add_facilities',
    edit: 'edit_facilities', // NEW
    delete: 'delete_facilities'
  },
  practices: {
    view: 'Practices_view',
    add: 'add_practices',
    edit: 'edit_practices', // NEW
    delete: 'delete_practices',
    switch: 'switch_practice' // NEW — the navbar practice switcher
  },
  users: {
    view: 'User_view',
    add: 'add_user',
    edit: 'user_update',
    delete: 'delete_user',
    activate: 'activate_user', // NEW — Active / Inactive toggle
    export: 'export_user', // NEW
    practiceAccess: 'UserPractice_view', // NEW — the Practice access tab
    addPracticeAccess: 'add_userpractice', // NEW
    deletePracticeAccess: 'delete_userpractice', // NEW
    grantSuperAdmin: 'add_superadmin', // NEW — offer roleId 1 (today: userType super_admin)
    addPracticeUserOnly: 'Add_Practice_User_Only',
    addPracticeProviderOnly: 'Add_Practice_Provider_Only',
    theme: 'edit_theme' // NEW — Design Customizations tab
  },
  modules: {
    view: 'Modules_view',
    roles: { view: 'Role_view', add: 'add_role', edit: 'edit_role', delete: 'delete_role' }, // NEW ×4
    modules: { add: 'add_modules', edit: 'edit_modules', delete: 'delete_modules' }, // NEW ×3
    rights: { view: 'Rights_view', edit: 'edit_rights' } // NEW ×2
  },
  settings: {
    view: 'Setting_view',
    add: 'add_setting',
    edit: 'edit_setting', // NEW
    delete: 'delete_setting'
  },
  profile: { view: 'Profile_view', edit: 'edit_profile' }, // NEW ×2
  chat: { view: 'Chat_view', send: 'add_chat', delete: 'delete_chat' } // NEW ×3
})

/**
 * Hook: `can(key)` / `canAny(...keys)` / `canAll(...keys)`.
 * A `null` key (e.g. detailSettings) always passes — it means "not gated".
 */
export function usePermissions() {
  const { hasRight, isBootstrapping } = useAuth()
  const can = useCallback(key => key == null || hasRight(key), [hasRight])
  const canAny = useCallback((...keys) => keys.flat().some(can), [can])
  const canAll = useCallback((...keys) => keys.flat().every(can), [can])
  return { can, canAny, canAll, isBootstrapping, PERMISSIONS }
}

export default PERMISSIONS
