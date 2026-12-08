// @ts-check
const { test, expect } = require('@playwright/test');

test.describe('topola-webtrees addon', () => {
  test('registers chart link in the webtrees Charts menu', async ({ page }) => {
    await page.goto('/tree/sample');

    // Webtrees may issue a 0ms meta-refresh cookie check on the first plain-HTTP visit
    const chartLink = page.locator('a[href*="/tree/sample/topola/"]');
    await expect(chartLink.first()).toBeAttached();
    await expect(chartLink.first()).toContainText('Interactive tree (Topola)');
  });

  test('exports valid GEDCOM with inline portrait thumbnails and skips documents', async ({ request }) => {
    const response = await request.get('/module/_topola-webtrees_/gedcom/sample?xref=I1');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('text/plain');

    const gedcom = await response.text();
    expect(gedcom).not.toContain('Uncaught');
    expect(gedcom).not.toContain('Output already started');
    expect(gedcom.trimStart().startsWith('0 HEAD')).toBe(true);
    expect(gedcom.trimEnd().endsWith('0 TRLR')).toBe(true);

    // Sample individuals are present
    expect(gedcom).toContain('1 NAME Alice /Smith/');
    expect(gedcom).toContain('1 NAME Robert /Smith/');

    // Helper to extract a top-level GEDCOM record block by xref
    const getRecord = (xref) => {
      const match = gedcom.match(
        new RegExp(`^0 @${xref}@ OBJE\\r?\\n(?:[1-9][^\\r\\n]*\\r?\\n?)*`, 'm')
      );
      return match ? match[0] : '';
    };

    // Portraits (TYPE photo) attached directly to individuals are inlined as data: URIs
    const m1 = getRecord('M1');
    const m2 = getRecord('M2');
    expect(m1).toMatch(/^1 FILE data:image\/jpeg;base64,[A-Za-z0-9+/=]+/m);
    expect(m2).toMatch(/^1 FILE data:image\/jpeg;base64,[A-Za-z0-9+/=]+/m);

    // Document-type media (TYPE document) is NOT inlined as a portrait thumbnail
    const m3 = getRecord('M3');
    expect(m3).toContain('1 FILE census.jpg');
    expect(m3).not.toContain('data:image/');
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
    await expect(frame.locator('svg')).toBeVisible({ timeout: 25_000 });
    await expect(frame.locator('svg').first()).toContainText('Alice');
    await expect(frame.locator('svg').first()).toContainText('Robert');

    // Verify inline portrait thumbnails rendered inside the chart SVG (supports both href and xlink:href)
    const svgImages = frame.locator('svg image');
    await expect(svgImages.first()).toBeAttached({ timeout: 15_000 });
    const dataUris = await svgImages.evaluateAll((els) =>
      els
        .map((el) => el.getAttribute('href') || el.getAttribute('xlink:href') || '')
        .filter((href) => href.startsWith('data:image/'))
    );
    expect(dataUris.length).toBeGreaterThanOrEqual(2);

    expect(pageErrors).toEqual([]);
  });
});
