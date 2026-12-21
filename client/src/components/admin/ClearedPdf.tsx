import {useEffect,useRef,useState} from "react";

// Render a single cleared page at a time. No form actions, script execution or external viewer.
export default function ClearedPdf({url,onReady}:{url:string;onReady?:(url:string)=>void}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [page,setPage]=useState(1);
  const [pages,setPages]=useState(0);
  const [status,setStatus]=useState("Loading PDF…");
  useEffect(()=>{
    let closed=false;
    let release=()=>{};
    setStatus("Loading PDF…");
    async function draw(){
      const [pdf,worker]=await Promise.all([import("pdfjs-dist"),import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
      if(closed)return;
      pdf.GlobalWorkerOptions.workerSrc=worker.default;
      const loading=pdf.getDocument({url,maxImageSize:16000000,enableXfa:false,useSystemFonts:true,useWasm:false});
      release=()=>{void loading.destroy().catch(()=>{});};
      const doc=await loading.promise;
      if(closed)return;
      setPages(doc.numPages);
      const item=await doc.getPage(page);
      if(closed||!canvas.current)return;
      const original=item.getViewport({scale:1});
      const viewport=item.getViewport({scale:Math.min(2,1600/Math.max(original.width,original.height))});
      const surface=canvas.current;
      surface.width=Math.ceil(viewport.width);
      surface.height=Math.ceil(viewport.height);
      await item.render({canvas:surface,viewport}).promise;
      if(!closed){setStatus("");onReady?.(url);}
    }
    void draw().catch(()=>{if(!closed)setStatus("Preview unavailable. Download the cleared PDF to view it.");});
    return ()=>{closed=true;release();};
  },[url,page,onReady]);
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-3">
      <a className="underline" href={url} download="cleared-document.pdf">Download cleared PDF</a>
      {pages>0 && <span>Page {page} of {pages}</span>}
      {pages>1 && <><button type="button" disabled={page<=1} onClick={()=>setPage(page-1)}>Previous page</button>
        <button type="button" disabled={page>=pages} onClick={()=>setPage(page+1)}>Next page</button></>}
    </div>
    {status && <p role="status">{status}</p>}
    <canvas ref={canvas} hidden={!!status} className="max-w-full border" aria-label="Cleared PDF page"/>
  </div>;
}
