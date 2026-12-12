import {setupNodes} from './nodes.js'
import {setupCatalog} from './catalog.js'
import {setupVendors} from './vendors.js'
import {readSettings} from './settings.js'
import {statusLine} from './ui.js'

const {readNodes,getFleet}=setupNodes(()=>{
  drawCatalog()
  drawAvailability()
})
const drawCatalog=setupCatalog(getFleet)
const {drawAvailability,readVendors}=setupVendors(getFleet,load)
const buttons=document.querySelectorAll<HTMLButtonElement>('.toolbar button')
async function load(sync=false){
  if(buttons[0].disabled) return
  buttons.forEach(button=>button.disabled=true)
  statusLine.textContent=sync?'正在刷新中心网关模型目录…':'正在通过 SSH 检测节点…'
  try{
    const synced=!sync || (await fetch('/sync',{method:'POST'})).ok
    await Promise.all([readVendors(),readNodes()])
    drawAvailability()
    const connected=getFleet().filter(node=>node.models).length
    statusLine.textContent=(synced?(sync?'已执行同步 · ':''):'同步失败 · ')+`${connected} / ${getFleet().length} 台可读取目录　·　${new Date().toLocaleTimeString()} 检测`
  }catch{statusLine.textContent='无法获取最新状态，请重试'}
  finally{buttons.forEach(button=>button.disabled=false)}
}
const disconnectButton=document.querySelector<HTMLButtonElement>('#disconnect')!
const advanced=document.querySelector<HTMLFormElement>('aside form')!
advanced.addEventListener('submit',()=>{
  disconnectButton.hidden=false
})
disconnectButton.onclick=async()=>{
  const response=await fetch('/disconnect',{method:'POST'})
  if(response.ok){
    disconnectButton.hidden=true
    await load()
  }
}
buttons[0].onclick=()=>load()
buttons[1].onclick=()=>load(true)
function navigate(){
  const links=Array.from(document.querySelectorAll<HTMLAnchorElement>('nav a'))
  const current=links.find(link=>link.hash===location.hash)??links[0]
  for(const link of links){
    if(link===current) link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
    document.querySelector<HTMLElement>(link.hash)!.hidden=link!==current
  }
  if(current.hash==='#settings') readSettings()
  window.scrollTo(0,0)
}
window.onhashchange=navigate
navigate()
load()
