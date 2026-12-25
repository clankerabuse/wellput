const $ = id => document.getElementById(id)
const floating = window !== parent
const parentOrigin = floating ? location.ancestorOrigins[0] : null
const trustedParent = ['https://x.com','https://www.x.com'].includes(parentOrigin)
function notifyParent(data) {
  if (trustedParent) parent.postMessage(data, parentOrigin)
}
const owner = floating ? chrome.runtime.sendMessage('owner') : null
const main = document.querySelector('main')
const header = document.querySelector('header')
const form = document.querySelector('form')
const format = n => n.toLocaleString('en-US')
let key, context, state, busy = false, applying = false, suspended = false, epoch = 0
const fresh = () => ({limit:280, turns:[], versions:[], index:-1, message:''})
const save = () => chrome.storage.session.set({[key]:state})
const current = () => state.versions[state.index]
const editing = () => state.edit !== undefined
const inX = () => !!context?.canInsert
const xText = () => context?.notes || ''
const changedInX = () => inX() && state.lastNotes !== undefined && xText() !== (state.applied ?? state.lastNotes)
const previewing = () => !!current() && (!inX() || state.review || editing())

function focusInput() {
  if (context && !busy && !document.hidden) {
    $(editing() ? 'editor' : 'message').focus({preventScroll:true})
  }
}
function minimize() {
  if (floating) notifyParent('collapse')
}
$('collapse').hidden = !floating
function sizeFrame() {
  // The first height message reveals the bubble. Wait for the session check.
  if (!state || suspended || connected === undefined) return
  const content = [header, $('account'), $('content'), $('controls')].reduce((sum, el) => sum + el.getBoundingClientRect().height, 0)
  // The model menu can be taller than the entire empty composer.
  const height = Math.max(content, $('models').getBoundingClientRect().bottom + 12)
  notifyParent({height:Math.ceil(height), target:context?.id})
}
if (floating) {
  document.documentElement.classList.add('floating')
  header.title = 'Drag to move Wellput'
  $('collapse').onclick = minimize
  header.onpointerdown = e => {
    if (e.button || e.target.closest('button')) return
    notifyParent({drag:{x:e.screenX, y:e.screenY}})
  }
  // Measure the contents, not the constrained scrollport. This lets the frame
  // shrink again after a long answer, even when the host window is small.
  const parts = [header, $('account'), $('content'), $('controls'), $('models')]
  const resize = new ResizeObserver(sizeFrame)
  parts.forEach(part => resize.observe(part, {box:'border-box'}))
}

// Show a subtle edge only when there is more content below the fold.
function updateScrollEdge() {
  main.classList.toggle('more', main.scrollTop + main.clientHeight < main.scrollHeight - 1)
}
main.addEventListener('scroll', updateScrollEdge, {passive:true})
const scrollResize = new ResizeObserver(updateScrollEdge)
scrollResize.observe(main)
scrollResize.observe($('content'))

document.addEventListener('keydown', e => {
  if (e.isComposing || document.querySelector('dialog[open]') || $('models').matches(':popover-open')) return
  if (e.altKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyX' && floating) {
    e.preventDefault()
    if (!e.repeat) minimize()
  }
  if (e.key === 'Escape') {
    if (!$('ideas').hidden) toggleIdeas(false)
    else if (!$('thread').hidden) closeThread()
    else if (inX() && state.review && !editing()) $('versions').click()
    else minimize()
  }
})
function showError(message = '') {
  $('notice').hidden = !message
  $('error').textContent = message
  $('usageError').hidden=true
}
$('dismiss').onclick = () => { showError(); focusInput() }

