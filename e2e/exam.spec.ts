import { expect, test } from '@playwright/test';

test('a failed submission preserves the selected answer and can be retried', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill('an@toeic.local');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Student123!');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/tests$/);

  await page.goto('/tests/toeic-demo-test-1/room');
  const choice = page.getByRole('radio').first();
  await choice.press('Space');
  await expect(page.getByRole('status')).toContainText('Đã đồng bộ với máy chủ');
  await page.route('**/api/v1/tests/attempts/*/submit', (route) => route.abort());
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Nộp bài', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Không kết nối được' })).toBeVisible();
  await expect(choice).toBeChecked();

  await page.unroute('**/api/v1/tests/attempts/*/submit');
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Nộp bài', exact: true }).click();
  await expect(page).toHaveURL(/tests\/review\//);
});

test('two remembered tabs share a single refresh rotation', async ({ browser }) => {
  const context = await browser.newContext();
  try {
    const first = await context.newPage();
    await first.goto('http://127.0.0.1:5202/login');
    await first.getByLabel('Email', { exact: true }).fill('binh@toeic.local');
    await first.getByLabel('Mật khẩu', { exact: true }).fill('Student123!');
    await first.locator('#remember-me').check();
    await first.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(first).toHaveURL(/\/tests$/);
    await expect(first.getByRole('heading', { level: 1 })).toBeVisible();

    const second = await context.newPage();
    let refreshes = 0;
    context.on('request', (request) => {
      if (request.url().endsWith('/api/v1/auth/refresh')) refreshes += 1;
    });
    let profileRequests = 0;
    let unblock!: () => void;
    const bothWaiting = new Promise<void>((resolve) => { unblock = resolve; });
    await context.route('**/api/v1/auth/profile', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      profileRequests += 1;
      if (profileRequests > 2) return route.continue();
      if (profileRequests === 2) unblock();
      await bothWaiting;
      await route.fulfill({
        status: 401,
        headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:5202' },
        json: { message: 'Expired access token' },
      });
    });
    const profile = 'http://127.0.0.1:5202/profile';
    await Promise.all([first.goto(profile), second.goto(profile)]);
    await Promise.all([first, second].map((page) => expect(page.getByText('binh@toeic.local')).toBeVisible()));
    expect(refreshes).toBe(1);
  } finally {
    await context.close();
  }
});

test('study checklist persists and a Reading attempt shows its own review metrics', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill('chi@toeic.local');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Student123!');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/tests$/);

  await page.goto('/study-plan');
  const checklist = page.getByRole('checkbox', { name: 'Ôn từ đến hạn' });
  if (await checklist.isChecked()) {
    await checklist.uncheck();
    await expect(checklist).toBeEnabled();
  }
  await checklist.check();
  await expect(checklist).toBeChecked();
  await expect(checklist).toBeEnabled();
  await page.reload();
  await expect(checklist).toBeChecked();
  await page.getByRole('link', { name: 'Báo cáo tuần' }).click();
  await expect(page.getByRole('heading', { name: 'Mức sẵn sàng trước ngày thi' })).toBeVisible();

  await page.goto('/account-security');
  await expect(page.getByText('Phiên hiện tại', { exact: true })).toBeVisible();
  await page.goto('/tests/toeic-demo-test-1/room?section=READING');
  await expect(page.getByRole('radio').first()).toBeVisible();
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Nộp bài', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Thời gian và câu bỏ trống' })).toBeVisible();
  await expect(page.getByText('Tổng điểm', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('rowheader', { name: 'Part 5' })).toBeVisible();
});

test('a grouped mini test previews the count and restores an answer after a grading outage', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill('an@toeic.local');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Student123!');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/tests$/);
  await page.goto('/mini-test?part=6&count=3');
  await page.getByRole('button', { name: 'Xem số câu và trộn đề' }).click();
  await expect(page.getByText('Part 6 · 4 câu trong đề', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Bắt đầu 4 câu' }).click();
  const grading = '**/api/v1/tests/practice/grade';
  await page.route(grading, route => route.abort());
  await page.getByRole('button', { name: /^A\s/ }).first().click();
  await expect(page.getByText('Đã trả lời 1/4')).toBeVisible();
  await page.getByRole('button', { name: 'Tiếp', exact: true }).click();
  await expect(page.getByText('Câu 2/4', { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Câu 2/4', { exact: false })).toBeVisible();
  await expect(page.getByText('Đã trả lời 1/4')).toBeVisible();
  await page.unroute(grading);
  await page.getByRole('button', { name: 'Tiếp', exact: true }).click();
  await page.getByRole('button', { name: 'Tiếp', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Xong', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Về lộ trình học' })).toBeVisible();
});
