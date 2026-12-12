// Ending the app cleanly when the desktop session stops its helper processes before it.
//
// Measured 12/12/2026 (VM 301, Ubuntu GNOME, .deb 1.8.4 and 1.8.6): logging out with the app
// open left a crash report, and Ubuntu showed "Atomic Atlas has closed unexpectedly". Started
// from the menu, the app's processes sit in three places: the main process in a systemd scope
// of its own (Electron 45's Chromium makes it, for the XDG portals, and moves only that one
// process), the network helper in the scope GNOME made for the app, and the zygotes, the GPU
// helper and the page in gnome-shell's own service (forked before GNOME moved the app). At
// logout systemd stops the last two first. The main process then tries to start its GPU helper
// again through the dead zygote, fails six times within a few milliseconds and aborts on
// purpose ("GPU process isn't usable. Goodbye.", SIGTRAP). The same happens when every process
// of the app gets SIGTERM at once (`pkill atomic-atlas`, or one scope stopped at shutdown).
//
// Systemd refuses to put the processes back together ("Process migration not available on
// non-delegated units"), and Chromium fixed it only in Nov/Dec 2026 (helpers moved into the
// scope, the scope tied to the launcher's), after Electron 45. So the app watches for the one
// sign: on Linux the GPU helper is started through the zygote, and a start that fails means
// the zygote is gone, which only happens when the helpers were stopped from outside. The app
// then ends at once, before Chromium's six tries are over.

export interface ChildProcessGone {
  type: string;
  reason: string;
}

/**
 * Whether a lost child process means the app's helpers were stopped from outside (the session
 * is ending), so the app should end now instead of crashing a few milliseconds later. A GPU
 * helper that dies is started again as usual; only a GPU helper that cannot even be started
 * counts, and only on Linux, where that start goes through the zygote.
 */
export function helpersStoppedFromOutside(platform: NodeJS.Platform, gone: ChildProcessGone): boolean {
  return platform === 'linux' && gone.type === 'GPU' && gone.reason === 'launch-failed';
}
