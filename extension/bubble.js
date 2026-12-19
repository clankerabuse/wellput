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
      border-radius:22px;
      box-shadow:0 0 0 1px light-dark(#1b27521e,#ffffff26),0 16px 60px -8px #0b163d38,0 4px 14px #10193912;
      background:Canvas; opacity:0;
    }
    iframe.loaded { opacity:1 }
    @media (prefers-reduced-motion: reduce) { button, button::after { transition:none; animation:none !important } }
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
  let frame, connected = false, open = false, position, anchor, contentHeight = 403, box, target, theme
  let busyTarget, readyTarget
  const selector='[data-testid^="tweetTextarea_"][contenteditable="true"],[data-testid^="tweetTextarea_"] [contenteditable="true"]'
  function replyId(editor){
    if(!editor?.isConnected||!editor.matches(selector)||!editor.getClientRects().length)return
    const dialog=editor.closest('[role="dialog"]')
    const status=path=>path?.match(/^\/(?:\w+|i\/web)\/status\/(\d+)(?:\/|$)/)?.[1]
    if(!dialog)return status(location.pathname)
    return [...dialog.querySelectorAll('article')].filter(a=>a.getClientRects().length).map(a=>{
      const link=a.querySelector('a[href*="/status/"] time')?.closest('a')||a.querySelector('a[href*="/status/"]')
      return status(link?.pathname)
    }).filter(Boolean).at(-1)
  }
  // Shared only with the extension's isolated scripts in this tab.
  globalThis.wellputComposer=()=>open&&target&&replyId(box)===target?{box,target}:null
  function dismiss() {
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
    if (el === mount) return
    const editor = el?.closest?.(selector)
    const id = replyId(editor)
    if (!id) return dismiss()
    if (editor !== box || target !== id) {
      dismiss()
      box = editor
      target = id
      position = undefined
    }
    layout()
  }
  document.addEventListener('focusin', e => track(e.target), true)
  document.addEventListener('pointerdown', e => {
    if (e.target !== mount && !box?.contains(e.target)) dismiss()
  }, true)
  const editorFocused = () => document.hasFocus() && box?.contains(document.activeElement)
  document.addEventListener('focusout', () => {
    button.hidden = true
    requestAnimationFrame(() => {
      if (open && document.activeElement === mount) return
      if (!editorFocused()) dismiss()
      else layout()
    })
  }, true)
  window.addEventListener('blur', () => { button.hidden = true })
  window.addEventListener('focus', () => track(document.activeElement))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) dismiss()
    else track(document.activeElement)
  })
  document.addEventListener('keydown', e => {
    if (e.altKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyX' && !e.isComposing && editorFocused()) {
      e.preventDefault()
      if (!e.repeat) toggle()
    }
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
    if (!box || replyId(box) !== target) return dismiss()
    if (open) {
      const width = Math.min(innerWidth-20, 410)
      const height = Math.min(innerHeight-20, contentHeight)
      const left = anchor.right + 12
      position ??= {
        x: left + width < innerWidth ? left : anchor.left > width+20 ? anchor.left-width-12 : innerWidth-width-16,
        y: anchor.top - height/2
      }
      position.x = clamp(position.x, innerWidth-width)
      position.y = clamp(position.y, innerHeight-height)
      Object.assign(frame.style, {width:width+'px', height:height+'px', left:position.x+'px', top:position.y+'px'})
      return
    }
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
    if (!box || replyId(box) !== target || (!open && !editorFocused())) return dismiss()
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
    open = !open
    frame.hidden = !open
    button.hidden = open
    button.setAttribute('aria-expanded', String(open))
    if (!open) {
      post('wellput-sleep')
      box.focus({preventScroll:true})
    }
    layout()
    if (open) {
      if (readyTarget === target) readyTarget = undefined
      theme = undefined
      syncTheme()
      frame.focus()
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
      contentHeight = Math.ceil(e.data.height)
      frame.classList.add('loaded')
      layout()
    }
    else if(e.data?.drag){
      const shield=document.createElement('div')
      shield.style.cssText='position:absolute;inset:0;pointer-events:auto;cursor:grabbing;user-select:none'
      root.append(shield)
      const {x,y}=position
      shield.onmousemove=event=>{
        if(!event.buttons)return shield.remove()
        position.x=x+event.screenX-e.data.drag.x
        position.y=y+event.screenY-e.data.drag.y
        layout()
      }
      shield.onmouseup=()=>shield.remove()
      shield.onmouseleave=()=>shield.remove()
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
    if (box) syncTheme()
    layout()
  }, 600)
  track(document.activeElement)
})()
