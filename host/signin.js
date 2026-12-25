const {createServer}=require('node:http')
const {randomBytes,createHash}=require('node:crypto')
const {createRemoteJWKSet,jwtVerify}=require('jose')
const {UserError}=require('./session')
const issuer='https://auth.openai.com'
const resource='https://api.openai.com/v1'
const auth=issuer+'/api/accounts/'
const keys=createRemoteJWKSet(new URL(issuer+'/.well-known/jwks.json'))
const client='dynamic_agent_client'
const random=()=>randomBytes(32).toString('base64url')
const permission='chatgpt.tokens.use.direct'
const declined='To write with Wellput, allow ChatGPT plan usage when signing in.'
const reconnect='Sign in with ChatGPT again to continue.'

async function request(url,options={}) {
  try {
    return await fetch(url,{signal:AbortSignal.timeout(20000),...options,redirect:'error'})
  } catch {throw new UserError('Couldn’t reach OpenAI. Check your connection and try again.')}
}

// No port is open outside a user-initiated sign-in. The browser receives
// only a static completion page, never tokens or echoed callback arguments.
async function authorize(profile,open,exchange,signal) {
  const state=random(), nonce=random(), verifier=random()
  const server=createServer()
  await new Promise((resolve,reject)=>{
    server.once('error',reject)
    server.listen(0,'127.0.0.1',resolve)
  })
  const host='127.0.0.1:'+server.address().port
  const redirect='http://'+host+'/auth/callback'
  const params=new URLSearchParams({
    client_id:profile.clientId||client,ext_agent_host_id:profile.host,
    response_type:'code',redirect_uri:redirect,resource,state,nonce,
    scope:'openid profile email offline_access resource.invoke '+permission,
    code_challenge_method:'S256',
    code_challenge:createHash('sha256').update(verifier).digest('base64url')
  })
  if(!profile.clientId)params.set('agent_name_hint','Wellput')
  let timeout
  try {
    await new Promise((resolve,reject)=>{
      signal?.throwIfAborted()
      signal?.addEventListener('abort',()=>reject(signal.reason),{once:true})
      timeout=setTimeout(()=>reject(new UserError('Sign-in timed out. Try again.')),300000)
      let accepted=false
      server.on('request',async(req,res)=>{
        res.setHeader('Cache-Control','no-store')
        res.setHeader('Referrer-Policy','no-referrer')
        res.setHeader('Content-Security-Policy',"default-src 'none'")
        res.setHeader('Content-Type','text/plain; charset=utf-8')
        if(accepted || req.method!=='GET'||req.headers.host!==host||!req.url.startsWith('/auth/callback?')){
          res.writeHead(404).end();return
        }
        const q=new URL(req.url,redirect).searchParams
        if(q.get('state')!==state || q.getAll('state').length!==1){
          res.writeHead(400).end('Invalid sign-in attempt.');return
        }
        accepted=true
        clearTimeout(timeout)
        try {
          if(q.has('error'))throw new UserError(q.get('error')==='access_denied'?declined:reconnect)
          const id=q.get('client_id')||profile.clientId
          if(!id||id===client||!q.get('code')||(profile.clientId&&profile.clientId!==id))
            throw new UserError('Couldn’t confirm this connection. Please try signing in again.')
          await exchange(id,nonce,{grant_type:'authorization_code',code:q.get('code'),
            code_verifier:verifier,redirect_uri:redirect})
          res.end('Connected. Return to Wellput in Chrome.')
          resolve()
        } catch(e){res.end('Return to Wellput to finish setup.');reject(e)}
      })
      open(auth+'authorize?'+params)
    })
  } finally {
    clearTimeout(timeout)
    server.close()
    server.closeIdleConnections()
  }
}

function clear(profile,save) {
  delete profile.tokens
  save()
}

async function exchange(profile,save,grant,nonce,jwks=keys) {
  const response=await request(auth+'oauth/token',{method:'POST',
    body:new URLSearchParams({...grant,client_id:profile.clientId,resource})})
  const data=await response.json().catch(()=>({}))
  if(!response.ok){
    const code=data.error?.code||data.error
    if(['invalid_grant','invalid_refresh_token','token_expired','refresh_token_expired',
        'refresh_token_invalidated','refresh_token_reused'].includes(code)){
      clear(profile,save)
      throw new UserError(reconnect,{signedIn:false})
    }
    throw new UserError('Couldn’t renew your ChatGPT connection. Try again in a moment.')
  }
  if(nonce || data.id_token) {
    try {
      const {payload}=await jwtVerify(data.id_token,jwks,{
        issuer,audience:profile.clientId,algorithms:['RS256'],requiredClaims:['sub','exp']
      })
      if((nonce && payload.nonce!==nonce)||(profile.subject && profile.subject!==payload.sub))
        throw Error()
      profile.subject=payload.sub
    } catch {throw new UserError('Couldn’t verify your ChatGPT account. Sign in again.')}
  }
  const scope=data.scope??profile.tokens?.scope
  if(!scope?.split(/\s+/).includes(permission)){
    clear(profile,save)
    throw new UserError(declined,{signedIn:false})
  }
  const refresh=data.refresh_token||profile.tokens?.refresh
  if(!data.access_token || !refresh || !(data.expires_in>0) || data.token_type?.toLowerCase()!=='bearer')
    throw new UserError('ChatGPT didn’t return a complete session. Sign in again.')
  profile.tokens={access:data.access_token,refresh,scope,expires:Date.now()+data.expires_in*1000}
  save()
}

async function logout(profile,save) {
  let confirmed=!profile.tokens
  for(let n=0;!confirmed && n<2;n++) {
    if(n)await new Promise(resolve=>setTimeout(resolve,600))
    const response=await request(auth+'oauth/revoke',{method:'POST',signal:AbortSignal.timeout(6000),
      body:new URLSearchParams({token:profile.tokens.refresh,token_type_hint:'refresh_token',client_id:profile.clientId})
    }).catch(()=>null)
    confirmed=response?.status===200
    if(response && response.status<500)break
  }
  clear(profile,save)
  return {signedIn:false,warning:confirmed?undefined:'Signed out here. To confirm disconnection, check ChatGPT settings.'}
}

async function login(store,open,jwks,signal) {
  // Don't hold a filesystem lock while waiting for a browser. Closing the
  // popup should allow an immediate retry.
  const pending=await store.update(profile=>profile)
  if(pending.tokens)return {signedIn:true}
  await authorize(pending,open,async(id,nonce,grant)=>{
    await store.update(async(profile,save)=>{
      signal?.throwIfAborted()
      if(profile.host!==pending.host||profile.clientId!==pending.clientId||profile.tokens)
        throw new UserError('Your connection changed. Reopen Wellput to check it.')
      profile.clientId=id
      save()
      await exchange(profile,()=>{signal?.throwIfAborted();save()},grant,nonce,jwks)
    })
  },signal)
  return {signedIn:true}
}

async function access(store,failedToken) {
  return store.update(async(profile,save)=>{
    if(!profile.tokens)throw new UserError(reconnect,{signedIn:false})
    if(profile.tokens.expires<Date.now()+60000 || failedToken===profile.tokens.access) {
      await exchange(profile,save,{grant_type:'refresh_token',refresh_token:profile.tokens.refresh})
    }
    return profile.tokens.access
  })
}

module.exports={login,logout,access,request,resource,clear}
