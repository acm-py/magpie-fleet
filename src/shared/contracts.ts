export type Machine={name:string,region:string,host:string,cli:string,user?:string,alias?:string,version?:string,model?:string,latency?:number,models?:string[],error?:boolean,hub:boolean,pending?:boolean}
export type Inventory={revision:string,nodes:Machine[]}
export type Field={key:string,value:string,choices:string[]}
export type Vendor={id:string,name:string,host:string,models:string[],upstream?:string[]|null,routing:string}
