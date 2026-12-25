// Run with Windows x64 Node 26 from the project root.
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const esbuild=require('esbuild')
const manifest=require('../extension/manifest.json')
const test=process.argv.includes('--test')
const suffix=test?'Test':''
const name='local.wellput.writer'+suffix.toLowerCase()
const id=test?undefined:process.env.WELLPUT_STORE_ID
const devId=createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex')
  .slice(0,32).replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)))
if(id && !/^[a-p]{32}$/.test(id))throw Error('Invalid Chrome Web Store ID')
if(process.platform!=='win32'||process.arch!=='x64')throw Error('Build with Windows x64 Node')
const run=(file,args)=>execFileSync(file,args,{stdio:'inherit',windowsHide:true})
const save=(file,value)=>fs.writeFileSync('build/'+file,value)
fs.mkdirSync('build',{recursive:true})
fs.mkdirSync('dist',{recursive:true})
const icon=fs.readFileSync('extension/icons/128.png')
const header=Buffer.from('00000100010080800000000020000000000016000000','hex')
header.writeUInt32LE(icon.length,14)
save('wellput.ico',Buffer.concat([header,icon]))
save('native.json',JSON.stringify({
  name,description:'Wellput Companion',path:'Wellput.exe',type:'stdio',
  allowed_origins:['chrome-extension://'+(id||devId)+'/']
},null,2))
run(path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),
  ['/nologo','/target:exe','/optimize+','/reference:System.Security.dll','/out:'+path.resolve('build/Vault.exe'),path.resolve('installer/Vault.cs')])
esbuild.buildSync({entryPoints:['host/installed.js'],platform:'node',bundle:true,
  define:{WELLPUT_FOLDER:JSON.stringify('Wellput'+suffix)},outfile:'build/host.cjs'})
save('sea.json',JSON.stringify({main:'build/host.cjs',output:'build/Wellput.exe',
  disableExperimentalSEAWarning:true,execArgvExtension:'none'}))
run(process.execPath,['--build-sea=build/sea.json'])
const license='build/node-'+process.version+'.txt'
if(!fs.existsSync(license))run('curl.exe',['-fsSL','https://raw.githubusercontent.com/nodejs/node/'+process.version+'/LICENSE','-o',license])
const notices=[license,'extension/LICENSE']
for(const pkg of ['jose','eventsource-parser','proper-lockfile','graceful-fs','retry','signal-exit']){
  const dir='node_modules/'+pkg
  const file=fs.readdirSync(dir).find(n=>/^licen[sc]e(\.|$)/i.test(n))
  if(!file)throw Error('Missing license for '+pkg)
  notices.push(dir+'/'+file)
}
save('ThirdParty.txt',notices.map(f=>f+'\n\n'+fs.readFileSync(f,'utf8')).join('\n\n'))
run(process.env.ISCC||'build/inno/ISCC.exe',['/Qp','/DSuffix='+suffix,'/DHostName='+name,
  '/DVersion='+manifest.version,path.resolve('installer/Wellput.iss')])
if(!test)save('installer-target.json',JSON.stringify({id:id||devId,store:!!id}))
console.log('Built for',id||devId,id?'(store)':'(unpacked)')
