import type {Inventory,Machine} from '../shared/contracts.js'
import {element,statusLine} from './ui.js'
export function setupNodes(onChange:()=>void){
let revision=''
let fleet:Machine[]=[]
async function readNodes(){
  const response=await fetch('/inventory')
  if(!response.ok) throw Error()
  await showInventory(await response.json())
}
const nodeDialog=document.querySelector<HTMLDialogElement>('#nodeDialog')!
const nodeForm=document.querySelector<HTMLFormElement>('#nodeForm')!
const nodeMessage=document.querySelector('#nodeMessage')!
const nodeList=document.querySelector('#nodes')!
let editIndex=-1
let editRevision=''

function drawNodes(){
  nodeList.replaceChildren()
  fleet.forEach((machine,index)=>{
    const card=document.createElement('article')
    card.className=machine.pending?'pending':machine.error?'error':''
    const identity=document.createElement('div')
    identity.append(element('strong',machine.name+(machine.hub?' · 中心网关':'')),element('small',`${machine.region} · ${machine.host.split('@').at(-1)}`))
    const state=document.createElement('div')
    const status=machine.pending?'检测中…':machine.error?'检测失败':'已连接'
    const latency=machine.latency===undefined?'':`目录首包 ${machine.latency} ms`
    state.append(element('em',status),element('small',machine.error?'请检查 SSH 和 Codex 配置':latency))
    const detail=document.createElement('div')
    detail.append(element('strong',machine.version?`Codex ${machine.version} · ${machine.models?.length} 个模型`:'—'),element('small',machine.model??''))
    const actions=document.createElement('div')
    const check=document.createElement('button')
    check.textContent='检测'
    check.disabled=Boolean(machine.pending)
    check.onclick=()=>checkNode(machine,index)
    const edit=document.createElement('button')
    edit.textContent='编辑'
    edit.onclick=()=>openNode(index)
    const remove=document.createElement('button')
    remove.textContent='删除'
    remove.className='danger'
    remove.disabled=machine.hub
    if(machine.hub) remove.title='中心网关需要保留'
    remove.onclick=()=>{
      if(confirm(`从 Fleet 清单中删除「${machine.name}」？此操作仅移除本地记录。`)) saveNode('delete',index,revision)
    }
    actions.append(check,edit,remove)
    card.append(identity,state,detail,actions)
    nodeList.append(card)
  })
}

async function showInventory(data:Inventory){
  revision=data.revision
  fleet=data.nodes
  for(const node of fleet) node.pending=true
  drawNodes()
  await Promise.all(fleet.map((machine,index)=>checkNode(machine,index)))
}

async function checkNode(machine:Machine,index:number){
  if(!machine.pending){
    machine.pending=true
    drawNodes()
  }
  try{
    const response=await fetch(`/inspect/${revision}/${index}`)
    if(!response.ok) throw Error()
    const result=await response.json()
    if(result.error) throw Error()
    Object.assign(machine,result,{error:false})
  }catch{
    Object.assign(machine,{error:true,version:undefined,models:undefined,latency:undefined,model:undefined})
  }
  if(fleet[index]!==machine) return
  machine.pending=false
  drawNodes()
  onChange()
  const pending=fleet.filter(item=>item.pending).length
  const count=fleet.filter(item=>item.models).length
  statusLine.textContent=`${count} / ${fleet.length} 台可读取目录 · ${pending?`${pending} 台检测中`:new Date().toLocaleTimeString()+' 检测'}`
}

function openNode(index:number){
  editIndex=index
  editRevision=revision
  nodeForm.reset()
  nodeMessage.textContent=''
  document.querySelector('#nodeTitle')!.textContent=index<0?'添加节点':'编辑节点'
  const values:Record<string,unknown>=fleet[index]??{cli:'codex'}
  for(const input of nodeForm.querySelectorAll('input')) input.value=String(values[input.name]??'')
  nodeDialog.showModal()
}
async function saveNode(action:string,index:number,version:string){
  const node=Object.fromEntries(new FormData(nodeForm))
  nodeForm.inert=true
  try{
    const response=await fetch('/inventory',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,index,revision:version,node})})
    const messages:Record<number,string>={400:'请检查 SSH 地址、用户和可执行文件路径。',409:'配置已变化，请重新检测后再编辑。',422:'名称或 SSH 地址已存在。',403:'中心网关需要保留。'}
    if(!response.ok) throw Error(messages[response.status]??'写入节点配置失败。')
    const data=await response.json()
    nodeDialog.close()
    void showInventory(data)
  }catch(error){
    const target=nodeDialog.open?nodeMessage:statusLine
    target.textContent=error instanceof Error?error.message:'保存失败'
  }finally{nodeForm.inert=false}
}
document.querySelector<HTMLButtonElement>('#nodeAdd')!.onclick=()=>openNode(-1)
document.querySelector<HTMLButtonElement>('#nodeCancel')!.onclick=()=>nodeDialog.close()
nodeForm.onsubmit=event=>{
  event.preventDefault()
  saveNode(editIndex<0?'add':'edit',editIndex,editRevision)
}
return {readNodes,getFleet:()=>fleet}
}