let models=[],catalogError=''
const selected=()=>models.find(m=>m.id===$('model').value)
const preference=()=>({model:$('model').value,effort:selected()?.levels[$('effort').value]?.effort})
function showLevel(){
  const model=selected()
  const level=model?.levels[$('effort').value]
  $('reasoning').hidden=!level
  if(!level)return
  const name=level.effort==='xhigh'?'Extra high':level.effort[0].toUpperCase()+level.effort.slice(1)
  $('level').textContent=name+(level.effort===model.standard?' (default)':'')
  $('effort').setAttribute('aria-valuetext',$('level').textContent)
  $('hint').textContent=level.description
  $('effort').disabled=model.levels.length<2
}
function showModel(effort){
  const model=selected()
  $('modelName').textContent=model?.name||'ChatGPT'
  $('picker').title='Choose model · '+$('modelName').textContent
  $('description').textContent=catalogError||model?.description||'Use the default ChatGPT model and reasoning level.'
  if(model){
    $('effort').max=Math.max(0,model.levels.length-1)
    $('effort').value=Math.max(0,model.levels.findIndex(l=>l.effort===(effort||model.standard)))
  }
  showLevel()
}
async function loadModels() {
  $('retryModels').hidden = true
  $('model').disabled = true
  $('description').textContent = 'Loading models…'
  const {choice}=await chrome.storage.local.get('choice')
  if(choice?.model)$('modelName').textContent='Loading…'
  const result=await chrome.runtime.sendNativeMessage('local.wellput.writer',{type:'models'}).catch(()=>null)
  if(!connected)return
  if(result?.signedIn===false)return authenticate('status')
  models=result?.models||[]
  catalogError = models.length ? '' : result?.error || 'Couldn’t load models. Try again.'
  $('retryModels').hidden = !!models.length
  $('model').disabled = !models.length
  $('model').replaceChildren(new Option('Default',''))
  for(const model of models)$('model').add(new Option(model.name,model.id))
  if(models.some(m=>m.id===choice?.model))$('model').value=choice.model
  showModel(choice?.effort)
  $('picker').disabled=false
}
let ready
let shared=false
let connected, signing=false, direct=false, ownChange
const accountNote=$('account').querySelector('small')
async function authenticate(type) {
  if(signing)return
  signing=true
  const button=$('login'), status=$('authStatus')
  button.disabled=$('logout').disabled=true
  if(type==='login')status.textContent='Finish signing in with OpenAI in your browser.'
  const result=await chrome.runtime.sendNativeMessage('local.wellput.writer',{type}).catch(()=>null)
  signing=false
  button.disabled=$('logout').disabled=false
  if(type==='logout' && result?.signedIn!==false){
    $('models').hidePopover()
    showError('Couldn’t sign out of Wellput. Try again.')
    return
  }
  if(type==='status'){direct=!!result?.plan;shared=!!result?.shared}
  $('logout').textContent=shared?'Disconnect Wellput':'Sign out of Wellput'
  connected=result?.signedIn===true
  $('account').hidden=connected
  $('planLabel').hidden=$('usage').hidden=!direct
  document.body.classList.toggle('locked',!connected)
  if(connected){
    ready=loadModels()
    if(state)focusInput()
  } else {
    $('models').hidePopover()
    const missing=result?.signedIn!==false
    $('welcomeTitle').textContent=missing?'Finish setting up Wellput':'Connect ChatGPT'
    $('sharing').textContent=missing?'Run one terminal command to connect your local Codex CLI.':direct?
      'Writing uses your ChatGPT plan or credits. Wellput sends your draft, instructions, source post and recent conversation to OpenAI.':
      'Requests use your Codex allowance and share the post, notes, draft and recent conversation with Codex.'
    accountNote.textContent=missing?'Requires Node.js 20+ and Codex CLI.':direct?'Wellput never publishes for you.':'Your desktop Codex session stays separate.'
    button.firstChild.textContent=missing?'Open setup ':'Sign in with ChatGPT '
    button.onclick=missing||direct?()=>chrome.runtime.openOptionsPage():()=>authenticate('login')
    status.textContent=result?.error||result?.warning||(missing?'':type==='login'?'Sign-in didn’t finish. Please try again.':'Sign in on OpenAI’s site in your browser.')
    if(shared){
      accountNote.textContent='Disconnecting Wellput keeps Codex signed in.'
      button.firstChild.textContent=result.disconnected?'Reconnect Wellput ':'Check Codex login '
      status.textContent=result.disconnected?'Use your local Codex session.':'Run codex login in your terminal and sign in with ChatGPT.'
    }
    button.focus({preventScroll:true})
  }
  if(type!=='status'){
    ownChange=crypto.randomUUID()
    await chrome.storage.local.set({connectionChange:ownChange})
  }
  if(floating)sizeFrame()
}
$('logout').onclick=()=>{if(!busy)authenticate('logout')}
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local'&&changes.connectionChange&&changes.connectionChange.newValue!==ownChange)authenticate('status')
})
authenticate('status')
$('retryModels').onclick = () => { ready = loadModels() }
$('model').onchange=()=>{showModel();chrome.storage.local.set({choice:preference()})}
$('effort').oninput=()=>{showLevel();chrome.storage.local.set({choice:preference()})}

