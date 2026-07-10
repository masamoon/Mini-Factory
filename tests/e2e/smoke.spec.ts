import { expect, test } from '@playwright/test'

test('boots directly into the first playable diorama',async({page})=>{
  await page.goto('/');await expect(page.getByText('First delivery')).toBeVisible();await expect(page.getByLabel('Factory board')).toBeVisible();await expect(page.getByLabel('Play')).toBeVisible()
  await expect(page.getByLabel('Simulation speed 1×')).toBeVisible()
})

test('cycles simulation speed',async({page})=>{
  await page.goto('/')
  await page.getByLabel('Simulation speed 1×').click()
  await expect(page.getByLabel('Simulation speed 2×')).toHaveText('2×')
  await page.getByLabel('Simulation speed 2×').click()
  await expect(page.getByLabel('Simulation speed 4×')).toHaveText('4×')
  await page.getByLabel('Simulation speed 4×').click()
  await expect(page.getByLabel('Simulation speed 8×')).toHaveText('8×')
  await page.getByLabel('Simulation speed 8×').click()
  await expect(page.getByLabel('Simulation speed 16×')).toHaveText('16×')
  await page.getByLabel('Simulation speed 16×').click()
  await expect(page.getByLabel('Simulation speed 1×')).toHaveText('1×')
})

test('advances the fixed-step simulation at accelerated speed',async({page})=>{
  await page.goto('/')
  await page.getByLabel('Simulation speed 1×').click()
  await page.getByLabel('Simulation speed 2×').click()
  await page.getByLabel('Simulation speed 4×').click()
  await page.getByLabel('Simulation speed 8×').click()
  await page.getByLabel('Play').click()
  await page.waitForTimeout(600)
  await page.getByLabel('Pause').click()
  const tick=await page.evaluate(()=>{
    const saves=JSON.parse(localStorage.getItem('mini-factory:saves:v1')??'{}') as Record<string,{state:{tick:number}}>
    return saves['1.1']?.state.tick??0
  })
  expect(tick).toBeGreaterThanOrEqual(70)
})

test('shows every output requirement and the stability hold',async({page})=>{
  await page.goto('/')
  await expect(page.getByText('Copper ore')).toBeVisible()
  await expect(page.getByText('0 / 5')).toBeVisible()
  await page.getByLabel('Network map').click()
  await page.locator('[data-level="1.2"]').click()
  await expect(page.getByText('Copper plate')).toBeVisible()
  await expect(page.getByText('0 / 10/min')).toBeVisible()
  await expect(page.getByText('All targets · hold 60s')).toBeVisible()
})

test('draws slow belt drags and reorients an existing belt when extended',async({page})=>{
  await page.goto('/')
  const canvas=page.locator('canvas')
  await expect(canvas).toHaveAttribute('data-belt-count','0')
  const box=await canvas.boundingBox()
  if(!box)throw new Error('Factory canvas has no layout box')

  const tileSize=Math.floor(Math.min(box.width/9,box.height/7)*.94)
  const offsetX=(box.width-9*tileSize)/2
  const offsetY=(box.height-7*tileSize)/2
  const tile=(x:number,y:number)=>({x:box.x+offsetX+(x+.5)*tileSize,y:box.y+offsetY+(y+.5)*tileSize})

  const start=tile(1,3),end=tile(7,3)
  await page.mouse.move(start.x,start.y)
  await page.mouse.down()
  await page.waitForTimeout(650)
  await page.mouse.move(end.x,end.y,{steps:3})
  await page.mouse.up()
  await expect(canvas).toHaveAttribute('data-belt-count','7')
  await expect(canvas).toHaveAttribute('data-belt-layout','1,3:E|2,3:E|3,3:E|4,3:E|5,3:E|6,3:E|7,3:E')

  const corner=tile(4,3),down=tile(4,5),right=tile(6,5)
  await page.mouse.move(corner.x,corner.y)
  await page.mouse.down()
  await page.mouse.move(down.x,down.y,{steps:3})
  await page.mouse.move(right.x,right.y,{steps:3})
  await page.mouse.up()
  await expect(canvas).toHaveAttribute('data-belt-count','11')
  await expect(canvas).toHaveAttribute('data-belt-layout','1,3:E|2,3:E|3,3:E|4,3:S|5,3:E|6,3:E|7,3:E|4,4:S|4,5:E|5,5:E|6,5:E')
})

test('renders only while needed and animates running machinery at display frequency',async({page})=>{
  await page.goto('/')
  const canvas=page.locator('canvas')
  await expect(canvas).toHaveAttribute('data-renderer-mode','interpolated')
  await page.waitForTimeout(100)
  const pausedStart=Number(await canvas.getAttribute('data-render-count'))
  await page.waitForTimeout(350)
  const pausedEnd=Number(await canvas.getAttribute('data-render-count'))
  expect(pausedEnd).toBe(pausedStart)

  await page.getByLabel('Play').click()
  await page.waitForTimeout(450)
  const runningEnd=Number(await canvas.getAttribute('data-render-count'))
  expect(runningEnd-pausedEnd).toBeGreaterThanOrEqual(10)
  expect(runningEnd-pausedEnd).toBeLessThanOrEqual(45)
})

test('restarts the current map from its authored initial state',async({page})=>{
  await page.goto('/')
  const canvas=page.locator('canvas')
  const box=await canvas.boundingBox()
  if(!box)throw new Error('Factory canvas has no layout box')
  const tileSize=Math.floor(Math.min(box.width/9,box.height/7)*.94)
  const offsetX=(box.width-9*tileSize)/2,offsetY=(box.height-7*tileSize)/2
  const tile=(x:number,y:number)=>({x:box.x+offsetX+(x+.5)*tileSize,y:box.y+offsetY+(y+.5)*tileSize})

  const start=tile(1,3),end=tile(4,3)
  await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:3});await page.mouse.up()
  await expect(canvas).toHaveAttribute('data-belt-count','4')

  await page.getByLabel('Restart map').click()
  await expect(canvas).toHaveAttribute('data-belt-count','4')
  await page.getByLabel('Confirm restart').click()
  await expect(canvas).toHaveAttribute('data-belt-count','0')
  await expect(page.getByLabel('Play')).toBeVisible()
  await expect(page.getByText('0 / 5')).toBeVisible()
})
