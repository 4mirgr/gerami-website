import {createEmailHook} from './handler.mjs';
Deno.serve(createEmailHook({env:(name:string)=>Deno.env.get(name)}));
