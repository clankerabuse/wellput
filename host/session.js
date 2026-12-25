const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const {randomUUID}=require('node:crypto')
const {lock}=require('proper-lockfile')

class UserError extends Error {
  constructor(message,details={}) { super(message); this.details=details }
}

function vault(folder,exe=path.join(path.dirname(process.execPath),'Vault.exe')) {
  fs.mkdirSync(folder,{recursive:true})
  const file=path.join(folder,'session.dpapi')
  function crypt(command,input) {
    return execFileSync(exe,[command],{input,stdio:'pipe',windowsHide:true,timeout:10000})
  }
  function read() {
    if(!fs.existsSync(file))return {}
    try {return JSON.parse(crypt('open',fs.readFileSync(file)))}
    catch {throw new UserError('Windows couldn’t unlock your connection. Reinstall the companion under your Windows account.')}
  }
  function save(profile) {
    const tmp=file+'.tmp'
    fs.writeFileSync(tmp,crypt('seal',Buffer.from(JSON.stringify(profile))))
    fs.renameSync(tmp,file)
  }
  // Native requests from separate tabs are separate processes. Only one may
  // register, rotate a refresh token or sign out at a time.
  async function update(fn) {
    const release=await lock(folder,{stale:30000,retries:{retries:20,minTimeout:150,maxTimeout:500}})
      .catch(()=>{throw new UserError('Another Wellput window is connecting. Finish there and try again.')})
    try {
      const profile=read()
      if(!profile.host) {
        profile.host='urn:uuid:'+randomUUID()
        save(profile)
      }
      return await fn(profile,()=>save(profile))
    } finally {await release()}
  }
  return {read,update}
}

module.exports={vault,UserError}
