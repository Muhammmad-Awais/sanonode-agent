/**
 * COPY THIS ENTIRE FILE TO:  src/routes/_app.scheduler.jsx
 * (overwrite completely — select all, delete, paste)
 *
 * That is the whole file. There are no hooks to wire any more, because
 * schedulerApi.js now reads the bearer token from authStorage itself — the
 * same way your userApi.js does:
 *
 *     const accessToken = authStorage.getAccessToken()
 *     headers.Authorization = `Bearer ${accessToken}`
 *
 * Nothing to configure, nothing to forget, no import of a helper that may not
 * exist. <Scheduler/> takes only optional props, so it can be passed directly.
 */
import { createFileRoute } from '@tanstack/react-router';
import Scheduler from '/src/views/Scheduler';

export const Route = createFileRoute('/_app/scheduler')({
  component: Scheduler
});