function renderThread() {
  const thread = $('thread')
  thread.replaceChildren()
  for (const turn of state.turns) {
    const user = [turn.replyNotes, turn.user].filter(Boolean).join('\n\n')
    for (const [name, message] of [['You', user], ['Wellput', turn.assistant]]) {
      if (!message) continue
      const line = document.createElement('p')
      if (name === 'You') line.className = 'mine'
      const label = document.createElement('b')
      label.textContent = name
      const text = document.createElement('span')
      text.dir = 'auto'
      text.textContent = message
      line.append(label, text)
      thread.append(line)
      if (name !== 'Wellput' || turn.action !== 'draft' || !turn.versionId) continue
      const index = state.versions.findIndex(v => v.id === turn.versionId)
      if (index < 0) continue
      const link = document.createElement('button')
      link.textContent = 'View draft ' + (index + 1)
      link.disabled = busy
      link.onclick = () => selectVersion(index)
      line.append(link)
    }
  }
  requestAnimationFrame(() => { main.scrollTop = main.scrollHeight })
}
function toggleThread(show) {
  $('ideas').hidden = true
  $('thread').hidden = !show
  $('return').hidden = !show
  $('history').setAttribute('aria-expanded', String(show))
  $('history').title = show ? 'Close conversation (Esc)' : 'Conversation'
  if (!show) main.scrollTop = 0
}
function closeThread() {
  toggleThread(false)
  render()
  focusInput()
}
$('return').onclick = closeThread
$('history').onclick = () => {
  if (!$('thread').hidden) return closeThread()
  toggleThread(true)
  render()
}

