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
  ensureEntry();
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
$("upCancel").onclick=()=>{ pending=[]; $("dlgUp").classList.add("hidden"); leaveEntry(); };
$("upOk").onclick=()=>{
  let series=$("upSeries").value;
  if(series===""){ series=$("upNewName").value.trim(); if(!series) return toast("Isi nama seri dulu."); }
  const start=parseFloat($("upNum").value);
  if(!(start>=0)) return toast("Nomor chapter harus angka.");
  const files=pending; pending=[];
  $("dlgUp").classList.add("hidden");
  leaveEntry();
  handleFiles(files,series,start);
};
$("fileIn").onchange=e=>{ askUpload([...e.target.files]); e.target.value=""; };
["dragenter","dragover"].forEach(t=>window.addEventListener(t,e=>{e.preventDefault();$("dropzone").classList.add("over");}));
window.addEventListener("dragleave",e=>{if(!e.relatedTarget)$("dropzone").classList.remove("over");});
window.addEventListener("drop",e=>{e.preventDefault();$("dropzone").classList.remove("over");askUpload([...e.dataTransfer.files]);});

/* ---------- perpustakaan: satu kartu per seri ---------- */
function groups(){ // daftar seri, sesuai urutan kemunculan pertama di koleksi
  const seen=[];
  for(const c of lib){ const s=seriesOf(c); if(!seen.includes(s)) seen.push(s); }
  return seen;
}
function lastOf(s){ // chapter yang terakhir dibuka dalam seri (atau chapter pertama)
  const list=seriesChapters(s);
  if(!list.length) return null;
  const id=prog["s:"+s];
  return (list.find(x=>x.c.id===id)||list[0]).c;
}
function render(){
  gen++;
  thumbUrls.forEach(u=>URL.revokeObjectURL(u)); thumbUrls=[];
  $("dropzone").classList.toggle("hidden",lib.length>0);
  $("libHead").classList.toggle("hidden",lib.length===0);
  const gs=groups();
  $("count").textContent=`${gs.length} manga · ${lib.length} chapter`;
  $("grid").innerHTML=gs.map((s,k)=>{
    const list=seriesChapters(s), last=lastOf(s);
    const lastIdx=list.findIndex(x=>x.c===last);
    const p=last?prog[last.id]:undefined;
    const pct=p===undefined?0:Math.min(100,Math.round((p+1)/last.count*100));
    const info=p===undefined
      ? `${list.length} chapter`
      : `${list.length} chapter · terakhir Chapter ${chapNum(last)??lastIdx+1} hal ${p+1}`;
    return `<article class="card" data-s="${esc(s)}">
      <div class="thumb">
        <span class="ph">${esc((s||"?").charAt(0).toUpperCase())}</span>
        <img data-thumb="${k}" alt="">
        <button class="cov" data-act="cover" aria-label="Ganti cover">🖼 Cover</button>
        <div class="pbar"><i style="width:${pct}%"></i></div>
      </div>
      <div class="info">
        <h3 data-title>${esc(s)}</h3>
        <div class="muted">${info}</div>
        <div class="acts">
          <button class="ghost sm" data-act="list" aria-label="Daftar chapter">☰ Daftar</button>
          <button class="ghost sm" data-act="rename" aria-label="Ganti nama seri">✎ Nama</button>
          <button class="ghost sm" data-act="del">Hapus</button>
        </div>
      </div>
    </article>`;
  }).join("");
  loadThumbs(gen);
}
async function loadThumbs(g){
  const gs=groups();
  for(let k=0;k<gs.length;k++){
    const s=gs[k], first=seriesChapters(s)[0];
    // cover kustom jika ada; jika tidak, halaman pertama chapter pertama
    const b=(await sget("cv:"+s))||(first?await sget(`pg:${first.c.id}:0`):undefined);
    if(g!==gen||!b) continue;
    const u=URL.createObjectURL(b); thumbUrls.push(u);
    const img=document.querySelector(`img[data-thumb="${k}"]`);
    if(img) img.src=u;
  }
}
$("grid").addEventListener("click",async e=>{
  const card=e.target.closest(".card"); if(!card) return;
  const s=card.dataset.s;
  const btn=e.target.closest("button");
  if(btn){
    e.stopPropagation();
    if(btn.dataset.act==="list") return showChapterList(s);
    if(btn.dataset.act==="cover"){ coverFor=s; $("coverIn").click(); return; }
    if(btn.dataset.act==="rename"){
      const h=card.querySelector("h3[data-title]");
      h.contentEditable="true"; h.focus();
      const r=document.createRange(); r.selectNodeContents(h);
      const sel=getSelection(); sel.removeAllRanges(); sel.addRange(r);
      return;
    }
    if(btn.dataset.act==="del"){
      if(!btn.dataset.armed){
        btn.dataset.armed="1"; btn.textContent="Yakin?"; btn.classList.add("danger");
        setTimeout(()=>{ if(btn.isConnected){ delete btn.dataset.armed; btn.textContent="Hapus"; btn.classList.remove("danger"); } },3000);
        return;
      }
      return removeSeries(s);
    }
    return;
  }
  if(e.target.closest("h3[contenteditable='true']")) return;
  const c=lastOf(s);
  if(c) openChapter(lib.indexOf(c));
});
$("grid").addEventListener("keydown",e=>{
  if(e.key==="Enter"&&e.target.matches&&e.target.matches("h3[contenteditable='true']")){e.preventDefault();e.target.blur();}
});
$("grid").addEventListener("focusout",async e=>{
  const h=e.target.closest&&e.target.closest("h3[data-title]");
  if(!h||h.contentEditable!=="true") return;
  h.contentEditable="false";
  const s=h.closest(".card").dataset.s;
  const t=h.textContent.trim();
  if(t&&t!==s){
    for(const {c} of seriesChapters(s)) c.series=t;
    if(prog["s:"+s]!==undefined){ prog["s:"+t]=prog["s:"+s]; delete prog["s:"+s]; saveProg(); }
    const cv=await sget("cv:"+s);
    if(cv){ await sset("cv:"+t,cv); await sdel("cv:"+s); }
    await sset("library",lib);
    toast("Nama seri diubah.");
    render();
  }
  else h.textContent=s;
});
async function removeSeries(s){
  const list=seriesChapters(s);
  for(const {c} of list) for(let k=0;k<c.count;k++) await sdel(`pg:${c.id}:${k}`);
  lib=lib.filter(c=>seriesOf(c)!==s);
  for(const {c} of list) delete prog[c.id];
  delete prog["s:"+s]; saveProg();
  await sdel("cv:"+s);
  await sset("library",lib);
  render(); toast(`"${s}" dihapus (${list.length} chapter).`);
}
/* hapus satu chapter; seri tetap ada selama masih punya chapter lain */
async function removeChapter(i){
  const c=lib[i], s=seriesOf(c);
  if(cur===c) closeReader(); // tutup pembaca jika chapter ini sedang dibuka
  for(let k=0;k<c.count;k++) await sdel(`pg:${c.id}:${k}`);
  lib.splice(i,1);
  delete prog[c.id];
  const rest=seriesChapters(s);
  if(prog["s:"+s]===c.id){ if(rest.length) prog["s:"+s]=rest[0].c.id; else delete prog["s:"+s]; }
  saveProg();
  if(!rest.length) await sdel("cv:"+s); // seri kosong: cover ikut dihapus
  await sset("library",lib);
  render();
  if(rest.length) showChapterList(s); else { $("dlgList").classList.add("hidden"); leaveEntry(); }
  toast("Chapter dihapus.");
}
/* cover: pilih gambar untuk seri; memilih lagi akan mengganti cover */
let coverFor=null;
$("coverIn").onchange=async e=>{
  const f=e.target.files[0]; e.target.value="";
  if(!f||coverFor==null) return;
  if(!/^image\//.test(f.type)&&!IMG.test(f.name)) return toast("File cover harus berupa gambar.");
  await sset("cv:"+coverFor,f);
  coverFor=null;
  toast("Cover diperbarui.");
  render();
};

/* ---------- tombol kembali (HP/Android): tutup lapisan paling atas dulu ---------- */
// Pembaca dan daftar/dialog yang terbuka menambah satu entri riwayat, supaya tombol kembali
// menutupnya alih-alih keluar dari halaman.
let histDepth=0;
const isOpen=()=>!$("reader").classList.contains("hidden")||!$("dlgList").classList.contains("hidden")||!$("dlgUp").classList.contains("hidden");
function ensureEntry(){
  if(!isOpen()||histDepth>0) return;
  try{ history.pushState({mr:1},""); histDepth=1; }catch(e){}
}
function leaveEntry(){ // dipanggil saat semua lapisan tertutup lewat tombol: buang entri riwayat
  if(!isOpen()&&histDepth===1) history.back();
}
window.addEventListener("popstate",()=>{
  histDepth=0;
  if(!$("dlgUp").classList.contains("hidden")){ pending=[]; $("dlgUp").classList.add("hidden"); }
  else if(!$("dlgList").classList.contains("hidden")) $("dlgList").classList.add("hidden");
  else if(!$("reader").classList.contains("hidden")) closeReader();
  ensureEntry(); // jika masih ada lapisan lain yang terbuka, pasang kembali entri riwayatnya
});

/* ---------- pembaca ---------- */
function revoke(){ urls.forEach(u=>u&&URL.revokeObjectURL(u)); urls=[]; }
async function openChapter(i){
  cur=lib[i]; prog["s:"+seriesOf(cur)]=cur.id; saveProg(); // catat chapter terakhir untuk seri ini
  revoke(); toast("Memuat halaman…",1500);
  const list=[];
  for(let k=0;k<cur.count;k++){ const b=await sget(`pg:${cur.id}:${k}`); list.push(b?URL.createObjectURL(b):""); }
  urls=list;
  idx=Math.max(0,Math.min(cur.count-1,prog[cur.id]||0));
  $("hdr").classList.add("hidden"); $("library").classList.add("hidden");
  $("reader").classList.remove("hidden","ui-off");
  ensureEntry();
  const cn=chapNum(cur);
  $("rTitle").textContent=cn==null?seriesOf(cur):`${seriesOf(cur)} · Chapter ${cn}`;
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
/* chapter dalam satu seri, urut nomor chapter (jika tidak ada nomor, urut unggah) */
function seriesChapters(s){
  return lib.map((c,i)=>({c,i})).filter(x=>seriesOf(x.c)===s).sort((a,b)=>{
    const na=chapNum(a.c), nb=chapNum(b.c);
    if(na!==null&&nb!==null&&na!==nb) return na-nb;
    return a.i-b.i;
  });
}
function sameSeries(){ return cur?seriesChapters(seriesOf(cur)):[]; }
/* daftar chapter satu seri: dibuka dari ☰ di pembaca atau tombol Daftar di kartu */
function showChapterList(s){
  const list=seriesChapters(s);
  $("listTitle").textContent=s;
  $("listItems").innerHTML=list.length?list.map(({c,i},k)=>{
    const n=chapNum(c)??k+1; // nomor chapter; jika tidak ada, pakai urutan dalam seri
    return `<div class="chrow"><button class="chopen${c===cur?" cur":""}" data-i="${i}"><span>Chapter ${esc(n)}</span></button><button class="chdel" data-del="${i}" aria-label="Hapus Chapter ${esc(n)}">Hapus</button></div>`;
  }).join(""):`<div class="muted">Belum ada chapter.</div>`;
  $("dlgList").classList.remove("hidden");
  ensureEntry();
}
$("btnList").onclick=()=>{ if(cur) showChapterList(seriesOf(cur)); };
$("listItems").onclick=e=>{
  const del=e.target.closest("button[data-del]");
  if(del){ // hapus dua langkah: ketuk sekali untuk konfirmasi, lalu ketuk lagi
    if(!del.classList.contains("armed")){
      del.classList.add("armed"); del.textContent="Yakin?";
      setTimeout(()=>{ if(del.isConnected){ del.classList.remove("armed"); del.textContent="Hapus"; } },3000);
      return;
    }
    return removeChapter(+del.dataset.del);
  }
  const b=e.target.closest("button[data-i]"); if(!b) return;
  $("dlgList").classList.add("hidden");
  openChapter(+b.dataset.i);
};
$("listClose").onclick=()=>{ $("dlgList").classList.add("hidden"); leaveEntry(); };
$("dlgList").onclick=e=>{ if(e.target.id==="dlgList"){ $("dlgList").classList.add("hidden"); leaveEntry(); } };
function jump(d){
  const list=sameSeries(), p=list.findIndex(x=>x.c===cur)+d;
  if(p>=0&&p<list.length) openChapter(list[p].i);
}
function toggleUI(){ $("reader").classList.toggle("ui-off"); }
function closeReader(){
  revoke(); cur=null; $("pages").innerHTML="";
  $("reader").classList.add("hidden"); $("library").classList.remove("hidden"); $("hdr").classList.remove("hidden");
  render();
  leaveEntry();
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
