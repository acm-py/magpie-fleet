import {magpie,hub} from './inventory.js'
import {remote} from './ssh.js'
import type {Field} from '../shared/contracts.js'
const options = {
  redact:['on','off'], redactPersonal:['on','off'], noStats:['on','off'], noUsageStats:['on','off'],
  imageResolution:['1K','2K','4K'], searchFirst:['model','api']
}
type Setting=keyof typeof options
export async function readSettings():Promise<Field[]>{
  const command=`${magpie} settings list --json | python3 -c 'import json,sys; print(json.dumps({item["key"]:item["value"] for item in json.load(sys.stdin) if item["key"] in ${JSON.stringify(Object.keys(options))}}))'`
  const values=JSON.parse(await remote(hub,command))
  return (Object.keys(options) as Setting[]).flatMap(key=>{
    const value=typeof values[key]==='boolean' ? (values[key]?'on':'off') : values[key]
    return options[key].includes(value) || value==='' ? [{key,value,choices:options[key]}] : []
  })
}
