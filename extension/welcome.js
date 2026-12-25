const $=id=>document.getElementById(id)
const defaultPlan=$('plan').textContent
const native='local.wellput.writer'
const call=type=>chrome.runtime.sendNativeMessage(native,{type}).catch(()=>null)
let shared=false
let current='checking', direct=false, pending=false, checking=false, timer, cancelLogin
const changed=()=>chrome.storage.local.set({connectionChange:crypto.randomUUID()})

function status(text=''){
  $('status').textContent=text
  $('status').hidden=!text
}
function show(step,message){
  current=step
  for(const section of document.querySelectorAll('section'))section.hidden=section.id!==step
  const index=['install','connect','ready'].indexOf(step)
  document.querySelectorAll('li').forEach((item,i)=>{
    item.classList.toggle('done',i<index)
    if(i===index)item.setAttribute('aria-current','step')
    else item.removeAttribute('aria-current')
  })
  status(message)
}
async function check(manual=false){
  if(pending||checking)return
  checking=true
  clearTimeout(timer)
  const result=await call('status')
  checking=false
  if(pending)return
  if(result===null||typeof result.signedIn!=='boolean'){
    if(current!=='install'||manual)show('install',result?.error||(manual?'Run the setup command in your terminal under this user account, then try again.':''))
    timer=setTimeout(()=>check(),$('waiting').hidden?5500:1800)
    return
  }
  shared=!!result.shared
  $('shared').hidden=!shared
  $('logout').textContent=shared?'Disconnect Wellput':'Sign out of Wellput'
  direct=!!result.plan
  $('usage').hidden=!direct
  $('plan').textContent=direct?defaultPlan:'Your existing Wellput helper uses your ChatGPT sign-in and Codex allowance.'
  if(shared){
    $('plan').textContent=result.disconnected?'Reconnect Wellput to your local Codex login.':'Run codex login in your terminal and choose ChatGPT, then return here.'
    $('login').firstChild.textContent=result.disconnected?'Reconnect Wellput ':'Check Codex login '
    $('authDetail').textContent='Your Codex credentials stay with the CLI.'
  }
  const next=result.signedIn?'ready':'connect'
  if(next!==current){
    const installed=current==='install'
    show(next)
    if(installed)await changed()
  }
}

// The native host owns the loopback listener, PKCE verifier and credentials.
// Chrome opens only the authorization page and receives a final status.
function login(){
  return new Promise(resolve=>{
    let tabId,finished=false
    const port=chrome.runtime.connectNative(native)
    function closed(id){if(id===tabId)cancelLogin()}
    function finish(result){
      if(finished)return
      finished=true
      chrome.tabs.onRemoved.removeListener(closed)
      port.disconnect()
      if(tabId!==undefined)chrome.tabs.remove(tabId).catch(()=>{})
      resolve(result)
    }
    cancelLogin=()=>finish({error:'Sign-in cancelled. You can try again anytime.'})
    chrome.tabs.onRemoved.addListener(closed)
    port.onDisconnect.addListener(()=>{
      void chrome.runtime.lastError
      finish(null)
    })
    port.onMessage.addListener(async message=>{
      if(!message.authorize)return finish(message)
      if(tabId!==undefined || typeof message.authorize!=='string' || !message.authorize.startsWith('https://auth.openai.com/api/accounts/authorize?'))
        return finish(null)
      try {
        const popup=await chrome.windows.create({url:message.authorize,type:'popup',width:560,height:760,focused:true})
        tabId=popup.tabs[0].id
        if(finished)chrome.tabs.remove(tabId).catch(()=>{})
      } catch {finish({error:'Couldn’t open the sign-in window. Try again.'})}
    })
    port.postMessage({type:'login'})
  })
}

async function setupCommand(os){
  const {local,hash,portable}=await (await fetch('setup.json')).json()
  const id=chrome.runtime.id
  const search='Get-ChildItem "$env:LOCALAPPDATA\\Google\\Chrome\\User Data\\*\\Extensions\\'+id+'\\*\\bridge.cjs" -File -ErrorAction SilentlyContinue'
  if(portable){
    const shell=os==='win'?'PowerShell':'Terminal'
    const instruction='Open '+shell+' in the unpacked extension folder containing bridge.cjs, then paste the command.'
    $('install').querySelector('p').textContent=instruction
    $('waiting').textContent=instruction+' This page updates automatically.'
    $('command').textContent="node ./bridge.cjs --setup "+id
    $('copySetup').disabled=false
    return
  }
  const win=os==='win'
  const escaped=win?local?.replace(/['\u2018-\u201b]/g,c=>"'"+c):local?.replaceAll("'","'\\''")
  $('command').textContent=local?"node '"+escaped+"' --setup "+id:"& { $f = "+search+" | Where-Object { (Get-FileHash -LiteralPath $_.FullName).Hash -eq '"+hash+"' } | Select-Object -First 1; if (!$f) { throw 'Wellput helper missing. Reload the extension.' }; node $f.FullName --setup "+id+" }"
  $('copySetup').disabled=false
}
$('copySetup').onclick=async()=>{
  try {
    await navigator.clipboard.writeText($('command').textContent)
    $('copySetup').textContent='Copied! Paste in your terminal'
    $('waiting').hidden=false
    check()
  } catch {
    $('instructions').open=true
    status('Select the command and copy it manually.')
  }
}
$('retry').onclick=()=>check(true)
$('cancel').onclick=()=>cancelLogin?.()
$('login').onclick=async()=>{
  if(pending)return
  pending=true
  $('login').disabled=true
  $('cancel').hidden=!direct
  status(shared?'Checking your Codex login…':'Finish signing in on OpenAI’s site. This page will update automatically.')
  const result=await (direct?login():call('login')).catch(()=>null)
  pending=false
  $('login').disabled=false
  $('cancel').hidden=true
  if(!result?.signedIn){
    status(result?.error||(shared?'Run codex login and choose ChatGPT, then check again.':'Sign-in didn’t finish. Try again.'))
    return
  }
  show('ready')
  await changed()
  if(direct && !(await chrome.storage.local.get('planConfirmed')).planConfirmed){
    document.querySelector('dialog').showModal()
    await chrome.storage.local.set({planConfirmed:true})
  }
}
$('logout').onclick=async()=>{
  pending=true
  $('logout').disabled=true
  const result=await call('logout')
  pending=false
  $('logout').disabled=false
  if(result?.signedIn!==false)return status(result?.error||'Couldn’t sign out. Please try again.')
  if(shared)await check()
  else show('connect',result.warning)
  await changed()
}
$('start').onclick=async()=>{
  const [tab]=await chrome.tabs.query({url:['https://x.com/*','https://www.x.com/*'],currentWindow:true})
  if(tab)await chrome.tabs.update(tab.id,{active:true})
  else await chrome.tabs.create({url:'https://x.com/home'})
}
chrome.runtime.getPlatformInfo().then(({os,arch})=>{
  if(!['win','mac','linux'].includes(os))return show('unsupported')
  setupCommand(os).catch(()=>status('Rebuild the extension to generate the setup command.'))
  if(os!=='win'){
    $('waiting').textContent='Open Terminal, paste the command and press Enter. This page updates automatically.'
    $('install').querySelector('p').textContent=$('install').querySelector('p').textContent.replace('PowerShell','Terminal')
  }
  window.addEventListener('focus',()=>check())
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&changes.connectionChange)check()
  })
  check()
})
