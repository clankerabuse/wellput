const {spawn}=require('node:child_process')
const data=Buffer.from(JSON.stringify({source:{author:'@writer',text:'Why write short posts?'},original:'i think writing short posts makes me figure out what i actually mean',limit:140}))
const len=Buffer.alloc(4)
len.writeUInt32LE(data.length)
const proc=spawn('cmd.exe',['/d','/c','host\\launch.cmd'],{env:{...process.env,WELLPUT_DEBUG:'1'},stdio:['pipe','pipe','inherit']})
let buf=Buffer.alloc(0)
proc.stdout.on('data',d=>buf=Buffer.concat([buf,d]))
proc.on('close',()=>{
  console.log(buf.subarray(4).toString())
  if(buf.readUInt32LE()!==buf.length-4||!JSON.parse(buf.subarray(4)).draft) process.exitCode=1
})
proc.stdin.end(Buffer.concat([len,data]))
