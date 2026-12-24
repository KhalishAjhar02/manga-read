"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const nat=(a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:"base"});
const stripExt=n=>n.replace(/\.[^.]+$/,"");
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const IMG=/\.(jpe?g|png|webp|gif|avif|bmp)$/i;
const isImg=f=>/^image\//.test(f.type)||IMG.test(f.name);
const MIME={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",webp:"image/webp",avif:"image/avif",bmp:"image/bmp"};

/* ---------- penyimpanan: IndexedDB untuk gambar & daftar, localStorage untuk progres ---------- */
let db=null; const mem=new Map();
function openDB(){return new Promise((res,rej)=>{const r=indexedDB.open("mangaReader",1);r.onupgradeneeded=()=>r.result.createObjectStore("kv");r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
function sget(k){return db?new Promise((res,rej)=>{const q=db.transaction("kv").objectStore("kv").get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);}):Promise.resolve(mem.get(k));}
function sset(k,v){return db?new Promise((res,rej)=>{const t=db.transaction("kv","readwrite");t.objectStore("kv").put(v,k);t.oncomplete=()=>res();t.onerror=()=>rej(t.error);}):Promise.resolve(mem.set(k,v));}
function sdel(k){return db?new Promise((res,rej)=>{const t=db.transaction("kv","readwrite");t.objectStore("kv").delete(k);t.oncomplete=()=>res();t.onerror=()=>rej(t.error);}):Promise.resolve(mem.delete(k));}

let lib=[], prog={}, cur=null, idx=0, urls=[], paged=false, rtl=false;
let thumbUrls=[], gen=0;
try{
  prog=JSON.parse(localStorage.getItem("mr-progress")||"{}");
  paged=false; rtl=false;
}catch(e){}
function saveProg(){try{localStorage.setItem("mr-progress",JSON.stringify(prog));}catch(e){}}
function toast(t,ms=2600){const el=$("toast");el.textContent=t;el.classList.add("show");clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove("show"),ms);}

/* ---------- unggah ---------- */
function loadJSZip(){
  if(window.JSZip) return Promise.resolve(window.JSZip);
  return new Promise((res,rej)=>{
    const s=document.createElement("script");
    s.src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
    s.onload=()=>res(window.JSZip);
    s.onerror=()=>rej(new Error("gagal memuat pembaca .zip"));
    document.head.append(s);
  });
}
async function addChapter(blobs,title,series,num){
  const id=uid();
  for(let i=0;i<blobs.length;i++) await sset(`pg:${id}:${i}`,blobs[i]);
  lib.push({id,title,count:blobs.length,added:new Date().toLocaleDateString("id-ID"),series,num});
  await sset("library",lib);
}
async function addArchive(file,series,num){
  const Z=await loadJSZip();
  const zip=await Z.loadAsync(file);
  const entries=Object.values(zip.files)
    .filter(z=>!z.dir&&IMG.test(z.name)&&!/(^|\/)(__MACOSX|\.)/.test(z.name))
    .sort(nat);
  if(!entries.length) throw new Error(`${file.name} tidak berisi gambar`);
  const blobs=[];
  for(const z of entries){
    const ext=z.name.split(".").pop().toLowerCase();
    blobs.push(new Blob([await z.async("arraybuffer")],{type:MIME[ext]||"image/jpeg"}));
  }
  await addChapter(blobs,`${series} ${num}`,series,num);
}
/* unggah: file dikelompokkan ke satu seri; setiap gambar lepas/arsip jadi satu chapter dengan nomor berurutan */
async function handleFiles(files,series,start){
  navigator.storage?.persist?.().catch(()=>{});
  const imgs=files.filter(isImg).sort(nat), arcs=files.filter(f=>!isImg(f)).sort(nat);
  let n=start;
  try{
    if(imgs.length){ await addChapter(imgs,`${series} ${n}`,series,n); n++; }
    for(const a of arcs){ toast(`Membaca ${a.name}…`,8000); await addArchive(a,series,n); n++; }
    toast(`Tersimpan. Total ${lib.length} chapter.`);
  }catch(err){ toast("Gagal: "+err.message,4000); }
  render();
}
/* dialog pilih seri & nomor chapter sebelum unggah */
let pending=[];
function seriesMax(){ // nama seri -> nomor chapter tertinggi
  const m=new Map();
  for(const c of lib){ const s=seriesOf(c), n=chapNum(c)??0; m.set(s,Math.max(m.get(s)??0,n)); }
  return m;
}
function askUpload(files){
  const ok=files.filter(f=>isImg(f)||/\.(cbz|zip)$/i.test(f.name));
  if(!ok.length) return toast("Tidak ada file yang dikenali. Pakai gambar, .cbz, atau .zip.",4000);
  pending=ok;
  $("upSeries").innerHTML=`<option value="">＋ Seri baru</option>`+[...seriesMax().keys()].map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join("");
  $("upSeries").value="";
  $("upInfo").textContent=`${ok.length} file akan diunggah.`;
  onSeriesChange();
  $("dlgUp").classList.remove("hidden");
}
function onSeriesChange(){
  const v=$("upSeries").value, isNew=v==="";
  $("upNewWrap").classList.toggle("hidden",!isNew);
  if(isNew){
    const base=pending[0]?stripExt(pending[0].name):"";
    $("upNewName").value=seriesOf({title:base});
    $("upNum").value=chapNum({title:base})??1;
  }else{
    $("upNum").value=Math.floor(seriesMax().get(v))+1;
  }
}
$("upSeries").onchange=onSeriesChange;
$("upCancel").onclick=()=>{ pending=[]; $("dlgUp").classList.add("hidden"); };
$("upOk").onclick=()=>{
  let series=$("upSeries").value;
  if(series===""){ series=$("upNewName").value.trim(); if(!series) return toast("Isi nama seri dulu."); }
  const start=parseFloat($("upNum").value);
  if(!(start>=0)) return toast("Nomor chapter harus angka.");
  const files=pending; pending=[];
  $("dlgUp").classList.add("hidden");
  handleFiles(files,series,start);
};
$("fileIn").onchange=e=>{ askUpload([...e.target.files]); e.target.value=""; };
["dragenter","dragover"].forEach(t=>window.addEventListener(t,e=>{e.preventDefault();$("dropzone").classList.add("over");}));
window.addEventListener("dragleave",e=>{if(!e.relatedTarget)$("dropzone").classList.remove("over");});
window.addEventListener("drop",e=>{e.preventDefault();$("dropzone").classList.remove("over");askUpload([...e.dataTransfer.files]);});

/* ---------- perpustakaan ---------- */
function render(){
  gen++;
  thumbUrls.forEach(u=>URL.revokeObjectURL(u)); thumbUrls=[];
  $("dropzone").classList.toggle("hidden",lib.length>0);
  $("libHead").classList.toggle("hidden",lib.length===0);
  $("count").textContent=`${lib.length} chapter`;
  $("grid").innerHTML=lib.map((c,i)=>{
    const p=prog[c.id];
    const pct=p===undefined?0:Math.min(100,Math.round((p+1)/c.count*100));
    return `<article class="card" data-i="${i}">
      <div class="thumb">
        <span class="ph">${esc((c.title||"?").charAt(0).toUpperCase())}</span>
        <img data-thumb="${c.id}" alt="">
        <div class="pbar"><i style="width:${pct}%"></i></div>
      </div>
      <div class="info">
        <h3 data-title>${esc(c.title)}</h3>
        <div class="muted">${c.count} hal${p!==undefined?` · terakhir hal ${p+1}`:""}</div>
        <div class="acts">
          <button class="ghost sm" data-act="rename" aria-label="Ganti nama">✎ Nama</button>
          <button class="ghost sm" data-act="del">Hapus</button>
        </div>
      </div>
    </article>`;
  }).join("");
  loadThumbs(gen);
}
async function loadThumbs(g){
  for(const c of [...lib]){
    const b=await sget(`pg:${c.id}:0`);
    if(g!==gen||!b) continue;
    const u=URL.createObjectURL(b); thumbUrls.push(u);
    const img=document.querySelector(`img[data-thumb="${c.id}"]`);
    if(img) img.src=u;
  }
}
$("grid").addEventListener("click",async e=>{
  const card=e.target.closest(".card"); if(!card) return;
  const i=+card.dataset.i;
  const btn=e.target.closest("button");
  if(btn){
    e.stopPropagation();
    if(btn.dataset.act==="rename"){
      const h=card.querySelector("h3[data-title]");
      h.contentEditable="true"; h.focus();
      const r=document.createRange(); r.selectNodeContents(h);
      const s=getSelection(); s.removeAllRanges(); s.addRange(r);
      return;
    }
    if(btn.dataset.act==="del"){
      if(!btn.dataset.armed){
        btn.dataset.armed="1"; btn.textContent="Yakin?"; btn.classList.add("danger");
        setTimeout(()=>{ if(btn.isConnected){ delete btn.dataset.armed; btn.textContent="Hapus"; btn.classList.remove("danger"); } },3000);
        return;
      }
      return removeChapter(i);
    }
    return;
  }
  if(e.target.closest("h3[contenteditable='true']")) return;
  openChapter(i);
});
$("grid").addEventListener("keydown",e=>{
  if(e.key==="Enter"&&e.target.matches&&e.target.matches("h3[contenteditable='true']")){e.preventDefault();e.target.blur();}
});
$("grid").addEventListener("focusout",async e=>{
  const h=e.target.closest&&e.target.closest("h3[data-title]");
  if(!h||h.contentEditable!=="true") return;
  h.contentEditable="false";
  const i=+h.closest(".card").dataset.i;
  const t=h.textContent.trim();
  if(t&&t!==lib[i].title){ lib[i].title=t; await sset("library",lib); toast("Nama diubah."); }
  else h.textContent=lib[i].title;
});
async function removeChapter(i){
  const c=lib[i];
  for(let k=0;k<c.count;k++) await sdel(`pg:${c.id}:${k}`);
  lib.splice(i,1); delete prog[c.id]; saveProg();
  await sset("library",lib);
  render(); toast(`"${c.title}" dihapus.`);
}

/* ---------- pembaca ---------- */
function revoke(){ urls.forEach(u=>u&&URL.revokeObjectURL(u)); urls=[]; }
async function openChapter(i){
  cur=lib[i]; revoke(); toast("Memuat halaman…",1500);
  const list=[];
  for(let k=0;k<cur.count;k++){ const b=await sget(`pg:${cur.id}:${k}`); list.push(b?URL.createObjectURL(b):""); }
  urls=list;
  idx=Math.max(0,Math.min(cur.count-1,prog[cur.id]||0));
  $("hdr").classList.add("hidden"); $("library").classList.add("hidden");
  $("reader").classList.remove("hidden","ui-off");
  $("rTitle").textContent=cur.title;
  renderPages();
}
function renderPages(){
  const box=$("pages");
  box.className=paged?"paged":"pages";
  if(paged){
    box.innerHTML=`<img id="pimg" src="${urls[idx]}" alt="Halaman ${idx+1}">`;
    window.scrollTo(0,0);
  }else{
    box.innerHTML=urls.map((u,k)=>`<img src="${u}" alt="Halaman ${k+1}" loading="lazy">`).join("");
    requestAnimationFrame(()=>{ box.children[idx]&&box.children[idx].scrollIntoView({block:"start"}); lastTop=window.scrollY; });
  }
  updateBar();
}
function go(n){
  if(!cur) return;
  n=Math.max(0,Math.min(cur.count-1,n));
  if(n===idx) return;
  idx=n; prog[cur.id]=idx; saveProg();
  if(paged){ const im=$("pimg"); if(im) im.src=urls[idx]; }
  else { const el=$("pages").children[idx]; if(el) el.scrollIntoView(); }
  updateBar();
}
function updateBar(){
  if(!cur) return;
  $("pageNo").textContent=`${idx+1} / ${cur.count}`;
  const pos=paged?idx/Math.max(1,cur.count-1):window.scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight);
  $("barFill").style.width=(Math.min(1,Math.max(0,pos))*100)+"%";
  const list=sameSeries(), p=list.findIndex(x=>x.c===cur);
  $("prevCh").disabled=p<=0; $("nextCh").disabled=p<0||p>=list.length-1;
}
/* seri: judul tanpa nomor chapter di belakang, mis. "Judul ch 12" -> seri "Judul", chapter 12 */
const SER_RE=/[\s\-_#.]*(?:(?:ch|chap|chapter|ep|episode|vol|volume)\.?\s*)?#?\d+(?:\.\d+)?\s*$/i;
function seriesOf(c){
  if(c.series) return c.series; // seri yang dipilih saat unggah
  const t=(c.title||"").trim(); const s=t.replace(SER_RE,"").trim(); return s||t;
}
function chapNum(c){
  if(typeof c.num==="number") return c.num;
  const m=(c.title||"").match(/(\d+(?:\.\d+)?)\s*$/); return m?parseFloat(m[1]):null;
}
/* chapter lain dalam seri yang sama, urut nomor chapter (jika tidak ada nomor, urut unggah) */
function sameSeries(){
  if(!cur) return [];
  const s=seriesOf(cur);
  return lib.map((c,i)=>({c,i})).filter(x=>seriesOf(x.c)===s).sort((a,b)=>{
    const na=chapNum(a.c), nb=chapNum(b.c);
    if(na!==null&&nb!==null&&na!==nb) return na-nb;
    return a.i-b.i;
  });
}
function jump(d){
  const list=sameSeries(), p=list.findIndex(x=>x.c===cur)+d;
  if(p>=0&&p<list.length) openChapter(list[p].i);
}
function toggleUI(){ $("reader").classList.toggle("ui-off"); }
function closeReader(){
  revoke(); cur=null; $("pages").innerHTML="";
  $("reader").classList.add("hidden"); $("library").classList.remove("hidden"); $("hdr").classList.remove("hidden");
  render();
}
let lastTop=0;
window.addEventListener("scroll",()=>{
  if(!cur) return;
  const top=window.scrollY;
  if(!paged&&Math.abs(top-lastTop)>6){ $("reader").classList.toggle("ui-off",top>lastTop); lastTop=top; }
  if(paged) return;
  const imgs=$("pages").children; let k=0;
  for(let j=0;j<imgs.length;j++){ if(imgs[j].getBoundingClientRect().top<innerHeight*0.4) k=j; else break; }
  if(k!==idx){ idx=k; prog[cur.id]=k; saveProg(); }
  updateBar();
},{passive:true});
// ketuk: mode halaman pakai zona kiri/kanan, mode scroll cukup ketuk untuk tampil/sembunyi bar
$("scroller").addEventListener("click",e=>{
  if(!cur) return;
  if(!paged){ toggleUI(); return; }
  const w=innerWidth, x=e.clientX;
  if(x<w*.3) go(idx+(rtl?1:-1));
  else if(x>w*.7) go(idx+(rtl?-1:1));
  else toggleUI();
});
// geser (swipe) di mode halaman
let sx=0,sy=0;
$("scroller").addEventListener("touchstart",e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY;},{passive:true});
$("scroller").addEventListener("touchend",e=>{
  if(!cur||!paged) return;
  const dx=e.changedTouches[0].clientX-sx, dy=e.changedTouches[0].clientY-sy;
  if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5){
    let step=dx<0?1:-1; if(rtl) step=-step;
    go(idx+step);
  }
},{passive:true});
document.addEventListener("keydown",e=>{
  if(!cur) return;
  if(e.key==="Escape") return closeReader();
  if(paged&&(e.key==="ArrowRight"||e.key==="ArrowLeft")){
    let step=e.key==="ArrowRight"?1:-1; if(rtl) step=-step;
    go(idx+step);
  }
});
$("btnBack").onclick=closeReader;
$("prevCh").onclick=()=>jump(-1);
$("nextCh").onclick=()=>jump(1);

/* ---------- mulai ---------- */
(async()=>{
  try{ db=await openDB(); }
  catch(e){ toast("Penyimpanan browser tidak tersedia. Data hanya ada selama tab ini terbuka.",6000); }
  try{ lib=(await sget("library"))||[]; }catch(e){ lib=[]; }
  render();
})();
