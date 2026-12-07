// The student portal API, served by the website's own Vercel project.
//
// This file exists so the function deploys with the site: that project is
// already connected to this repository and already builds every push to main,
// so the portal updates the same way the pages do. No separate project, and
// nobody has to deploy it by hand.
//
// .mjs on purpose. The repository root has no "type": "module", because
// portal/roles.js is loaded with require() by the build tools, so a plain .js
// file here would be read as CommonJS and its import would fail. The handler
// it re-exports stays ESM: portal/service/package.json declares that for
// everything beneath it.
export { default } from '../portal/service/api/portal.js';
