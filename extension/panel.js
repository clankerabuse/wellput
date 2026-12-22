const $ = id => document.getElementById(id)
const floating = window !== parent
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

function focusInput() {
  if (context && !busy && !document.hidden) {
    $(editing() ? 'editor' : 'message').focus({preventScroll:true})
  }
}
function minimize() {
  if (floating) parent.postMessage('collapse', '*')
}
$('collapse').hidden = !floating
function sizeFrame() {
  if (!state || suspended) return
  const height = [header, $('account'), $('content'), $('controls')].reduce((sum, el) => sum + el.getBoundingClientRect().height, 0)
  parent.postMessage({height:Math.ceil(height)}, '*')
}
if (floating) {
  document.documentElement.classList.add('floating')
  header.title = 'Drag to move Wellput'
  $('collapse').onclick = minimize
  header.onpointerdown = e => {
    if (e.button || e.target.closest('button')) return
    parent.postMessage({drag:{x:e.screenX, y:e.screenY}}, '*')
  }
  // Measure the contents, not the constrained scrollport. This lets the frame
  // shrink again after a long answer, even when the host window is small.
  const parts = [header, $('account'), $('content'), $('controls')]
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
    if (!$('thread').hidden) closeThread()
    else minimize()
  }
})
function showError(message = '') {
  $('notice').hidden = !message
  $('error').textContent = message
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
  $('modelName').textContent=model?.name||'Default'
  $('picker').title='Choose model · '+$('modelName').textContent
  $('description').textContent=catalogError||model?.description||'Let Codex choose the model and reasoning level.'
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
  models=result?.models||[]
  catalogError = models.length ? '' : 'Couldn’t load models. You can still use Default.'
  $('retryModels').hidden = !!models.length
  $('model').disabled = !models.length
  $('model').options.length=1
  for(const model of models)$('model').add(new Option(model.name,model.id))
  if(models.some(m=>m.id===choice?.model))$('model').value=choice.model
  showModel(choice?.effort)
  $('picker').disabled=false
}
let ready
let connected = false, loginAction = 'status'
const promptText = 'OpenAI will open in your browser. Enter your password only on OpenAI’s site.'
async function authenticate(type) {
  const button = $('login')
  const status = $('authStatus')
  button.disabled = $('logout').disabled = true
  if(type==='login') status.textContent='Finish signing in with OpenAI in your browser. This panel will update automatically.'
  const result = await chrome.runtime.sendNativeMessage('local.wellput.writer',{type}).catch(()=>null)
  button.disabled = $('logout').disabled = false
  if(type==='logout' && result?.signedIn!==false) {
    $('models').hidePopover()
    showError('Couldn’t sign out of Wellput. Try again.')
    return
  }
  connected = result?.signedIn===true
  document.body.classList.toggle('locked',!connected)
  if(connected) {
    ready = loadModels()
    if(state) focusInput()
  } else {
    $('models').hidePopover()
    loginAction = result?.signedIn===false ? 'login' : 'status'
    button.firstChild.textContent = result?.signedIn===false ? 'Sign in with ChatGPT ' : 'Check connection '
    status.textContent = result?.signedIn!==false
      ? result?.error || 'Can’t reach Wellput’s Windows helper. Run setup.ps1 and reload Wellput.'
      : type==='login' ? 'Sign-in didn’t finish. Try again when you’re ready.' : promptText
    button.focus({preventScroll:true})
  }
  if(floating) sizeFrame()
}
$('login').onclick=()=>authenticate(loginAction)
$('logout').onclick=()=>{if(!busy) authenticate('logout')}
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

// These cues run locally. Only a click or send passes text to Codex.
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
  const message=state.message.trim()
  const cue=message && cues.find(([pattern])=>pattern.test(message))
  const prior=current()||state.turns.at(-1)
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

