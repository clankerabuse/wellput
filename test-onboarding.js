const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {chromium}=require('playwright')
const auto=process.argv.includes('--auto')
const root=fs.mkdtempSync(path.resolve('build/onboarding-'))
const dir=path.join(root,'extension')
const name='local.wellput.test_'+require('node:crypto').randomBytes(6).toString('hex')
const bridge=path.join(root,'Bridge')
const reg='HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\'+name
const run=(...args)=>execFileSync('reg.exe',args,{encoding:'utf8',stdio:'pipe',windowsHide:true})
fs.cpSync('dist/Wellput-local',dir,{recursive:true})
const manifest=require(path.join(dir,'manifest.json'))
delete manifest.key
fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest))
for(const file of ['welcome.js','panel.js','bridge.cjs']){
  const dest=path.join(dir,file)
  let code=fs.readFileSync(dest,'utf8')
  assert.ok(code.includes('local.wellput.writer'))
  code=code.replaceAll('local.wellput.writer',name)
  if(file==='bridge.cjs'){
    const original='path2.join(process.env.LOCALAPPDATA, "Wellput", "Bridge")'
    assert.ok(code.includes(original))
    code=code.replace(original,()=>JSON.stringify(bridge))
  }
  fs.writeFileSync(dest,code)
}
const script=path.join(dir,'bridge.cjs')
fs.writeFileSync(path.join(dir,'setup.json'),JSON.stringify({local:script}))
;(async()=>{
  const b=await chromium.launchPersistentContext('',{channel:'chromium',headless:auto,viewport:null,
    args:['--disable-extensions-except='+dir,'--load-extension='+dir]})
  try{
    let page
    for(let i=0;i<100&&!page;i++){
      page=b.pages().find(p=>p.url().endsWith('/welcome.html'))
      if(!page)await new Promise(r=>setTimeout(r,100))
    }
    assert.ok(page)
    await page.waitForSelector('#copySetup:enabled',{timeout:10000})
    await page.bringToFront()
    const id=new URL(page.url()).host
    assert.notEqual(id,'dfialnhcenlifjccooncpcobekjkfijb')
    const line=await page.textContent('#command')
    assert.equal(line,"node '"+script.replaceAll("'","''")+"' --setup "+id)
    console.log('Fresh onboarding ready:',name)
    if(!auto){await b.waitForEvent('close',{timeout:0});return}
    execFileSync('powershell.exe',['-NoProfile','-Command',line],{windowsHide:true,stdio:'inherit'})
    await page.waitForSelector('#ready',{timeout:15000})
    assert.ok(await page.isVisible('#shared'))
    await page.reload()
    await page.waitForSelector('#ready',{timeout:10000})
    console.log('Existing login detected and retained after reload')
  }finally{
    await b.close()
    let registered=false
    try{registered=run('query',reg,'/ve').includes(path.join(bridge,'native.json'))}catch{}
    if(registered)run('delete',reg,'/f')
    fs.rmSync(root,{recursive:true,force:true,maxRetries:4})
  }
})()
