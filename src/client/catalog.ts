import type {Machine} from '../shared/contracts.js'
import {element} from './ui.js'
export function setupCatalog(getFleet:()=>Machine[]){
const search=document.querySelector<HTMLInputElement>('#search')!
function drawCatalog(){ const fleet=getFleet()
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
search.oninput=drawCatalog
return drawCatalog
}