// These cues run locally. Only a click or send passes text to the ChatGPT service.
const cues=[
  [/\b(shorter|shorten|concise|trim|cut|tighten|too long|brief)\b/i,'Find what to cut','Keep the core point'],
  [/\b(harsh|aggressive|rude|softer|soften|polite|kinder|gentler|hostile)\b/i,'Flag harsh wording','Find common ground'],
  [/\b(punchier|bolder|sharper|stronger|more direct|blunt)\b/i,'Spot weak phrasing','Find a sharper opening'],
  [/\b(disagree|wrong|push back|don[’']t agree|counterpoint|but|however)\b/i,'Test my objection','Find common ground'],
  [/\b(agree|exactly|spot on|build on)\b/i,'Find the caveat','Extend their point'],
  [/\b(example|story|experience|happened|anecdote)\b/i,'Check the connection','Find the telling detail'],
  [/\b(evidence|data|proof|source|stats|prove)\b/i,'Flag unsupported claims','Identify useful evidence'],
  [/\b(funny|funnier|joke|witty|humor|sarcasm)\b/i,'Check how it lands','Explore a playful twist'],
  [/\b(maybe|unsure|not sure|wonder|what if)\b/i,'Test my assumption','Explore both sides'],
  [/\?|^(why|how|what|could|should|is|can)\b/i,'Check the premise','Sharpen the question']
]
function renderIdeas(){
  const message=state.message.trim() || (changedInX() ? xText().trim() : '')
  const cue=message && cues.find(([pattern])=>pattern.test(message))
  const prior=changedInX() ? undefined : current()||state.turns.at(-1)
  const labels=cue?cue.slice(1):message && !prior?.challenge
    ? ['Test my point','Find my main idea']
    : [prior?.challenge,prior?.angle]
  const buttons=[$('challenge'),$('angles')]
  const defaults=['Push back','Explore angles']
  const requests=['What’s the strongest fair objection to my take? Help me test it.','Suggest two distinct angles grounded in this post. Which would you pursue and why?']
  buttons.forEach((button,i)=>{
    const label=labels[i]?.trim()
    const valid=label && label.length<=40 && (!i || label!==buttons[0].lastElementChild.textContent)
    button.lastElementChild.textContent=valid?label:defaults[i]
    const prompt=valid?label:requests[i]
    button.title='Discuss without changing the draft · '+prompt
    button.onclick=()=>send('discuss',prompt)
  })
}

function toggleIdeas(show) {
  $('ideas').hidden = !show
  render()
  if (show) requestAnimationFrame(() => { main.scrollTop = main.scrollHeight })
  else focusInput()
}
$('ideasToggle').onclick = () => toggleIdeas($('ideas').hidden)

function renderCount() {
  const text = editing() ? state.edit : previewing() ? current().draft : xText()
  const n = weights.count(text.trim())
  const extra = n - state.limit
  const counted = n > 0 || !!current()
  $('ring').toggleAttribute('hidden', !counted)
  $('meter').textContent = counted ? format(n) + ' / ' + format(state.limit) : format(state.limit) + ' chars'
  $('count').title = counted ? format(Math.abs(extra)) + (extra > 0 ? ' over the limit' : ' weighted characters left') : 'Draft length'
  $('count').classList.toggle('over', extra > 0)
  $('count').classList.toggle('near', extra <= 0 && n >= state.limit * .9)
  $('progress').style.strokeDasharray = Math.min(100, 100*n/state.limit) + ' 100'
  $('excess').hidden = extra <= 0
  $('excess').textContent = extra > 0 ? format(extra) + ' over the limit' : ''
  $('saveEdit').disabled = !text.trim() || text.trim() === current()?.draft
  return extra > 0
}
function renderComposer() {
  const hasText = !!state.message.trim()
  const label = hasText ? 'Send' : inX() && xText().trim() ? 'Rewrite' :
    !inX() && current() ? 'Redraft' : context?.kind ? 'Draft post' : 'Draft reply'
  $('reset').hidden = !state.turns.length && !current() && !hasText
  $('send').classList.toggle('primary', busy || hasText || !previewing())
  form.classList.toggle('oneAction', !busy && !hasText && !$('apply').hidden)
  $('apply').classList.toggle('primary', form.classList.contains('oneAction'))
  $('send').firstElementChild.textContent = label
  $('send').title = busy ? 'Waiting for Wellput' : label === 'Rewrite'
    ? 'Rewrite the current text in X (Enter)' : label + ' (Enter)'
  $('send').setAttribute('aria-label', busy ? 'Waiting for Wellput' : label)
  renderIdeas()
}
function render() {
  const v = current()
  const last = state.turns.at(-1)
  const history = !$('thread').hidden
  const edit = editing()
  const over = renderCount()
  const preview = previewing()
  const shorten = inX() && preview ? weights.count(xText().trim()) > state.limit : over
  const locked = busy || applying
  document.body.classList.toggle('busy', busy)
  $('replyIcon').toggleAttribute('hidden', !!context?.kind || !context)
  $('target').replaceChildren('No post selected')
  if (context?.kind === 'post') $('target').replaceChildren('New post')
  else if (context) {
    const author = document.createElement('b')
    author.textContent = context.author
    $('target').replaceChildren(context.kind === 'quote' ? 'Quoting ' : 'Replying to ', author)
  }
  $('history').hidden = !last || edit
  $('logout').disabled = busy || signing
  $('reset').disabled = locked || edit || !context
  if (history) renderThread()
  $('live').hidden = !inX() || history || edit || (!v && !xText().trim())
  $('sourceLabel').textContent = !xText().trim() ? 'X is empty' :
    changedInX() ? 'Using your X edits' : state.undo !== undefined && state.applied === xText() ? 'Updated in X' : 'Editing in X'
  $('undo').hidden = state.undo === undefined || state.applied !== xText()
  $('versions').hidden = !v
  $('versions').setAttribute('aria-expanded', String(!!preview))
  for (const button of $('live').querySelectorAll('button')) button.disabled = locked
  $('card').hidden = !preview || history
  $('connectHint').textContent = !inX() ? 'Click the reply box on X to insert your draft.' :
    state.reviewHint || 'Preview only. New requests use the text in X.'
  $('connectHint').hidden = !floating || edit
  $('editor').hidden = $('editActions').hidden = !edit
  $('draft').hidden = $('actions').hidden = edit
  if ($('draft').textContent !== (v?.draft || '')) {
    $('draft').textContent = v?.draft || ''
    $('draft').scrollTop = 0
    clearCopyFeedback()
  }
  if (edit) $('editor').value = state.edit
  $('version').textContent = v ? (state.index+1) + ' / ' + state.versions.length : ''
  $('revisions').hidden = state.versions.length < 2 || edit
  $('back').disabled = locked || state.index <= 0
  $('next').disabled = locked || state.index >= state.versions.length - 1
  $('edit').disabled = locked || !v
  $('copy').disabled = !v
  $('insert').disabled = applying || busy || !v || over || !context?.canInsert
  $('insert').title = !context?.canInsert ? 'Click the reply box on X first' :
    over ? 'Shorten the draft or raise the limit first' : 'Put this draft in the X composer for review'

  // A previous revision should show its own note, even after a later rewrite.
  const otherRevision = v && last?.versionId && last.versionId !== v.id
  const discussion = !otherRevision && last?.action === 'discuss'
  const showFeedback = !otherRevision && !changedInX() && last?.unchanged
  const insight = busy ? 'Thinking…' : !context ? 'Open a post on X to start writing.' :
    otherRevision ? v.note : last?.assistant || v?.note
  if (busy || edit || history || !context) $('ideas').hidden = true
  $('ideasToggle').hidden = history
  $('ideasToggle').setAttribute('aria-expanded', String(!$('ideas').hidden))
  // Keep answers in view. Optional draft commentary lives with the suggestions.
  $('insight').hidden = edit || history || !insight ||
    (v && !busy && !discussion && !showFeedback && ($('ideas').hidden || changedInX()))
  $('note').textContent = insight || ''
  $('controls').hidden = edit || !context
  $('count').hidden = history || !context
  $('length').value = state.limit
  $('length').disabled = locked || !context
  $('apply').hidden = !shorten && !discussion
  $('apply').firstElementChild.textContent = shorten ? 'Shorten' : 'Draft this'
  $('apply').title = shorten ? (inX() ? 'Shorten the text in X' : 'Shorten this draft to fit') : 'Write a draft based on our discussion'
  $('apply').onclick = () => send('draft', shorten
    ? 'Shorten the current draft to fit.' : 'Write my draft around the specific new point we just worked out.')
  $('grammar').title = inX() && xText().trim() ? 'Proofread the text in X' : 'Check grammar and spelling'
  $('message').placeholder = inX() && xText().trim() ? 'How should I change it?' :
    !inX() && v ? 'Ask for changes…' : last ? 'Ask a follow-up…' : 'Add an idea or ask a question…'
  $('message').value = state.message
  $('message').readOnly = busy
  $('message').disabled = !context
  for (const el of document.querySelectorAll('.toolbar button,#ideas button')) el.disabled = locked || !context
  renderComposer()
}

// The connected editor drives local UI. Only an explicit request reads the
// source post or sends text to ChatGPT.
function inspectReply(includeText,floating=false){
  const status=path=>path.match(/^\/(\w+|i\/web)\/status\/(\d+)(?:\/|$)/)
  const visible=el=>el.getClientRects().length>0
  const boxes=floating?[]:[...document.querySelectorAll('[data-testid^="tweetTextarea_"][contenteditable="true"],[data-testid^="tweetTextarea_"] [contenteditable="true"]')].filter(visible)
  const active=floating?globalThis.wellputComposer?.():null
  // Without a tracked composer, use the URL and leave unrelated editors alone.
  const box=floating?active?.box:boxes.find(b=>b.closest('[role="dialog"]'))||boxes[0]
  // An already-open tab may still have the previous content script.
  const notes=()=>active?.read?.() ?? box?.innerText.trim() ?? ''
  if (active?.kind) {
    const {kind, card, target:id} = active
    const author = card?.querySelector('[data-testid="User-Name"]')?.innerText.match(/@\w+/)?.[0]
      || card?.querySelector('a[href*="/status/"]')?.pathname.match(/^\/(\w+)\/status/)?.[1]?.replace(/^/, '@')
    const result = {id, kind, canInsert:true, editorId:active.editorId, author:kind === 'quote' ? author || 'this post' : ''}
    if (includeText) result.notes = notes()
    if (includeText === true && card) result.text = card.querySelector('[data-testid="tweetText"]')?.innerText.trim()
    return result
  }
  const dialog=box?.closest('[role="dialog"]')
  const root=dialog||document
  const cards=[...root.querySelectorAll('article')].filter(visible)
  const permalink=card=>{
    const link=card.querySelector('a[href*="/status/"] time')?.closest('a')||card.querySelector('a[href*="/status/"]')
    return link&&status(link.pathname)
  }
  // A reply dialog can be aimed at a different post in the same thread.
  const match=dialog?cards.map(permalink).filter(Boolean).at(-1):status(location.pathname)
  if(!match)return null
  const [,name,id]=match
  if(active&&id!==active.target)return null
  const card=cards.find(c=>permalink(c)?.[2]===id)
  const handle=card?.querySelector('[data-testid="User-Name"]')?.innerText.match(/@\w+/)?.[0]
  const result={id,author:handle||(name==='i'||name==='i/web'?'this post':'@'+name),canInsert:!!active,editorId:active?.editorId}
  if(!includeText)return result
  result.notes=notes()
  if(includeText==='reply'||!card||card.querySelector('[data-testid="tweet-text-show-more-link"]'))return result
  result.text=card.querySelector('[data-testid="tweetText"]')?.innerText.trim()
  return result
}
async function inspect(includeText=false){
  const tab=floating?await chrome.tabs.get(await owner):(await chrome.tabs.query({active:true,currentWindow:true}))[0]
  if(!/^https:\/\/(www\.)?x\.com\//.test(tab?.url))return null
  const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:inspectReply,args:[includeText,floating]})
  return frame.result&&{...frame.result,key:tab.id+':'+frame.result.id}
}

async function load() {
  if (busy || applying || suspended || (floating && document.hidden)) return
  const token = ++epoch
  const next = await inspect(floating ? 'reply' : false).catch(() => null)
  const nextKey = next?.key || ''
  if (token !== epoch || busy || applying) return
  if (nextKey === key && next?.author === context?.author && next?.canInsert === context?.canInsert) {
    if (next?.notes !== context?.notes || next?.editorId !== context?.editorId) {
      context = next
      if ($('thread').hidden && !editing()) render()
    }
    return
  }
  const saved = nextKey && (await chrome.storage.session.get(nextKey))[nextKey]
  if (token !== epoch || busy || applying) return
  key = nextKey
  $('clearDialog').close()
  $('replaceDialog').close()
  context = next
  toggleThread(false)
  state = saved || fresh()
  state.turns ??= state.versions.map(v => ({user:v.instruction || 'Draft my reply', assistant:v.note, action:'draft'}))
  showError()
  render()
  if (floating) {
    sizeFrame()
    if (document.hasFocus()) focusInput()
  }
}
chrome.tabs.onActivated.addListener(load)
if (floating) window.addEventListener('message', async e => {
  if (!trustedParent || e.origin !== parentOrigin || e.source !== parent) return
  if (e.data === 'wellput-sleep') {
    suspended = true
    epoch++
    $('models').hidePopover()
    $('clearDialog').close()
    $('replaceDialog').close()
  } else if (e.data === 'wellput-input') {
    await load()
  } else if (e.data === 'wellput-open') {
    suspended = false
    await load()
    sizeFrame()
    if (document.hasFocus()) focusInput()
  } else {
    const root = document.documentElement
    if (['light', 'dim', 'dark', 'auto'].includes(e.data?.theme)) root.dataset.theme = e.data.theme
    // Use the host's available height for breakpoints. The frame itself
    // changes height as the writer types or switches views.
    const room = e.data?.room
    if (Number.isFinite(room)) {
      root.style.setProperty('--room', room + 'px')
      root.classList.toggle('compact', room < 580)
    }
  }
})
chrome.tabs.onUpdated.addListener((id, info) => { if (info.url || info.status === 'complete') load() })
// X can show and dismiss a reply dialog without changing the URL.
setInterval(load, 1200)
$('length').onchange = e => {
  state.limit = +e.target.value
  save()
  render()
  focusInput()
}

function selectVersion(index) {
  state.index = index
  state.review = true
  delete state.reviewHint
  toggleThread(false)
  showError()
  save()
  render()
}
$('versions').onclick = () => {
  state.review = !state.review
  delete state.reviewHint
  save()
  render()
}
$('source').onclick = async () => {
  if (!inX()) return
  const [frame] = await chrome.scripting.executeScript({
    target:{tabId:await owner}, args:[context.id],
    func:id => {
      const active = globalThis.wellputComposer?.()
      if (active?.target !== id) return false
      active.box.focus()
      return true
    }
  })
  if (!frame?.result) await load()
}
$('next').onclick = () => selectVersion(state.index + 1)
$('back').onclick = () => selectVersion(state.index - 1)
function addVersion(version) {
  version.id = crypto.randomUUID()
  state.versions = [...state.versions, version].slice(-12)
  state.index = state.versions.length - 1
}
$('edit').onclick = () => {
  state.edit = current().draft
  showError()
  save()
  render()
  focusInput()
  $('editor').setSelectionRange(0, 0)
  $('editor').scrollTop = main.scrollTop = 0
}
$('editor').oninput = e => {
  state.edit = e.target.value
  renderCount()
  save()
}
$('editor').onkeydown = e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
    e.preventDefault()
    $('saveEdit').click()
  }
}
function finishEdit() {
  delete state.edit
  save()
  render()
  $('edit').focus({preventScroll:true})
}
$('saveEdit').onclick = () => {
  addVersion({draft:state.edit.trim()})
  finishEdit()
}
$('cancelEdit').onclick = finishEdit
$('reset').onclick = () => {
  if (state.turns.length || state.versions.length || state.message) $('clearDialog').showModal()
  else focusInput()
}
$('cancelClear').onclick = () => $('clearDialog').close()
$('clear').onclick = () => {
  $('clearDialog').close()
  toggleThread(false)
  state = fresh()
  save()
  showError()
  render()
  focusInput()
}

