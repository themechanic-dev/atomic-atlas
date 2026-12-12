import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The page Android shows instead of the app when its WebView is too old (or the app's page
// could not load): without it, Android 11 with WebView 83 opened on an empty dark screen (12/12).
const root = new URL('..', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');
const config = JSON.parse(read('capacitor.config.json')) as {
  webDir: string;
  android: { minWebViewVersion?: number };
  server: { errorPath?: string };
};
const page = read('app/public/webview.html');
const script = /<script>([\s\S]*?)<\/script>/.exec(page)?.[1] ?? '';

describe('the page an old Android WebView gets instead of the app', () => {
  it('is what Capacitor loads below the minimum WebView and when the page cannot load', () => {
    expect(config.android.minWebViewVersion).toBe(94);
    expect(config.server.errorPath).toBe('webview.html');
    // Vite copies app/public into webDir, where errorPath is looked up.
    expect(read('vite.config.ts')).toMatch(/publicDir: resolve\(root, 'app\/public'\)/);
    expect(config.webDir).toBe('dist/app');
  });

  it('names the same minimum, the first WebView that runs the build target', () => {
    // es2022 needs class static blocks: Chrome 94.
    expect(read('vite.config.ts')).toMatch(/target: 'es2022'/);
    expect(script).toContain(`var MIN_WEBVIEW = ${config.android.minWebViewVersion};`);
  });

  it('is plain ES5, so it runs where the app cannot', () => {
    expect(script.length).toBeGreaterThan(200);
    expect(script).not.toMatch(/=>|`|\.\.\.|\?\.|\?\?|\b(let|const|class|async|await)\b/);
    expect(() => new Function(script)).not.toThrow();
  });

  it('says what to do in English and in Greek', () => {
    expect(script).toContain('Android System WebView');
    expect(script).toContain('Ενημέρωσε το «Android System WebView»');
    expect(page).toContain('<html lang="en">');
  });
});
