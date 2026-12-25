#!/usr/bin/env node
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {execFileSync,spawn}=require('node:child_process')
const {locations}=require('./platform')
const source=path.join(__dirname,'extension')
const {key,version}=require('./extension/manifest.json')
const id=createHash('sha256').update(Buffer.from(key,'base64')).digest('hex')
  .slice(0,32).replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)))
const folder=path.join(locations().base,'Extension')
try{
  execFileSync(process.execPath,[path.join(__dirname,'bridge.cjs'),'--setup',id],{stdio:'inherit'})
  fs.mkdirSync(folder,{recursive:true})
  fs.cpSync(source,folder,{recursive:true})
  fs.copyFileSync(path.join(__dirname,'bridge.cjs'),path.join(folder,'bridge.cjs'))
  fs.writeFileSync(path.join(folder,'setup.json'),JSON.stringify({local:path.join(folder,'bridge.cjs')}))
  console.log('Wellput '+version+' is ready at '+folder)
  console.log('In Chrome, open chrome://extensions and enable Developer mode.')
  console.log('Choose Load unpacked and select the Extension folder above. For updates, click Reload instead.')
  const opener={win32:'explorer.exe',darwin:'open',linux:'xdg-open'}[process.platform]
  const args=process.platform==='win32'?['/select,',folder]:
    process.platform==='darwin'?['-R',folder]:[path.dirname(folder)]
  if(!process.argv.includes('--no-open')&&(process.platform!=='linux'||process.env.DISPLAY||process.env.WAYLAND_DISPLAY))
    spawn(opener,args,{detached:true,stdio:'ignore'}).on('error',()=>console.log('Select the folder manually.')).unref()
}catch(e){console.error('Setup did not finish. '+e.message);process.exitCode=1}
