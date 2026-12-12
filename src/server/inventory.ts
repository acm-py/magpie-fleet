import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
type NodeInfo = {
  name:string, region:string, host:string, cli:string,
  alias?:string, user?:string, magpie?:string
}
const configPath=process.env.FLEET_CONFIG || join(homedir(),'.magpie-fleet','config.json')
let configText=readFileSync(configPath,'utf8')
const config=JSON.parse(configText.replace(/^\uFEFF/,''))
const {nodes,gateway,https=false}: {nodes:NodeInfo[],gateway:string,https?:boolean} = config
function valid(value:unknown, pattern:RegExp){
  return typeof value==='string' && pattern.test(value)
}
const executable=/^(?:\/[\w.+-]+)+$|^[\w][\w.-]*$/
if(!Array.isArray(nodes) || !valid(gateway,/^[\w.-]+:\d{1,5}$/) || typeof https!=='boolean') throw Error('Invalid fleet config')
function validateNode(node:NodeInfo){
  if(!valid(node.host,/^(?:\w[\w.-]*@)?[\w][\w.-]*$/) || !valid(node.cli,executable)
    || (node.magpie!==undefined && !valid(node.magpie,executable))
    || (node.user!==undefined && !valid(node.user,/^\w[\w.-]*$/))
    || (node.alias!==undefined && !valid(node.alias,/^\w[\w.-]*$/))
    || typeof node.name!=='string' || typeof node.region!=='string') throw Error('Invalid node config')
}
nodes.forEach(validateNode)
const hubs=nodes.filter(node=>node.magpie)
if(hubs.length!==1) throw Error('Set magpie on exactly one node')
const hub=hubs[0]
let revision=randomUUID()
function inventory(){
  return {revision,nodes:nodes.map(({host,name,region,alias,user,cli,magpie})=>({host,name,region,alias,user,cli,hub:Boolean(magpie)}))}
}

type Change={revision:string,index:number,action:'add'|'edit'|'delete',node:NodeInfo}
function changeNode(change:Change,onHubChange:()=>void){
  const {index,action,node}=change
  if(change.revision!==revision || readFileSync(configPath,'utf8')!==configText) return 409
  if(!Number.isInteger(index) || (action!=='add' && !nodes[index])) return 400
  const next=nodes.slice()
  const existing=nodes[index]
  if(action==='delete'){
    if(existing===hub) return 403
    next.splice(index,1)
  }else if(action==='add'||action==='edit'){
    if(!node || ![node.name,node.host,node.cli,node.region].every(value=>typeof value==='string' && value.trim())) return 400
    const updated:NodeInfo={...(action==='edit'?existing:{}),name:node.name.trim(),region:node.region.trim(),host:node.host.trim(),cli:node.cli.trim(),alias:node.alias||undefined,user:node.user||undefined}
    try{ validateNode(updated) }catch{ return 400 }
    if(next.some((item,position)=>(action==='add'||position!==index) && (item.host===updated.host || item.name===updated.name))) return 422
    if(action==='add') next.push(updated)
    else next[index]=updated
  }else return 400
  const text=JSON.stringify({...config,nodes:next},null,2)+'\n'
  const tmp=configPath+'.'+randomUUID()+'.tmp'
  try{
    writeFileSync(tmp,text,{flag:'wx',mode:0o600})
    renameSync(tmp,configPath)
  }finally{rmSync(tmp,{force:true})}
  if(existing===hub && action==='edit'){
    Object.assign(hub,next[index])
    next[index]=hub
    onHubChange()
  }
  nodes.splice(0,nodes.length,...next)
  configText=text
  revision=randomUUID()
  return 200
}
const magpie=`MAGPIE_ADDR=${gateway} ${hub.magpie}`
export type {NodeInfo}
export {inventory,changeNode,revision,nodes,hub,magpie,gateway,https,valid}
