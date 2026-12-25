const UserError=require('./user-error')
// Chrome uses a little-endian, length-prefixed message per native request.
// A login port also receives the public authorization URL before the final reply.
module.exports=function listen(generate) {
  function send(value,done) {
    const payload=Buffer.from(JSON.stringify(value))
    const header=Buffer.alloc(4)
    header.writeUInt32LE(payload.length)
    process.stdout.write(Buffer.concat([header,payload]),done)
  }
  const finish=value=>send(value,()=>process.exit(0))
  let buffer=Buffer.alloc(0)
  process.stdin.on('data',async function receive(chunk){
    buffer=Buffer.concat([buffer,chunk])
    if(buffer.length<4) return
    const size=buffer.readUInt32LE()
    if(size>1500000) {
      process.stdin.off('data',receive)
      return finish({error:'Please shorten the input.'})
    }
    if(buffer.length<size+4) return
    process.stdin.off('data',receive)
    try {
      const data=JSON.parse(buffer.subarray(4,size+4))
      const controller=new AbortController()
      // connectNative closes stdin on popup cancellation or tab closure.
      // Keep reading while the authorization callback is outstanding.
      if(data.type==='login')process.stdin.once('end',()=>controller.abort())
      else process.stdin.pause()
      const result=await generate(data,send,controller.signal)
      if(controller.signal.aborted)process.exit(0)
      finish(result)
    } catch(e){finish({error:e instanceof UserError?e.message:'Wellput could not complete the request. Check setup and try again.'})}
  })
}
