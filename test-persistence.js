// Navigations in a real extension tab with local X fixtures. No live posts.
const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const dir = require('node:path').resolve('extension')

;(async () => {
  const browser = await chromium.launchPersistentContext('', {
    channel:'chromium', headless:true,
    args:['--disable-extensions-except='+dir, '--load-extension='+dir]
  })
  try {
    await browser.addInitScript(() => {
      if (location.protocol !== 'chrome-extension:') return
      chrome.runtime.sendNativeMessage = async (_, request) => {
        if (request.type === 'status') return {signedIn:true}
        if (request.type === 'models') return {models:[]}
        if (request.mode === 'grammar') return {action:'draft', draft:'Fixed text.', note:'Checked.'}
        throw Error('Unexpected request')
      }
    })
    await browser.route('https://x.com/**', route => route.fulfill({contentType:'text/html', body:`
      <style>[contenteditable]{width:400px;padding:12px}</style>
      <section data-testid="tweetComposer">
        <div data-testid="tweetTextarea_0" contenteditable="true">Fix this</div>
        <button data-testid="tweetButtonInline"><span>Reply</span></button>
      </section>
      <div role="dialog"><button data-testid="tweetButton">Post</button></div>
      <button id="other">Other action</button>`}))
    const page = browser.pages()[0]
    page.setDefaultTimeout(5000)
    await page.emulateMedia({reducedMotion:'reduce'})
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    const url = 'https://x.com/writer/status/123'
    const editor = page.locator('[contenteditable]')
    const inline = page.locator('[data-testid=tweetButtonInline]')
    const navigate = path => page.evaluate(p => history.pushState({}, '', p), path)
    const visible = async (expected, message) => {
      await page.waitForFunction(() => document.readyState === 'complete')
      const frame = page.frames().find(f => f.url().endsWith('/panel.html')) ||
        await page.waitForEvent('framenavigated', f => f.url().endsWith('/panel.html'))
      await frame.waitForFunction(([name, text]) =>
        document.querySelector('#target').textContent === name &&
        document.querySelector('#message').value === text &&
        !document.querySelector('#message').disabled, [expected, message])
      await frame.waitForSelector('#message:visible')
      const handle = await frame.frameElement()
      await page.waitForFunction(el => el.classList.contains('loaded') && !el.hidden, handle)
      await handle.waitForElementState('stable')
      return frame
    }
    const hidden = async frame => {
      await frame.waitForSelector('#message', {state:'hidden'})
    }
    await page.goto(url)
    await page.bringToFront()
    await editor.focus()
    await page.keyboard.press('Alt+x')
    let panel = await visible('Replying to @writer', '')
    await panel.click('#grammar')
    await panel.waitForSelector('#undo:enabled')
    assert.ok(await panel.isHidden('#card'))
    assert.equal(await editor.innerText(), 'Fixed text.')
    assert.ok(await editor.evaluate(el => document.activeElement === el))
    const header = await panel.locator('header').boundingBox()
    await page.mouse.move(header.x + 24, header.y + 20)
    await page.mouse.down()
    await page.mouse.move(header.x + 95, header.y + 74, {steps:6})
    await page.mouse.up()
    const moved = await panel.locator('header').boundingBox()
    assert.ok(moved.x > header.x + 30)
    await panel.fill('#message', 'A private follow-up')
    await page.click('#other')
    await page.click('[data-testid=tweetButton]')
    await inline.evaluate(el => el.setAttribute('aria-disabled', 'true'))
    await inline.evaluate(el => el.click())
    assert.ok(await panel.isVisible('#message'))
    await inline.evaluate(el => el.removeAttribute('aria-disabled'))

    // Other tabs have independent session keys, even at the same URL.
    const other = await browser.newPage()
    await other.goto(url)
    await other.bringToFront()
    await other.waitForTimeout(700)
    assert.equal(other.frames().length, 1)
    await page.bringToFront()
    await visible('Replying to @writer', 'A private follow-up')
    await other.close()

    // Two open panels in a single-page app should restore independently.
    await navigate('/other/status/456')
    await hidden(panel)
    await editor.focus()
    await page.keyboard.press('Alt+x')
    await visible('Replying to @other', '')
    assert.equal(await panel.innerText('#draft'), '')
    await panel.fill('#message', 'Second conversation')
    await navigate('/explore')
    await hidden(panel)
    await page.goBack()
    await visible('Replying to @other', 'Second conversation')
    await panel.click('#collapse')
    await hidden(panel)
    await page.goBack()
    await visible('Replying to @writer', 'A private follow-up')
    assert.equal(await panel.innerText('#draft'), 'Fixed text.')
    await page.goForward()
    await page.waitForTimeout(750)
    await hidden(panel)

    // Full document navigation recreates the iframe and editor.
    await page.goto(url)
    panel = await visible('Replying to @writer', 'A private follow-up')
    assert.deepEqual(await panel.locator('header').boundingBox(), moved)
    await panel.waitForSelector('#versions:enabled')
    assert.ok(await panel.isHidden('#undo'))
    assert.equal(await panel.innerText('#sourceLabel'), 'Using your X edits')
    assert.equal(await panel.innerText('#draft'), 'Fixed text.')
    assert.equal(await editor.innerText(), 'Fix this')
    await inline.locator('span').click()
    await hidden(panel)
    await navigate('/home')
    await page.goBack()
    await page.waitForTimeout(750)
    await hidden(panel)

    // Home can remount the composer before returning to the same draft.
    await navigate('/home')
    await editor.focus()
    await page.keyboard.press('Alt+x')
    await visible('New post', '')
    await panel.fill('#message', 'My standalone idea')
    await navigate('/explore')
    await hidden(panel)
    await editor.evaluate(el => el.replaceWith(el.cloneNode(false)))
    await page.goBack()
    await visible('New post', 'My standalone idea')
    await inline.click()
    await hidden(panel)

    await navigate('/compose/post')
    await page.locator('[role=dialog]').evaluate(dialog => {
      dialog.insertAdjacentHTML('afterbegin', '<div data-testid="tweetTextarea_0" contenteditable="true">A quote</div>' +
        '<div data-testid="quoteTweet"><a href="/example/status/789">Source</a></div>')
    })
    const quote = page.locator('[role=dialog] [contenteditable]')
    await quote.focus()
    await page.keyboard.press('Alt+x')
    await visible('Quoting @example', '')
    await panel.fill('#message', 'My quote')
    await navigate('/home')
    await hidden(panel)
    await quote.evaluate(el => el.replaceWith(el.cloneNode(true)))
    await page.goBack()
    await visible('Quoting @example', 'My quote')
    await inline.click()
    assert.ok(await panel.isVisible('#message'))
    await page.click('[data-testid=tweetButton]')
    await hidden(panel)
    assert.deepEqual(errors, [])
    console.log('Panel persistence and submit controls passed')
  } finally {
    await browser.close()
  }
})()