// Run in the same isolated world as bubble.js. No page messages or system clipboard.
async function fillReply(id,draft,expected,editorId){
  const active=globalThis.wellputComposer?.()
  const changed={error:'The composer changed. Reopen Wellput in the right composer.'}
  if(!active || active.target!==id || document.hidden || (editorId && active.editorId!==editorId))return changed
  const {box}=active
  const read=(editor=active)=>editor.read?.() ?? editor.box.innerText.trim()
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const canonical=text=>text.normalize().replace(/\r\n?/g,'\n').replace(/[\u00a0\u202f]/g,' ').replace(/[\u200b\ufeff]/g,'').trim()
  // Layout can double a space or blank line. Only allow that latitude after
  // a write, so a user's own spacing edits still trigger confirmation.
  const displayed=text=>text.replace(/[ \t]+/g,' ').replace(/ *\n+ */g,'\n')
  const wanted=canonical(draft)
  const visibleDraft=displayed(wanted)
  const before=read()
  if(canonical(before)===wanted)return {ok:true,text:before,unchanged:true}
  if(before!==expected)return {confirm:before}
  box.focus({preventScroll:true})
  if(document.activeElement!==box)return changed
  // Let controlled editors sync their selection before delivering plain text.
  const selection=getSelection()
  selection.selectAllChildren(box)
  await wait(40)
  const current=globalThis.wellputComposer?.()
  if(document.hidden||current?.box!==box||current.target!==id||document.activeElement!==box||
     read()!==before||!box.contains(selection.anchorNode)||!box.contains(selection.focusNode)||
     (before&&selection.isCollapsed))return changed
  if(!draft.trim()){
    // Undo can restore an originally empty composer.
    document.execCommand('delete',false)
  }else{
    const data=new DataTransfer()
    data.setData('text/plain',draft)
    const unhandled=box.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
    if(unhandled&&read()===before&&document.activeElement===box)
      document.execCommand('insertText',false,draft)
  }
  // X may commit a controlled paste several renders later. Only retry the
  // read, never the paste. Preserve the actual text for the next edit check.
  const deadline=performance.now()+1500
  do {
    await wait(80)
    const editor=globalThis.wellputComposer?.()
    if(!editor)continue
    if(editor.target!==id)return changed
    const text=read(editor)
    if(text!==before && displayed(canonical(text))===visibleDraft)return {ok:true,text}
  } while(performance.now()<deadline)
  return {error:'Check the text in X. Use Copy if anything is missing.'}
}
async function writeComposer(snapshot, draft, expected) {
  const [frame] = await chrome.scripting.executeScript({
    target:{tabId:await owner}, func:fillReply, args:[snapshot.id, draft, expected, snapshot.editorId ?? null]
  })
  return frame.result || {error:'Couldn’t update X. Try Copy.'}
}

