export async function boundedBytes(response,limit=650000){
 if(!response.ok||Number(response.headers.get('Content-Length')||0)>limit)throw Error('invalid_image');
 const reader=response.body.getReader(),parts=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw Error('invalid_image');parts.push(value);}}finally{await reader.cancel().catch(()=>{});}
 const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}return bytes;
}
