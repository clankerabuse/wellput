// Run only against the separately registered --test installer. No real OAuth request.
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const dir=require('node:path').resolve('extension')
;(async()=>{
  const browser=await chromium.launchPersistentContext('',{
    channel:'chromium',headless:true,args:['--disable-extensions-except='+dir,'--load-extension='+dir]
  })
  try {
    const worker=browser.serviceWorkers()[0]||await browser.waitForEvent('serviceworker')
    const page=await browser.newPage()
    page.setDefaultTimeout(10000)
    await page.addInitScript(()=>{
      const send=chrome.runtime.sendNativeMessage.bind(chrome.runtime)
      const connect=chrome.runtime.connectNative.bind(chrome.runtime)
      chrome.runtime.sendNativeMessage=(_,msg)=>send('local.wellput.writertest',msg)
      chrome.runtime.connectNative=()=>connect('local.wellput.writertest')
      const create=chrome.windows.create.bind(chrome.windows)
      chrome.windows.create=opts=>{
        window.url=opts.url
        return create({...opts,url:'about:blank'})
      }
    })
    await page.goto(new URL('welcome.html',worker.url()).href)
    await page.waitForSelector('#connect')
    await page.click('#login')
    await page.waitForFunction(()=>!!window.url)
    const first=new URL(await page.evaluate(()=>window.url))
    await page.click('#cancel')
    await page.evaluate(()=>delete window.url)
    await page.click('#login')
    await page.waitForFunction(()=>!!window.url)
    const url=new URL(await page.evaluate(()=>window.url))
    assert.equal(url.searchParams.get('ext_agent_host_id'),first.searchParams.get('ext_agent_host_id'))
    assert.notEqual(url.searchParams.get('state'),first.searchParams.get('state'))
    await assert.rejects(fetch(first.searchParams.get('redirect_uri')), /fetch failed/)
    assert.equal(url.origin,'https://auth.openai.com')
    const q=url.searchParams
    assert.equal(q.get('client_id'),'dynamic_agent_client')
    assert.equal(q.get('agent_name_hint'),'Wellput')
    assert.match(q.get('ext_agent_host_id'),/^urn:uuid:/)
    const callback=new URL(q.get('redirect_uri'))
    assert.equal(callback.hostname,'127.0.0.1')
    callback.searchParams.set('error','access_denied')
    callback.searchParams.set('state','not-our-state')
    assert.equal((await fetch(callback)).status,400)
    callback.searchParams.set('state',q.get('state'))
    assert.equal((await fetch(callback)).status,200)
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('allow ChatGPT'))
    assert.equal(await page.isVisible('#login'),true)
    console.log('Installed native messaging, loopback state validation and denied consent passed.')
  } finally {await browser.close()}
})()
