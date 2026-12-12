import {type NodeInfo,hub,gateway,https} from './inventory.js'
import {remote} from './ssh.js'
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

export async function inspect(node:NodeInfo){
  const info={name:node.name,region:node.region,address:node.host.split('@').at(-1),hub:node===hub}
  const prefix=node.user ? `sudo -Hu ${node.user} ` : ''
  try {
    const script=Buffer.from(probe).toString('base64')
    const result=await remote(node,`${prefix}${node.cli} --version && echo ${script} | base64 -d | ${prefix}python3`)
    const [version,data]=result.split(/\r?\n/)
    return {...info,version:version.replace('codex-cli ',''),...JSON.parse(data)}
  } catch { return {...info,error:true} }
}
