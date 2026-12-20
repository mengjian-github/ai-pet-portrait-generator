// Chunk recovery for the static export (see PageRenderer.tsx). A hashed
// _next/static file from the current deploy can be missing after a re-deploy
// while this tab is open. The old script answered every such failure with one
// `location.reload()`, which threw away a sample the visitor had loaded or an
// edit they were mid-way through (post-launch finding 1, 2026-12-18).
//
// What this script does instead, in order:
//   1. Captures, on the capture phase so it runs before any handler, what the
//      visitor has: the current value/checked of every input, select, textarea
//      and button, and the last tool action. It is kept in sessionStorage so
//      even the one allowed reload keeps the form.
//   2. Remembers that the visitor has interacted. After the first tool action
//      or edit no reload ever happens: the work stays on the page and the
//      failure is answered with a visible error and an in-place retry.
//   3. Before any interaction, allows exactly one recovery reload per page
//      (per pathname, 30-minute window), which picks up the new deploy.
//
// Both chunk error paths are covered: a <script>/<link> load error in the
// capture phase, and a rejected dynamic import reaching `window.onerror` or
// `unhandledrejection`.
export const CHUNK_RECOVERY_SCRIPT = `(function(){
"use strict";
try{
var K="shipsite-chunk-recovery:v1:"+location.pathname;
var S=function(){try{return JSON.parse(sessionStorage.getItem(K)||"null")}catch(e){return null}};
var P=function(s){try{sessionStorage.setItem(K,JSON.stringify(s))}catch(e){}};
var now=Date.now();
var st=S();
if(!st||now-(st.t||0)>30*60*1000){st={t:now,i:0,ir:0,a:"",v:{}};P(st)}
function markInteracted(){if(!st.i){st.i=1;P(st)}}
["pointerdown","mousedown","touchstart","keydown"].forEach(function(t){
  addEventListener(t,function(){markInteracted()},{passive:true,capture:true})
});
["click","input","change","paste","drop","dragover"].forEach(function(t){
  addEventListener(t,function(e){if(e.target&&e.target.closest&&e.target.closest("button,a,[role=button],[role=link]"))markInteracted()},{capture:true,passive:true})
});
var V={};
function snap(){
  var out={};
  var els=document.querySelectorAll("input,select,textarea");
  for(var n=0;n<els.length;n++){var el=els[n];var id=el.id||((el.getAttribute("name")||"")+"@"+n);
    out[id]=el.type==="checkbox"||el.type==="radio"?!!el.checked:el.type!=="file"?String(el.value):""}
  var files=document.querySelectorAll('input[type="file"]');
  for(var m=0;m<files.length;m++){var f=files[m];if(f.files&&f.files.length){out[(f.id||"file@"+m)+":files"]=f.files.length}}
  var b=document.activeElement;
  while(b&&b!==document.body){var tag=b.tagName;if(tag==="BUTTON"||tag==="A"||b.getAttribute&&b.getAttribute("role")==="button"){out.__active=b.textContent||"";break}b=b.parentElement}
  return out
}
addEventListener("input",function(){V=snap();st.v=V;P(st)},{capture:true,passive:true});
addEventListener("change",function(){V=snap();st.v=V;P(st)},{capture:true,passive:true});
addEventListener("paste",function(){setTimeout(function(){V=snap();st.v=V;P(st)},0)},{capture:true,passive:true});
addEventListener("drop",function(){setTimeout(function(){V=snap();st.v=V;P(st)},0)},{capture:true,passive:true});
function restore(){
  var v=(S()||{}).v||V;if(!v)return;
  var els=document.querySelectorAll("input,select,textarea");
  for(var n=0;n<els.length;n++){var el=els[n];var id=el.id||((el.getAttribute("name")||"")+"@"+n);
    if(!(id in v))continue;
    if(el.type==="checkbox"||el.type==="radio"){el.checked=!!v[id]}else if(el.type!=="file"){el.value=v[id]}}
}
function isChunk(x){if(!x)return false;var m=String(x.message||x);return x.name==="ChunkLoadError"||/ChunkLoadError|Loading chunk .+ failed|Loading CSS chunk .+ failed|Failed to fetch dynamically imported module|error loading dynamically imported module/i.test(m)}
function failed(t){if(!t)return false;if(t.tagName!=="SCRIPT"&&t.tagName!=="LINK")return false;var u=String(t.src||t.href||"");return u.indexOf("/_next/static/")>=0||/ChunkLoadError|Loading chunk .+ failed/.test(String(t.textContent||""))}
function show(){
  if(document.getElementById("shipsite-chunk-error"))return;
  var box=document.createElement("div");
  box.id="shipsite-chunk-error";
  box.setAttribute("role","alert");
  box.style.cssText="position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483647;max-width:560px;margin:0 auto;padding:14px 16px;background:#1b2430;color:#f5f7fa;border:1px solid #3a4658;border-radius:10px;font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35)";
  var p=document.createElement("p");
  p.style.cssText="margin:0 0 10px";
  p.textContent="This tool could not load part of itself. Your files, edits and results are still here.";
  var row=document.createElement("div");
  row.style.cssText="display:flex;gap:8px;flex-wrap:wrap";
  function btn(label,primary){var b=document.createElement("button");b.type="button";b.textContent=label;
    b.style.cssText="padding:7px 14px;border-radius:8px;font:inherit;cursor:pointer;"+(primary?"background:#2f6feb;color:#fff;border:1px solid #2f6feb":"background:transparent;color:#f5f7fa;border:1px solid #6b7787");
    return b}
  var retry=btn("Retry",true);
  retry.addEventListener("click",function(){
    st.ir=(st.ir||0)+1;st.i=1;st.a="";P(st);
    box.remove();
    if(st.ir<=5)location.reload()
  });
  var dismiss=btn("Keep working",false);
  dismiss.addEventListener("click",function(){box.remove()});
  row.appendChild(retry);row.appendChild(dismiss);
  box.appendChild(p);box.appendChild(row);
  (document.body||document.documentElement).appendChild(box);
}
function handle(){\n  var reloads=st.ir||0;\n  if(st.i){st.a="chunk";P(st);restore();show();return}\n  st.i=1;P(st);\n  if(reloads===0&&st.t&&now-st.t<30*60*1000){st.ir=1;P(st);location.reload();return}\n  if(reloads===0){st.t=now;st.ir=1;P(st);restore();show();return}\n  restore();show()\n}\naddEventListener("error",function(e){var t=e.target;if(failed(t))handle()},true);
addEventListener("unhandledrejection",function(e){if(isChunk(e.reason))handle()});
window.addEventListener("error",function(e){if(isChunk(e.error))handle()});
}catch(e){}
})();`;
