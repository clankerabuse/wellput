// Exercise the real framing and error handling without starting Codex.
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const fixture=`
  const UserError=require('./host/user-error')
  require('./host/native')(async data=>{
    if(data.validation)throw new UserError('Choose a length.')
    throw Error('Private diagnostic: '+process.cwd())
  })
`
function request(body,size=Buffer.byteLength(body)){
  const header=Buffer.alloc(4)
  header.writeUInt32LE(size)
  const {status,stdout,stderr}=spawnSync(process.execPath,['-e',fixture],{
    input:Buffer.concat([header,Buffer.from(body)]),timeout:5000
  })
  assert.equal(status,0)
  assert.equal(stderr.length,0)
  assert.equal(stdout.readUInt32LE(),stdout.length-4)
  return JSON.parse(stdout.subarray(4)).error
}
assert.equal(request('{"validation":true}'),'Choose a length.')
assert.equal(request('',1500001),'Please shorten the input.')
for(const body of ['{}','invalid private input']){
  assert.equal(request(body),'Wellput could not complete the request. Check setup and try again.')
}
console.log('Native message framing and error privacy passed.')
