const {locations,findCli,unixHost}=require('./platform')
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')

module.exports=function register(locateCodex,signedIn){
  try{
    const id=process.argv[3]
    if(!/^[a-p]{32}$/.test(id))throw Error('Use the setup command from the Wellput extension.')
    if(parseInt(process.versions.node)<20)throw Error('Node.js 20+ is required.')
    const win=process.platform==='win32'
    const paths=locations()
    const dir=win?path.join(process.env.LOCALAPPDATA,'Wellput','Bridge'):path.join(paths.base,'Bridge')
    const home=path.resolve(process.env.CODEX_HOME||path.join(require('node:os').homedir(),'.codex'))
    const system=win?path.join(process.env.SystemRoot,'System32'):''
    const find=name=>{
      try{return execFileSync(path.join(system,'where.exe'),['$PATH:'+name],{encoding:'utf8',stdio:'pipe'}).split(/\r?\n/)[0]}
      catch{return ''}
    }
    const npm=win?find('codex.cmd'):''
    const vendor=path.join(path.dirname(npm),'node_modules','@openai','codex','node_modules','@openai')
    const arch=process.arch==='arm64'?'arm64':'x64'
    const target=arch==='arm64'?'aarch64':'x86_64'
    const bundled=path.join(vendor,'codex-win32-'+arch,'vendor',target+'-pc-windows-msvc','codex','codex.exe')
    process.env.WELLPUT_CODEX=!win?findCli():find('codex.exe')||(npm&&fs.existsSync(bundled)?bundled:'')
    const codex=locateCodex()
    if(!path.isAbsolute(codex)||!fs.existsSync(codex))throw Error('Install the Codex CLI first, then retry.')
    const active=signedIn(codex)
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
    if(!win)fs.chmodSync(dir,0o700)
    const save=(file,value)=>fs.writeFileSync(path.join(dir,file),value,{mode:0o600})
    save('cli.json',JSON.stringify({home,codex}))
    fs.copyFileSync(__filename,path.join(dir,'bridge.cjs'))
    const name='local.wellput.writer'
    const manifest={name,description:'Wellput for Codex',type:'stdio',allowed_origins:['chrome-extension://'+id+'/']}
    if(!win)unixHost(dir,paths.chrome,manifest,codex)
    else {
      save('launch.cmd','@echo off\r\nchcp 65001 >nul\r\n"'+process.execPath.replaceAll('%','%%')+'" "%~dp0bridge.cjs" --shared\r\n')
      save('native.json',JSON.stringify({...manifest,path:path.join(dir,'launch.cmd')}))
      execFileSync(path.join(system,'reg.exe'),['add','HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\'+name,
        '/ve','/t','REG_SZ','/d',path.join(dir,'native.json'),'/f'],{stdio:'pipe'})
    }
    fs.rmSync(path.join(dir,'disconnected'),{force:true})
    console.log(active?'Connected to Codex. Return to Wellput in Chrome.':'Setup complete. Run codex login and sign in with ChatGPT.')
  }catch(error){console.error(error.message);process.exitCode=1}
}
