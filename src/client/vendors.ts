import type {Vendor,Machine} from '../shared/contracts.js'
import {element} from './ui.js'
export function setupVendors(getFleet:()=>Machine[],load:()=>Promise<void>){
function modelCount(vendor:Vendor){
  const source=vendor.upstream ? `上游 ${vendor.upstream.length}` : '上游未获取'
  return `${source} · 已配置 ${vendor.models.length}`
}
let vendors:Vendor[]=[]
let selected:Vendor|undefined
const filter=document.querySelector<HTMLInputElement>('#filter')!
const list=document.querySelector('#list')!
const details=document.querySelector<HTMLElement>('#details')!
const routing=document.querySelector<HTMLSelectElement>('#routing')!
const apply=document.querySelector<HTMLButtonElement>('#apply')!
const notice=document.querySelector('#notice')!
const routeLabels={smart:'智能选择',order:'按顺序',rotate:'轮询',usage:'按用量',pace:'按消耗速度',weight:'按权重',free:'免费优先',fast:'低延迟优先',drain:'用尽后切换'}
for(const [id,label] of Object.entries(routeLabels)) routing.add(new Option(label,id))

function drawAvailability(){ const fleet=getFleet()
  const container=document.querySelector('#availability')!
  container.replaceChildren()
  if(!selected) return
  const vendor=selected
  document.querySelector('#total')!.textContent=modelCount(vendor)
  const models=new Set([...(vendor.upstream??[]),...vendor.models])
  for(const model of models){
    const visible=fleet.filter(node=>node.models?.includes(`${vendor.id}/${model}`))
    const row=element('div','')
    row.className='row'
    const summary=visible.map(node=>node.name).join(' · ')
    const empty=fleet.length?'已连接节点均不可见':'正在核对节点…'
    row.append(element('code',model))
    if(!vendor.models.includes(model)) row.append(element('span','网关未配置'))
    if(vendor.upstream && !vendor.upstream.includes(model)) row.append(element('span','上游未列出'))
    if(visible.length || vendor.models.includes(model)) row.append(element(visible.length?'em':'span',summary||empty))
    container.append(row)
  }
  if(!models.size) container.append(element('div','暂未列出模型'))
}

function drawVendors(){
  const term=filter.value.trim().toLowerCase()
  const matches=vendors.filter(item=>`${item.name} ${item.id} ${item.host}`.toLowerCase().includes(term))
  selected=matches.find(item=>item.id===selected?.id)??matches[0]
  list.replaceChildren()
  details.hidden=!selected
  if(!selected){
    list.textContent=term?'没有匹配的供应商':'还没有供应商'
    return
  }
  for(const item of matches){
    const button=document.createElement('button')
    button.textContent=item.name
    button.append(element('small',modelCount(item)))
    button.setAttribute('aria-pressed',String(item===selected))
    button.onclick=()=>{
      selected=item
      notice.textContent=''
      drawVendors()
    }
    list.append(button)
  }
  document.querySelector('#mark')!.textContent=selected.name.slice(0,1).toUpperCase()
  document.querySelector('#vendorName')!.textContent=selected.name
  document.querySelector('#host')!.textContent=selected.host||selected.id
  routing.value=selected.routing
  apply.disabled=true
  drawAvailability()
}

async function readVendors(){
  try{
    const response=await fetch('/vendors')
    if(!response.ok) throw Error()
    vendors=await response.json()
    drawVendors()
  }catch{
    list.textContent='供应商读取失败，请重新检测'
    details.hidden=true
  }
}

async function updateVendor(action:'refresh'|'route'){
  if(!selected) return
  const split=document.querySelector<HTMLElement>('.split')!
  split.inert=true
  notice.textContent=action==='refresh'?'正在向供应商获取模型…':'正在保存路由策略…'
  try{
    const response=await fetch('/vendors',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({key:selected.id,action,value:routing.value,previous:selected.routing})
    })
    if(response.status===409){
      notice.textContent='网关忙或设置已更新，请重新检测。'
      return
    }
    if(!response.ok) throw Error()
    vendors=await response.json()
    drawVendors()
    notice.textContent=action==='refresh'?'模型列表已刷新':'路由策略已保存'
    if(action==='refresh') await load()
  }catch{notice.textContent='网关未确认操作结果，请重新检测。'}
  finally{split.inert=false}
}
filter.oninput=drawVendors
routing.onchange=()=>{apply.disabled=routing.value===selected?.routing}
apply.onclick=()=>updateVendor('route')
document.querySelector<HTMLButtonElement>('#fetchModels')!.onclick=()=>updateVendor('refresh')
const addDialog=document.querySelector('dialog')!
const addForm=document.querySelector<HTMLFormElement>('#addVendor')!
const message=document.querySelector('#message')!
document.querySelector<HTMLButtonElement>('#create')!.onclick=()=>addDialog.showModal()
document.querySelector<HTMLButtonElement>('#cancel')!.onclick=()=>addDialog.close()
addDialog.oncancel=event=>{if(addForm.inert) event.preventDefault()}
addDialog.onclose=()=>{
  addForm.reset()
  message.textContent=''
}
addForm.onsubmit=async event=>{
  event.preventDefault()
  if(addForm.inert) return
  const data=Object.fromEntries(new FormData(addForm))
  addForm.inert=true
  message.textContent='正在保存到中心网关…'
  try{
    const response=await fetch('/vendor/new',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
    })
    if(response.status===409){
      message.textContent='该 ID 已存在，请选择其他 ID。'
      return
    }
    if(response.status===400){
      message.textContent='请检查名称、HTTPS 地址、密钥和模型 ID。'
      return
    }
    if(!response.ok) throw Error()
    vendors=await response.json()
    selected=vendors.find(item=>item.id===data.id)
    filter.value=''
    drawVendors()
    addDialog.close()
    notice.textContent='供应商已添加，正在核对节点目录。'
    await load()
    notice.textContent='供应商已添加。'
  }catch{message.textContent='保存结果未确认，请重新检测供应商列表。'}
  finally{addForm.inert=false}
}

return {drawAvailability,readVendors}
}