function renderCount() {
  const text = editing() ? state.edit : current()?.draft || ''
  const n = weights.count(text.trim())
  const extra = n - state.limit
  $('meter').textContent = format(n) + ' / ' + format(state.limit)
  $('count').title = format(Math.abs(extra)) + (extra > 0 ? ' over the limit' : ' weighted characters left')
  $('count').classList.toggle('over', extra > 0)
  $('count').classList.toggle('near', extra <= 0 && n >= state.limit * .9)
  $('progress').style.strokeDasharray = Math.min(100, 100*n/state.limit) + ' 100'
  $('excess').hidden = extra <= 0
  $('excess').textContent = extra > 0 ? format(extra) + (extra === 1 ? ' character' : ' characters') + ' over the limit' : ''
  $('saveEdit').disabled = !text.trim() || text.trim() === current()?.draft
  return extra > 0
}
function renderComposer() {
  const hasText = !!state.message.trim()
  const label = hasText ? 'Send' : current() ? 'Redraft' : context?.kind ? 'Draft post' : 'Draft reply'
  form.classList.toggle('oneAction', !busy && !hasText && !$('apply').hidden)
  $('apply').classList.toggle('primary', form.classList.contains('oneAction'))
  $('send').firstElementChild.textContent = label
  $('send').title = busy ? 'Waiting for Wellput' : !hasText && !current() && !state.turns.length
    ? 'Draft from your X composer (Enter)' : label + ' (Enter)'
  $('send').setAttribute('aria-label', $('send').title)
  renderIdeas()
}
function render() {
  const v = current()
  const last = state.turns.at(-1)
  const history = !$('thread').hidden
  const edit = editing()
  const welcome = !last && !v
  const over = renderCount()
  document.body.classList.toggle('busy', busy)
  $('content').classList.toggle('welcome', welcome)
  $('target').replaceChildren('No post selected')
  if (context?.kind === 'post') $('target').replaceChildren('New post')
  else if (context) {
    const author = document.createElement('b')
    author.textContent = context.author
    $('target').replaceChildren(context.kind === 'quote' ? 'Quoting ' : 'Replying to ', author)
  }
  $('history').hidden = !last || edit
  $('logout').disabled = busy
  $('reset').disabled = busy || edit || !context
  if (history) renderThread()
  $('card').hidden = !v || history
  $('draftTitle').textContent = edit ? 'Edit draft' : 'Draft'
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
  $('back').disabled = busy || state.index <= 0
  $('next').disabled = busy || state.index >= state.versions.length - 1
  $('edit').disabled = busy || !v
  $('copy').disabled = !v
  $('insert').disabled = applying || busy || !v || over || !context?.canInsert
  $('insert').title = !context?.canInsert ? 'Focus the X composer to apply this draft' :
    over ? 'Shorten the draft or raise the limit first' : 'Put this draft in the X composer for review'

  // A previous revision should show its own note, even after a later rewrite.
  const otherRevision = v && last?.versionId && last.versionId !== v.id
  const insight = busy ? (welcome ? 'You can minimize Wellput while you wait.' : 'Thinking it through…') :
    !context ? 'Open a post on X to start writing.' :
    welcome && floating && !context.canInsert ? 'Add your thoughts here to draft a reply.' :
    welcome ? 'Add your thoughts here or use what you’ve typed on X.' :
    otherRevision ? v.note : last?.assistant || v?.note
  $('insight').hidden = edit || (!busy && history) || !insight
  $('spark').toggleAttribute('hidden', welcome)
  $('title').hidden = !welcome
  $('title').textContent = busy ? 'Thinking…' : context ? 'What’s your take?' : 'Ready to reply?'
  $('note').textContent = insight || ''
  $('controls').hidden = edit || !context
  for (const button of $('length').children) {
    button.setAttribute('aria-pressed', Number(button.value) === state.limit)
    button.title = format(+button.value) + ' weighted characters'
    button.setAttribute('aria-label', button.textContent + ', ' + button.title)
    button.disabled = busy || !context
  }
  $('apply').hidden = !over && (otherRevision || last?.action !== 'discuss')
  $('apply').firstElementChild.textContent = over ? 'Shorten' : 'Draft this'
  $('apply').title = over ? 'Shorten the selected draft to fit' : 'Write a draft based on our discussion'
  $('ideas').hidden = !context
  $('message').placeholder = last ? 'Ask for an edit or talk it through…' : 'Type an idea or ask a question…'
  $('message').value = state.message
  $('message').readOnly = busy
  $('message').disabled = !context
  for (const el of document.querySelectorAll('#send,#apply,#ideas button')) el.disabled = busy || !context
  renderComposer()
}

