import { expect, test, type Locator } from '@playwright/test';
import { materialPreviewState, previewNow } from '../fixtures/material-preview';

test.use({ reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai' });

async function expectMenuItemsReachable(menu: Locator) {
  for (const item of await menu.getByRole('menuitem').all()) {
    const geometry = await item.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const icon = element.querySelector('svg')!.getBoundingClientRect();
      return {
        height,
        hit: element.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
        typography: [style.fontSize, style.lineHeight],
        icon: [icon.width, icon.height],
      };
    });
    expect(geometry).toEqual({
      height: 48,
      hit: true,
      typography: ['14px', '20px'],
      icon: [20, 20],
    });
  }
}

for (const phone of [true, false]) {
  test(`card menus remain reachable and dismiss correctly on ${phone ? 'phone' : 'desktop'}`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 680 } : { width: 1440, height: 900 },
      hasTouch: phone,
      reducedMotion: 'reduce',
      timezoneId: 'Asia/Shanghai',
    });
    const page = await context.newPage();
    const state = materialPreviewState();
    for (let index = 0; index < 8; index++) {
      state.timelog.goals.push({
        id: `manual-${index}`,
        name: `练习手动勾选 ${index}`,
        checks: {},
        period: 'day',
        group: `练习组 ${Math.min(index, 6)}`,
        kind: 'manual',
        archived: false,
        updatedAt: previewNow,
      });
    }
    await page.clock.setFixedTime(previewNow);
    await page.addInitScript(
      (data) => localStorage.setItem('dayweave.v1', JSON.stringify(data)),
      state,
    );
    await page.goto('http://127.0.0.1:5178/');
    const nav = (section: string) =>
      page.getByRole('button', { name: phone ? `手机${section}` : section, exact: true });
    await nav('目标').click();

    const cardName = '练习手动勾选 7';
    const goalName = `目标操作 ${cardName}`;
    const goalTrigger = page.getByRole('button', { name: goalName, exact: true });
    await expect(goalTrigger).toBeVisible();
    await goalTrigger.evaluate((element) => {
      const scrollport = element.closest('.phone-content')!;
      const desiredTop = scrollport.getBoundingClientRect().bottom - 65;
      scrollport.scrollTop += element.getBoundingClientRect().top - desiredTop;
    });
    const triggerBox = (await goalTrigger.boundingBox())!;
    expect({ width: triggerBox.width, height: triggerBox.height }).toEqual({
      width: 48,
      height: 48,
    });
    await (phone ? goalTrigger.tap() : goalTrigger.press('Enter'));
    const goalMenu = page.getByRole('menu', { name: goalName, exact: true });
    await expect(goalMenu.getByRole('menuitem')).toHaveText(['编辑目标', '归档目标', '删除目标']);
    expect((await goalMenu.boundingBox())!.y).toBeLessThan(triggerBox.y);
    await expectMenuItemsReachable(goalMenu);
    if (phone) {
      const box = (await goalMenu.boundingBox())!;
      const session = await context.newCDPSession(page);
      const start = { x: box.x + box.width - 12, y: box.y + 24 };
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: start.x - 90, y: start.y }],
      });
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await session.detach();
      await expect(goalMenu).toBeVisible();
      await expect(page.getByRole('tab', { name: '进行', exact: true })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    }
    await expect(goalMenu.getByRole('menuitem', { name: '编辑目标' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(goalMenu.getByRole('menuitem', { name: '删除目标' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(goalMenu.getByRole('menuitem', { name: '编辑目标' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(goalMenu).toHaveCount(0);
    await expect(goalTrigger).toBeFocused();
    await expect(nav('目标')).toHaveAttribute('aria-current', 'page');

    await goalTrigger.press('ArrowUp');
    await expect(goalMenu.getByRole('menuitem', { name: '删除目标' })).toBeFocused();
    expect(
      await page.evaluate(() =>
        document.dispatchEvent(new Event('clearlist:back', { cancelable: true })),
      ),
    ).toBe(false);
    await expect(goalMenu).toHaveCount(0);
    await expect(goalTrigger).toBeFocused();
    const check = page.getByRole('button', { name: `勾选今天 ${cardName}`, exact: true });
    await check.scrollIntoViewIfNeeded();
    expect(
      await check.evaluate((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        const mark = button.firstElementChild!.getBoundingClientRect();
        const title = button.parentElement!.querySelector('h3 > span:not(.goal-icon-slot)')!;
        return {
          width,
          height,
          markWidth: mark.width,
          markHeight: mark.height,
          titleClear: x + width <= title.getBoundingClientRect().left,
          edgeHit: button.contains(document.elementFromPoint(x + width - 4, y + height / 2)),
        };
      }),
    ).toEqual({
      width: 48,
      height: 48,
      markWidth: 16,
      markHeight: 16,
      titleClear: true,
      edgeHit: true,
    });

    await goalTrigger.click();
    await check.click({ position: { x: 44, y: 24 } });
    await expect(goalMenu).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: `取消勾选今天 ${cardName}`, exact: true }),
    ).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: `编辑目标 ${cardName}`, exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');

    if (phone) {
      const source = page.getByRole('button', { name: '编辑目标 练习手动勾选 6', exact: true });
      const target = page.getByRole('button', { name: `编辑目标 ${cardName}`, exact: true });
      await source.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      const title = (await source.getByText('练习手动勾选 6', { exact: true }).boundingBox())!;
      const destination = (await target.boundingBox())!;
      const x = title.x + title.width / 2;
      const y = title.y + title.height / 2;
      const session = await context.newCDPSession(page);
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y }],
      });
      await expect(page.locator('body')).toHaveClass(/sort-active/);
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: destination.y + destination.height * 0.75 }],
      });
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await session.detach();
      await expect(
        page.locator('.goal-card[data-sort-id="manual-7"] + [data-sort-id="manual-6"]'),
      ).toHaveCount(1);
      await expect(page.locator('body')).not.toHaveClass(/sort-active/);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }

    await nav('记录').click();
    const reading = page.getByRole('button', { name: '记录操作 阅读', exact: true });
    const study = page.getByRole('button', { name: '记录操作 学习', exact: true });
    await reading.click();
    await expect(page.getByRole('menu', { name: '记录操作 阅读' })).toBeVisible();
    await study.click();
    const recordMenu = page.getByRole('menu', { name: '记录操作 学习', exact: true });
    await expect(page.getByRole('menu')).toHaveCount(1);
    await expect(reading).toHaveAttribute('aria-expanded', 'false');
    expect(
      await study.evaluate((button) => {
        const { width, height } = button.getBoundingClientRect();
        const icon = button.querySelector('svg')!.getBoundingClientRect();
        return [width, height, icon.width, icon.height];
      }),
    ).toEqual([48, 48, 20, 20]);
    await expect(recordMenu.getByRole('menuitem')).toHaveText(['编辑记录', '删除记录']);
    await expectMenuItemsReachable(recordMenu);
    await page.keyboard.press('Shift+Tab');
    await expect(recordMenu).toHaveCount(0);
    await expect(page.getByRole('button', { name: '编辑学习记录', exact: true })).toBeFocused();
    await study.click();
    await recordMenu.getByRole('menuitem', { name: '编辑记录', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '编辑记录', exact: true })).toBeVisible();
    await expect(recordMenu).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(study).toBeFocused();
    await study.click();
    await recordMenu.getByRole('menuitem', { name: '删除记录', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: '删除记录', exact: true });
    await expect(confirmation).toBeVisible();
    await expect(confirmation).toContainText('学习');
    await confirmation.getByRole('button', { name: '取消', exact: true }).click();
    await expect(study).toBeFocused();
    await context.close();
  });
}
