import {spawn} from 'node:child_process'
import {hub,gateway,valid} from './inventory.js'
import {remote,sshOptions} from './ssh.js'
import type {Vendor} from '../shared/contracts.js'
const routes = ['smart','order','rotate','usage','pace','weight','free','fast','drain']
const listProviders = `import pathlib,json,urllib.parse,urllib.request,os,concurrent.futures
def discover(item):
    base=item.get('chat') or item.get('responses')
    if not isinstance(base,str) or not isinstance(item.get('key'),str) or not item['key']:
        return None
    try:
        target=urllib.parse.urlsplit(base)
        if target.scheme!='https' or target.query or target.fragment or target.username:
            return None
        request=urllib.request.Request(base.rstrip('/')+'/models')
        request.add_unredirected_header('Authorization','Bearer '+item['key'])
        with urllib.request.urlopen(request,timeout=6) as response:
            entries=json.load(response)['data']
        return sorted(set(entry['id'] for entry in entries if isinstance(entry['id'],str)))
    except (OSError,ValueError,TypeError,KeyError):
        return None

folder=pathlib.Path(os.getenv('XDG_CONFIG_HOME') or pathlib.Path.home()/'.config')
path=folder/'magpie/providers.json'
providers=json.loads(path.read_text())['providers'] if path.exists() else []
result=[]
for item in providers or []:
    endpoint=next((item.get(key) for key in ['chat','responses','anthropic','gemini'] if isinstance(item.get(key),str) and item[key]),'')
    models=[name for name in item.get('models') or [] if isinstance(name,str)]
    result.append(dict(id=item['id'],name=item.get('name') or item['id'],host=urllib.parse.urlsplit(endpoint).hostname or '',models=models,routing=item.get('routing') or 'smart'))
if os.environ.get('FLEET_DISCOVER')=='1':
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for vendor,upstream in zip(result,pool.map(discover,providers or [])):
            vendor['upstream']=upstream
print(json.dumps(result))`

async function providers(discover=false):Promise<Vendor[]> {
  const script=Buffer.from(listProviders).toString('base64')
  return JSON.parse(await remote(hub,`echo ${script} | base64 -d | FLEET_DISCOVER=${discover?1:0} python3`))
}

const addScript=`import json,sys,subprocess,os
data=json.load(sys.stdin)
args=['${hub.magpie}','provider','add',data['name'],'id='+data['id'],data['protocol']+'='+data['endpoint'],'models='+data['models'],'key='+data['secret']]
subprocess.run(args,env=dict(os.environ,MAGPIE_ADDR='${gateway}'),timeout=25,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)`

async function addVendor(payload:unknown){
  if(!payload || typeof payload!=='object') return 400
  const {id,name,protocol,endpoint,models,secret}=payload as Record<string,string>
  if(!valid(id,/^[a-z0-9][a-z0-9_-]{0,47}$/) || !valid(name,/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u)) return 400
  if(!['url','responses','anthropic','gemini'].includes(protocol) || !URL.canParse(endpoint)) return 400
  const address=new URL(endpoint)
  if(address.protocol!=='https:' || address.username || address.password || address.search || address.hash) return 400
  if(!valid(secret,/^[!-~]{1,4096}$/) || typeof models!=='string') return 400
  const names=models.split(',').map(model=>model.trim())
  if(!names.every(model=>/^[\w][\w.:/@+-]*$/.test(model))) return 400
  if((await providers()).some(item=>item.id===id)) return 409
  const script=Buffer.from(addScript).toString('base64')
  const args=sshOptions(hub).filter(arg=>arg!=='-n')
  args.push(hub.host,`python3 -c "import base64;exec(base64.b64decode('${script}'))"`)
  await new Promise<void>((resolve,reject)=>{
    const child=spawn('ssh',args,{windowsHide:true,timeout:35000,stdio:['pipe','ignore','ignore']})
    child.on('error',reject)
    child.stdin.on('error',reject)
    child.on('close',code=>code===0?resolve():reject(new Error('Provider save failed')))
    child.stdin.end(JSON.stringify({id,name,protocol,endpoint,secret,models:names.join(',')}))
  })
  const items=await providers(true)
  return items.some(item=>item.id===id)?items:502
}

export {routes,providers,addVendor}