function recordWrite(before, after, undo = false) {
  if (undo || (before === after && before !== state.applied)) delete state.undo
  else if (before !== after) state.undo = before
  state.applied = after
  context.notes = after
  state.review = false
  delete state.reviewHint
}

// Explicitly restoring a revision can replace newer edits only after a
// confirmation. Undo and automatic updates always leave newer text alone.
async function applyDraft(expected, undo = false) {
  if (busy || applying || !inX() || !current() || editing()) return
  const draft = undo ? state.undo : current().draft
  if (draft === undefined || (!undo && weights.count(draft) > state.limit)) return
  const token = ++epoch
  applying = true
  showError()
  render()
  try {
    const result = await writeComposer(context, draft, expected)
    if (suspended || token !== epoch) return
    if (result.confirm !== undefined) {
      if (undo) return
      $('replace').onclick = () => {
        $('replaceDialog').close()
        applyDraft(result.confirm)
      }
      $('replaceDialog').showModal()
      return
    }
    if (!result.ok) throw Error(result.error)
    recordWrite(result.unchanged ? result.text : expected, result.text, undo)
    await save()
  } catch (err) {
    if (!suspended && token === epoch) showError(err.message)
  } finally {
    applying = false
    await load()
    render()
  }
}
$('keep').onclick = () => $('replaceDialog').close()
$('insert').onclick = () => applyDraft(state.applied ?? state.lastNotes ?? '')
$('undo').onclick = () => applyDraft(state.applied, true)
let copyTimer
function clearCopyFeedback() {
  clearTimeout(copyTimer)
  $('copy').classList.remove('done')
  $('copy').lastElementChild.textContent = 'Copy'
}
$('copy').onclick = async () => {
  try {
    const version = current()
    await navigator.clipboard.writeText(version.draft)
    if (current() !== version) return
    clearCopyFeedback()
    $('copy').classList.add('done')
    $('copy').lastElementChild.textContent = 'Copied'
    copyTimer = setTimeout(clearCopyFeedback, 1600)
  } catch {
    showError('Select the draft and press Ctrl+C to copy.')
  }
}
$('message').oninput = e => {
  state.message = e.target.value
  renderComposer()
  save()
}
$('message').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    $('send').click()
  }
}
$('grammar').onclick = () => send('grammar')
form.onsubmit = e => {
  e.preventDefault()
  if (form.classList.contains('oneAction')) $('apply').click()
  else send()
}
async function send(mode='auto',request=''){
  if(!connected||busy||applying||!context||editing())return
  const token=++epoch
  showError()
  busy=true
  render()
  if(floating)notifyParent('wellput-busy')
  try{
    const grammar=mode==='grammar'
    const message=state.message.trim()
    // Always take a fresh snapshot, even when the debounced meter hasn't
    // caught up with the most recent keystroke or the editor was cleared.
    const snapshot=await inspect(grammar ? 'reply' : true)
    if(snapshot?.key!==key || (inX() && !snapshot.canInsert) || token!==epoch)
      throw Error('The composer changed. Check the new post and send again.')
    const original=snapshot.notes
    const live=snapshot.canInsert
    const working=live ? original.trim() : current()?.draft
    const checkingX=grammar && live && !!working
    let payload, user
    if(grammar){
      const draft=checkingX ? working : message || working || (!live && original)
      if(!draft)throw Error('Add text here or in X’s composer to check grammar.')
      payload={mode,draft}
      user=[!checkingX && message,'Check grammar and spelling'].filter(Boolean).join('\n\n')
    }else{
      if(!snapshot.kind&&!snapshot.text)throw Error('Open the full post on X and expand its text before replying.')
      const instruction=[message,request].filter(Boolean).join('\n')
      if(!original?.trim()&&!instruction&&!working)throw Error('Add an idea here or type in X first.')
      const source=snapshot.kind === 'post' ? undefined : {author:snapshot.author,text:snapshot.text}
      const history=state.turns.slice(-16).map(({user,assistant,action,replyNotes})=>({user,assistant,action,replyNotes}))
      if(!instruction)mode='draft'
      payload={original,kind:snapshot.kind,source,draft:working,instruction,history,mode,limit:state.limit,live}
      user=instruction||(snapshot.kind ? 'Draft my post' : 'Draft my reply')
    }
    await ready
    const result=await chrome.runtime.sendNativeMessage('local.wellput.writer',{
      ...payload,...preference()
    }).catch(async()=>{await authenticate('status');throw Error('Couldn’t reach the Wellput helper. Open setup to reconnect.')})
    if(result.error) {
      if(result.signedIn===false || result.error.includes('Codex could not finish')) await authenticate('status')
      throw Object.assign(Error(result.error),{usage:result.usage})
    }
    const ideas=grammar ? {} : {challenge:result.challenge,angle:result.angle}
    const turn={user,assistant:result.note,action:result.action,...ideas}
    if(grammar && result.draft===payload.draft)turn.unchanged=true
    if(original!==undefined){
      if(!grammar && original && original!==state.lastNotes)turn.replyNotes=original.slice(0,4000)
      state.lastNotes=original
    }
    state.turns=[...state.turns,turn].slice(-40)
    if (result.draft && result.draft !== current()?.draft) {
      addVersion({draft:result.draft, note:result.note, ...ideas})
      toggleThread(false)
    } else if (current()) {
      Object.assign(current(), ideas)
    }
    turn.versionId = current()?.id
    if (!checkingX) state.message = ''
    if (result.action === 'draft' && result.draft) {
      // Keep a reviewable version when the target isn't available, the
      // selected limit would be exceeded, or the user has moved on.
      state.review = true
      delete state.reviewHint
      toggleThread(false)
      if (live && !suspended && !document.hidden && token===epoch && weights.count(result.draft)<=state.limit) {
        const write = await writeComposer(snapshot, result.draft, original).catch(() => null)
        if (write?.ok) {
          recordWrite(write.unchanged ? write.text : original, write.text)
        } else {
          state.reviewHint = write?.confirm !== undefined ? 'X changed while I worked. Your edits are intact.' :
            write?.error || 'Check X before inserting this draft.'
        }
      }
    }
    await save()
    if (result.action === 'discuss') {
      requestAnimationFrame(() => { if (state.turns.at(-1) === turn) main.scrollTop = main.scrollHeight })
    }
  } catch (err) {
    showError(err.message)
    $('usageError').hidden=!err.usage
  } finally {
    busy = false
    if (floating) notifyParent('wellput-done')
    await load()
    render()
    if (!suspended && document.hasFocus() && !$('models').matches(':popover-open')) focusInput()
  }
}
load()
