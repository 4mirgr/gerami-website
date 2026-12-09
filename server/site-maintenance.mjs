// Match only the public website's document routes. Other mounts have their own
// authentication, assets and routing, including projects added independently.
export function isMainSiteDocument(path) {
  const entry = path.replace(/\/$/, '');
  if (['', '/index', '/index.html', '/projects', '/projects.html'].includes(entry)) return true;
  if (/^\/(?:topics|articles)(?:\/|$)/.test(entry)) return true;
  // The account form links to its privacy policy. Keep both available to people
  // entering the educational apps, including signup and password recovery.
  return /^\/pages\/[a-z0-9-]+(?:\.html)?$/.test(entry) &&
    !/^\/pages\/(?:account|privacy)(?:\.html)?$/.test(entry);
}

const notice = `<!doctype html>
<html lang="fa" dir="rtl"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>سایت در حال تکمیل است | دکتر امیرهوشنگ گرامی</title>
<link rel="icon" href="/favicon.svg">
<style>
@font-face { font-family: Vazirmatn; src: url('/assets/fonts/Vazirmatn.woff2') format('woff2'); font-display: swap; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; min-height: 100svh; display: grid; place-items: center; padding: 1.25rem; background: #f5f2eb; color: #24292c; font-family: Vazirmatn, Tahoma, sans-serif; text-align: center; }
main { width: min(100%, 34rem); }
picture { display: block; margin: 0 auto 2rem; }
img { width: 7rem; height: 6rem; object-fit: contain; }
section { padding: clamp(1.5rem, 5vw, 3rem); background: #fffcf6; border: 1px solid #c8b791; border-radius: 1.25rem; }
h1 { margin: 0; font-size: clamp(1.35rem, 4vw, 2rem); line-height: 1.6; }
p { margin: .85rem 0 0; font-size: 1rem; line-height: 1.9; }
@media (prefers-color-scheme: dark) { body { background: #17191f; color: #f5efe5; } section { background: #24262d; border-color: #8d7b57; } }
</style>
<script src="/legacy-intmed-links.js" defer></script>
</head><body>
<main id="site-maintenance">
  <picture><source media="(prefers-color-scheme: dark)" srcset="/assets/identity/logo-night.webp"><img src="/assets/identity/logo-day.webp" width="192" height="133" alt="لوگوی دکتر امیرهوشنگ گرامی"></picture>
  <section aria-labelledby="notice-title">
    <h1 id="notice-title">سایت در حال توسعه و تکمیل است</h1>
    <p>از صبر و شکیبایی شما سپاسگزارم.</p>
  </section>
</main>
</body></html>`;

export function maintenanceResponse(method) {
  return new Response(method === 'HEAD' ? null : notice, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Language': 'fa',
      'Cache-Control': 'no-store',
      'Retry-After': '3600',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
