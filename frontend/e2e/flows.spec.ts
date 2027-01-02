import { test, expect, type Page } from '@playwright/test'
import { api, expectNoViolations, registerViaUi, signIn, signOut } from './helpers'

test.beforeEach(async ({ page }) => signIn(page))

test('the first Tab stop is "Skip to content"', async ({ page }) => {
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
})

const askToDelete = async (page: Page) => {
  await page.getByRole('button', { name: 'Actions for Buy new running shoes' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
}
const deleteTask = async (page: Page) => {
  await askToDelete(page)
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

  await askToDelete(page)
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Buy new running shoes')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(task).toBeVisible()

  await askToDelete(page)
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

test('a repeating task takes one line, and can be changed or deleted together', async ({ page }) => {
  const name = `Review budget ${Date.now()}`
  const items = page.getByRole('heading', { name, exact: true })
  const choose = async (task: string, action: string) => {
    await page.getByRole('button', { name: `Actions for ${task}`, exact: true }).click()
    await page.getByRole('menuitem', { name: action }).click()
  }

  await page.goto('/plan')
  await page.getByRole('button', { name: 'Add Task' }).click()
  const form = page.getByRole('dialog', { name: 'Create Task' })
  await form.getByLabel('Task title').fill(name)
  await form.getByLabel('Repeat this task').check()
  await form.getByRole('button', { name: 'Every day' }).click()
  await expectNoViolations(page)
  await form.getByRole('button', { name: 'Create 28 Tasks' }).click()
  await expect(page.getByText(`Added “${name}” 28 times`)).toBeVisible()

  // One line, under Today; the other dates open from it.
  await expect(items).toHaveCount(1)
  await expect(page.getByRole('list', { name: 'Today’s tasks' }).getByRole('heading', { name })).toBeVisible()
  await page.getByRole('button', { name: `27 more of ${name}` }).click()
  const dates = page.getByRole('list', { name: `Other dates of ${name}` }).getByRole('listitem')
  await expect(dates).toHaveCount(27)
  await expectNoViolations(page)

  // Rename from the next one on: today's keeps its name.
  await dates.first().getByRole('button', { name: /^Actions for/ }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit Task' })
  await expect(edit.getByText('Repeats · 26 more upcoming')).toBeVisible()
  await edit.getByLabel('Task title').fill(`${name} v2`)
  await edit.getByRole('button', { name: 'Update Task' }).click()
  const ask = page.getByRole('alertdialog', { name: 'This task repeats' })
  await expectNoViolations(page)
  await ask.getByRole('button', { name: 'Change this and 26 upcoming' }).click()
  await expect(dates.filter({ hasText: `${name} v2` })).toHaveCount(27)

  // On Today it's an ordinary task due today. Ticked off, the next one moves up.
  await page.goto('/today')
  await expect(page.getByRole('button', { name: `Mark "${name}" as done` })).toBeVisible()
  await page.goto('/plan')
  await page.getByRole('button', { name: `Mark "${name}" as done` }).click()
  await expect(page.getByRole('button', { name: `Mark "${name}" as not done` })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Upcoming tasks' }).getByRole('heading', { name: `${name} v2` })).toBeVisible()

  await choose(`${name} v2`, 'Delete')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete this and 26 upcoming' }).click()
  await expect(page.getByRole('heading', { name: `${name} v2` })).toHaveCount(0)
  await choose(name, 'Delete')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(items).toHaveCount(0)
})

test('a task can start repeating, and its days and end date can change later', async ({ page }) => {
  const name = `Call home ${Date.now()}`
  const edit = page.getByRole('dialog', { name: 'Edit Task' })
  const openEdit = async () => {
    await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
  }

  await page.goto('/plan')
  await page.getByRole('button', { name: 'Add Task' }).click()
  const form = page.getByRole('dialog', { name: 'Create Task' })
  await form.getByLabel('Task title').fill(name)
  await form.getByRole('button', { name: 'Create Task' }).click()
  await expect(form).toHaveCount(0)

  await openEdit()
  await edit.getByLabel('Repeat this task').check()
  await expect(edit.getByText('Saving adds 3.')).toBeVisible()
  await edit.getByRole('button', { name: 'Update 4 Tasks' }).click()
  await expect(page.getByText(`“${name}” now repeats 4 times`)).toBeVisible()
  await expect(page.getByRole('button', { name: `3 more of ${name}` })).toBeVisible()

  await openEdit()
  await edit.getByRole('button', { name: 'Change days or end date' }).click()
  await edit.getByRole('button', { name: 'Every day' }).click()
  await expect(edit.getByText('Saving adds 18.')).toBeVisible()
  await expectNoViolations(page)
  await edit.getByRole('button', { name: 'Update 22 Tasks' }).click()
  await expect(page.getByRole('button', { name: `21 more of ${name}` })).toBeVisible()

  await openEdit()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: `Actions for ${name}`, exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowUp') // from the first round to the last: Delete
  await page.keyboard.press('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete this and 21 upcoming' }).click()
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

  // From tomorrow on, a week longer.
  await block.first().click()
  await edit.getByRole('button', { name: 'Change days or end date' }).click()
  const until = edit.getByLabel('Repeat Until')
  const later = new Date(Date.parse(await until.inputValue()) + 7 * 864e5).toISOString().slice(0, 10)
  await until.fill(later)
  await expect(edit.getByText('Saving adds 7.')).toBeVisible()
  await expectNoViolations(page)
  await edit.getByRole('button', { name: 'Update 20 blocks' }).click()
  await expect(page.getByText(`“${title}” now repeats 20 times`)).toBeVisible()

  await block.first().click()
  await edit.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete this and 19 upcoming' }).click()
  await expect(block).toHaveCount(0)
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(block).toHaveCount(2) // 21:00 to 22:30 takes up two of the hours
  await block.first().click()
  await edit.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(block).toHaveCount(0)
})

test('a task can be missed: marked or moved from Today, kept behind a link, and counted in the goal’s week', async ({ page }) => {
  const stamp = Date.now()
  const [gym, rent, goalTitle] = [`Gym ${stamp}`, `Pay rent ${stamp}`, `Health ${stamp}`]
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const row = (name: string) => page.getByRole('list', { name: 'Today’s tasks' }).getByRole('listitem').filter({ hasText: name })
  const choose = async (name: string, action: string) => {
    await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
    await page.getByRole('menuitem', { name: action }).click()
  }

  await page.goto('/today')
  const goalId = (await api(page, '/goals', { method: 'POST', body: { title: goalTitle } })).data.goal.id
  await api(page, '/tasks/repeating', { method: 'POST', body: { title: gym, goalId, dueDates: [-8, -1, 6].map(day) } })
  await api(page, '/tasks', { method: 'POST', body: { title: rent, goalId, dueDate: `${day(0)}T00:00:00.000Z`, priority: 'HIGH' } })
  await api(page, '/tasks', { method: 'POST', body: { title: `${rent} (done)`, goalId, dueDate: `${day(0)}T00:00:00.000Z`, status: 'COMPLETED' } })
  await page.reload()

  // Yesterday's is overdue for today; the one from last week has gone.
  await expect(row(gym)).toContainText('Overdue by 1 day')
  await choose(gym, 'Mark as missed')
  await expect(row(gym)).toHaveCount(0)
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click()
  await expect(row(gym)).toContainText('Overdue by 1 day')
  await expectNoViolations(page)
  await choose(gym, 'Mark as missed')
  await expect(row(gym)).toHaveCount(0)
  await choose(rent, 'Move to tomorrow')
  await expect(page.getByText(`“${rent}” is now due`)).toBeVisible()
  await expect(row(rent).filter({ hasNotText: '(done)' })).toHaveCount(0)

  // Plan keeps both missed ones out of the way; one can still be moved to today.
  await page.goto('/plan')
  await page.getByRole('button', { name: /^View \d+ missed$/ }).click()
  await page.getByRole('button', { name: `1 more of ${gym}` }).click()
  await expectNoViolations(page)
  await choose(gym, 'Move to today')
  await expect(page.getByText(`“${gym}” is now due today.`)).toBeVisible()
  await page.getByRole('button', { name: 'Back to today and upcoming' }).click()
  await expect(row(gym)).toBeVisible()

  // Due this week: the finished one and the one just moved here.
  await page.goto('/goals')
  const card = page.getByRole('heading', { name: goalTitle }).locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')
  await expect(card).toContainText(/This week\s*Tasks 1 of [234]/)
  await expectNoViolations(page)

  const { tasks } = (await api(page, '/tasks?limit=500')).data
  for (const task of tasks.filter((t: { goalId: string }) => t.goalId === goalId)) await api(page, `/tasks/${task.id}`, { method: 'DELETE' })
  await api(page, `/goals/${goalId}`, { method: 'DELETE' })
})

test('finishing a task adds its estimate to the goal’s hours, unless it was timed', async ({ page }) => {
  const stamp = Date.now()
  const [essay, goalTitle] = [`Write essay ${stamp}`, `English ${stamp}`]
  const now = new Date().toISOString()
  const due = `${now.slice(0, 10)}T00:00:00.000Z`
  await page.goto('/today')
  const goalId = (await api(page, '/goals', { method: 'POST', body: { title: goalTitle, targetHoursWeekly: 2 } })).data.goal.id
  const { id } = (await api(page, '/tasks', { method: 'POST', body: { title: essay, goalId, dueDate: due, priority: 'HIGH' } })).data.task
  await page.reload()
  const card = page.getByRole('heading', { name: goalTitle }).locator('xpath=ancestor::div[contains(@class, "rounded-lg")][1]')
  await expect(card).toContainText(/Hours this week\s*0\.0h \/ 2h\s*0%/)
  await expect(card).toContainText(/This week\s*Tasks 0 of 1/)

  await page.getByRole('button', { name: `Actions for ${essay}` }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel(/Estimate in minutes/).fill('90')
  await expect(form.getByText('Added to your goal’s hours when you finish the task.')).toBeVisible()
  await expectNoViolations(page)
  await form.getByRole('button', { name: 'Update Task' }).click()
  await page.getByRole('button', { name: `Mark "${essay}" as done` }).click()
  await expect(card).toContainText(/1\.5h \/ 2h\s*75%/)
  await expect(card).toContainText('Tasks 1 of 1')
  await expectNoViolations(page)

  // Timed work replaces the estimate.
  const startedAt = new Date(Date.parse(now) - 1_800_000).toISOString()
  await api(page, '/focus-sessions', { method: 'POST', body: { startedAt, endedAt: now, durationSeconds: 1800, plannedSeconds: 1800, completed: true, taskId: id } })
  await page.reload()
  await expect(card).toContainText(/0\.5h \/ 2h\s*25%/)
  await page.goto('/goals')
  await expect(page.getByRole('heading', { name: goalTitle }).locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')).toContainText(/Hours this week\s*0\.5h \/ 2h/)

  await api(page, `/tasks/${id}`, { method: 'DELETE' })
  await api(page, `/goals/${goalId}`, { method: 'DELETE' })
})

test('a task ticked just before the app closes is still ticked when it opens again', async ({ page }) => {
  const title = `Send invoice ${Date.now()}`
  const due = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`
  // The demo account is never saved on the device.
  await signOut(page)
  await registerViaUi(page)
  const { id } = (await api(page, '/tasks', { method: 'POST', body: { title, dueDate: due, priority: 'HIGH' } })).data.task
  await page.reload()
  const tick = page.getByRole('button', { name: `Mark "${title}" as done` })
  await expect(tick).toBeVisible()
  // Until the unticked task is saved on this device, for the next time it opens.
  await expect.poll(() => page.evaluate(async () => {
    // Opening it first would create it without the app's store.
    if (!(await indexedDB.databases()).some(db => db.name === 'keyval-store')) return ''
    return new Promise<string>(resolve => {
      const open = indexedDB.open('keyval-store')
      open.onsuccess = () => {
        const read = open.result.transaction('keyval').objectStore('keyval').get('growthtracker-cache')
        read.onsuccess = () => { open.result.close(); resolve(JSON.stringify(read.result ?? null)) }
      }
    })
  }), { timeout: 10_000 }).toContain(title)

  // Sent, and no longer waiting here, so only the server knows about it.
  await tick.click()
  await page.waitForFunction(() => !Object.keys(localStorage).some(key => key.startsWith('growthtracker-checkins')), undefined, { polling: 20 })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Today\'s Tasks' })).toBeVisible()
  await expect(tick).toHaveCount(0)
  await api(page, `/tasks/${id}`, { method: 'DELETE' })
})
