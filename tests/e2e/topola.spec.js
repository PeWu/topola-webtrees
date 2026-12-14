// @ts-check
const { test, expect } = require('@playwright/test');

const ADMIN_USER = 'admin';
const ADMIN_PASS = 'admin123';
const VIEWER_MODE = process.env.VIEWER_MODE || 'bundle';
const PRETTY_URLS = (process.env.PRETTY_URLS || 'TRUE').toUpperCase() === 'TRUE';

/** Build a webtrees URL honoring PRETTY_URLS (TRUE vs FALSE). */
function wtUrl(routePath, query = {}) {
  const params = new URLSearchParams();
  if (!PRETTY_URLS) {
    params.set('route', routePath);
  }
  for (const [key, value] of Object.entries(query)) {
    params.set(key, String(value));
  }
  const qs = params.toString();
  if (PRETTY_URLS) {
    return qs ? `${routePath}?${qs}` : routePath;
  }
  return `/index.php?${qs}`;
}

/** Extract a top-level GEDCOM record block by type and xref. */
function getRecord(gedcom, type, xref) {
  const match = gedcom.match(
    new RegExp(`^0 @${xref}@ ${type}\\r?\\n(?:[1-9][^\\r\\n]*\\r?\\n?)*`, 'm')
  );
  return match ? match[0] : '';
}

/** Create a browser context logged in as the webtrees admin user. */
async function createAdminContext(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(wtUrl('/login'));
  await page.fill('input[name="username"]', ADMIN_USER);
  await page.fill('input[name="password"]', ADMIN_PASS);
  await Promise.all([
    page.waitForNavigation(),
    page.locator('form:has(input[name="username"]) button[type="submit"]').click(),
  ]);
  await expect(page.getByRole('link', { name: 'Sign out' })).toBeVisible();
  return { context, page };
}

/** Update privacy settings on the sample tree via the admin privacy form. */
async function setTreePrivacy(adminPage, { hideLivePeople, showPrivateRelationships }) {
  await adminPage.goto(wtUrl('/tree/sample/privacy'));
  if (hideLivePeople !== undefined) {
    await adminPage.selectOption('select[name="HIDE_LIVE_PEOPLE"]', hideLivePeople);
  }
  if (showPrivateRelationships !== undefined) {
    await adminPage.selectOption('select[name="SHOW_PRIVATE_RELATIONSHIPS"]', showPrivateRelationships);
  }
  await Promise.all([
    adminPage.waitForNavigation(),
    adminPage.locator('form:has(select[name="HIDE_LIVE_PEOPLE"]) button[type="submit"]').click(),
  ]);
}

/** Update Topola chart module access level on the sample tree via /admin/charts. */
async function setTopolaChartAccess(adminPage, accessLevel) {
  await adminPage.goto(wtUrl('/admin/charts'));
  await adminPage.locator('[data-bs-target="#access-level-_topola-webtrees_"]').click();
  const modal = adminPage.locator('#access-level-_topola-webtrees_');
  await expect(modal).toBeVisible();
  await modal.locator('select[name^="access-_topola-webtrees_-"]').selectOption(accessLevel);
  await modal.locator('button[data-bs-dismiss="modal"]').first().click();
  await expect(modal).toBeHidden();
  await Promise.all([
    adminPage.waitForNavigation(),
    adminPage.locator('form:has(#access-level-_topola-webtrees_) button[type="submit"]').click(),
  ]);
}

