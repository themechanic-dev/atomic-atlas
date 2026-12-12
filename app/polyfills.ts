// What the bundled libraries call without checking, but the oldest WebView the Android app runs
// on lacks. That WebView is 94 (the es2022 target; capacitor.config.json minWebViewVersion), and
// phones that never update it, or ship their own (Huawei), stay between 94 and the current one.
//
// Cesium's camera input sorts its key modifiers with Array.prototype.toSorted (Chrome 110) as
// soon as the 3D globe starts, so on WebView 94–109 the globe stopped with a TypeError (12/12).

type Compare = (a: unknown, b: unknown) => number;

/** Adds what is missing; what the browser has is never replaced. */
export function installPolyfills(): void {
  if (typeof (Array.prototype as { toSorted?: unknown }).toSorted !== 'function') {
    Object.defineProperty(Array.prototype, 'toSorted', {
      value: function toSorted(this: ArrayLike<unknown>, compare?: Compare): unknown[] {
        if (compare !== undefined && typeof compare !== 'function') {
          throw new TypeError('The comparison function must be either a function or undefined');
        }
        // Array.from turns holes into undefined, as toSorted does.
        return Array.from(this).sort(compare);
      },
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }
}

installPolyfills();
