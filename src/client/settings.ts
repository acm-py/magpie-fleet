import type {Field} from '../shared/contracts.js'
import {element} from './ui.js'
const feedback=document.querySelector('#feedback')!
const fields=document.querySelector<HTMLElement>('#fields')!
const names:Record<string,string>={
  redact:'请求脱敏',
  redactPersonal:'个人信息脱敏',
  noStats:'停用统计上报',
  noUsageStats:'停用用量统计上报',
  imageResolution:'图像分辨率',
  searchFirst:'优先搜索方式'
}
const labels:Record<string,string>={on:'开启',off:'关闭',model:'模型',api:'API'}
function settingRow(field:Field){
  const row=document.createElement('div')
  const label=document.createElement('label')
  label.textContent=names[field.key]
  label.htmlFor=field.key
  label.append(element('small',field.key))
  const select=document.createElement('select')
  select.id=field.key
  if(field.value==='') select.add(new Option('默认',''))
  for(const choice of field.choices) select.add(new Option(labels[choice]??choice,choice))
  select.value=field.value
  const save=document.createElement('button')
  save.textContent='保存'
  save.disabled=true
  select.onchange=()=>{save.disabled=select.value===field.value}
  const reset=document.createElement('button')
  reset.textContent='恢复默认'
  async function update(value:string|null){
    fields.inert=true
    feedback.textContent='正在保存并核对网关设置…'
    try{
      const response=await fetch('/settings',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({key:field.key,value,previous:field.value})
      })
      if(response.status===409){
        feedback.textContent='设置已变化或网关正忙，请重新打开设置。'
        return
      }
      if(!response.ok) throw Error()
      row.replaceWith(settingRow(await response.json()))
      feedback.textContent=names[field.key]+(value===null?'已恢复默认':'已保存')
    }catch{feedback.textContent='保存结果未确认，请重新打开设置查看当前值。'}
    finally{fields.inert=false}
  }
  save.onclick=()=>update(select.value)
  reset.onclick=()=>update(null)
  row.append(label,select,save,reset)
  return row
}
export async function readSettings(){
  if(fields.inert) return
  fields.inert=true
  fields.replaceChildren()
  feedback.textContent='正在读取 Magpie 设置…'
  try{
    const response=await fetch('/settings')
    if(!response.ok) throw Error()
    const data:{hub:string,fields:Field[]}=await response.json()
    fields.append(...data.fields.map(settingRow))
    feedback.textContent=data.fields.length?`${data.hub} · 修改会影响共享网关`:'当前版本没有可编辑的设置'
  }catch{feedback.textContent='读取失败，请检查中心节点的 SSH 和 Magpie 版本。'}
  finally{fields.inert=false}
}
