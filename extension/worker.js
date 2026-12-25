chrome.runtime.onInstalled.addListener(async({reason})=>{
  if(reason==='install')await chrome.runtime.openOptionsPage()
  const tabs=await chrome.tabs.query({url:['https://x.com/*','https://www.x.com/*']})
  for(const tab of tabs){
    if(!tab.discarded)await chrome.scripting.executeScript({target:{tabId:tab.id},files:['bubble.js']}).catch(()=>{})
  }
})
chrome.action.onClicked.addListener(async tab=>{
  if(!/^https:\/\/(www\.)?x\.com\//.test(tab.url))return chrome.runtime.openOptionsPage()
  try{await chrome.tabs.sendMessage(tab.id,'toggle')}
  catch{await chrome.scripting.executeScript({target:{tabId:tab.id},files:['bubble.js']})
    await chrome.tabs.sendMessage(tab.id,'toggle')}
})
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(message==='owner')reply(sender.tab?.id)
  // Only the owning tab can look up its open panels. Keep session storage
  // private to the extension, including when X loads a new document.
  if(message?.type==='wellput-panel' && sender.tab) {
    const key=sender.tab.id+':open:'+message.page
    if('panel' in message) {
      if(message.panel)chrome.storage.session.set({[key]:message.panel})
      else chrome.storage.session.remove(key)
    } else {
      chrome.storage.session.get(key).then(data=>reply(data[key]||null))
      return true
    }
  }
})
chrome.tabs.onRemoved.addListener(async id=>{
  const keys=Object.keys(await chrome.storage.session.get(null))
  await chrome.storage.session.remove(keys.filter(k=>k===String(id)||k.startsWith(id+':')))
})
