# Recurring Appointments: How They Work in SanoNode

This document explains how **recurring appointments** (series) are created, managed, and synced in the SanoNode scheduler.

---

## 1. What is a Recurring Appointment?
A recurring appointment creates a **series of identical appointments** (e.g., every Monday at 2 PM for 8 weeks). Instead of one appointment, the backend creates 1+ individual appointments linked by a common start time, patient, and provider.

---

## 2. Creation Flow

### A. From the Scheduler (New Appointment Dialog)

1. **User Action**: Opens "New Appointment", checks **"Recurring Schedule"** box.
2. **Configures**:
   - **Frequency**: Weekly / Bi-Weekly / Monthly
   - **Number of Sessions**: (2–52)
   - **Title/Type**: e.g., "Weekly Therapy"
3. **Dialog Sets**: `draft.isRecurring = true`, `draft.frequency`, `draft.rcNumber`.
4. **Submit**: `saveAppointment()` → detects `isRecurring` → calls `createRecurringAppointments()`.

### B. API Path: `POST /Scheduler/recurring-appointments`

| Payload Field | Source |
| :--- | :--- |
| `patientId` | Selected patient from dropdown |
| `providerId` | Selected provider from sidebar |
| `startDate` | Appointment date (YYYY-MM-DD) |
| `startTime` | sTime (e.g., "14:00") |
| `endTime` | eTime (e.g., "15:00") |
| `frequency` | Weekly / Bi-Weekly / Monthly |
| `sessions` | Total count (rcNumber) |
| `visitType` | In-Person or Telehealth |
| `reason` / `title` | Description/notes |

### C. Backend Behavior
- Creates **N individual appointments** (where N = sessions count).
- Each gets a **unique ID** but shares: patient, provider, start time, recurrence metadata.
- Backend schedules them on working days only, skipping weekends/holidays if frequency is weekly/monthly.

---

## 3. Recurring Appointments with `isSync`

| Scenario | `isSync` Value | Behavior |
| :--- | :--- | :--- |
| **New Recurring** | `true` | Each of the N appointments is queued for Google Calendar sync. |
| **New Recurring** | `false` | Appointments created, **no** Google sync. |
| **Edit Recurring** | User can toggle per-occurrence (or series-level toggle). | Updates `isSync` on all future occurrences. |

### Code Path in AppointmentDialog
```javascript
// schedulerApi.js:673-688
if (!draft?.id && draft?.isRecurring) {
  return createRecurringAppointments({
    patientId: draft.patientId,
    providerId: draft.providerId,
    startDate: draft.appointmentDate,
    startTime: draft.sTime,
    endTime: draft.eTime,
    frequency: String(draft.frequency || 'weekly').toLowerCase(),
    sessions: Number(draft.rcNumber)
    // …other fields…
    isSync: draft.isSync === true   // <-- passed through
  })
}
```

---

## 4. Managing Existing Series

### A. Viewing Series
- **Location**: Provider Scheduler → "Recurring & Group" tab → **Recurring Group Tab**.
- Shows: Title, Frequency, Sessions, Enrolled/Capacity.
- API: `GET /Scheduler/recurring` → `getRecurringSeries`.

### B. Editing a Series
- Open any appointment from the series → Edit dialog.
- Changes to date/time/frequency apply to **future occurrences only** (standard behavior).
- To modify the entire series, the backend may require deleting and recreating.

### C. Deleting a Series
- **Options**: Single / Future / All.
- **Single**: Cancels one appointment.
- **Future**: Cancels this + all upcoming appointments in the series.
- **All**: Cancels the entire series.
- Endpoint: `DELETE /Scheduler/patients/{id}/appointments/{id}/cancel?mode=future|all`

---

## 5. Key Rules & Constraints

| Rule | Detail |
| :--- | :--- |
| **Start Date** | First appointment date; must be a working day for the provider. |
| **Frequency Math** | Weekly → same weekday every week. Bi-weekly → every 2 weeks. Monthly → same day-of-month or nearest working day. |
| **Slot Duration** | Must fit within provider's working hours + breaks for every occurrence. |
| **Max Sessions** | 52 (1 year weekly) per appointment record. |
| **Patient/Provider Lock** | Once created, patient and provider generally cannot be changed on existing occurrences. |
| **Google Sync** | If `isSync: true`, **each individual appointment** in the series is synced to Google (subject to provider's connection). |

---

## 6. Summary: Create Recurring Series Flow

```
User opens New Appointment
       ↓
Checks "Recurring Schedule"
       ↓
Sets Frequency + Session Count
       ↓
Clicks "Create"
       ↓
AppointmentDialog.saveAppointment()
       ↓
if (draft.isRecurring) → createRecurringAppointments()
       ↓
POST /Scheduler/recurring-appointments { ..., isSync }
       ↓
Backend creates N appointments
       ↓
If isSync=true: queue Google sync for all N
```

---

## 7. Technical Notes
- **Each occurrence gets a unique `id`** in the database, but they are logically linked.
- **Recurrence is server-side**: The frontend only sends the metadata; the backend calculates and stores each date.
- **Conflict checking**: Before saving, the system checks if any date in the series conflicts with existing appointments.
- **Partial updates**: Changing frequency or session count on an existing series usually requires recreating the series.