test.describe('topola-webtrees addon', () => {
  test('registers chart link in the webtrees Charts menu', async ({ page }) => {
    await page.goto(wtUrl('/tree/sample'));

    // Webtrees may issue a 0ms meta-refresh cookie check on the first plain-HTTP visit
    const chartLink = page.locator('a[href*="topola"]');
    await expect(chartLink.first()).toBeAttached();
    await expect(chartLink.first()).toContainText('Interactive tree (Topola)');
  });

  test('exports valid GEDCOM with inline portrait thumbnails and strips local non-portrait media', async ({ request }) => {
    const response = await request.get(wtUrl('/module/_topola-webtrees_/gedcom/sample', { xref: 'I1' }), {
      headers: { Cookie: 'x=y' },
    });
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('text/plain');

    const gedcom = await response.text();
    expect(gedcom).not.toContain('Uncaught');
    expect(gedcom).not.toContain('Output already started');
    expect(gedcom.trimStart().startsWith('0 HEAD')).toBe(true);
    expect(gedcom.trimEnd().endsWith('0 TRLR')).toBe(true);
    // Header FILE tag is preserved
    expect(gedcom).toMatch(/^1 FILE sample\.ged\r?$/m);

    // Sample individuals are present
    expect(gedcom).toContain('1 NAME Alice /Smith/');
    expect(gedcom).toContain('1 NAME Robert /Smith/');

    // Portraits (TYPE photo) attached directly to individuals are inlined as data: URIs
    const m1 = getRecord(gedcom, 'OBJE', 'M1');
    const m2 = getRecord(gedcom, 'OBJE', 'M2');
    expect(m1).toMatch(/^1 FILE data:image\/jpeg;base64,[A-Za-z0-9+/=]+/m);
    expect(m1).toContain('2 TITL Alice Smith');
    // Multi-file OBJE (M1): sibling document FILE and its subordinate tags are stripped
    expect(m1).not.toContain('alice_notes.pdf');
    expect(m1).not.toContain('Private Notes');
    expect(m2).toMatch(/^1 FILE data:image\/jpeg;base64,[A-Za-z0-9+/=]+/m);

    // Document-type media (M3) is stripped along with its OBJE link on I1
    expect(getRecord(gedcom, 'OBJE', 'M3')).toBe('');
    expect(getRecord(gedcom, 'INDI', 'I1')).not.toContain('1 OBJE @M3@');

    // Subfolder media attached to events/sources (M4) is stripped along with all links
    expect(getRecord(gedcom, 'OBJE', 'M4')).toBe('');
    expect(getRecord(gedcom, 'INDI', 'I2')).not.toContain('2 OBJE @M4@');
    expect(getRecord(gedcom, 'SOUR', 'S1')).not.toContain('1 OBJE @M4@');

    // Missing portrait file (M5) is stripped (no raw path and no 404 SVG placeholder)
    expect(getRecord(gedcom, 'OBJE', 'M5')).toBe('');
    expect(getRecord(gedcom, 'INDI', 'I2')).not.toContain('1 OBJE @M5@');
    expect(gedcom).not.toContain('data:image/svg+xml');

    // External http(s):// links (M6 document and M7 portrait) are preserved intact
    const m6 = getRecord(gedcom, 'OBJE', 'M6');
    expect(m6).toContain('1 FILE https://example.com/archive/robert-bio.pdf');
    expect(m6).toContain('2 TITL External Biography');
    expect(getRecord(gedcom, 'INDI', 'I2')).toContain('1 OBJE @M6@');

    const m7 = getRecord(gedcom, 'OBJE', 'M7');
    expect(m7).toContain('1 FILE http://example.com/portraits/henry.jpg');
    expect(m7).toContain('2 TITL Henry External Portrait');
    expect(getRecord(gedcom, 'INDI', 'I4')).toContain('1 OBJE @M7@');

    // Global privacy invariant: no local media paths leak anywhere in the GEDCOM
    for (const leaked of [
      'alice.jpg',
      'robert.jpg',
      'census.jpg',
      'docs/alice_notes.pdf',
      'scans/1938/birth_cert.pdf',
      'missing/ghost.jpg',
    ]) {
      expect(gedcom).not.toContain(leaked);
    }

    // Every remaining 1 FILE line inside any OBJE record is either a data:image/ URI or an http(s):// URL
    const objeBlocks = gedcom.match(/^0 @[^@]+@ OBJE\r?\n(?:[1-9][^\r\n]*\r?\n?)*/gm) || [];
    expect(objeBlocks.length).toBeGreaterThanOrEqual(4);
    for (const block of objeBlocks) {
      const fileLines = block.match(/^1 FILE [^\r\n]*/gm) || [];
      expect(fileLines.length).toBeGreaterThan(0);
      for (const line of fileLines) {
        expect(line).toMatch(/^1 FILE (?:data:image\/(?!svg\+xml)|https?:\/\/)/i);
      }
    }
  });

  test('completes postMessage GEDCOM handshake with iframe', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Stub the viewer HTML so this handshake test is deterministic and isolated
    const viewerMatcher =
      VIEWER_MODE === 'live'
        ? 'https://pewu.github.io/topola-viewer/**'
        : (url) => url.href.includes('topola-viewer') && url.href.includes('index.html');

    await page.route(viewerMatcher, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: `<!DOCTYPE html>
<html><body>
  <pre id="status">waiting</pre>
  <script>
    window.addEventListener('message', (event) => {
      if (event.data && event.data.message === 'parent_ready') {
        window.parent.postMessage({ message: 'ready' }, '*');
      }
      if (event.data && event.data.message === 'gedcom') {
        window.__receivedGedcom = event.data.gedcom;
        document.getElementById('status').textContent = 'received:' + event.data.gedcom.length;
      }
    });
    window.parent.postMessage({ message: 'ready' }, '*');
  </script>
</body></html>`,
      });
    });

    await page.goto(wtUrl('/tree/sample/topola/I1'));
    await expect(page.locator('.wt-page-title')).toContainText('Alice');

    const frame = page.frameLocator('#topolaFrame');
    await expect(frame.locator('#status')).toHaveText(/^received:\d+$/);

    const frameHandle = await page.locator('#topolaFrame').elementHandle();
    const contentFrame = await frameHandle.contentFrame();
    const receivedGedcom = await contentFrame.evaluate(() => window.__receivedGedcom);

    expect(receivedGedcom).toContain('1 NAME Alice /Smith/');
    expect(receivedGedcom).toContain('1 FILE data:image/jpeg;base64,');
    expect(pageErrors).toEqual([]);
  });

  test('renders tree and portraits in the Topola viewer iframe', async ({ page, baseURL }) => {
    const pageErrors = [];
    const failedResponses = [];
    const unexpectedExternalRequests = [];
    const allowedOrigin = new URL(baseURL || 'http://webtrees').origin;
    // sample.ged intentionally includes an external http://example.com portrait link (M7 on I4)
    const allowedFixtureUrl = 'http://example.com/portraits/henry.jpg';

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      // Ignore webtrees' initial plain-HTTP 406 cookie-check meta-refresh on a fresh context
      if (res.status() === 406 && !res.url().includes('topola-viewer')) {
        return;
      }
      if (res.status() >= 400 && !res.url().endsWith('/favicon.ico') && res.url() !== allowedFixtureUrl) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    if (VIEWER_MODE === 'bundle') {
      // Enforce zero third-party network requests from the bundled viewer itself
      await page.route('**/*', async (route) => {
        const url = route.request().url();
        if (url.startsWith('http://') || url.startsWith('https://')) {
          const origin = new URL(url).origin;
          if (origin !== allowedOrigin) {
            if (url !== allowedFixtureUrl) {
              unexpectedExternalRequests.push(url);
            }
            await route.abort();
            return;
          }
        }
        await route.continue();
      });
    }

    await page.goto(wtUrl('/tree/sample/topola/I1'));
    await expect(page.locator('.wt-page-title')).toContainText('Alice');

    const iframeSrc = await page.locator('#topolaFrame').getAttribute('src');
    expect(iframeSrc).toBeTruthy();

    if (VIEWER_MODE === 'bundle') {
      const parsedSrc = new URL(iframeSrc, allowedOrigin);
      expect(parsedSrc.origin).toBe(allowedOrigin);
      expect(iframeSrc).toContain('topola-viewer');
      expect(iframeSrc).toContain('#/view?indi=I1&embedded=true');
      expect(iframeSrc).not.toContain('pewu.github.io');
    } else {
      expect(iframeSrc).toMatch(/^https:\/\/pewu\.github\.io\/topola-viewer\/#\/view\?indi=I1&/);
      expect(iframeSrc).toContain('embedded=true');
    }

    const frame = page.frameLocator('#topolaFrame');
    // Wait for Topola Viewer to render the SVG tree inside the iframe
    const chartSvg = frame.locator('#chartSvg');
    await expect(chartSvg).toBeVisible({ timeout: 25_000 });
    await expect(chartSvg).toContainText('Alice');
    await expect(chartSvg).toContainText('Robert');

    // Verify inline portrait thumbnails rendered inside the chart SVG (supports both href and xlink:href)
    const svgImages = frame.locator('#chartSvg image');
    await expect(svgImages.first()).toBeAttached({ timeout: 15_000 });
    const dataUris = await svgImages.evaluateAll((els) =>
      els
        .map((el) => el.getAttribute('href') || el.getAttribute('xlink:href') || '')
        .filter((href) => href.startsWith('data:image/'))
    );
    expect(dataUris.length).toBeGreaterThanOrEqual(2);

    // Stripped local documents do not render as "File not uploaded" cards or broken relative links
    const details = frame.locator('[data-testid="details"]');
    await expect(details).toBeVisible();
    await expect(details).not.toContainText('File not uploaded');
    await expect(details).not.toContainText('1970 Census Record');
    await expect(details).not.toContainText('alice_notes.pdf');
    await expect(details).not.toContainText('Private Notes');

    if (VIEWER_MODE === 'bundle') {
      expect(unexpectedExternalRequests).toEqual([]);
      expect(failedResponses).toEqual([]);
    }
    expect(pageErrors).toEqual([]);
  });
});

