// Exercise the UI against fixed inputs, without sending text to Codex.
const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const os = require('node:os')
const dir = path.resolve('extension')
const scale = process.env.WELLPUT_SCREENSHOTS ? 2 : 1

;(async () => {
  const browser = await chromium.launchPersistentContext('', {
    channel:'chromium', headless:true, viewport:{width:1080, height:800},
    deviceScaleFactor:scale,
    args:['--force-device-scale-factor='+scale, '--disable-extensions-except='+dir, '--load-extension='+dir]
  })
  try {
    const page = browser.pages()[0]
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(5000)
    await browser.addInitScript(() => {
      if (location.protocol !== 'chrome-extension:') return
      window.calls = []
      let hasRetried = false
      chrome.runtime.sendNativeMessage = async (_, req) => {
        if (req.type === 'status' || req.type === 'logout') return {signedIn:false}
        if (req.type === 'login') return {signedIn:true}
        if (req.type === 'models' && !hasRetried) {
          hasRetried = true
          return {error:'Unavailable'}
        }
        if (req.type === 'models') return {models:[{
          id:'test', name:'Test model with a very long name', description:'Example model', standard:'medium',
          levels:[{effort:'low', description:'Quick responses'}, {effort:'medium', description:'More reasoning'}]
        }]}
        window.calls.push(req)
        return new Promise(resolve => { window.finish = resolve })
      }
    })
    await browser.route('https://x.com/**', route => route.fulfill({contentType:'text/html', body:`
      <style>
        body { margin:0; background:white; font:17px Arial }
        article, [contenteditable] { margin:18px; max-width:480px; padding:12px 0 }
      </style>
      <article><a href="/writer/status/123"><time>@writer</time></a>
        <div data-testid="tweetText">How can you tell if you really understand something?</div>
      </article>
      <div data-testid="tweetTextarea_0" contenteditable="true"></div>`}))
    await page.goto('https://x.com/writer/status/123')
    const box = page.locator('[contenteditable]')
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker')
    const toolbar = () => worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({active:true, currentWindow:true})
      await chrome.tabs.sendMessage(tab.id, 'toggle')
    })
    const [panel] = await Promise.all([page.waitForEvent('frameattached'), toolbar()])
    await panel.waitForSelector('#login:enabled')
    const frame = await panel.frameElement()
    const settle = () => frame.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
    await settle()
    assert.equal(await panel.isVisible('#message'),false)
    await panel.press('#login', 'Enter')
    const input = panel.locator('#message')
    const open = async () => {
      await page.keyboard.press('Alt+x')
      await panel.waitForSelector('#message:visible, #editor:visible')
      await settle()
    }
    const finish = async result => {
      await panel.waitForFunction(() => typeof window.finish === 'function')
      await panel.evaluate(data => {
        window.finish(data)
        delete window.finish
      }, result)
      await panel.waitForFunction(() => !document.body.classList.contains('busy'))
    }
    const show = async name => {
      const size = page.viewportSize()
      await panel.waitForFunction(({width, height}) => {
        const desired = ['header', '#content', '#controls'].reduce((total, selector) =>
          total + document.querySelector(selector).getBoundingClientRect().height, 0)
        return innerWidth === Math.min(width-20, 410) && innerHeight === Math.min(height-20, Math.ceil(desired))
      }, size)
      const rect = await panel.locator('body').boundingBox()
      const dimensions = await panel.evaluate(() => ({
        w:innerWidth, doc:document.documentElement.scrollWidth, h:innerHeight, full:document.documentElement.scrollHeight
      }))
      console.log(name, dimensions.w+'×'+dimensions.h)
      assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= size.width && rect.y + rect.height <= size.height)
      if (process.env.WELLPUT_SCREENSHOTS) {
        await page.mouse.move(0,0)
        const x = Math.max(0, rect.x-12), y = Math.max(0, rect.y-12)
        await page.screenshot({animations:'disabled', caret:'hide', path:path.join(os.tmpdir(), 'wellput-'+name+'.png'), clip:{
          x,y, width:Math.min(size.width-x, rect.width+24), height:Math.min(size.height-y, rect.height+24)
        }})
      }
      assert.equal(dimensions.w, dimensions.doc)
      assert.equal(dimensions.h, dimensions.full)
    }
    await panel.waitForSelector('#send:enabled')
    await panel.waitForFunction(() => document.querySelector('#target').textContent === 'Replying to @writer')
    await page.evaluate(() => history.pushState({}, '', '/home'))
    await panel.waitForSelector('#message', {state:'hidden'})
    await toolbar()
    assert.ok(await input.isHidden())
    await page.evaluate(() => history.pushState({}, '', '/writer/status/123?s=20'))
    await box.evaluate(el => el.remove())
    await open()
    await panel.waitForFunction(() => document.querySelector('#target').textContent === 'Replying to @writer' && !context.canInsert)
    assert.equal(await panel.evaluate(async () => (await inspect(true)).text), 'How can you tell if you really understand something?')
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
      '<div data-testid="tweetTextarea_0" contenteditable="true">Unrelated notes</div>'))
    assert.equal(await panel.evaluate(async () => (await inspect(true)).notes), '')
    await input.fill('Keep my prompt')
    await box.click()
    await panel.waitForFunction(() => context.canInsert, null, {timeout:3500})
    assert.ok(await input.isVisible())
    assert.equal(await input.inputValue(), 'Keep my prompt')
    assert.ok(await box.evaluate(el => el === document.activeElement))
    await input.fill('')
    await panel.click('#collapse')
    await input.waitFor({state:'hidden'})
    await page.emulateMedia({reducedMotion:'reduce'})
    await box.evaluate(el => el.replaceChildren())
    await box.focus()
    await open()
    await panel.waitForFunction(() => context.canInsert)
    assert.equal(await frame.evaluate(el => getComputedStyle(el).transitionDuration), '0s')
    await page.emulateMedia({reducedMotion:'no-preference'})
    assert.ok(await panel.evaluate(() => Array.isArray(window.calls)))
    await show('welcome')
    assert.ok(await input.evaluate(el => el === document.activeElement))
    await page.mouse.click(5,5)
    await box.click()
    await page.keyboard.type('Notes')
    assert.ok(await input.isVisible())
    assert.equal(await panel.evaluate(async () => (await inspect(true)).notes), 'Notes')
    await box.evaluate(el => el.replaceChildren())
    assert.ok(await panel.isHidden('#card'))
    const grammar = panel.getByRole('button', {name:'grammar/spelling'})
    assert.equal(await grammar.getAttribute('title'), 'grammar/spelling')
    assert.equal(await grammar.innerText(), '')
    await grammar.click()
    await panel.waitForSelector('#notice')
    assert.match(await panel.innerText('#error'), /Add text/)
    assert.equal(await panel.evaluate(() => window.calls.length), 0)
    await panel.click('#dismiss')
    await panel.click('#send')
    await panel.waitForSelector('#notice')
    await show('error')
    await panel.click('#dismiss')
    await input.fill('I think the best test is teaching a beginner.')
    await input.press('Shift+Enter')
    assert.equal(await input.inputValue(), 'I think the best test is teaching a beginner.\n')
    await input.press('Enter')
    await panel.waitForFunction(() => window.calls.length === 1)
    await show('thinking')
    await panel.press('#message','Escape')
    await panel.waitForSelector('#message', {state:'hidden'})
    const draft = 'Try teaching it to a beginner. An expert can fill in the gaps in your explanation without realizing it. A beginner will ask you how you got from one step to the next.'
    await finish({draft, action:'draft', note:'The contrast works best when you end on the beginner’s question.', challenge:'Test the beginner claim', angle:'Explore expert blind spots'})
    await open()
    await panel.waitForSelector('#insert:enabled')
    await show('draft')
    await panel.press('#challenge', 'Enter')
    await finish({action:'discuss', note:'A good teacher can make a mistake sound convincing. Would the stronger claim be that a beginner’s questions reveal gaps an expert might miss?', challenge:'Test the teaching assumption', angle:'Explore expert blind spots'})
    await show('discussion')
    await panel.click('#history')
    await show('history')
    await panel.click('#thread button')
    assert.equal(await panel.innerText('#draft'), draft)
    await panel.click('#edit')
    const edited = 'In my experience, the best test is a beginner asking “why?”'
    await panel.fill('#editor', edited)
    await show('edit')
    await panel.press('#editor','Escape')
    await panel.waitForSelector('#editor', {state:'hidden'})
    await open()
    assert.equal(await panel.inputValue('#editor'), edited)
    await panel.press('#editor','Control+Enter')
    assert.equal(await panel.innerText('#draft'), edited)
    assert.equal(await panel.innerText('#version'), '2 / 2')
    await show('edited')
    await panel.click('#back')
    assert.equal(await panel.innerText('#draft'), draft)
    await show('back')
    await panel.click('[value="140"]')
    assert.ok(await panel.isDisabled('#insert'))
    await show('over')
    await panel.click('#next')
    assert.ok(await panel.isEnabled('#insert'))
    assert.equal(await box.innerText(), '')
    await panel.click('#edit')
    await panel.fill('#editor', 'This should not be saved.')
    await panel.click('#cancelEdit')
    assert.equal(await panel.innerText('#draft'), edited)
    await panel.click('#back')
    await panel.waitForSelector('#excess:visible')
    await settle()
    await panel.click('[value="280"]')
    await panel.waitForSelector('#excess', {state:'hidden'})
    await page.evaluate(() => document.body.style.background = '#15202b')
    await panel.waitForSelector('html[data-theme=dim]')
    await show('dim')
    await page.evaluate(() => document.body.style.background = 'black')
    await panel.waitForSelector('html[data-theme=dark]')
    await show('dark')
    await panel.click('#reset')
    await show('clear')
    await panel.click('#clear')
    await show('dark-welcome')
    const checkGrammar = async text => {
      await grammar.click()
      await panel.waitForFunction(() => typeof window.finish === 'function')
      assert.ok(await grammar.isDisabled())
      const {model, effort, ...request} = await panel.evaluate(() => window.calls.at(-1))
      assert.deepEqual(request, {mode:'grammar', draft:text})
    }
    const original = 'Ngl, y’all are gonna love teh update.'
    const corrected = original.replace('teh', 'the')
    await box.evaluate((el, text) => el.textContent = text, original)
    await page.locator('article').evaluate(el => el.insertAdjacentHTML('beforeend',
      '<button data-testid="tweet-text-show-more-link">More</button>'))
    await checkGrammar(original)
    await finish({action:'draft', draft:corrected, note:'Checked grammar and spelling.'})
    assert.equal(await panel.innerText('#draft'), corrected)
    assert.equal(await box.innerText(), original)
    await show('grammar')
    await checkGrammar(corrected)
    await finish({action:'draft', draft:corrected, note:'No changes needed.'})
    assert.equal(await panel.innerText('#version'), '1 / 1')
    assert.equal(await panel.innerText('#note'), 'No changes needed.')
    await panel.click('[value="140"]')
    await input.fill(draft.replace('beginner', 'begginer'))
    await checkGrammar(await input.inputValue())
    await finish({action:'draft', draft, note:'Checked grammar and spelling.'})
    assert.equal(await panel.innerText('#draft'), draft)
    assert.equal(await panel.innerText('#version'), '2 / 2')
    assert.ok(await panel.isVisible('#excess'))
    assert.ok(await panel.isDisabled('#insert'))
    await panel.click('#back')
    assert.equal(await panel.innerText('#draft'), corrected)
    assert.equal(await box.innerText(), original)
    await page.locator('[data-testid="tweet-text-show-more-link"]').evaluate(el => el.remove())
    await box.evaluate(el => el.replaceChildren())
    await panel.click('#reset')
    await panel.click('#clear')
    await page.setViewportSize({width:340,height:535})
    await show('narrow')
    await panel.click('#picker')
    await panel.click('#retryModels')
    await panel.selectOption('#model', 'test')
    await show('models')
    await panel.press('#effort', 'Escape')
    await panel.fill('#message','Give me an example')
    await panel.click('#send')
    await finish({action:'draft', draft, note:'What if the listener is an expert?', challenge:'Test the teaching assumption', angle:'Explore expert blind spots'})
    await panel.click('#challenge')
    await finish({action:'discuss', note:'What makes an expert a better judge of understanding?', challenge:'Test the teaching assumption', angle:'Explore expert blind spots'})
    await show('small-draft')
    await page.setViewportSize({width:320,height:410})
    await show('compact')
    assert.ok(await grammar.locator('svg').isVisible())
    await panel.click('[value="25000"]')
    await input.fill('A longer example\n'.repeat(12))
    await show('multiline')
    await input.press('Enter')
    await finish({action:'draft', draft:draft.repeat(12), note:'Here is another angle.'})
    await show('long')
    await panel.click('#edit')
    await show('small-edit')
    assert.ok(await panel.evaluate(() => document.querySelector('#saveEdit').getBoundingClientRect().bottom <= innerHeight))
    await panel.click('#cancelEdit')
    await panel.click('#history')
    await show('small-history')
    await panel.press('#history', 'Escape')
    assert.ok(await panel.isHidden('#thread'))
    await panel.fill('#message','Keep this if the request fails')
    await panel.click('#send')
    await finish({error:'Could not finish. Please try again.'})
    await show('small-error')
    assert.equal(await input.inputValue(),'Keep this if the request fails')
    assert.ok(await panel.isVisible('#error'))
    await panel.click('#collapse')
    await page.setViewportSize({width:1080,height:800})
    await page.evaluate(() => history.pushState({}, '', '/home'))
    const clickToggle = async (editor, label) => {
      await editor.focus()
      const rect = await editor.boundingBox()
      await page.mouse.click(rect.x + rect.width + 28, rect.y + 18)
      await panel.waitForFunction(text => document.querySelector('#target').textContent === text, label)
      await panel.waitForSelector('#send:enabled')
      await settle()
    }
    await box.blur()
    await box.fill('My standalone idea')
    await clickToggle(box, 'New post')
    await panel.click('#send')
    await finish({action:'draft', draft:'A standalone post.', note:'Done.'})
    const post = await panel.evaluate(() => window.calls.at(-1))
    assert.equal(post.kind,'post')
    assert.equal(post.original,'My standalone idea')
    assert.equal(post.source,undefined)
    await panel.click('#insert')
    await input.waitFor({state:'hidden'})
    assert.equal(await box.innerText(),'A standalone post.')
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `
      <div role="dialog">
        <div data-testid="tweetTextarea_0" contenteditable="true"></div>
        <div role="link"><div data-testid="User-Name">Author @other</div>
          <div data-testid="tweetText">A different idea</div></div>
      </div>`))
    const quote = page.locator('[role=dialog] [contenteditable]')
    await clickToggle(quote, 'Quoting @other')
    assert.equal(await panel.innerText('#draft'),'')
    await input.fill('Add my perspective')
    await panel.click('#send')
    await finish({action:'draft',draft:'My commentary.',note:'Done.'})
    const request = await panel.evaluate(() => window.calls.at(-1))
    assert.equal(request.kind,'quote')
    assert.deepEqual(request.source,{author:'@other',text:'A different idea'})
    await panel.click('#insert')
    await input.waitFor({state:'hidden'})
    assert.equal(await quote.innerText(),'My commentary.')
    assert.equal(await page.locator('[role=link]').innerText(), 'Author @other\nA different idea')
    await page.evaluate(() => {
      history.pushState({}, '', '/writer/status/123')
      document.querySelector('[role=dialog]').innerHTML =
        '<div data-testid="tweetTextarea_0"><div contenteditable="true"></div></div>'
    })
    await clickToggle(quote, 'New post')
    assert.equal(await panel.innerText('#draft'),'')
    assert.equal(await panel.evaluate(async () => (await inspect(true)).text), undefined)
    await panel.click('#picker')
    await panel.click('#logout')
    await panel.waitForSelector('#login:enabled')
    assert.equal(await panel.isVisible('#message'),false)
    assert.deepEqual(errors,[])
  } finally {
    await browser.close()
  }
})()



