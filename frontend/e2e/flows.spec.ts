import { test, expect, type Page } from '@playwright/test'
import { expectNoViolations, signIn } from './helpers'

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

test('a repeating task stays tidy in the list, and can be changed or deleted together', async ({ page }) => {
  const name = `Review budget ${Date.now()}`
  const items = page.getByRole('heading', { name, exact: true })

  await page.goto('/plan')
  await page.getByRole('button', { name: 'Add Task' }).click()
  const form = page.getByRole('dialog', { name: 'Create Task' })
  await form.getByLabel('Task title').fill(name)
  await form.getByLabel('Repeat this task').check()
  await form.getByRole('button', { name: 'Every day' }).click()
  await expectNoViolations(page)
  await form.getByRole('button', { name: 'Create 28 Tasks' }).click()
  await expect(page.getByText(`Added “${name}” 28 times`)).toBeVisible()

  // Today's and the next one; the other 26 wait behind it.
  await expect(items).toHaveCount(2)
  await page.getByRole('button', { name: 'Show 26 more' }).click()
  await expect(items).toHaveCount(28)
  await page.getByRole('button', { name: 'Show fewer' }).click()

  // Rename from the next one on: today's keeps its name.
  await page.getByRole('button', { name: `Edit ${name}`, exact: true }).last().click()
  const edit = page.getByRole('dialog', { name: 'Edit Task' })
  await expect(edit.getByText('Repeats · 26 more upcoming')).toBeVisible()
  await edit.getByLabel('Task title').fill(`${name} v2`)
  await edit.getByRole('button', { name: 'Update Task' }).click()
  const ask = page.getByRole('alertdialog', { name: 'This task repeats' })
  await expectNoViolations(page)
  await ask.getByRole('button', { name: 'Change this and 26 upcoming' }).click()
  await expect(items).toHaveCount(1)
  await page.getByRole('button', { name: 'Show 26 more' }).click()
  await expect(page.getByRole('heading', { name: `${name} v2` })).toHaveCount(27)

  // On Today it's an ordinary task due today.
  await page.goto('/today')
  await expect(page.getByRole('button', { name: `Mark "${name}" as done` })).toBeVisible()

  await page.goto('/plan')
  await page.getByRole('button', { name: `Delete ${name}`, exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete this and 27 upcoming' }).click()
  await expect(page.getByRole('heading', { name })).toHaveCount(0)
})

test('recurring time blocks: short ones show in the day view, and the set moves and goes together', async ({ page }) => {
  const title = `Stretch ${Date.now()}`
  await page.goto('/plan')
  await page.getByRole('button', { name: 'Recurring time blocks' }).click()
  const form = page.getByRole('dialog', { name: 'Recurring time blocks' })
  await form.getByLabel('Activity title').fill(title)
  await form.getByRole('button', { name: 'Every day' }).click()
  await form.getByLabel('Start time').selectOption('21:00')
  await form.getByLabel('End time').selectOption('21:30')
  await form.getByRole('button', { name: 'Create 14 Sessions' }).click()
  await expect(form).toHaveCount(0)

  // Half an hour inside one hour used to be missing here.
  await page.getByRole('tab', { name: 'Day' }).click()
  const block = page.getByRole('heading', { name: title })
  await expect(block).toBeVisible()
  await expect(page.getByText('21:00 - 21:30')).toBeVisible()

  await block.click()
  const edit = page.getByRole('dialog', { name: 'Edit Activity' })
  await expect(edit.getByText('Repeats · 13 more upcoming')).toBeVisible()
  await edit.getByLabel('End time').selectOption('22:30')
  await edit.getByRole('button', { name: 'Update' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Change this and 13 upcoming' }).click()
  await expect(edit).toHaveCount(0)
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(page.getByText('21:00 - 22:30').first()).toBeVisible()

  await block.first().click()
  await edit.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete this and 12 upcoming' }).click()
  await expect(block).toHaveCount(0)
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(block).toHaveCount(2) // 21:00 to 22:30 takes up two of the hours
  await block.first().click()
  await edit.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(block).toHaveCount(0)
})
