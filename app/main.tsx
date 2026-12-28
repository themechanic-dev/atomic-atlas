// Entry point of the web UI. The same bundle runs in Electron, in Capacitor and in a browser.

// First, so that everything after it (the 3D globe's Cesium included) finds what it calls.
import './polyfills';
import { render } from 'preact';
import { initSettings } from './state/settings';
import { assistantSupported, refreshAssistant } from './state/assistant';
import { initDownloads } from './state/downloads';
import { initInside } from './state/inside';
import { initSession } from './state/session';
import { initVoice } from './state/voice';
import './styles/app.css';
import { App } from './ui/App';
import { initBack } from './ui/back';

initSettings();
initVoice();
// What the "Inside" view says stops when it is left or the language changes.
initInside();
initDownloads();
// Android's Back closes what is open on top of the map before anything else.
initBack();
// Whether the assistant is installed decides if “Ask the assistant” is offered next to results.
if (assistantSupported()) void refreshAssistant();

const root = document.getElementById('app');
if (root) render(<App />, root);
// On Android, the last setup comes back when the system had to start the screen again.
void initSession();
