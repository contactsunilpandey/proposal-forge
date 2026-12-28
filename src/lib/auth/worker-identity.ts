import { AsyncLocalStorage } from "node:async_hooks";
/** Internal process context; never populated from request headers or cookies. */
const identity=new AsyncLocalStorage<string>();
export function workerUserId():string|undefined{return identity.getStore();}
export function withWorkerIdentity<T>(userId:string,operation:()=>T):T{return identity.run(userId,operation);}
