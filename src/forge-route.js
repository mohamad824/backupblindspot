export function buildRoute(route,path){const[pathname,query='']=String(path).split('?');
 if(!query)return route([pathname]);const strings=[`${pathname}?`];const values=[];
 query.split('&').filter(Boolean).forEach((pair,i)=>{const eq=pair.indexOf('=');
 const key=eq>=0?pair.slice(0,eq):pair;const raw=eq>=0?pair.slice(eq+1):'';
 let value=raw;try{value=decodeURIComponent(raw);}catch{}
 strings[strings.length-1]+=`${i?'&':''}${key}=`;values.push(value);strings.push('');});
 return route(strings,...values);}
