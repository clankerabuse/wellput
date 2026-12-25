const {createParser}=require('eventsource-parser')
const {UserError}=require('./session')
const {login,logout,access,request,resource,clear}=require('./signin')
const write=require('./write')

function failure(code,status) {
  if(code==='subscription_sharing_usage_limit_exceeded'||status===429)
    return new UserError('ChatGPT usage limit reached. Check your usage in ChatGPT.',{usage:true})
  if(code==='subscription_sharing_user_not_eligible'||status===403)
    return new UserError('Check that your ChatGPT plan and workspace allow plan usage for Wellput.',{usage:true})
  if(status===400) return new UserError('ChatGPT couldn’t use these settings. Choose Default and try again.')
  return new UserError('ChatGPT couldn’t finish this request. Try again in a moment.')
}

async function api(store,endpoint,body) {
  let token
  for(let attempt=0;attempt<2;attempt++){
    token=await access(store,token)
    const response=await request(resource+endpoint,{
      method:body?'POST':'GET',signal:AbortSignal.timeout(120000),
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:body?JSON.stringify(body):undefined
    })
    if(response.ok)return response
    if(response.status!==401) {
      const error=await response.json().catch(()=>null)
      throw failure(error?.error?.code,response.status)
    }
  }
  await store.update((profile,save)=>{
    if(profile.tokens?.access===token)clear(profile,save)
  })
  throw new UserError('Reconnect your ChatGPT account.',{signedIn:false})
}

async function models(store) {
  const catalog=await (await api(store,'/models')).json()
  return catalog.models.filter(m=>m.visibility==='list').map(m=>({
    id:m.slug,name:m.display_name||m.slug,description:m.description,
    standard:m.default_reasoning_level,levels:m.supported_reasoning_levels||[]
  }))
}

async function completion(stream) {
  let result
  const parser=createParser({onEvent:({data})=>{
    if(data==='[DONE]')return
    const event=JSON.parse(data)
    if(['response.incomplete','response.failed','error'].includes(event.type))
      throw failure(event.response?.error?.code||event.error?.code||event.code)
    if(event.type==='response.completed') {
      const text=event.response.output.flatMap(item=>item.content||[])
        .filter(item=>item.type==='output_text').map(item=>item.text).join('')
      if(!text)throw new UserError('ChatGPT didn’t return a draft. Try rephrasing your request.')
      result=JSON.parse(text)
    }
  }})
  for await(const chunk of stream.pipeThrough(new TextDecoderStream())){
    parser.feed(chunk)
    if(result)return result
  }
  throw new UserError('Connection interrupted. Your draft is unchanged. Try again.')
}

module.exports=function companion(store,jwks) {
  return async function handle(data,send,signal) {
    try {
      if(data.type==='status')return {signedIn:!!store.read().tokens,plan:true}
      if(data.type==='logout')return await store.update(logout)
      if(data.type==='login')return await login(store,url=>send({authorize:url}),jwks,signal)
      if(data.type==='models')return {models:await models(store)}
      const model=data.model||(await models(store))[0]?.id
      if(!model)throw new UserError('No models available. Check your ChatGPT plan.')
      return await write(data,async(input,schema)=>{
        const response=await api(store,'/responses',{
          model,store:false,stream:true,input:[{role:'user',content:input}],
          reasoning:data.effort?{effort:data.effort}:undefined,
          text:{format:{type:'json_schema',name:'wellput',strict:true,schema}}
        })
        return completion(response.body)
      })
    } catch(error){
      // Never return raw network, callback, file, JWT or parsing errors to Chrome.
      if(error instanceof UserError)return {error:error.message,...error.details}
      return {error:'Wellput couldn’t complete the request. Check your connection and retry.'}
    }
  }
}
