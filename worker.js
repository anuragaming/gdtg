// Worker tĩnh cho domain chính gdtg.nhatanhngo627.workers.dev.
// - File tĩnh (index.html, assets/, favicon...) được phục vụ qua binding ASSETS.
// - Các route SPA (/room/:code, /admin) trả index.html để app.js tự định tuyến.
// - index.html luôn "no-cache" để điện thoại không giữ bản cũ khi có bản mới.
function isSpaRoute(pathname) {
  return (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/room" ||
    pathname.startsWith("/room/")
  );
}

function withCacheControl(res, value) {
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", value);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (isSpaRoute(url.pathname)) {
      const indexUrl = new URL("/index.html", url.origin);
      const res = await env.ASSETS.fetch(indexUrl);
      return res.ok ? withCacheControl(res, "no-cache") : res;
    }
    const res = await env.ASSETS.fetch(request);
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return withCacheControl(res, "no-cache");
    }
    return res;
  }
};
