const path=require('node:path')
const fs=require('node:fs')
const os=require('node:os')

function locations(platform=process.platform,home=os.homedir(),env=process.env){
  if(platform==='win32')return {base:path.join(env.LOCALAPPDATA,'Wellput')}
  if(platform==='darwin'){
    const support=path.join(home,'Library','Application Support')
    return {base:path.join(support,'Wellput'),chrome:path.join(support,'Google','Chrome','NativeMessagingHosts')}
  }
  if(platform==='linux'){
    const config=env.CHROME_CONFIG_HOME||env.XDG_CONFIG_HOME||path.join(home,'.config')
    return {base:path.join(env.XDG_DATA_HOME||path.join(home,'.local','share'),'Wellput'),
      chrome:path.join(config,'google-chrome','NativeMessagingHosts')}
  }
  throw Error('Use Windows, macOS or Linux.')
}
function findCli(){
  for(const directory of process.env.PATH.split(':')){
    if(!path.isAbsolute(directory))continue
    const file=path.join(directory,'codex')
    try{fs.accessSync(file,fs.constants.X_OK);if(fs.statSync(file).isFile())return file}catch{}
  }
  throw Error('Install Codex CLI first, then retry.')
}
function unixHost(dir,chrome,manifest,codex){
  const quote=value=>"'"+value.replaceAll("'","'\\''")+"'"
  const launcher=path.join(dir,'launch')
  const bins=[path.dirname(process.execPath),path.dirname(codex)].join(':')
  fs.writeFileSync(launcher,'#!/bin/sh\nexport PATH='+quote(bins)+':"$PATH"\nexec '+quote(process.execPath)+' '+quote(path.join(dir,'bridge.cjs'))+' --shared\n',{mode:0o700})
  fs.chmodSync(launcher,0o700)
  fs.mkdirSync(chrome,{recursive:true})
  fs.writeFileSync(path.join(chrome,manifest.name+'.json'),JSON.stringify({...manifest,path:launcher},null,2))
}
module.exports={locations,findCli,unixHost}
