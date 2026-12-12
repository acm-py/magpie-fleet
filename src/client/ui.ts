export const statusLine=document.querySelector('#status')!
export function element(tag:string,content:string){
  const item=document.createElement(tag)
  item.textContent=content
  return item
}
