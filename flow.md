# SanoNode Scheduler: `isSync` & Appointment Flow Documentation

This document explains the functionality of the **isSync** button and the workflow for single and recurring appointments in the SanoNode Scheduler.

---

## 1. What is `isSync`?
The `isSync` toggle determines whether an appointment should be **automatically synchronized with the provider's Google Calendar**.

- **True**: Backend queues the appointment to be pushed to the provider's connected Google account.
- **False**: Appointment exists only within SanoNode.

---

## 2. UI Locations

| Feature | File | Purpose |
| :--- | :--- | :--- |
| **Global Sync Toggle** | `GoogleCalendarModal.jsx` | Default setting for all new appointments for the selected provider. |
| **Per-Appointment Toggle** | `AppointmentDialog.jsx` | Controls sync for a specific appointment during Create/Edit. |
| **Sync Status Info** | `AppointmentDialog.jsx` | In **Edit mode**, shows if the sync is pending, synced, or failed. |

---

## 3. Appointment Workflows

### A. New Appointment (Create Case)
1. **User Action**: Opens dialog, fills details, and checks "Sync to provider's Google Calendar".
2. **Component**: `AppointmentDialog.jsx` sets `draft.isSync = true`.
3. **API Call**: `saveAppointment()` → `bookSchedulerAppointment()`.
4. **Endpoint**: `POST /Scheduler/appointments`
5. **Payload**: `{ ..., isSync: true }`
6. **Backend**: Saves appointment and initiates Google Calendar sync.

### B. Update Appointment (Edit Case)
1. **User Action**: Clicks existing appointment.
2. **Loading**: `getAppointment()` fetches `isSync` status from DB.
3. **Sync Status**: `getGoogleSyncStatus()` fetches real-time status (e.g., "synced", "failed").
4. **Change**: User toggles the checkbox and clicks "Update".
5. **Endpoint**: `POST /Scheduler/appointments` (with `appointmentId`).
6. **Backend**: Updates record. If `isSync` changed to `true`, a sync is triggered.

### C. Recurring Appointments
1. **User Action**: Checks "Recurring Schedule" + "isSync".
2. **Component**: `saveAppointment()` detects `isRecurring: true`.
3. **Logic**: Redirects to `createRecurringAppointments()`.
4. **Endpoint**: `POST /Scheduler/recurring-appointments`
5. **Payload**: `{ ..., isSync: true, frequency: 'Weekly', sessions: 4 }`
6. **Backend**: Creates the series and queues sync for **every individual occurrence** in the series.

---

## 4. Manual "Sync Now" (Bulk Sync)
Located in the **Google Sync** tab of the settings drawer:
- **Button**: "Sync Appointments Now".
- **Condition**: Exactly one provider must be selected in the sidebar.
- **Endpoint**: `POST /GoogleCalendar/SyncAppointments`.
- **Function**: Scans all active appointments for the provider and pushes missing ones to Google.

---

## 5. Permission Requirements
| Action | Right Key |
| :--- | :--- |
| View Sync Tab | `scheduler_calendar_edit` |
| Toggle `isSync` in Dialog | `scheduler_calendar_edit` |
| Run Manual Bulk Sync | `scheduler_calendar_edit` |

---

## 6. Summary Table

| Scenario | Data Source | Logic Path | Backend Operation |
| :--- | :--- | :--- | :--- |
| **New Single** | Dialog Checkbox | `bookSchedulerAppointment` | Insert + Sync Task |
| **Edit Single** | Database + Checkbox | `bookSchedulerAppointment` | Update + Sync/Unsync |
| **New Recurring** | Dialog Checkbox | `createRecurringAppointments` | Multi-Insert + Multi-Sync |
| **Bulk Sync** | Manual Button | `syncGoogleCalendar` | Batch Push |

---

## 7. Technical Notes
- **Connection First**: Sync only works if the provider has completed the Google OAuth flow in the drawer.
- **Idempotency**: Requests use `idempotencyKey` to prevent duplicate appointments on network retries.
- **Version Control**: Edit/Update requests send `expectedVersion` to prevent overwriting concurrent changes.
- **Sync Status**: Displayed in Edit mode using `gcalSync.syncStatus` (synced, pending, processing, retrying, failed).
