import fs from "fs"; import zlib from "zlib"; import {b3dm,netz} from "./lesen.mjs"; import {MeshoptSimplifier as MS} from "meshoptimizer"; import {Netz,netzeSchreiben} from "/home/claude/zugkarte/app/geteilt/netze.mjs";
await MS.ready; const R=Math.PI/180;
const rot=(q,v)=>{const[x,y,z,w]=q,[a,b,c]=v;const tx=2*(y*c-z*b),ty=2*(z*a-x*c),tz=2*(x*b-y*a);return[a+w*tx+y*tz-z*ty,b+w*ty+z*tx-x*tz,c+w*tz+x*ty-y*tx];};
const geo=(X,Y,Z)=>{const a=6378137,e2=.00669437999014,b=a*Math.sqrt(1-e2),ep=(a*a-b*b)/(b*b),p=Math.hypot(X,Y),th=Math.atan2(Z*a,p*b),la=Math.atan2(Z+ep*b*Math.sin(th)**3,p-e2*a*Math.cos(th)**3),N=a/Math.sqrt(1-e2*Math.sin(la)**2);return[Math.atan2(Y,X)/R,la/R,p/Math.cos(la)-N];};
const MITTE=[8.5415,47.3735],KM=Math.PI*2*6371008.8/360;const lok=(lng,lat)=>[(lng-MITTE[0])*KM*Math.cos(MITTE[1]*R),(MITTE[1]-lat)*KM];
const FEHLER=+(process.env.FEHLER||.12);
const N=new Netz("h",[["n","i8",3],["c","u8",1],["a","u8",1],["w","i16",4]]);const G=[],st={roh:0,einzig:0,nach:0,h:0,arten:{}};const t0=Date.now();
for(const f of fs.readdirSync("roh")){const {F,B,J,bin}=b3dm(fs.readFileSync("roh/"+f)),C=F.RTC_CENTER,nd=J.nodes[J.scenes[0].nodes[0]];
 for(const k of ["GELAENDEPUNKT","DACH_MAX","OBJEKTART","EGID"])B[k]=(Array.isArray(B[k])?B[k]:[]);st.ohne=(st.ohne||0)+(B.DACH_MAX.length?0:1);
 const gen=v=>{const w=rot(nd.rotation||[0,0,0,1],v),t=nd.translation||[0,0,0];const X=w[0]+t[0],Y=w[1]+t[1],Z=w[2]+t[2],g=geo(X+C[0],-Z+C[1],Y+C[2]);return[...lok(g[0],g[1]),g[2]];},A0=gen([0,0,0]),A=[A0,...[[100,0,0],[0,100,0],[0,0,100]].map(v=>gen(v).map((q,k)=>(q-A0[k])/100))];
 const H=[];for(let i=0;i<F.BATCH_LENGTH;i++)H.push({P:[],M:new Map(),I:[],D:new Set(),zm:-1e9});
 for(const p of J.meshes[0].primitives){const n=netz(J,bin,p);st.roh+=n.idx.length/3;const W=new Array(n.P.length/3);
  const punkt=i=>{let q=W[i];if(q)return q;const a=n.P[i*3],b=n.P[i*3+1],c=n.P[i*3+2];return W[i]=[A[0][0]+A[1][0]*a+A[2][0]*b+A[3][0]*c,A[0][1]+A[1][1]*a+A[2][1]*b+A[3][1]*c,A[0][2]+A[1][2]*a+A[2][2]*b+A[3][2]*c];};
  for(let i=0;i<n.idx.length;i+=3){const h=H[Math.round(n.I[n.idx[i]])];if(!h)continue;const ii=[0,1,2].map(k=>{const q=punkt(n.idx[i+k]),s=((Math.round(q[0]*30)+1e5)*2e5+Math.round(q[1]*30)+1e5)*3e4+Math.round(q[2]*30)-9000;let j=h.M.get(s);if(j==null){j=h.P.length/3;h.P.push(...q);h.M.set(s,j);if(q[2]>h.zm)h.zm=q[2];}return j;});
   if(ii[0]==ii[1]||ii[1]==ii[2]||ii[0]==ii[2])continue;const [a_,b_,c_]=[...ii].sort((a,b)=>a-b),s=(a_*65536+b_)*65536+c_;if(h.D.has(s))continue;h.D.add(s);h.I.push(...ii);st.einzig++;}}
 const ds0=H.map((h,i)=>h.zm-B.DACH_MAX[i]).filter(v=>v>30&&v<70).sort((a,b)=>a-b),und=0;
 H.forEach((h,bi)=>{if(!h.I.length)return;st.h++;const art=B.OBJEKTART[bi]||"?";st.arten[art]=(st.arten[art]||0)+1;const P=new Float32Array(h.P);for(let i=2;i<P.length;i+=3)P[i]-=und;
  let I=new Uint32Array(h.I);if(FEHLER>0)I=MS.simplify(I,P,3,3,FEHLER,["ErrorAbsolute"])[0];st.nach+=I.length/3;
  let gx=0,gy=0,zu=1e9,zo=-1e9;for(let i=0;i<P.length;i+=3){gx+=P[i];gy+=P[i+1];zu=Math.min(zu,P[i+2]);zo=Math.max(zo,P[i+2]);}gx/=P.length/3;gy/=P.length/3;const boden=B.GELAENDEPUNKT[bi]>100?B.GELAENDEPUNKT[bi]:zu;
  const g={x:+gx.toFixed(1),y:+gy.toFixed(1),z:boden,h:+(zo-boden).toFixed(1),art,egid:B.EGID[bi],von:N.i.length,datei:f,b:bi};
  // Flächen: Dreiecke gleicher Ebene zusammenfassen
  const E=new Map();for(let i=0;i<I.length;i+=3){const q=[0,1,2].map(k=>[P[I[i+k]*3],P[I[i+k]*3+1],P[I[i+k]*3+2]]);const u=q[1].map((v,k)=>v-q[0][k]),v=q[2].map((w,k)=>w-q[0][k]);let n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];const l=Math.hypot(...n);if(l<1e-3)continue;n=n.map(a=>-a/l);
   const wand=Math.abs(n[2])<.2,key=wand?"w"+Math.round(Math.atan2(n[1],n[0])/.07)+":"+Math.round((n[0]*q[0][0]+n[1]*q[0][1])/.4):"d"+n.map(a=>Math.round(a*12))+":"+Math.round((n[0]*q[0][0]+n[1]*q[0][1]+n[2]*q[0][2])/.5);let e=E.get(key);if(!e)E.set(key,e={wand,n:[0,0,0],F:0,T:[]});e.F+=l/2;for(let k=0;k<3;k++)e.n[k]+=n[k]*l;e.T.push(q);}
  for(const e of E.values()){const l=Math.hypot(...e.n)||1,n=e.n.map(a=>a/l);let w=null;
   if(e.wand){const t=[-n[1],n[0]],hl=Math.hypot(...t);t[0]/=hl;t[1]/=hl;const U=q=>q[0]*t[0]+q[1]*t[1];let u0=1e9,u1=-1e9;for(const T of e.T)for(const q of T){const a=U(q);u0=Math.min(u0,a);u1=Math.max(u1,a);}
    const Wd=u1-u0;let oben=1e9,unten=-1e9;const Oz=[],Uz=[];for(let s=0;s<9;s++){const u=u0+Wd*(.04+.92*s/8);let hi=-1e9,lo=1e9;for(const T of e.T)for(let k=0;k<3;k++){const a=T[k],b=T[(k+1)%3],ua=U(a),ub=U(b);if((ua<=u)!==(ub<=u)){const z=a[2]+(b[2]-a[2])*(u-ua)/(ub-ua);hi=Math.max(hi,z);lo=Math.min(lo,z);}}if(hi>-1e8){Oz.push(hi);Uz.push(lo);}}if(Oz.length){Oz.sort((a,b)=>a-b);Uz.sort((a,b)=>a-b);oben=Oz[Math.min(2,Oz.length-1)];unten=Uz[Uz.length>>1];}
    const ok=Wd>2.2&&oben<1e8&&oben-Math.max(unten,boden)>2.4;w=q=>[Math.round((U(q)-u0)*100),Math.round((q[2]-boden)*100),Math.round(Math.min(320,Wd)*100),ok?Math.round(Math.min(320,oben-boden)*100):0];e.unten=unten;}
   const M=new Map();for(const T of e.T){const ii=T.map(q=>{const s=q.map(a=>Math.round(a*50)).join();let j=M.get(s);if(j==null){j=N.v(q[0],q[1],q[2],n.map(a=>Math.round(a*127)),G.length%256,e.wand?1:Math.abs(n[2])>.985?3:Math.abs(n[2])<.45?4:2,w?w(q).map(v=>Math.max(-32000,Math.min(32000,v))):[0,0,0,0]);M.set(s,j);}return j;});N.t(...ii);}
  }
  g.bis=N.i.length;G.push(g);});}
const roh=netzeSchreiben({v:1},[N]),gz=zlib.gzipSync(roh,{level:6}),br=gz;
fs.writeFileSync("haeuser.bin",roh);fs.writeFileSync("haeuser.json",JSON.stringify(G));
console.log(st,{ecken:N.nv,dreiecke:N.i.length/3,mbGz:gz.length/1e6,mbBr:br.length/1e6,ms:Date.now()-t0});
console.log(G.filter(g=>g.h>38||/Sakral|Turm|Hoch/.test(g.art)).sort((a,b)=>b.h-a.h).slice(0,40).map(g=>[g.x,g.y,g.z,g.h,g.art,g.egid].join(" ")).join("\n"));
