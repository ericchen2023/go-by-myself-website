import { expect, test } from '@playwright/test';

test('an empty pickup link allows correcting a missing or incomplete reference', async ({ page }) => {
  await page.goto('/pickup/');
  const code = page.locator('#pickup-ref');
  const submit = page.getByRole('button', { name: '前往取件' });
  for (const invalid of ['', 'ab-12']) {
    await code.fill(invalid);
    await submit.click();
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert')).toContainText('6 位英數代號');
  }
  await code.fill('ab - 234c');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await submit.click();
  await page.getByRole('link', { name: '改用取件代號' }).click();
  await expect(code).toBeVisible();
});

test('keyboard access to accounts and pickup does not require signing in', async ({ page }) => {
  await page.goto('/');
  const login = page.getByRole('tab', { name: '登入' });
  const signup = page.getByRole('tab', { name: '註冊' });
  await login.focus();
  await page.keyboard.press('ArrowRight');
  await expect(signup).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: '註冊' })).toBeVisible();
  await page.keyboard.press('Home');
  await expect(login).toBeFocused();
  await page.getByRole('link', { name: '我要取件' }).click();
  await expect(page.locator('#pickup-ref')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toHaveCount(1);
  await page.getByRole('link', { name: '返回首頁' }).click();
  await expect(page.locator('.hero-cta')).toBeVisible();
});

test('missing destination focuses the choices and map selection keeps keyboard focus and entered data', async ({ page }) => {
  await page.goto('/');
  await page.locator('.hero-cta').click();
  await page.locator('input[value="LIBRARY"]').check();
  await page.getByRole('button', { name: '繼續填寫投遞資料' }).click();
  await page.getByLabel('收件人姓名').fill('測試');
  await page.getByLabel('備註（選填）').fill('書籍');
  await expect(page.locator('.field-count')).toHaveText('2 / 300');
  await page.getByRole('button', { name: '檢查並前往確認' }).click();
  await expect(page.locator('#dropoff-error')).toHaveText('請選擇收件地點。');
  await expect(page.locator('input[name="dropoff-location"]:enabled').first()).toBeFocused();
  await page.locator('.route-overview summary').click();
  const stop = page.locator('.map-stop[tabindex="0"]');
  await stop.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(stop).toBeFocused();
  await expect(stop).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#dropoff-error')).toHaveCount(0);
  await expect(page.getByLabel('收件人姓名')).toHaveValue('測試');
  await expect(page.getByLabel('備註（選填）')).toHaveValue('書籍');
  await page.getByLabel('台灣手機號碼').fill('0912345678');
  await page.getByLabel('Email', { exact: true }).fill('demo@example.com');
  await page.getByRole('button', { name: '檢查並前往確認' }).click();
  await expect(page.getByRole('heading', { name: '確認投遞內容' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('auth, project mark, station rules, and validation recovery are complete', async ({ page }, testInfo) => {
  await page.goto('/');

  await expect(page.locator('.site-header .project-mark')).toBeVisible();
  // 網站不得出現任何校名、校徽或學校網域。
  await expect(page.locator('img[src*="brand/"]')).toHaveCount(0);
  const pageText = (await page.locator('body').innerText()) + (await page.locator('meta[name="description"]').getAttribute('content'));
  expect(pageText).not.toMatch(/NDHU|東華|Dong\s*Hwa/i);
  await expect(page.locator('.site-header .brand-copy strong, .hero-title-en, .site-footer strong'))
    .toHaveText(['GoByMyself', 'GoByMyself', 'GoByMyself']);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /^GoByMyself /);
  await expect(page).toHaveTitle('GoByMyself｜自走車投遞');

  await page.getByRole('tab', { name: '註冊' }).click();
  await expect(page.getByRole('heading', { name: '第一次使用' })).toBeVisible();
  await expect(page.getByRole('button', { name: '使用 Google 帳號建立帳號' })).toBeDisabled();

  await page.getByRole('tab', { name: '登入' }).click();
  await page.getByRole('button', { name: '登入遇到問題？' }).click();
  await expect(page.getByText('展示模式不使用密碼；重設展示資料後可重新開始。')).toBeVisible();
  await page.getByRole('button', { name: '進入展示流程' }).click();

  const visibleMapText = await page.locator('.route-map text').allTextContents();
  for (const internalLabel of ['P', 'HSS', 'LIBRARY', 'ADMIN']) {
    expect(visibleMapText).not.toContain(internalLabel);
  }

  await page.locator('input[name="pickup-location"][value="LIBRARY"]').check();
  if (testInfo.project.name === 'chromium-mobile') {
    const continueBox = await page.getByRole('button', { name: '繼續填寫投遞資料' }).boundingBox();
    const mapBox = await page.locator('.map-panel').boundingBox();
    expect(continueBox?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(mapBox?.y ?? Number.NEGATIVE_INFINITY);
  }
  await page.getByRole('button', { name: '繼續填寫投遞資料' }).click();
  await expect(page.getByRole('heading', { name: '填寫投遞資料' })).toBeFocused();
  await expect(page.locator('.skip-link')).not.toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator('input[name="dropoff-location"][value="LIBRARY"]')).toBeDisabled();
  await expect(page.locator('input[name="dropoff-location"][value="HSS1"]')).toBeDisabled();
  await expect(page.getByText('灰色站點的路線尚未完成示教，暫不提供選取。')).toBeVisible();
  await expect(page.locator('.route-overview')).not.toHaveAttribute('open', '');
  await expect(page.locator('.route-overview .route-map')).toBeHidden();
  const firstFieldBox = await page.getByLabel('收件人姓名').boundingBox();
  expect(firstFieldBox?.y ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(await page.evaluate(() => innerHeight));
  await page.locator('input[name="dropoff-location"][value="ADMIN"]').check();
  await page.getByRole('button', { name: '檢查並前往確認' }).click();

  // 表單少填不是當機。橫幅只說要修哪裡，代碼留給真的需要回報的錯誤。
  await expect(page.getByRole('alert')).toContainText('請修正標示的欄位');
  await expect(page.getByRole('alert')).not.toContainText('DELIVERY_VALIDATION_FAILED');
  await expect(page.getByLabel('收件人姓名')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('台灣手機號碼')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('收件人姓名').fill('剛修正的姓名');
  await page.getByRole('button', { name: '關閉錯誤訊息' }).click();
  await expect(page.getByLabel('收件人姓名')).toHaveValue('剛修正的姓名');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('null');
});
