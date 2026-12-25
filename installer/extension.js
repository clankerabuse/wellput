const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const manifest=require('../extension/manifest.json')
const {key,...store}=manifest
const files=['manifest.json','welcome.html','welcome.js','welcome.css','flight.svg','mark.svg',
  'bubble.js','panel.html','panel.js','count.js','style.css','worker.js','LICENSE',
  ...[16,32,48,128].map(size=>'icons/'+size+'.png')]
require('esbuild').buildSync({entryPoints:['host/main.js'],platform:'node',bundle:true,outfile:'extension/bridge.cjs'})
const hash=require('node:crypto').createHash('sha256').update(fs.readFileSync('extension/bridge.cjs')).digest('hex')
function config(dir,local){
  fs.writeFileSync(dir+'/setup.json',JSON.stringify({hash,local:local?path.resolve(dir,'bridge.cjs'):undefined}))
}
config('extension',true)
files.push('bridge.cjs')
function stage(dir){
  fs.mkdirSync(dir+'/icons',{recursive:true})
  for(const file of files)fs.copyFileSync('extension/'+file,dir+'/'+file)
}
fs.mkdirSync('dist',{recursive:true})
stage('build/store')
config('build/store',false)
fs.writeFileSync('build/store/manifest.json',JSON.stringify(store,null,2))
execFileSync('tar.exe',['-a','-cf',path.resolve('dist/Wellput-Chrome.zip'),'-C','build/store',...files,'setup.json'],
  {stdio:'inherit',windowsHide:true})
console.log('Chrome Web Store archive ready. No embedded Windows binaries.')
stage('dist/Wellput-local')
config('dist/Wellput-local',true)

const pkg='build/github'
fs.mkdirSync(pkg,{recursive:true})
fs.copyFileSync('installer/github.cjs',pkg+'/setup.cjs')
fs.copyFileSync('host/platform.js',pkg+'/platform.js')
fs.copyFileSync('extension/bridge.cjs',pkg+'/bridge.cjs')
fs.mkdirSync(pkg+'/extension/icons',{recursive:true})
const assets=files.filter(file=>file!=='bridge.cjs')
for(const file of assets)fs.copyFileSync('extension/'+file,pkg+'/extension/'+file)
fs.writeFileSync(pkg+'/package.json',JSON.stringify({
  name:'wellput-setup',version:manifest.version,private:true,bin:{'wellput-setup':'setup.cjs'},
  engines:{node:'>=20'},files:['setup.cjs','platform.js','bridge.cjs',...assets.map(file=>'extension/'+file)]
},null,2))
const npm=process.env.npm_execpath||path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')
execFileSync(process.execPath,[npm,'pack','--ignore-scripts','--silent','--pack-destination',path.resolve('dist')],{cwd:pkg,stdio:'inherit'})
