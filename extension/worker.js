chrome.runtime.onInstalled.addListener(async()=>{
  const tabs=await chrome.tabs.query({url:['https://x.com/*','https://www.x.com/*']})
  for(const tab of tabs){
    if(!tab.discarded)await chrome.scripting.executeScript({target:{tabId:tab.id},files:['bubble.js']}).catch(()=>{})
  }
})
chrome.action.onClicked.addListener(async tab=>{
  if(!/^https:\/\/(www\.)?x\.com\//.test(tab.url))return
  try{await chrome.tabs.sendMessage(tab.id,'toggle')}
  catch{await chrome.scripting.executeScript({target:{tabId:tab.id},files:['bubble.js']})
    await chrome.tabs.sendMessage(tab.id,'toggle')}
})
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(message==='owner')reply(sender.tab?.id)
})
chrome.tabs.onRemoved.addListener(async id=>{
  const keys=Object.keys(await chrome.storage.session.get(null))
  await chrome.storage.session.remove(keys.filter(k=>k===String(id)||k.startsWith(id+':')))
})
