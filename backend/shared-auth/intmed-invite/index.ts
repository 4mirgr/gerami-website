import {invite} from './invite.mjs';

Deno.serve((request:Request)=>invite(request,{
 url:Deno.env.get('SUPABASE_URL'),
 anon:Deno.env.get('SUPABASE_ANON_KEY'),
 service:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
}));