test.describe('bundled viewer serving and security', () => {
  test.skip(VIEWER_MODE !== 'bundle', 'Only applies in bundled viewer mode');

  test('serves viewer HTML, JS, CSS, and font assets with proper MIME types and caching', async ({ request }) => {
    const htmlRes = await request.get(wtUrl('/topola-viewer/index.html'));
    expect(htmlRes.status()).toBe(200);
    expect(htmlRes.headers()['content-type']).toContain('text/html');
    expect(htmlRes.headers()['cache-control']).toContain('no-cache');

    const html = await htmlRes.text();
    expect(html).not.toContain('googletagmanager.com');
    expect(html).not.toContain('google-analytics.com');
    expect(html).not.toContain('fonts.googleapis.com');

    const jsMatch = html.match(/(?:assets\/|assets%2F)(index-[A-Za-z0-9_-]+\.js)/);
    const cssMatch = html.match(/(?:assets\/|assets%2F)(index-[A-Za-z0-9_-]+\.css)/);
    expect(jsMatch).toBeTruthy();
    expect(cssMatch).toBeTruthy();

    const jsRes = await request.get(wtUrl(`/topola-viewer/assets/${jsMatch[1]}`));
    expect(jsRes.status()).toBe(200);
    expect(jsRes.headers()['content-type']).toContain('javascript');
    expect(jsRes.headers()['cache-control']).toContain('immutable');
    const jsBody = await jsRes.text();

    const cssRes = await request.get(wtUrl(`/topola-viewer/assets/${cssMatch[1]}`));
    expect(cssRes.status()).toBe(200);
    expect(cssRes.headers()['content-type']).toContain('text/css');
    expect(cssRes.headers()['cache-control']).toContain('immutable');
    const cssBody = await cssRes.text();

    const woff2Match = cssBody.match(/([A-Za-z0-9_.-]+\.woff2)/);
    expect(woff2Match).toBeTruthy();
    const woff2Res = await request.get(wtUrl(`/topola-viewer/assets/${woff2Match[1]}`));
    expect(woff2Res.status()).toBe(200);
    expect(woff2Res.headers()['content-type']).toContain('font/woff2');
    expect(woff2Res.headers()['cache-control']).toContain('immutable');

    const ttfMatch = jsBody.match(/([A-Za-z0-9_.-]+\.ttf)/);
    expect(ttfMatch).toBeTruthy();
    const ttfRes = await request.get(wtUrl(`/topola-viewer/assets/${ttfMatch[1]}`));
    expect(ttfRes.status()).toBe(200);
    expect(ttfRes.headers()['content-type']).toContain('font/ttf');
    expect(ttfRes.headers()['cache-control']).toContain('immutable');
  });

  test('blocks path traversal and direct modules_v4 access', async ({ request }) => {
    const traversalUrls = PRETTY_URLS
      ? ['/topola-viewer/%2e%2e/js/topola.js', '/topola-viewer/assets/%2e%2e/%2e%2e/js/topola.js']
      : [
          '/index.php?route=/topola-viewer/../js/topola.js',
          '/index.php?route=/topola-viewer/assets/../../js/topola.js',
        ];

    for (const url of traversalUrls) {
      const res = await request.get(url, { maxRedirects: 0 });
      expect([302, 400, 403, 404, 410]).toContain(res.status());
      expect(await res.text()).not.toContain('topolaFrame');
    }

    const directRes = await request.get('/modules_v4/topola-webtrees/resources/viewer/index.html', {
      maxRedirects: 0,
    });
    expect(directRes.status()).toBe(403);
  });
});

