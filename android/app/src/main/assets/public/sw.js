/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "59cc7608cb64a84bfd7795880f1d2309"
  }, {
    "url": "pwa-512x512.png",
    "revision": "3e82b03390985335167d5e9ab47490d2"
  }, {
    "url": "pwa-192x192.png",
    "revision": "d71d48ebd3cc4fe062f6f29b66c8fd74"
  }, {
    "url": "index.html",
    "revision": "3a73c6e6166640dcce4abd4462b61f6b"
  }, {
    "url": "icon.svg",
    "revision": "edc23fe9a8aab2085c2d1c718c0fcb19"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "919ac1ddef0df328d754c0dc757f8f13"
  }, {
    "url": "assets/vendor-qr-zoCtWRhj.js",
    "revision": null
  }, {
    "url": "assets/vendor-motion-DpcHuLyj.js",
    "revision": null
  }, {
    "url": "assets/vendor-icons-BK4WNEXu.js",
    "revision": null
  }, {
    "url": "assets/vendor-firebase-DfIZW0Bb.js",
    "revision": null
  }, {
    "url": "assets/vendor-core-BTcuRzz8.js",
    "revision": null
  }, {
    "url": "assets/rolldown-runtime-BWaJ3C7D.js",
    "revision": null
  }, {
    "url": "assets/index-D7ovqKhU.js",
    "revision": null
  }, {
    "url": "assets/index-CcboW5yx.css",
    "revision": null
  }, {
    "url": "assets/aistudio/file_000000005ffc8208bebba9e54a0973a5_97b0a027.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "919ac1ddef0df328d754c0dc757f8f13"
  }, {
    "url": "icon.svg",
    "revision": "edc23fe9a8aab2085c2d1c718c0fcb19"
  }, {
    "url": "pwa-192x192.png",
    "revision": "d71d48ebd3cc4fe062f6f29b66c8fd74"
  }, {
    "url": "pwa-512x512.png",
    "revision": "3e82b03390985335167d5e9ab47490d2"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "59cc7608cb64a84bfd7795880f1d2309"
  }, {
    "url": "manifest.webmanifest",
    "revision": "b00b4f55f461f3ac9ff22efed4e19f13"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/__\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 12,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
