type Machine={name:string,region:string,address:string,version:string,model:string,latency:number,models:string[],error?:boolean,hub:boolean}
let fleet:Machine[]=[]
const search=document.querySelector('input')!
const statusLine=document.querySelector('#status')!
const buttons=document.querySelectorAll<HTMLButtonElement>('main button')
function element(tag:string,content:string){
  const item=document.createElement(tag)
  item.textContent=content
  return item
}
function drawCatalog(){
  const catalog=document.querySelector('#catalog')!
  const names=[...new Set(fleet.flatMap(node=>node.models??[]))]
  const matches=names.filter(name=>name.toLowerCase().includes(search.value.toLowerCase()))
  document.querySelector('#count')!.textContent=String(matches.length)
  catalog.replaceChildren()
  for(const name of matches){
    const row=document.createElement('div')
    const visible=fleet.filter(node=>node.models?.includes(name))
    const current=fleet.filter(node=>node.model===name)
    row.append(element('code',name),element('em',current.length?`${current.length} 台默认`:''),element('span',`${visible.length} / ${fleet.length} 可见`))
    row.title=visible.map(node=>node.name).join('、')
    catalog.append(row)
  }
  if(!matches.length) catalog.append(element('p','没有匹配的模型'))
}
async function load(sync=false){
  buttons.forEach(button=>button.disabled=true)
  statusLine.textContent=sync?'正在刷新中心网关模型目录…':'正在通过 SSH 检测节点…'
  try{
    const synced=!sync || (await fetch('/sync',{method:'POST'})).ok
    fleet=await (await fetch('/nodes')).json()
    const cards=document.querySelector('#nodes')!
    cards.replaceChildren()
    for(const machine of fleet){
      const card=document.createElement('article')
      card.className=machine.error?'error':''
      card.append(element('strong',machine.name+' · '+machine.region),element('em',machine.error?'检测失败':'● 已连接'),element('small',machine.address+(machine.hub?'　中心网关':'')))
      if(!machine.error){
        card.append(element('h2',machine.latency+' ms'),element('small','目录首包延迟'),element('footer','Codex '+machine.version+'　/　'+machine.models.length+' 个模型'),element('code',machine.model))
      }
      cards.append(card)
    }
    const connected=fleet.filter(node=>!node.error).length
    statusLine.textContent=(synced?(sync?'已执行同步 · ':''):'同步失败 · ')+`${connected} / ${fleet.length} 台可读取目录　·　${new Date().toLocaleTimeString()} 检测`
    drawCatalog()
  }catch{statusLine.textContent='无法获取最新状态，请重试'}
  finally{buttons.forEach(button=>button.disabled=false)}
}
search.oninput=drawCatalog
buttons[0].onclick=()=>load()
buttons[1].onclick=()=>load(true)
load()

const dialog=document.querySelector('dialog')!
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
type Field={key:string,value:string,choices:string[]}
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
document.querySelector<HTMLButtonElement>('#settings')!.onclick=async()=>{
  dialog.showModal()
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
