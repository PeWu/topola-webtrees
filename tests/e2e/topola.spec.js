// @ts-check
const { test, expect } = require('@playwright/test');

const ADMIN_USER = 'admin';
const ADMIN_PASS = 'admin123';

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
  await page.goto('/login');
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
  await adminPage.goto('/tree/sample/privacy');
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
  await adminPage.goto('/admin/charts');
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
    await page.goto('/tree/sample');

    // Webtrees may issue a 0ms meta-refresh cookie check on the first plain-HTTP visit
    const chartLink = page.locator('a[href*="/tree/sample/topola/"]');
    await expect(chartLink.first()).toBeAttached();
    await expect(chartLink.first()).toContainText('Interactive tree (Topola)');
  });

  test('exports valid GEDCOM with inline portrait thumbnails and strips local non-portrait media', async ({ request }) => {
    const response = await request.get('/module/_topola-webtrees_/gedcom/sample?xref=I1', {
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

    // Stub the hosted viewer so this handshake test is deterministic and offline-safe
    await page.route('https://pewu.github.io/topola-viewer/**', async (route) => {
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

    await page.goto('/tree/sample/topola/I1');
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

  test('renders tree and portraits in the live Topola viewer iframe', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/tree/sample/topola/I1');
    await expect(page.locator('.wt-page-title')).toContainText('Alice');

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

    expect(pageErrors).toEqual([]);
  });
});

test.describe('privacy and access control', () => {
  test('blocks robot requests on both chart page and GEDCOM export', async ({ playwright }) => {
    // Use fresh cookie-less contexts: requests without cookies and with few headers
    // are flagged as robots by webtrees BadBotBlocker.
    const chartCtx = await playwright.request.newContext();
    try {
      const chartRes = await chartCtx.get('/tree/sample/topola/I1');
      expect(chartRes.status()).toBe(406);
    } finally {
      await chartCtx.dispose();
    }

    const gedcomCtx = await playwright.request.newContext();
    try {
      const gedcomRes = await gedcomCtx.get('/module/_topola-webtrees_/gedcom/sample?xref=I1');
      expect(gedcomRes.status()).toBe(406);
    } finally {
      await gedcomCtx.dispose();
    }
  });

  test('applies image watermark setting to inline thumbnails for visitors', async ({ browser, request }) => {
    // Webtrees defaults SHOW_NO_WATERMARK to PRIV_USER (1): visitors get watermarked thumbnails, admins do not
    const visitorRes = await request.get('/module/_topola-webtrees_/gedcom/sample?xref=I2', {
      headers: { Cookie: 'x=y' },
    });
    expect(visitorRes.status()).toBe(200);
    const visitorM2 = getRecord(await visitorRes.text(), 'OBJE', 'M2');
    const visitorUri = visitorM2.match(/^1 FILE (data:image\/jpeg;base64,[A-Za-z0-9+/=]+)/m)?.[1];
    expect(visitorUri).toBeTruthy();

    const { context: adminContext } = await createAdminContext(browser);
    try {
      const adminRes = await adminContext.request.get('/module/_topola-webtrees_/gedcom/sample?xref=I2');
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

      const visitorChartI1 = await request.get('/tree/sample/topola/I1', {
        headers: { Cookie: 'x=y' },
      });
      expect(visitorChartI1.status()).toBe(200);
      expect(await visitorChartI1.text()).not.toContain('Alice');

      const visitorGedcomI2 = await request.get('/module/_topola-webtrees_/gedcom/sample?xref=I2', {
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

      const deniedChartI1 = await request.get('/tree/sample/topola/I1', {
        headers: { Cookie: 'x=y' },
      });
      expect(deniedChartI1.status()).toBe(403);

      const deniedGedcomI1 = await request.get('/module/_topola-webtrees_/gedcom/sample?xref=I1', {
        headers: { Cookie: 'x=y' },
      });
      expect(deniedGedcomI1.status()).toBe(403);

      // Authenticated admin still sees all living and deceased records
      const adminGedcomI1 = await adminContext.request.get('/module/_topola-webtrees_/gedcom/sample?xref=I1');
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
      const visitorChart = await request.get('/tree/sample/topola/I2', {
        headers: { Cookie: 'x=y' },
      });
      expect(visitorChart.status()).toBe(403);

      const visitorGedcom = await request.get('/module/_topola-webtrees_/gedcom/sample?xref=I2', {
        headers: { Cookie: 'x=y' },
      });
      expect(visitorGedcom.status()).toBe(403);

      // Authenticated admin retains access
      const adminChart = await adminContext.request.get('/tree/sample/topola/I2');
      expect(adminChart.status()).toBe(200);

      const adminGedcom = await adminContext.request.get('/module/_topola-webtrees_/gedcom/sample?xref=I2');
      expect(adminGedcom.status()).toBe(200);
    } finally {
      // Restore visitor access (Auth::PRIV_PRIVATE = 2)
      await setTopolaChartAccess(adminPage, '2');
      await adminContext.close();
    }
  });
});
