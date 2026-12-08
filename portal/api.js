(function () {
  let endpointPromise;
  function endpoint() {
    if (!endpointPromise) {
      endpointPromise = fetch('/portal/config.json', { cache: 'no-store' }).then(response => {
        if (!response.ok) throw new Error('The student portal is not configured yet.');
        return response.json();
      }).then(config => {
        const validScript = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(config.endpoint || '');
        const validPortal = /^https:\/\/[a-z0-9-]+\.vercel\.app\/api\/portal$/i.test(config.endpoint || '');
        // Same-origin: the API is served by the website's own Vercel project,
        // from api/portal.js in this repository. A relative path cannot point
        // anywhere but this site, so it needs no host check.
        const validSameOrigin = config.endpoint === '/api/portal';
        if (!validScript && !validPortal && !validSameOrigin) {
          throw new Error('The student portal is not configured yet.');
        }
        return config.endpoint;
      }).catch(error => { endpointPromise = null; throw error; });
    }
    return endpointPromise;
  }
  async function request(action, payload) {
    const url = await endpoint();
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action: action }, payload || {}))
    });
    if (!response.ok) throw new Error('Could not reach the student portal.');
    const result = await response.json();
    if (!result.ok) throw new Error(result.error || 'The request could not be completed.');
    return result.data;
  }
  window.portalApi = {
    request: request,
    token: () => sessionStorage.getItem('bastionStudentToken') || '',
    setToken: token => sessionStorage.setItem('bastionStudentToken', token),
    adminToken: () => sessionStorage.getItem('bastionPortalAdminToken') || '',
    setAdminToken: token => sessionStorage.setItem('bastionPortalAdminToken', token),
    clear: () => sessionStorage.removeItem('bastionStudentToken'),
    clearAdmin: () => sessionStorage.removeItem('bastionPortalAdminToken'),
    signOutAll: async () => {
      const tokens = [...new Set([sessionStorage.getItem('bastionStudentToken'), sessionStorage.getItem('bastionPortalAdminToken')].filter(Boolean))];
      sessionStorage.removeItem('bastionStudentToken');
      sessionStorage.removeItem('bastionPortalAdminToken');
      sessionStorage.removeItem('bastionAdmin');
      await Promise.allSettled(tokens.map(token => request('logout', { token: token })));
    }
  };
})();
