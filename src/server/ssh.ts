import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import {type NodeInfo,hub,magpie} from './inventory.js'
const execute = promisify(execFile)
function sshOptions(node:NodeInfo){
  const args=['-n','-oBatchMode=yes','-oStrictHostKeyChecking=yes','-oConnectTimeout=6']
  if(node.alias) args.push('-oHostKeyAlias='+node.alias)
  return args
}
async function remote(node:NodeInfo, command:string){
  const args=sshOptions(node)
  args.push(node.host,command)
  return (await execute('ssh',args,{timeout:30000})).stdout.trim()
}

let management:Promise<string>|undefined
let disconnect: (()=>void)|undefined
function openManagement(){
  if(management) return management
  const address='127.0.0.1:3746'
  const tunnel=spawn('ssh',[...sshOptions(hub),'-tt','-oExitOnForwardFailure=yes',
    '-L',`${address}:${address}`,hub.host,
    `exec timeout 1h env ${magpie} web --gateway --no-open --addr ${address}`],{windowsHide:true})
  management=new Promise<string>((resolve,reject)=>{
    let output=''
    const timer=setTimeout(()=>tunnel.kill(),20000)
    disconnect=()=>{tunnel.kill()}
    function finish(){
      clearTimeout(timer)
      management=undefined
      disconnect=undefined
      reject(new Error('Magpie Web unavailable'))
    }
    tunnel.once('error',finish)
    tunnel.once('exit',finish)
    tunnel.stderr.resume()
    tunnel.stdout.on('data',chunk=>{
      output=(output+chunk).slice(-4096)
      const match=output.match(/web on http:\/\/127\.0\.0\.1:3746\/\?k=([\w.~%-]+)\s/)
      if(match){
        clearTimeout(timer)
        resolve(`http://${address}/?k=${match[1]}`)
        tunnel.stdout.removeAllListeners('data')
        tunnel.stdout.resume()
      }
    })
  })
  return management
}
process.on('exit',()=>disconnect?.())
export {remote,sshOptions,disconnect,openManagement}
