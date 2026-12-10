window.__auroraErrors = [];
window.addEventListener('error', (event) => {
  window.__auroraErrors.push(`${event.message} @ ${event.filename}:${event.lineno}:${event.colno}`);
});
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  window.__auroraErrors.push(`REJECTION: ${reason && (reason.stack || reason.message || reason)}`);
});
