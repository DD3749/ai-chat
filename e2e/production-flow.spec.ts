import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '发送' })).toBeVisible();
});

test('streams a response through the production gateway', async ({ page }, testInfo) => {
  await page.getByPlaceholder(/输入你的问题/).fill('你好，检查生产网关');
  await page.getByRole('button', { name: '发送' }).click();
  await expect(page.getByText('Production AI gateway is ready.')).toBeVisible();
  await expect(page.locator('.agent-status-dot')).toHaveClass(/completed/);
  await page.screenshot({
    path: `test-results/${testInfo.project.name}-chat.png`,
    fullPage: true,
  });
});

test('syncs the model catalog and persists settings automatically', async ({ page }) => {
  await page.goto('/settings');

  await expect(page.getByLabel('AI 引擎')).toHaveValue('openai');
  await expect(page.getByLabel('模型名称 (Model ID)')).toHaveValue('gpt-5.6');
  await expect(page.getByLabel('OpenAI API 模式')).toHaveValue('responses');
  await expect(page.getByLabel('OpenAI API 模式')).toBeDisabled();
  await expect(page.getByRole('status')).toContainText('服务端配置已同步');
  await expect(page.getByRole('status')).toContainText('偏好已自动保存');
});

test('mobile navigation opens as a drawer', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes('mobile'));
  await page.getByRole('button', { name: '打开导航' }).click();
  await expect(page.getByRole('complementary', { name: '对话导航' })).toBeVisible();
  await page.getByRole('button', { name: '系统设置' }).click();
  await expect(page.getByRole('heading', { name: '系统设置' })).toBeVisible();
});

test('uploads, indexes and retrieves a workspace knowledge file', async ({ page }, testInfo) => {
  const fileName = `zustand-${testInfo.project.name}.md`;
  await page.locator('input[type="file"]').setInputFiles({
    name: fileName,
    mimeType: 'text/markdown',
    buffer: Buffer.from('Zustand selector enables precise subscriptions and immutable updates.'),
  });
  await expect(page.getByRole('button', { name: `${fileName} 1 段` })).toBeVisible();

  await page.getByPlaceholder(/输入你的问题/).fill('Zustand selector 有什么作用？');
  await page.getByRole('button', { name: '发送' }).click();
  await expect(page.getByText(`${fileName} · 片段 1`, { exact: true })).toBeVisible();
});

test('requires confirmation and executes a one-time server tool capability', async ({ page }) => {
  await page.getByPlaceholder(/输入你的问题/).fill('请调用时间工具');
  await page.getByRole('button', { name: '发送' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('get_current_time')).toBeVisible();
  await dialog.getByRole('button', { name: '允许执行' }).click();

  await expect(page.getByText('工具执行完成，服务端时间已获取。')).toBeVisible();
  await expect(dialog).toBeHidden();
});
