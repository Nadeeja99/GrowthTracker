import { test, expect, type Page } from '@playwright/test'
import { signIn } from './helpers'

test.beforeEach(async ({ page }) => signIn(page))

test('the first Tab stop is "Skip to content"', async ({ page }) => {
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
})

const deleteTask = async (page: Page) => {
  await page.getByRole('button', { name: 'Delete Buy new running shoes' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
}

test('a failed save shows a toast with what failed and why', async ({ page }) => {
  await page.goto('/plan')
  await page.route('**/api/tasks/*', route => route.request().method() === 'DELETE'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false,"error":"Internal Server Error"}' })
    : route.continue())
  await deleteTask(page)
  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t delete the task. Internal Server Error' })).toBeVisible()
})

test('a network failure says you seem to be offline', async ({ page }) => {
  await page.goto('/plan')
  await page.route('**/api/tasks/*', route => route.request().method() === 'DELETE' ? route.abort('internetdisconnected') : route.continue())
  await deleteTask(page)
  await expect(page.getByRole('alert').filter({ hasText: 'offline' })).toBeVisible()
})

test('a check-in survives a server error and keeps trying', async ({ page }) => {
  await page.goto('/plan')
  await page.route('**/api/tasks/*', route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false,"error":"Internal Server Error"}' })
    : route.continue())
  await page.getByRole('button', { name: /mark "write readme for portfolio" as done/i }).click()
  await expect(page.getByRole('status').filter({ hasText: '1 check-in waiting to sync.' })).toBeVisible()
  await expect(page.getByRole('button', { name: /mark "write readme for portfolio" as not done/i })).toBeVisible()
})

test('a check-in the server refuses says so', async ({ page }) => {
  await page.goto('/plan')
  await page.route('**/api/tasks/*', route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 404, contentType: 'application/json', body: '{"success":false,"error":"Task not found"}' })
    : route.continue())
  await page.getByRole('button', { name: /mark "write readme for portfolio" as done/i }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t save your check-in for “Write README for portfolio”.' })).toBeVisible()
})

test('pages show a skeleton while loading', async ({ page }) => {
  await page.route('**/api/habits*', async route => { await new Promise(r => setTimeout(r, 1500)); await route.continue() })
  await page.goto('/habits')
  await expect(page.getByRole('status').filter({ hasText: 'Loading habits' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Habits', level: 1 })).toBeVisible()
})

test('unknown routes show the 404 page', async ({ page }) => {
  await page.goto('/does-not-exist')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
})

test('deleting asks for confirmation; Escape cancels, Delete confirms', async ({ page }) => {
  await page.goto('/plan')
  const task = page.getByText('Buy new running shoes').first()
  const remove = page.getByRole('button', { name: 'Delete Buy new running shoes' })

  await remove.click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Buy new running shoes')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(task).toBeVisible()

  await remove.click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('Buy new running shoes')).toHaveCount(0)
})

test('a habit keeps to its chosen days and shows on the goal it supports', async ({ page }) => {
  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  const today = await page.evaluate(() => new Date().getDay())
  const name = `Mobility ${Date.now()}`

  // Planned for every day except today, and linked to a goal.
  await page.goto('/habits')
  await page.getByRole('button', { name: 'New habit' }).click()
  const form = page.getByRole('dialog', { name: 'New Habit' })
  await form.getByLabel('Habit name').fill(name)
  await form.getByRole('button', { name: weekdays[today], exact: true }).click()
  await expect(form.getByText('Other days are rest days')).toBeVisible()
  await form.getByLabel('Goal (optional)').selectOption({ label: 'Half marathon' })
  await form.getByRole('button', { name: 'Create Habit' }).click()
  await expect(form).toHaveCount(0)
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await expect(page.getByText('Rest day', { exact: true }).first()).toBeVisible()

  await page.goto('/goals')
  await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText('0 of 6 this week')

  // Today is a rest day, so it isn't asked for.
  await page.goto('/today')
  await expect(page.getByRole('button', { name: /Read 20 pages/ })).toBeVisible()
  await expect(page.getByText(name)).toHaveCount(0)

  // Weekly habits ask how many times a week instead of which days.
  await page.goto('/habits')
  await page.getByRole('button', { name: `Edit ${name}` }).click()
  const edit = page.getByRole('dialog', { name: 'Edit Habit' })
  await edit.getByRole('button', { name: /^Weekly/ }).click()
  await edit.getByLabel(/Target Count.*times per week/).fill('3')
  await edit.getByRole('button', { name: 'Update Habit' }).click()
  await expect(page.getByText('3× a week')).toBeVisible()
  await expect(page.getByText('0 of 3 this week')).toBeVisible()

  await page.getByRole('button', { name: `Delete ${name}` }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText(name)).toHaveCount(0)
})
