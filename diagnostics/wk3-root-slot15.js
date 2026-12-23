// WK3 root-slot diagnostic. Read-only; no network calls or response edits.
(function () {
  try {
    const raw = $response.bodyBytes ?? $response.body;
    const headers = $response.headers || {};
    const ct = Object.entries(headers).find(([k])=>k.toLowerCase()==="content-type")?.[1] || "unknown";
    const status = $response.status || $response.statusCode || "unknown";
    let bytes;
    if (raw instanceof ArrayBuffer) bytes = new Uint8Array(raw);
    else if (ArrayBuffer.isView(raw)) bytes = new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength);
    else if (Array.isArray(raw)) bytes = Uint8Array.from(raw);
    else if (typeof raw === "string" && /json/i.test(ct)) {
      try {
        const json = JSON.parse(raw);
        const statements = json.forecastHighlights?.statements || [];
        console.log("[WK3 SlotDiag] JSON status="+status+" #8="+JSON.stringify(statements.slice(0,10).map(s=>({text:String(s.statementText||"").slice(0,200),start:s.startTime,end:s.endTime}))));
      }catch(_){console.log("[WK3 SlotDiag] JSON parse failed status="+status);}
      return;
    } else if (typeof raw === "string" && !/json/i.test(ct)) bytes = Uint8Array.from(raw, c=>c.charCodeAt(0)&255);
    console.log("[WK3 SlotDiag] status="+status+" content-type="+ct+" source="+($response.bodyBytes!=null?"bodyBytes":"body")+" type="+Object.prototype.toString.call(raw)+" length="+(bytes?.length||0));
    if (!bytes || bytes.length < 8) { console.log("[WK3 SlotDiag] no binary response"); return; }
    const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const ok = (p,n) => Number.isSafeInteger(p) && p >= 0 && p+n <= bytes.length;
    const u16 = p => d.getUint16(p,true), u32 = p => d.getUint32(p,true), i32 = p => d.getInt32(p,true);
    function inspect(p) {
      if (!ok(p,4)) return null;
      const v = p-i32(p);
      if (!ok(v,4)) return null;
      const n=u16(v), size=u16(v+2);
      if (n<4 || n%2 || n>256 || size<4 || !ok(v,n) || !ok(p,size)) return null;
      const fields=[];
      for(let id=0; id<(n-4)/2; id++){
        const o=u16(v+4+id*2);
        if(o && (o<4 || o>=size)) return null;
        if(o)fields.push({id,p:p+o,span:size-o});
      }
      return {p,v,size,fields};
    }
    function field(t,id){return t && t.fields.find(f=>f.id===id);}
    function target(f){if(!f||f.span<4||!ok(f.p,4))return null;const k=u32(f.p);const p=f.p+k;return k>=4&&ok(p,4)?p:null;}
    function str(p){
      if(p===null||!ok(p,4))return null;
      const n=u32(p);
      if(n<1||n>512||!ok(p+4,n+1)||bytes[p+4+n]!==0)return null;
      try {
        const s=new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(p+4,p+4+n));
        if(/[\u0000-\u001f\u007f-\u009f]/.test(s))return null;
        return s;
      }catch(_){return null;}
    }
    function safe(s){
      if(!s)return null;
      if(/https?:\/\/|\b[A-Fa-f0-9]{24,}\b|\b[A-Za-z0-9_-]{40,}\b|\b\d{2,3}\.\d{3,}/.test(s))return "[redacted]";
      return s.slice(0,200);
    }
    function vector(p,max){
      if(p===null||!ok(p,4))return [];
      const n=u32(p);
      if(n>max||!ok(p+4,n*4))return [];
      return Array.from({length:n},(_,i)=>{let x=p+4+4*i,k=u32(x);return k>=4&&ok(x+k,4)?x+k:null;});
    }
    function describe(t,depth,seen){
      if(!t||depth>3||seen.has(t.p)||seen.size>=24)return null;
      seen.add(t.p);
      const out={size:t.size,fields:[]};
      for(const f of t.fields.slice(0,24)){
        const x={id:f.id,span:f.span};
        const p=target(f);
        if(f.span>=4){const val=u32(f.p);x.u32=val;if(val>1000000000&&val<2200000000)x.utc=new Date(val*1000).toISOString();}
        const s=p===null?null:str(p);
        if(s!==null)x.text=safe(s);
        else if(p!==null){
          const child=inspect(p);
          if(child)x.table=describe(child,depth+1,seen);
          else{
            const items=vector(p,32);
            if(items.length){
              const nested=items.map(y=>y===null?null:str(y)!==null?safe(str(y)):describe(inspect(y),depth+1,seen)).filter(y=>y!==null);
              if(nested.length)x.vector={count:items.length,samples:nested.slice(0,6)};
            }
          }
        }
        out.fields.push(x);
      }
      return out;
    }
    const root=inspect(u32(0));
    if(!root){console.log("[WK3 SlotDiag] invalid FlatBuffer root");return;}
    console.log("[WK3 SlotDiag] roots="+root.fields.map(x=>x.id).join(",")+" bytes="+bytes.length);
    const h=inspect(target(field(root,8)));
    if(h){
      const statements=vector(target(field(h,7)),64).map(p=>inspect(p)).filter(Boolean).slice(0,10).map(t=>{
        const a=field(t,3),b=field(t,4);
        return {text:safe(str(target(field(t,0)))),start:a&&a.span>=4?u32(a.p):null,end:b&&b.span>=4?u32(b.p):null};
      });
      console.log("[WK3 SlotDiag] slot#8 forecastHighlights="+JSON.stringify(statements));
    }else console.log("[WK3 SlotDiag] slot#8 absent");
    const unknown=inspect(target(field(root,15)));
    console.log("[WK3 SlotDiag] slot#15="+(unknown?JSON.stringify(describe(unknown,0,new Set())):"absent"));
  } catch(e) { console.log("[WK3 SlotDiag] "+e.name+": "+e.message); }
  finally { $done({}); }
})();