test.describe('privacy and access control', () => {
  test('blocks robot requests on both chart page and GEDCOM export', async ({ playwright }) => {
    // Use fresh cookie-less contexts: requests without cookies and with few headers
    // are flagged as robots by webtrees BadBotBlocker.
    const chartCtx = await playwright.request.newContext();
    try {
      const chartRes = await chartCtx.get(wtUrl('/tree/sample/topola/I1'));
      expect(chartRes.status()).toBe(406);
    } finally {
      await chartCtx.dispose();
    }

    const gedcomCtx = await playwright.request.newContext();
    try {
      const gedcomRes = await gedcomCtx.get(wtUrl('/module/_topola-webtrees_/gedcom/sample', { xref: 'I1' }));
      expect(gedcomRes.status()).toBe(406);
    } finally {
      await gedcomCtx.dispose();
    }
  });

  test('applies image watermark setting to inline thumbnails for visitors', async ({ browser, request }) => {
    // Webtrees defaults SHOW_NO_WATERMARK to PRIV_USER (1): visitors get watermarked thumbnails, admins do not
    const visitorRes = await request.get(wtUrl('/module/_topola-webtrees_/gedcom/sample', { xref: 'I2' }), {
      headers: { Cookie: 'x=y' },
    });
    expect(visitorRes.status()).toBe(200);
    const visitorM2 = getRecord(await visitorRes.text(), 'OBJE', 'M2');
    const visitorUri = visitorM2.match(/^1 FILE (data:image\/jpeg;base64,[A-Za-z0-9+/=]+)/m)?.[1];
    expect(visitorUri).toBeTruthy();

    const { context: adminContext } = await createAdminContext(browser);
    try {
      const adminRes = await adminContext.request.get(
        wtUrl('/module/_topola-webtrees_/gedcom/sample', { xref: 'I2' })
      );
      expect(adminRes.status()).toBe(200);
      const adminM2 = getRecord(await adminRes.text(), 'OBJE', 'M2');
      const adminUri = adminM2.match(/^1 FILE (data:image\/jpeg;base64,[A-Za-z0-9+/=]+)/m)?.[1];
      expect(adminUri).toBeTruthy();

      expect(visitorUri).not.toBe(adminUri);
    } finally {
      await adminContext.close();
    }
  });

  test('hides living individuals and their media from visitors when HIDE_LIVE_PEOPLE is enabled', async ({ browser, request }) => {
    const { context: adminContext, page: adminPage } = await createAdminContext(browser);
    try {
      // 1. Default SHOW_PRIVATE_RELATIONSHIPS=1 with HIDE_LIVE_PEOPLE=1:
      // Chart page on living I1 is reachable without leaking Alice's name, and GEDCOM strips all living records.
      await setTreePrivacy(adminPage, { hideLivePeople: '1', showPrivateRelationships: '1' });

      const visitorChartI1 = await request.get(wtUrl('/tree/sample/topola/I1'), {
        headers: { Cookie: 'x=y' },
      });
      expect(visitorChartI1.status()).toBe(200);
      expect(await visitorChartI1.text()).not.toContain('Alice');

      const visitorGedcomI2 = await request.get(wtUrl('/module/_topola-webtrees_/gedcom/sample', { xref: 'I2' }), {
        headers: { Cookie: 'x=y' },
      });
      expect(visitorGedcomI2.status()).toBe(200);
      const visitorGedcom = await visitorGedcomI2.text();

      // Deceased individuals and Robert's portrait are present
      expect(visitorGedcom).toContain('1 NAME Robert /Smith/');
      expect(visitorGedcom).toContain('1 NAME Henry /Smith/');
      expect(getRecord(visitorGedcom, 'OBJE', 'M2')).toMatch(/^1 FILE data:image\/jpeg;base64,/m);

      // Living individuals, their families, and Alice's portrait are stripped
      expect(visitorGedcom).not.toContain('Alice /Smith/');
      expect(visitorGedcom).not.toContain('Helen /Johnson/');
      expect(visitorGedcom).not.toContain('Emma /Brown/');
      expect(getRecord(visitorGedcom, 'INDI', 'I1')).toBe('');
      expect(getRecord(visitorGedcom, 'FAM', 'F1')).toBe('');
      expect(getRecord(visitorGedcom, 'OBJE', 'M1')).toBe('');

      // 2. With SHOW_PRIVATE_RELATIONSHIPS=0, direct access to living I1 returns 403
      await setTreePrivacy(adminPage, { hideLivePeople: '1', showPrivateRelationships: '0' });

      const deniedChartI1 = await request.get(wtUrl('/tree/sample/topola/I1'), {
        headers: { Cookie: 'x=y' },
      });
      expect(deniedChartI1.status()).toBe(403);

      const deniedGedcomI1 = await request.get(wtUrl('/module/_topola-webtrees_/gedcom/sample', { xref: 'I1' }), {
        headers: { Cookie: 'x=y' },
      });
      expect(deniedGedcomI1.status()).toBe(403);

      // Authenticated admin still sees all living and deceased records
      const adminGedcomI1 = await adminContext.request.get(
        wtUrl('/module/_topola-webtrees_/gedcom/sample', { xref: 'I1' })
      );
      expect(adminGedcomI1.status()).toBe(200);
      const adminGedcom = await adminGedcomI1.text();
      expect(adminGedcom).toContain('1 NAME Alice /Smith/');
      expect(adminGedcom).toContain('1 NAME Robert /Smith/');
      expect(getRecord(adminGedcom, 'OBJE', 'M1')).toMatch(/^1 FILE data:image\/jpeg;base64,/m);
    } finally {
      await setTreePrivacy(adminPage, { hideLivePeople: '0', showPrivateRelationships: '1' });
      await adminContext.close();
    }
  });

  test('enforces module chart access level configured in Control Panel', async ({ browser, request }) => {
    const { context: adminContext, page: adminPage } = await createAdminContext(browser);
    try {
      // Restrict Topola chart to members only (Auth::PRIV_USER = 1)
      await setTopolaChartAccess(adminPage, '1');

      // Visitor is denied even on a public deceased individual
      const visitorChart = await request.get(wtUrl('/tree/sample/topola/I2'), {
        headers: { Cookie: 'x=y' },
      });
      expect(visitorChart.status()).toBe(403);

      const visitorGedcom = await request.get(wtUrl('/module/_topola-webtrees_/gedcom/sample', { xref: 'I2' }), {
        headers: { Cookie: 'x=y' },
      });
      expect(visitorGedcom.status()).toBe(403);

      // Authenticated admin retains access
      const adminChart = await adminContext.request.get(wtUrl('/tree/sample/topola/I2'));
      expect(adminChart.status()).toBe(200);

      const adminGedcom = await adminContext.request.get(
        wtUrl('/module/_topola-webtrees_/gedcom/sample', { xref: 'I2' })
      );
      expect(adminGedcom.status()).toBe(200);
    } finally {
      // Restore visitor access (Auth::PRIV_PRIVATE = 2)
      await setTopolaChartAccess(adminPage, '2');
      await adminContext.close();
    }
  });
});
