const {chromium}=require('playwright')
const assert=require('node:assert/strict')
require('node:fs').mkdirSync('build',{recursive:true})
const dir=require('node:path').resolve('extension')
;(async()=>{
  const browser=await chromium.launchPersistentContext('',{
    channel:'chromium',headless:true,viewport:{width:940,height:780},
    args:['--disable-extensions-except='+dir,'--load-extension='+dir]
  })
  try {
    const worker=browser.serviceWorkers()[0]||await browser.waitForEvent('serviceworker')
    const url=new URL('welcome.html',worker.url()).href
    const page=await Promise.any(browser.pages().map(async p=>{await p.waitForURL(url,{timeout:6000});return p}).concat(
      browser.waitForEvent('page',{predicate:p=>p.url()===url,timeout:7000})))
    page.setDefaultTimeout(6000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(()=>{
      window.installed=false
      window.signed=false
      chrome.runtime.sendNativeMessage=async(_,data)=>{
        if(!window.installed)throw Error('Missing')
        if(data.type==='logout')window.signed=false
        return {signedIn:window.signed,plan:true}
      }
      chrome.runtime.connectNative=()=>{
        let deliver
        return {
          onMessage:{addListener:fn=>deliver=fn},onDisconnect:{addListener(){}},
          postMessage(){
            window.authorize=()=>{window.signed=true;deliver({signedIn:true})}
            window.deny=()=>deliver({error:'Permission declined.'})
          },disconnect(){}
        }
      }
    })
    await page.reload()
    await page.waitForSelector('#install')
    const shot=async name=>page.screenshot({path:'build/'+name+'.png'})
    await shot('install')
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}}))
    await page.click('#copySetup')
    assert.match(await page.evaluate(()=>window.copied),/^node \.\/bridge\.cjs --setup [a-p]{32}$/)
    await page.waitForSelector('#waiting')
    await page.click('#retry')
    await page.waitForSelector('#status')
    await page.evaluate(()=>window.installed=true)
    await page.waitForSelector('#connect')
    await shot('connect')
    await page.click('#login')
    await page.click('#cancel')
    assert.match(await page.innerText('#status'),/cancelled/)
    await page.click('#login')
    await page.evaluate(()=>window.deny())
    assert.match(await page.innerText('#status'),/declined/)
    await page.click('#login')
    await page.evaluate(()=>window.authorize())
    await page.waitForSelector('dialog[open]')
    await page.click('dialog button')
    await page.waitForSelector('#ready')
    await shot('ready')
    await page.setViewportSize({width:360,height:670})
    await page.emulateMedia({colorScheme:'dark'})
    await shot('small')
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
    await page.click('#logout')
    await page.waitForSelector('#connect')
    await page.click('#login')
    await page.evaluate(()=>window.authorize())
    await page.waitForSelector('#ready')
    assert.ok(await page.isHidden('dialog'))
    await browser.route('https://x.com/**',route=>route.fulfill({contentType:'text/html',body:'X fixture'}))
    const x=await browser.newPage()
    await x.goto('https://x.com/example/status/123')
    await page.bringToFront()
    await page.click('#start')
    await x.waitForFunction(()=>!document.hidden)
    assert.equal(browser.pages().filter(p=>p.url().startsWith('https://x.com/')).length,1)
    assert.deepEqual(errors,[])
    console.log('Welcome, detection, cancel, consent, reconnection and X handoff passed.')
  }finally{await browser.close()}
})()