// Runs in the current X tab. Only collect text on explicit user action.
function inspectReply(includeText,floating=false){
  const status=path=>path.match(/^\/(\w+|i\/web)\/status\/(\d+)(?:\/|$)/)
  const visible=el=>el.getClientRects().length>0
  const boxes=floating?[]:[...document.querySelectorAll('[data-testid^="tweetTextarea_"][contenteditable="true"],[data-testid^="tweetTextarea_"] [contenteditable="true"]')].filter(visible)
  const active=floating?globalThis.wellputComposer?.():null
  // Without a tracked composer, use the URL and leave unrelated editors alone.
  const box=floating?active?.box:boxes.find(b=>b.closest('[role="dialog"]'))||boxes[0]
  if (active?.kind) {
    const {kind, card, target:id} = active
    const author = card?.querySelector('[data-testid="User-Name"]')?.innerText.match(/@\w+/)?.[0]
      || card?.querySelector('a[href*="/status/"]')?.pathname.match(/^\/(\w+)\/status/)?.[1]?.replace(/^/, '@')
    const result = {id, kind, canInsert:true, author:kind === 'quote' ? author || 'this post' : ''}
    if (includeText) result.notes = box.innerText.trim()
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
  const result={id,author:handle||(name==='i'||name==='i/web'?'this post':'@'+name),canInsert:!!active}
  if(!includeText)return result
  result.notes=box?.innerText.trim()||''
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
  if (busy || suspended || (floating && document.hidden)) return
  const token = ++epoch
  const next = await inspect().catch(() => null)
  const nextKey = next?.key || ''
  if (token !== epoch || busy || (nextKey === key && next?.author === context?.author && next?.canInsert === context?.canInsert)) return
  const saved = nextKey && (await chrome.storage.session.get(nextKey))[nextKey]
  if (token !== epoch || busy) return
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
  if (e.source !== parent) return
  if (e.data === 'wellput-sleep') {
    suspended = true
    epoch++
    $('models').hidePopover()
    $('clearDialog').close()
    $('replaceDialog').close()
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
$('length').onclick = e => {
  if (!e.target.value) return
  state.limit = +e.target.value
  save()
  render()
  focusInput()
}

function selectVersion(index) {
  state.index = index
  toggleThread(false)
  showError()
  save()
  render()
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
async function fillReply(id,draft,expected){
  const active=globalThis.wellputComposer?.()
  const changed={error:'The composer changed. Reopen Wellput in the right composer.'}
  if(!active||active.target!==id)return changed
  const {box}=active
  const read=()=>box.innerText.replace(/\r\n?/g,'\n').trim()
  const before=read()
  if(before===draft)return {ok:true}
  if(before&&before!==expected)return {confirm:before}
  box.focus({preventScroll:true})
  if(document.activeElement!==box)return changed
  // Let controlled editors sync their selection before delivering plain text.
  const selection=getSelection()
  selection.selectAllChildren(box)
  await new Promise(resolve=>setTimeout(resolve,40))
  const current=globalThis.wellputComposer?.()
  if(current?.box!==box||current.target!==id||document.activeElement!==box||
     read()!==before||!box.contains(selection.anchorNode)||!box.contains(selection.focusNode)||
     (before&&selection.isCollapsed))return changed
  const data=new DataTransfer()
  data.setData('text/plain',draft)
  const unhandled=box.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
  if(unhandled&&read()===before&&document.activeElement===box)
    document.execCommand('insertText',false,draft)
  await new Promise(resolve=>setTimeout(resolve,120))
  return box.isConnected&&read()===draft?{ok:true}:{error:'Couldn’t verify the draft. Check X’s text box or use Copy.'}
}
async function applyDraft(expected) {
  if (busy || applying || !context || !current() || editing()) return
  const originalKey = key, version = current(), id = context.id
  applying = true
  $('insert').disabled = true
  showError()
  try {
    const [frame] = await chrome.scripting.executeScript({
      target:{tabId:await owner}, func:fillReply, args:[id, version.draft, expected ?? '']
    })
    if (key !== originalKey || version !== current()) return
    const result = frame.result
    if (result?.confirm) {
      $('replace').onclick = () => {
        $('replaceDialog').close()
        if (key === originalKey && version === current()) applyDraft(result.confirm)
      }
      $('replaceDialog').showModal()
      return
    }
    if (!result?.ok) throw Error(result?.error || 'Couldn’t insert this draft. Try Copy.')
    state.applied = version.draft
    await save()
    minimize()
  } catch (err) {
    if (key === originalKey) showError(err.message)
  } finally {
    applying = false
    $('insert').disabled = busy || !current() || weights.count(current().draft) > state.limit
  }
}
$('keep').onclick = () => $('replaceDialog').close()
$('insert').onclick = () => applyDraft(state.applied ?? state.lastNotes)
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
$('apply').onclick = () => send('draft', !$('excess').hidden
  ? 'Shorten the selected draft to fit.' : 'Write my draft around the specific new point we just worked out.')
$('grammar').onclick = () => send('grammar')
form.onsubmit = e => {
  e.preventDefault()
  if (form.classList.contains('oneAction')) $('apply').click()
  else send()
}
async function send(mode='auto',request=''){
  if(!connected||busy||applying||!context||editing())return
  showError()
  busy=true
  render()
  if(floating)parent.postMessage('wellput-busy','*')
  try{
    const page=await inspect()
    if(page?.key!==key)throw Error('The composer changed. Check the new post and send again.')
    const grammar=mode==='grammar'
    const message=state.message.trim()
    const panelText=message||current()?.draft
    const snapshot=grammar && panelText ? page : await inspect(grammar ? 'reply' : true)
    if(snapshot?.key!==key)throw Error('The composer changed.')
    const original=snapshot.notes
    let payload, user
    if(grammar){
      const draft=panelText||original
      if(!draft)throw Error('Add text here or in X’s composer to check grammar.')
      payload={mode,draft}
      user=[message,'Check grammar and spelling'].filter(Boolean).join('\n\n')
    }else{
      if(!snapshot.kind&&!snapshot.text)throw Error('Open the full post on X and expand its text before replying.')
      const instruction=[message,request].filter(Boolean).join('\n')
      if(!original&&!instruction&&!current()&&!state.turns.length)throw Error('Add your thoughts in X’s composer or here first.')
      const source=snapshot.kind === 'post' ? undefined : {author:snapshot.author,text:snapshot.text}
      const history=state.turns.slice(-16).map(({user,assistant,action,replyNotes})=>({user,assistant,action,replyNotes}))
      if(!instruction)mode='draft'
      payload={original,kind:snapshot.kind,source,draft:current()?.draft,instruction,history,mode,limit:state.limit}
      user=instruction||(snapshot.kind ? 'Draft my post' : 'Draft my reply')
    }
    await ready
    const result=await chrome.runtime.sendNativeMessage('local.wellput.writer',{
      ...payload,...preference()
    }).catch(()=>{throw Error('Couldn’t reach Codex. Run setup.ps1 and reload Wellput.')})
    if(result.error) {
      if(result.signedIn===false || result.error.includes('Codex could not finish')) await authenticate('status')
      throw Error(result.error)
    }
    const ideas=grammar ? {} : {challenge:result.challenge,angle:result.angle}
    const turn={user,assistant:result.note,action:result.action,...ideas}
    if(original!==undefined){
      delete state.applied
      if(original&&original!==state.lastNotes)turn.replyNotes=original.slice(0,4000)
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
    state.message = ''
    await save()
    if (result.action === 'discuss') {
      requestAnimationFrame(() => { if (state.turns.at(-1) === turn) main.scrollTop = main.scrollHeight })
    }
  } catch (err) {
    showError(err.message)
  } finally {
    busy = false
    if (floating) parent.postMessage('wellput-done', '*')
    await load()
    render()
    if (!suspended && document.hasFocus() && !$('models').matches(':popover-open')) focusInput()
  }
}
load()
