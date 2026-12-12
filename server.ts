import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'

const execute = promisify(execFile)
type NodeInfo = {
  name:string, region:string, host:string, cli:string,
  alias?:string, user?:string, magpie?:string
}
const configPath=process.env.FLEET_CONFIG || join(homedir(),'.magpie-fleet','config.json')
const {nodes,gateway,https=false}: {nodes:NodeInfo[],gateway:string,https?:boolean} =
  JSON.parse(readFileSync(configPath,'utf8').replace(/^\uFEFF/,''))
function valid(value:unknown, pattern:RegExp){
  return typeof value==='string' && pattern.test(value)
}
const executable=/^(?:\/[\w.+-]+)+$|^[\w][\w.-]*$/
if(!Array.isArray(nodes) || !valid(gateway,/^[\w.-]+:\d{1,5}$/) || typeof https!=='boolean') throw Error('Invalid fleet config')
for(const node of nodes){
  if(!valid(node.host,/^(?:\w[\w.-]*@)?[\w][\w.-]*$/) || !valid(node.cli,executable)
    || (node.magpie!==undefined && !valid(node.magpie,executable))
    || (node.user!==undefined && !valid(node.user,/^\w[\w.-]*$/))
    || (node.alias!==undefined && !valid(node.alias,/^\w[\w.-]*$/))
    || typeof node.name!=='string' || typeof node.region!=='string') throw Error('Invalid node config')
}
const hubs=nodes.filter(node=>node.magpie)
if(hubs.length!==1) throw Error('Set magpie on exactly one node')
const hub=hubs[0]
const magpie=`MAGPIE_ADDR=${gateway} ${hub.magpie}`
async function remote(node:NodeInfo, command:string){
  const args=['-n','-oBatchMode=yes','-oStrictHostKeyChecking=yes','-oConnectTimeout=6']
  if(node.alias) args.push('-oHostKeyAlias='+node.alias)
  args.push(node.host,command)
  return (await execute('ssh',args,{timeout:30000})).stdout.trim()
}

const probe = `import json,time,pathlib,re,urllib.request,os
text=(pathlib.Path.home()/'.codex/config.toml').read_text()
def field(name):
    match=re.search('^'+name+' *= *"([^"]+)"',text,re.M)
    return match[1] if match else ''
url=field('model_catalog_url')
if url!='${https?'https':'http'}://${gateway}/v1/codex/models': raise ValueError('catalog mismatch')
token=field('experimental_bearer_token') or os.environ[field('env_key')]
request=urllib.request.Request(url)
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPRedirectHandler())
request.add_unredirected_header('Authorization','Bearer '+token)
start=time.monotonic()
with opener.open(request,timeout=10) as response:
    latency=round((time.monotonic()-start)*1000)
    models=[item['slug'] for item in json.load(response)['models']]
print(json.dumps(dict(models=models,model=field('model'),latency=latency)))`

async function inspect(node:NodeInfo){
  const info={name:node.name,region:node.region,address:node.host.split('@').at(-1),hub:node===hub}
  const prefix=node.user ? `sudo -Hu ${node.user} ` : ''
  try {
    const script=Buffer.from(probe).toString('base64')
    const result=await remote(node,`${prefix}${node.cli} --version && echo ${script} | base64 -d | ${prefix}python3`)
    const [version,data]=result.split(/\r?\n/)
    return {...info,version:version.replace('codex-cli ',''),...JSON.parse(data)}
  } catch { return {...info,error:true} }
}
const origin='http://127.0.0.1:3745'
const assets=new Map([
  ['/', ['text/html',readFileSync('index.html','utf8')]],
  ['/app.js',['text/javascript',stripTypeScriptTypes(readFileSync('app.ts','utf8'))]],
  ['/style.css',['text/css',readFileSync('style.css','utf8')]]
])
const options = {
  redact:['on','off'], redactPersonal:['on','off'], noStats:['on','off'], noUsageStats:['on','off'],
  imageResolution:['1K','2K','4K'], searchFirst:['model','api']
}
type Setting=keyof typeof options
async function readSettings(){
  const command=`${magpie} settings list --json | python3 -c 'import json,sys; print(json.dumps({item["key"]:item["value"] for item in json.load(sys.stdin) if item["key"] in ${JSON.stringify(Object.keys(options))}}))'`
  const values=JSON.parse(await remote(hub,command))
  return (Object.keys(options) as Setting[]).flatMap(key=>{
    const value=typeof values[key]==='boolean' ? (values[key]?'on':'off') : values[key]
    return options[key].includes(value) || value==='' ? [{key,value,choices:options[key]}] : []
  })
}
let syncing=false
createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
  if(req.headers.host!=='127.0.0.1:3745') return res.writeHead(403).end()
  if(req.headers['sec-fetch-site']==='cross-site') return res.writeHead(403).end()
  const asset=assets.get(req.url??'')
  if(asset) return res.writeHead(200,{'Content-Type':asset[0]+'; charset=utf-8'}).end(asset[1])
  if(req.url==='/nodes' && req.method==='GET'){
    const data=await Promise.all(nodes.map(inspect))
    return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(data))
  }
  if(req.url==='/settings' && req.method==='GET'){
    try {
      const fields=await readSettings()
      return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({hub:hub.name,fields}))
    } catch { return res.writeHead(502).end() }
  }
  if((req.url==='/sync'||req.url==='/settings') && req.method==='POST' && req.headers.origin===origin){
    if(syncing) return res.writeHead(409).end()
    syncing=true
    try {
      if(req.url==='/settings'){
        if(req.headers['content-type']!=='application/json') return res.writeHead(415).end()
        let body=''
        for await(const chunk of req){
          body+=chunk
          if(body.length>512) return res.writeHead(413).end()
        }
        const {key,value,previous}=JSON.parse(body)
        const field=(await readSettings()).find(item=>item.key===key)
        if(!field || (value!==null && !field.choices.includes(value))) return res.writeHead(400).end()
        if(previous!==field.value) return res.writeHead(409).end()
        const action=value===null ? `reset ${field.key}` : `set ${field.key} ${value}`
        await remote(hub,`${magpie} settings ${action}`)
        const saved=(await readSettings()).find(item=>item.key===key)
        if(!saved || (value!==null && saved.value!==value)) return res.writeHead(502).end()
        return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(saved))
      }
      await remote(hub,`${magpie} sync`)
      res.writeHead(204).end()
    } catch { res.writeHead(502).end() }
    finally { syncing=false }
    return
  }
  res.writeHead(404).end()
}).listen(3745,'127.0.0.1',()=>console.log(origin))
