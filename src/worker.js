import { onRequest } from '../functions/api/[[path]].js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const segs = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
      return onRequest({
        request,
        env,
        params: { path: segs },
        next: () => env.ASSETS.fetch(request),
      });
    }

    return env.ASSETS.fetch(request);
  },
};
