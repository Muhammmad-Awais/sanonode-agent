# SanoNode Scheduler: Appointment Sync & Recurring Flow Documentation

This document combines the **isSync** button functionality and **recurring appointments** workflow in a single reference.

---

## 1. What is `isSync`?

The `isSync` toggle determines whether an appointment should be **automatically synchronized with the provider's Google Calendar**.

| Value | Behavior |
| :--- | :--- |
| **true** | Backend queues the appointment to be pushed to the provider's connected Google account. |
| **false** | Appointment exists only within SanoNode (no Google sync). |

---

## 2. UI Locations

| Feature | File | Purpose |
| :--- | :--- | :--- |
| **Global Sync Toggle** | `GoogleCalendarModal.jsx` (Settings Drawer) | Default setting for all new appointments for the selected provider. |
| **Per-Appointment Toggle** | `AppointmentDialog.jsx` | Controls sync for a specific appointment during Create/Edit. |
| **Sync Status Display** | `AppointmentDialog.jsx` (Edit Mode) | Shows real-time status: `synced`, `pending`, `processing`, `retrying`, `failed`. |

---

## 3. Single Appointment Workflows

### A. New Appointment (Create Case)
```
User opens "New Appointment" dialog
       ↓
Fills details → checks "Sync to provider's Google Calendar"
       ↓
Clicks "Create"
       ↓
AppointmentDialog.submit() → saveAppointment({ ..., isSync: true })
       ↓
POST /Scheduler/appointments
       ↓
Backend: Creates appointment + queues Google Calendar sync
```

### B. Update Appointment (Edit Case)
```
User clicks existing appointment → opens Edit dialog
       ↓
Dialog loads appointment via getAppointment() → reads DB isSync value
       ↓
Dialog loads sync status via getGoogleSyncStatus() → shows pending/synced/failed
       ↓
User toggles checkbox → clicks "Update"
       ↓
POST /Scheduler/appointments (with appointmentId + expectedVersion)
       ↓
Backend: Updates record + if isSync changed false→true, queues sync
```

### C. Key Code Paths
| File | Function | Notes |
| :--- | :--- | :--- |
| `schedulerApi.js:1229` | `bookSchedulerAppointment` | Sets `isSync: payload.isSync === true` |
| `AppointmentDialog.jsx:469-476` | `submit()` | Sends `isSync: draft.isSync === true` on save |
| `AppointmentDialog.jsx:186-216` | `useEffect` | Loads `isSync` from DB + `gcalSync` status on edit |

---

## 4. Recurring Appointments Workflow

### What is a Recurring Appointment?
A **series of identical appointments** (e.g., every Monday 2 PM for 8 weeks). Backend creates N individual appointments, each with a unique ID, linked by common metadata.

### A. Creation Flow
```
User opens "New Appointment"
       ↓
Checks "Recurring Schedule" box
       ↓
Sets Frequency (Weekly/Bi-Weekly/Monthly) + Sessions (2–52)
       ↓
Clicks "Create"
       ↓
saveAppointment() detects isRecurring → calls createRecurringAppointments()
       ↓
POST /Scheduler/recurring-appointments
```

### B. Payload to Backend
```javascript
{
  patientId: draft.patientId,
  providerId: draft.providerId,
  startDate: draft.appointmentDate,      // "2024-01-15"
  startTime: draft.sTime,                // "14:00"
  endTime: draft.eTime,                  // "15:00"
  frequency: "weekly" | "biweekly" | "monthly",
  sessions: Number(draft.rcNumber),      // e.g., 8
  visitType: "In-Person" | "Telehealth",
  reason: draft.reason,
  appointmentTypeId: draft.appointmentTypeId,
  isSync: draft.isSync === true          // <-- per-series setting
}
```

### C. Backend Behavior
1. Calculates N dates based on frequency + provider's working days
2. Creates N individual appointment records (each gets unique ID)
3. If `isSync: true` → queues Google sync for **each occurrence**

### D. Recurring + isSync Matrix
| Scenario | `isSync` | Result |
| :--- | :--- | :--- |
| New Recurring | `true` | N appointments created + N Google sync tasks queued |
| New Recurring | `false` | N appointments created, **no** Google sync |
| Edit Series (future) | Toggle | Updates `isSync` on all future occurrences |

---

## 5. Managing Existing Series

| Action | Endpoint | Notes |
| :--- | :--- | :--- |
| **List Series** | `GET /Scheduler/recurring` | Shows in "Recurring & Group" tab |
| **Edit Future** | `POST /Scheduler/appointments` (with mode=future) | Applies to this + upcoming occurrences |
| **Delete Options** | `DELETE /Scheduler/patients/{id}/appointments/{id}/cancel?mode=single|future|all` | Single / Future / All |

---

## 6. Manual Bulk Sync (Separate from per-appointment)

| Location | Button | Endpoint | Requires |
| :--- | :--- | :--- | :--- |
| Google Sync Tab (Settings Drawer) | "Sync Appointments Now" | `POST /GoogleCalendar/SyncAppointments` | Exactly 1 provider selected |

**Behavior**: Scans all active appointments for provider → pushes unsynced ones → skips already-synced.

---

## 7. Permission Requirements

| Action | Required Right |
| :--- | :--- |
| View Google Sync Tab | `scheduler_calendar_edit` |
| Toggle `isSync` in Dialog | `scheduler_calendar_edit` |
| Manual Bulk Sync | `scheduler_calendar_edit` |

---

## 8. Summary Table: All Scenarios

| Scenario | Trigger | API Called | Backend Action |
| :--- | :--- | :--- | :--- |
| **New Single** | Dialog "Create" | `POST /Scheduler/appointments` | Insert + Sync (if isSync) |
| **Edit Single** | Dialog "Update" | `POST /Scheduler/appointments` (with id) | Update + Sync/Unsync |
| **New Recurring** | Dialog "Create" | `POST /Scheduler/recurring-appointments` | N Inserts + N Syncs |
| **Bulk Sync** | "Sync Now" button | `POST /GoogleCalendar/SyncAppointments` | Batch push all unsynced |

---

## 9. Technical Notes

- **Idempotency**: All writes use `idempotencyKey` to prevent duplicates on retry.
- **Version Control**: Updates send `expectedVersion` for optimistic concurrency.
- **Connection First**: Sync requires provider to have completed Google OAuth in drawer.
- **Sync Status**: In Edit mode, `gcalSync.syncStatus` shows real-time state from `GET /Scheduler/appointments/{id}/google-sync-status`.
- **Recurrence is Server-Side**: Frontend sends metadata; backend calculates and stores each date.
