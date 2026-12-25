// Local OAuth provider fixture. The only HTTP connection is the loopback callback.
const assert=require('node:assert/strict')
const {generateKeyPair,SignJWT}=require('jose')
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {vault}=require('./host/session')
const companion=require('./host/companion')
const localFetch=global.fetch

;(async()=>{
  const folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'wellput-test-'))
  const store=vault(folder,path.resolve('build/Vault.exe'))
  const {publicKey,privateKey}=await generateKeyPair('RS256')
  const run=companion(store,publicKey)
  let scope='openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
  let nonce,challenge,firstHost,rotations=0,revoked=false,limit=false,badNonce=false
  const replies=[]
  const check=[]
  global.fetch=async(url,options)=>{
    const fields=options.body
    if(url==='https://auth.openai.com/api/accounts/oauth/token'){
      check.push(fields.get('client_id')==='oaiapp_test')
      if(fields.get('grant_type')==='refresh_token'){
        rotations++
        check.push(fields.get('refresh_token')==='refresh-one')
        return Response.json({access_token:'two',refresh_token:'refresh-two',expires_in:3600,token_type:'Bearer'})
      }
      check.push(createHash('sha256').update(fields.get('code_verifier')).digest('base64url')===challenge)
      const jwt=await new SignJWT({nonce:badNonce?'incorrect':nonce})
        .setProtectedHeader({alg:'RS256'}).setSubject('test').setAudience('oaiapp_test')
        .setIssuer('https://auth.openai.com').setExpirationTime('5m').sign(privateKey)
      return Response.json({scope,access_token:'one',refresh_token:'refresh-one',token_type:'Bearer',
        expires_in:3600,id_token:jwt})
    }
    if(url==='https://auth.openai.com/api/accounts/oauth/revoke'){
      revoked=fields.get('token')==='refresh-two'
      return new Response('')
    }
    check.push(options.headers.authorization==='Bearer two')
    if(url==='https://api.openai.com/v1/models')return Response.json({models:[
      {visibility:'list',slug:'test',display_name:'Example'},
      {visibility:'hidden',slug:'other'}
    ]})
    if(url==='https://api.openai.com/v1/responses'){
      const data=JSON.parse(fields)
      check.push(data.stream&&!data.store&&data.text.format.type==='json_schema'&&data.model==='test')
      replies.push(data)
      const event=limit?{type:'response.failed',response:{error:{code:'subscription_sharing_usage_limit_exceeded'}}}:
        {type:'response.completed',response:{output:[{content:[{type:'output_text',text:'{"draft":"Corrected!"}'}]}]}}
      return new Response('data: '+JSON.stringify(event)+'\n\n')
    }
    throw Error('Unexpected request')
  }
  async function connect(){
    let called
    const result=await run({type:'login'},({authorize})=>{
      const params=new URL(authorize).searchParams
      nonce=params.get('nonce')
      challenge=params.get('code_challenge')
      const host=params.get('ext_agent_host_id')
      if(!firstHost)firstHost=host
      assert.equal(host,firstHost)
      const callback=new URL(params.get('redirect_uri'))
      callback.searchParams.set('client_id','oaiapp_test')
      callback.searchParams.set('state',params.get('state'))
      callback.searchParams.set('code','fixture')
      called=localFetch(callback).then(r=>r.text())
    })
    await called
    return result
  }
  try {
    assert.deepEqual(await run({type:'status'}),{signedIn:false,plan:true})
    badNonce=true
    assert.match((await connect()).error,/verify/)
    badNonce=false
    const full=scope
    scope='openid'
    assert.match((await connect()).error,/allow ChatGPT/)
    scope=full
    assert.deepEqual(await connect(),{signedIn:true})
    assert.equal(fs.readFileSync(path.join(folder,'session.dpapi')).includes('refresh-one'),false)
    await store.update((profile,save)=>{profile.tokens.expires=0;save()})
    const results=await Promise.all([run({type:'models'}),run({type:'models'})])
    assert.equal(rotations,1)
    for(const result of results)assert.equal(result.models.length,1)
    const draft=await run({mode:'grammar',draft:'corrected'})
    assert.equal(draft.draft,'Corrected!')
    limit=true
    assert.equal((await run({mode:'grammar',draft:'hello'})).usage,true)
    assert.equal(replies.length,2)
    assert.equal((await run({type:'logout'})).signedIn,false)
    assert.ok(revoked)
    assert.equal(store.read().tokens,undefined)
    assert.equal(store.read().clientId,'oaiapp_test')
    assert.ok(check.length>8&&check.every(Boolean))
    console.log('OAuth, nonce rejection, consent, Windows encryption, refresh rotation, streaming and logout passed.')
  }finally{
    global.fetch=localFetch
    fs.rmSync(folder,{recursive:true,force:true})
  }
})()
