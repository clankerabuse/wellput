;(() => {
  if (globalThis.wellputMounted) return
  globalThis.wellputMounted = true
  const mount = document.createElement('div')
  mount.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important'
  const root = mount.attachShadow({mode:'closed'})
  root.innerHTML = `<style>
    button, iframe { position:absolute; pointer-events:auto; border:0; box-sizing:border-box; color-scheme:light dark }
    [data-theme="light"] { color-scheme:light }
    [data-theme="dark"], [data-theme="dim"] { color-scheme:dark }
    button {
      width:36px; height:36px; padding:0; cursor:pointer; border-radius:50%;
      background:linear-gradient(150deg,#5799ff,#356bff 48%,#4337df);
      box-shadow:0 0 0 2px light-dark(white,#1e2333),0 3px 12px #142b7e38;
      transition:transform .18s,box-shadow .18s;
    }
    button:hover { transform:translateY(-1px); box-shadow:0 0 0 3px #709bff45,0 4px 14px #142b7e40 }
    button:focus-visible { outline:2px solid #749aff; outline-offset:4px }
    svg { display:block; margin:auto; width:34px; height:34px }
    .busy::after, .ready::after { content:""; display:block; position:absolute; border-radius:50%; border:2px solid }
    .busy::after { inset:-4px; border-color:#6192ff45; border-top-color:#4273ff; animation:spin .9s linear infinite }
    .ready::after { bottom:-2px; right:-2px; width:9px; height:9px; background:#19bf84; border-color:light-dark(white,#1e2333) }
    @keyframes spin { to { transform:rotate(360deg) } }
    iframe {
      border-radius:17px;
      box-shadow:0 0 0 1px light-dark(#1b27521e,#ffffff26),0 16px 60px -8px #0b163d38,0 4px 14px #10193912;
      background:Canvas; opacity:0; transform:scale(.84);
      transition:opacity .14s ease-in, transform .18s cubic-bezier(.45,0,.8,.4), display .18s allow-discrete;
    }
    iframe[hidden], iframe:not(.loaded) { pointer-events:none }
    iframe.loaded:not([hidden]) {
      opacity:1; transform:scale(1);
      transition:opacity .14s ease-out, transform .34s cubic-bezier(.2,1.5,.35,1);
    }
    @starting-style {
      iframe.loaded:not([hidden]) { opacity:0; transform:scale(.84) }
    }
    @media (prefers-reduced-motion: reduce) {
      button, button::after, iframe { transition:none !important; animation:none !important }
    }
  </style>
  <button hidden aria-label="Open Wellput" title="Write with Wellput (Alt+X)" aria-expanded="false" aria-keyshortcuts="Alt+X">
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <path fill="#c5dcff" d="m15 23 1.8 8.3q.2.9 1 .2l4.4-5 8.7-16.3Z"/>
      <path fill="#8bb6ff" d="m17.5 31.6 2.1-8 3.3 2.1Z"/>
      <path fill="white" d="M6.7 18.8 31 8.5q1.6-.7 1.1 1L25.5 30q-.4 1.2-1.6.4l-6.3-6.2 9.9-11.8L15 22.6l-8.3-2.4q-1.6-.6 0-1.4Z"/>
    </svg>
  </button>`
  const button = root.querySelector('button')
  document.documentElement.append(mount)
  const url = chrome.runtime.getURL('panel.html')
  const origin = new URL(url).origin
  const post = data => frame?.contentWindow.postMessage(data, origin)
  const panelWidth = 356
  let frame, connected = false, open = false, position, anchor, contentHeight = 188, box, target, theme
  let busyTarget, readyTarget
  const selector='[data-testid^="tweetTextarea_"][contenteditable="true"],[data-testid^="tweetTextarea_"] [contenteditable="true"]'
  const status=path=>path?.match(/^\/(?:\w+|i\/web)\/status\/(\d+)(?:\/|$)/)?.[1]
  // Post URLs can gain tracking parameters. Other transient routes (search,
  // compose, etc.) belong to a particular browser history entry.
  function pageKey() {
    const id = status(location.pathname)
    if (id) return 'status:'+id
    if (location.pathname === '/home') return 'home'
    return location.pathname+':'+(window.navigation?.currentEntry?.key || '')
  }
  let page, remembered, lookup = 0
  function remember(panel) {
    lookup++
    remembered = panel
    chrome.runtime.sendMessage({type:'wellput-panel', page, panel}).catch(()=>{})
  }
  function rememberOpen() {
    remember({target, position, linked:!!box, dialog:!!box?.closest('[role="dialog"]')})
  }
  function changePage() {
    const next = pageKey()
    if (next === page) return
    page = next
    remembered = null
    dismiss()
    position = undefined
    const token = ++lookup
    chrome.runtime.sendMessage({type:'wellput-panel', page}).then(panel => {
      if (!panel || token !== lookup || open) return
      remembered = panel
      restore()
    }).catch(()=>{})
  }
  const sessions = new WeakMap()
  function sessionId(el) {
    if (!sessions.has(el)) sessions.set(el, crypto.randomUUID())
    return sessions.get(el)
  }
  function composer(editor){
    if(!editor?.isConnected||!editor.matches(selector)||!editor.getClientRects().length)return
    const dialog=editor.closest('[role="dialog"]')
    const pageId = !dialog && status(location.pathname)
    if (pageId) return {target:pageId}
    // Replies show the parent above the editor. Quote previews sit below it
    // and sometimes have no permalink. Never use articles from the home feed.
    const scope = dialog || editor.closest('[data-testid="tweetComposer"]') ||
      (location.pathname.startsWith('/compose/') && editor.closest('main'))
    const cards = scope ? [...scope.querySelectorAll('article, [data-testid="quoteTweet"], [role="link"]:has([data-testid="tweetText"])')]
      .filter(card => card.getClientRects().length && !card.contains(editor)) : []
    const permalink = a => {
      const link=a.querySelector('a[href*="/status/"] time')?.closest('a')||a.querySelector('a[href*="/status/"]')
      return status(link?.pathname)
    }
    const quote = cards.find(card => editor.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING)
    if (quote) return {kind:'quote',card:quote,target:'quote:'+sessionId(editor)+':'+(permalink(quote)||sessionId(quote))}
    const parent = cards.filter(card => card.matches('article')).map(permalink).filter(Boolean).at(-1)
    return parent ? {target:parent} : {kind:'post',target:'post:'+sessionId(editor)}
  }
  function matchingEditor(panel) {
    if (!panel.linked) return
    const editors = [...document.querySelectorAll(selector)].filter(el =>
      !!el.closest('[role="dialog"]') === panel.dialog && el.getClientRects().length)
    const exact = editors.filter(el => composer(el)?.target === panel.target)
    if (exact.length === 1) return exact[0]
    // X can rebuild Home's inline composer or a compose history entry.
    // Do not attach a quote to a different (or unidentifiable) source.
    const home = page === 'home' && !panel.dialog
    const composeEntry = location.pathname.startsWith('/compose/') && window.navigation?.currentEntry?.key
    if (editors.length !== 1 || !(home || composeEntry)) return
    const [kind, session, quote] = panel.target.split(':')
    const candidate = composer(editors[0])
    if (!session || candidate?.kind !== kind || candidate.target.split(':')[2] !== quote) return
    sessions.set(editors[0], session)
    return editors[0]
  }
  function restore() {
    if (!remembered || open || document.hidden || pageKey() !== page) return
    const editor = matchingEditor(remembered)
    // A status page can open even while X is still rendering the reply box.
    if (!editor && (remembered.dialog || status(location.pathname) !== remembered.target)) return
    box = editor
    target = remembered.target
    position = remembered.position
    showPanel(false)
  }
  // Draft-style editors represent each line as a block. innerText can add
  // extra breaks for empty blocks and drop emoji rendered as images.
  function composerText(editor) {
    const blocks = editor.querySelectorAll('[data-block="true"]')
    const text = blocks.length ? Array.from(blocks, block => {
      if (!block.querySelector('img[alt]')) return block.textContent
      const line = block.cloneNode(true)
      for (const img of line.querySelectorAll('img[alt]')) img.replaceWith(img.alt)
      return line.textContent
    }).join('\n') : editor.innerText
    return text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ')
  }
  // Shared only with the extension's isolated scripts in this tab.
  globalThis.wellputComposer=()=>{
    const current = open && box && composer(box)
    if (!current || current.target !== target || pageKey() !== page) return null
    const editor = box
    return {box:editor, editorId:sessionId(editor), ...current, read:() => composerText(editor)}
  }
  // Only signal changes here. The panel reads the tracked editor in the
  // extension's isolated world and never posts its contents to the page.
  let inputTimer
  document.addEventListener('input', e => {
    if (!open || !box?.contains(e.target)) return
    clearTimeout(inputTimer)
    inputTimer = setTimeout(() => { if (open) post('wellput-input') }, 75)
  }, true)
  function dismiss() {
    frame?.classList.remove('loaded')
    if (open) {
      open = false
      frame.hidden = true
      post('wellput-sleep')
    }
    button.hidden = true
    button.setAttribute('aria-expanded', 'false')
    box = target = undefined
  }
  function track(el) {
    changePage()
    if (el === mount) return
    const editor = el?.closest?.(selector)
    const id = composer(editor)?.target
    if (open && (!id || id === target)) {
      // A shortcut can open the panel before the reply editor has focus.
      if (id && editor !== box) {
        box = editor
        rememberOpen()
      }
      return layout()
    }
    if (!id) return dismiss()
    if (editor !== box || target !== id) {
      if (remembered && id !== remembered.target) remembered = null
      dismiss()
      box = editor
      target = id
      position = undefined
    }
    layout()
  }
  document.addEventListener('focusin', e => track(e.target), true)
  document.addEventListener('pointerdown', e => {
    if (!open && e.target !== mount && !box?.contains(e.target)) dismiss()
  }, true)
  const editorFocused = () => document.hasFocus() && box?.contains(document.activeElement)
  document.addEventListener('focusout', () => {
    button.hidden = true
    requestAnimationFrame(() => {
      if (open) return
      if (!editorFocused()) dismiss()
      else layout()
    })
  }, true)
  window.addEventListener('blur', () => { button.hidden = true })
  window.addEventListener('focus', () => track(document.activeElement))
  window.navigation?.addEventListener('currententrychange', changePage)
  window.addEventListener('popstate', changePage)
  window.addEventListener('pageshow', e => {
    if (e.persisted) { page = undefined; changePage() }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    changePage()
    if (open) layout()
    else if (remembered) restore()
    else track(document.activeElement)
  })
  // Listen to X's own submit controls, never to Wellput's draft actions.
  document.addEventListener('click', e => {
    const submit = e.target.closest?.('[data-testid="tweetButton"],[data-testid="tweetButtonInline"]')
    if (!open || !submit || submit.closest(':disabled,[aria-disabled="true"]') || pageKey() !== page) return
    const dialog = submit.closest('[role="dialog"]')
    if (dialog !== (box?.closest('[role="dialog"]') || null)) return
    const scope = submit.closest('[data-testid="tweetComposer"],form')
    if (box && scope && !scope.contains(box)) return
    remember(null)
    dismiss()
  }, true)
  document.addEventListener('keydown', e => {
    if (!e.altKey || e.ctrlKey || e.shiftKey || e.code !== 'KeyX' || e.isComposing) return
    if (!editorFocused() && (!status(location.pathname) || e.target.closest('input,textarea,[contenteditable],[role="dialog"]'))) return
    e.preventDefault()
    if (!e.repeat) toggle()
  }, true)
  button.onmousedown = e => e.preventDefault()

  // Match X's light, dim and dark surfaces, even if the OS theme differs.
  function pageTheme() {
    for (let el = box; el; el = el.parentElement) {
      const rgb = getComputedStyle(el).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/)
      if (!rgb) continue
      const [, r, g, b] = rgb.map(Number)
      if (r + g + b > 390) return 'light'
      return b - r > 12 ? 'dim' : 'dark'
    }
    return 'auto'
  }
  function syncTheme() {
    const next = pageTheme()
    if (next === theme) return
    theme = button.dataset.theme = next
    if (frame) frame.dataset.theme = next
    if (connected) post({theme})
  }
  const clamp = (x, max) => Math.max(10, Math.min(x, max-10))
  function layout() {
    if (!chrome.runtime?.id) { mount.remove(); clearInterval(timer); return }
    if (pageKey() !== page) return changePage()
    if (open && remembered?.linked && composer(box)?.target !== target) {
      box = matchingEditor(remembered)
      if (!box && remembered.dialog) return dismiss()
    }
    if (!target || (box ? composer(box)?.target : status(location.pathname)) !== target) return dismiss()
    if (open) {
      const width = Math.min(innerWidth-20, panelWidth)
      const height = Math.min(innerHeight-20, contentHeight)
      if (!position) {
        const left = anchor.right + 12
        position = {
          x: left + width < innerWidth ? left : anchor.left > width+20 ? anchor.left-width-12 : innerWidth-width-16,
          y: anchor.top - height/2
        }
      }
      position.x = clamp(position.x, innerWidth-width)
      position.y = clamp(position.y, innerHeight-height)
      Object.assign(frame.style, {width:width+'px', height:height+'px', left:position.x+'px', top:position.y+'px'})
      return
    }
    if (!box) return dismiss()
    anchor = box.getBoundingClientRect()
    button.hidden = !editorFocused() || anchor.bottom < 36 || anchor.top > innerHeight-36 || anchor.right < 0 || anchor.left > innerWidth
    if (button.hidden) return
    button.classList.toggle('busy', busyTarget === target)
    button.classList.toggle('ready', readyTarget === target)
    button.title = (busyTarget === target ? 'Wellput is thinking' : readyTarget === target ? 'Check Wellput' : 'Write with Wellput') + ' (Alt+X)'
    // Prefer the gutter. Avoid covering the reply button or typed words when
    // the composer runs all the way to the edge of the window.
    const candidates = [
      [anchor.right+10, anchor.top],
      [anchor.right-36, anchor.bottom+8],
      [anchor.left-46, anchor.top],
      [anchor.right-36, anchor.top-44]
    ]
    let best = candidates[0]
    for (const [x,y] of candidates) {
      if (x < 8 || y < 8 || x+44 > innerWidth || y+44 > innerHeight) continue
      const covered = document.elementsFromPoint(x+18, y+18).some(el =>
        el.closest('button, a, input, [role="button"], [contenteditable="true"]'))
      if (!covered) { best = [x,y]; break }
    }
    button.style.left = clamp(best[0], innerWidth-36)+'px'
    button.style.top = clamp(best[1], innerHeight-36)+'px'
  }
  function toggle() {
    changePage()
    if (open) {
      // Restore focus before hiding the frame can move it to the page body.
      box?.focus({preventScroll:true})
      remember(null)
      open = false
      frame.hidden = true
      button.setAttribute('aria-expanded', 'false')
      post('wellput-sleep')
      return layout()
    }
    if (!editorFocused() || composer(box)?.target !== target) {
      dismiss()
      target = status(location.pathname)
      if (!target) return
      position = {x:innerWidth-panelWidth-16, y:64}
    }
    remembered = null
    showPanel(true)
    if (open) rememberOpen()
  }
  function showPanel(focus) {
    if (!frame) {
      frame = document.createElement('iframe')
      frame.title = 'Wellput writing assistant'
      frame.allow = 'clipboard-write'
      frame.src = url
      frame.onload = () => {
        connected = true
        post({theme, room:innerHeight-20})
        post(open ? 'wellput-open' : 'wellput-sleep')
      }
      root.append(frame)
    }
    if (box) anchor = box.getBoundingClientRect()
    open = true
    frame.hidden = false
    button.hidden = true
    button.setAttribute('aria-expanded', 'true')
    layout()
    if (open) {
      frame.style.transformOrigin = !box ? 'right top' :
        position.x >= anchor.right ? 'left center' : 'right center'
      if (readyTarget === target) readyTarget = undefined
      theme = undefined
      syncTheme()
      if (focus) frame.focus()
      if (connected) post('wellput-open')
    }
  }
  button.onclick = toggle
  chrome.runtime.onMessage.addListener((msg,sender,reply) => {
    if (msg === 'toggle') { toggle(); reply(true) }
  })
  window.addEventListener('message', e => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== origin) return
    if (e.data === 'wellput-busy') busyTarget = target
    if (e.data === 'wellput-done') {
      readyTarget = open && busyTarget === target ? undefined : busyTarget
      busyTarget = undefined
      layout()
    }
    if (!open) return
    if (e.data === 'collapse') toggle()
    else if (Number.isFinite(e.data?.height)) {
      // Reuse one iframe, but never show the previous page's draft while
      // the panel is still loading a different conversation.
      if (e.data.target !== target) return
      contentHeight = Math.ceil(e.data.height)
      frame.classList.add('loaded')
      layout()
    }
    else if(e.data?.drag){
      const shield=document.createElement('div')
      shield.style.cssText='position:absolute;inset:0;pointer-events:auto;cursor:grabbing;user-select:none'
      root.append(shield)
      const {x,y}=position
      const finish=()=>{
        shield.remove()
        if (open && pageKey() === page) rememberOpen()
      }
      shield.onmousemove=event=>{
        if(!event.buttons)return finish()
        position.x=x+event.screenX-e.data.drag.x
        position.y=y+event.screenY-e.data.drag.y
        layout()
      }
      shield.onmouseup=shield.onmouseleave=finish
    }
  })
  let pending=false
  function schedule(){
    if(pending)return
    pending=true
    requestAnimationFrame(()=>{pending=false;layout()})
  }
  window.addEventListener('resize', () => {
    post({room:innerHeight-20})
    schedule()
  })
  document.addEventListener('scroll',()=>{if(!open)schedule()},{capture:true,passive:true})
  const timer = setInterval(() => {
    if (document.hidden) return
    if (!chrome.runtime?.id) return layout()
    changePage()
    if (!open && remembered) restore()
    if (target) syncTheme()
    if (!open && editorFocused()) track(box)
    else layout()
  }, 600)
  track(document.activeElement)
})()
