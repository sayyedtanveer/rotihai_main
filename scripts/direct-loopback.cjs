const net=require("node:net"),connect=net.Socket.prototype.connect
net.Socket.prototype.connect=function(...args){
 const opts=Array.isArray(args[0])?args[0][0]:args[0]
 if(typeof opts?.path==="string" && opts.path.startsWith("\\\\.\\pipe\\") && !opts.port)return connect.apply(this,args)
 if(opts===5432 && args[1]==="127.0.0.1")return connect.apply(this,args)
 if(!opts||opts.host!=="127.0.0.1"||![5432,5002].includes(Number(opts.port))){console.error("Error: blocked",typeof opts,!!opts?.path,opts?.host==="127.0.0.1",opts?.port,new Error().stack.split("\n")[2]);throw Error("Nonlocal transport blocked")}
 return connect.apply(this,args)
}
