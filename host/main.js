const {spawn,spawnSync,execFileSync} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')


// Only an explicitly registered CLI bridge shares the existing Codex profile.
const shared=process.argv[2]==='--shared'
const paused=path.join(__dirname,'disconnected')
function prepareProfile(){
  for(const name of ['OPENAI_API_KEY','CODEX_API_KEY','CODEX_ACCESS_TOKEN','OPENAI_BASE_URL'])
    delete process.env[name]
  if(shared){
    const config=require('node:fs').readFileSync(path.join(__dirname,'cli.json'),'utf8')
    const {home,codex}=JSON.parse(config)
    process.env.CODEX_HOME=home
    process.env.WELLPUT_CODEX=codex
    return
  }
  isolateProfile()
}

function isolateProfile() {
  const home = path.join(process.env.LOCALAPPDATA,'Wellput','codex')
  fs.mkdirSync(home,{recursive:true})
  if (fs.realpathSync(home).toLowerCase() !== home.toLowerCase())
    throw Error('Check the Wellput profile folder.')
  process.env.CODEX_HOME = home
  for (const name of ['OPENAI_API_KEY','CODEX_API_KEY','CODEX_ACCESS_TOKEN','OPENAI_BASE_URL'])
    delete process.env[name]
}

function signedIn(codex) {
  const result=spawnSync(codex,['login','status'],{windowsHide:true,timeout:10000,stdio:['ignore','pipe','pipe']})
  const message=String(result.stderr)+String(result.stdout)
  if(result.status===0)return /ChatGPT/i.test(message)
  if(/not logged in/i.test(message))return false
  throw Error('Could not check your Codex sign-in.')
}

async function account(codex,type) {
  if(shared){
    if(type==='logout')fs.writeFileSync(paused,'')
    if(type==='login')fs.rmSync(paused,{force:true})
    const disconnected=fs.existsSync(paused)
    return {shared:true,disconnected,signedIn:!disconnected&&signedIn(codex)}
  }
  if (type !== 'status') {
    // Keep the browser callback URL and all CLI output out of Chrome.
    await new Promise((resolve,reject)=>{
      const child=spawn(codex,[type],{windowsHide:true,stdio:'ignore',timeout:300000})
      child.once('error',()=>reject(Error('Could not start Codex.')))
      child.once('close',resolve)
    })
  }
  return {signedIn:signedIn(codex)}
}

function locateCodex() {
  const configured = process.env.WELLPUT_CODEX
  // Store installs can leave the previous version on disk during an update.
  const packaged = /[\\/]WindowsApps[\\/]OpenAI\.Codex_/i.test(configured || '')
  if (configured && !packaged && fs.existsSync(configured)) return configured
  if(process.platform!=='win32')throw Error('Codex moved. Run Wellput setup again.')
  const powershell = path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  try {
    const current = execFileSync(powershell,['-NoProfile','-NonInteractive','-Command',`
      [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
      $app = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue |
        Where-Object PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0' | Select-Object -First 1
      if ($app) { Join-Path $app.InstallLocation 'app\\resources\\codex.exe' }
    `],{encoding:'utf8',windowsHide:true,timeout:10000,stdio:['ignore','pipe','ignore']}).trim()
    if (current && fs.existsSync(current)) return current
  } catch { /* Fall back to the setup path if package lookup is unavailable. */ }
  if (configured && fs.existsSync(configured)) return configured
  if (!configured) return 'codex.exe'
  throw Error('Could not find Codex. Check the installation and run setup.ps1.')
}

function catalog(codex) {
  try {
    const raw=execFileSync(codex,['debug','models'],{
      encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','ignore']
    })
    return JSON.parse(raw).models.filter(m=>m.visibility==='list')
      .sort((a,b)=>a.priority-b.priority).map(m=>({
        id:m.slug,name:m.display_name,description:m.description,
        standard:m.default_reasoning_level,levels:m.supported_reasoning_levels||[]
      }))
  } catch { throw Error('Could not load models. Reopen Wellput to retry or use Default.') }
}

async function generate(data) {
  prepareProfile()
  const codex = locateCodex()
  if (['login','logout','status'].includes(data.type)) return account(codex,data.type)
  if ((shared&&fs.existsSync(paused))||!signedIn(codex)) return {signedIn:false,error:'Sign in with ChatGPT to continue.'}
  if (data.type==='models') return {models:catalog(codex)}
  const options=[]
  if(data.model){
    const model=catalog(codex).find(m=>m.id===data.model)
    if(!model) throw Error('That model is unavailable. Choose another model or Default.')
    options.push('--model',model.id)
    if(data.effort){
      if(!model.levels.some(l=>l.effort===data.effort)) throw Error('Choose a supported reasoning level.')
      options.push('-c','model_reasoning_effort='+JSON.stringify(data.effort))
    }
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'wellput-'))
  const out = path.join(dir,'response.json')
  const schema = path.join(dir,'schema.json')
  try {
    return await require('./write')(data, async (input,format)=>{
      fs.writeFileSync(schema,JSON.stringify(format))
      await new Promise((resolve,reject)=>{
        const proc = spawn(codex,
          ['exec','--ignore-user-config','--ephemeral','--skip-git-repo-check','--sandbox','read-only',
           ...options,'--disable','shell_tool','--output-schema',schema,'-o',out,'-'],
          {cwd:dir,windowsHide:true,stdio:['pipe','ignore','pipe'],timeout:300000})
        let errors=''
        proc.stderr.on('data',b=>errors=(errors+b).slice(-3000))
        proc.on('error',()=>reject(Error('Run setup again to locate Codex.')))
        proc.stdin.on('error',()=>{})
        proc.on('close',code=>{
          if(!code && fs.existsSync(out)) return resolve()
          if(process.env.WELLPUT_DEBUG) console.error(errors)
          reject(Error('Codex could not finish. Check your Codex sign-in and usage, then retry.'))
        })
        proc.stdin.end(input)
      })
      const result = JSON.parse(fs.readFileSync(out,'utf8'))
      fs.unlinkSync(out)
      return result
    })
  } finally { fs.rmSync(dir,{recursive:true,force:true}) }
}

if(process.argv[2]==='--setup')require('./register')(locateCodex,signedIn)
else require('./native')(generate)
