import {createServer} from 'node:http'
import {readFileSync,readdirSync} from 'node:fs'
import {inventory,changeNode,revision,nodes,hub,magpie,valid} from './inventory.js'
import {remote,disconnect,openManagement} from './ssh.js'
import {inspect} from './inspect.js'
import {readSettings} from './settings.js'
import {routes,providers,addVendor} from './vendors.js'

const origin='http://127.0.0.1:3745'
const assets=new Map<string,[string,string]>()
const clientDir=new URL('../client/',import.meta.url)
for(const file of readdirSync(clientDir)){
  if(file.endsWith('.js')) assets.set('/'+file,['text/javascript',readFileSync(new URL(file,clientDir),'utf8')])
}
assets.set('/',['text/html',readFileSync(new URL('index.html',clientDir),'utf8')])
assets.set('/style.css',['text/css',readFileSync(new URL('style.css',clientDir),'utf8')])
let syncing=false
createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
  if(req.headers.host!=='127.0.0.1:3745') return res.writeHead(403).end()
  if(req.headers['sec-fetch-site']==='cross-site') return res.writeHead(403).end()
  if(req.url==='/inventory'){
    if(req.method==='POST'){
      if(req.headers.origin!==origin || req.headers['content-type']!=='application/json') return res.writeHead(403).end()
      try{
        req.setEncoding('utf8')
        let body=''
        for await(const chunk of req){
          body+=chunk
          if(body.length>8192) return res.writeHead(413).end()
        }
        const status=changeNode(JSON.parse(body),()=>disconnect?.())
        if(status!==200) return res.writeHead(status).end()
      }catch(error){return res.writeHead(error instanceof SyntaxError?400:500).end()}
    }else if(req.method!=='GET') return res.writeHead(405).end()
    return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(inventory()))
  }
  if(req.method==='GET' && req.url?.startsWith('/inspect/')){
    const [, ,version,index]=req.url.split('/')
    const node=nodes[Number(index)]
    if(version!==revision || !node) return res.writeHead(409).end()
    const data=await inspect(node)
    return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(data))
  }
  if(req.url==='/vendors' && req.method==='GET'){
    try {
      const items=await providers(true)
      return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(items))
    } catch { return res.writeHead(502).end() }
  }
  if(req.method==='POST' && req.headers.origin===origin){
    if(req.url==='/providers'){
      try{
        const location=await openManagement()
        return res.writeHead(303,{Location:location,'Referrer-Policy':'no-referrer'}).end()
      }catch{
        return res.writeHead(502,{'Content-Type':'text/plain; charset=utf-8'}).end('无法启动 Magpie Web，请检查 SSH 转发权限和两端 3746 端口。')
      }
    }
    if(req.url==='/disconnect'){
      disconnect?.()
      return res.writeHead(204).end()
    }
  }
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
  if(['/sync','/settings','/vendors','/vendor/new'].includes(req.url??'') && req.method==='POST' && req.headers.origin===origin){
    if(syncing) return res.writeHead(req.url==='/vendor/new'?423:409).end()
    syncing=true
    try {
      if(req.url!=='/sync'){
        if(req.headers['content-type']!=='application/json') return res.writeHead(415).end()
        req.setEncoding('utf8')
        let body=''
        for await(const chunk of req){
          body+=chunk
          if(body.length>16384) return res.writeHead(413).end()
        }
        if(req.url==='/vendor/new'){
          const result=await addVendor(JSON.parse(body))
          if(typeof result==='number') return res.writeHead(result).end()
          return res.writeHead(201,{'Content-Type':'application/json'}).end(JSON.stringify(result))
        }
        const {key,value,previous,action:operation}=JSON.parse(body)
        if(req.url==='/vendors'){
          if(!valid(key,/^[a-zA-Z0-9][\w.-]{0,127}$/)) return res.writeHead(400).end()
          const current=(await providers()).find(item=>item.id===key)
          if(!current || current.routing!==previous) return res.writeHead(409).end()
          if(operation==='refresh'){
            await remote(hub,`${magpie} provider refresh ${key}`)
          }else if(operation==='route' && routes.includes(value)){
            await remote(hub,`${magpie} provider set ${key} routing=${value}`)
          }else return res.writeHead(400).end()
          const items=await providers(true)
          if(operation==='route' && items.find(item=>item.id===key)?.routing!==value) return res.writeHead(502).end()
          return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(items))
        }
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
