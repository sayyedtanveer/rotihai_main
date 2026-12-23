import {useState,useEffect} from "react";
type Build={role:string,url?:string,version:string,date:string,expiry:string,qr:string,notes:string,bytes?:number,sha256?:string};
const host="rotihai-qa-frontend.onrender.com";
export default function QaDownloads(){
 const [list,setList]=useState<Build[]>([]);
 const [message,setMessage]=useState("");
 useEffect(()=>{if(!list.length)return;
 const id=setTimeout(()=>{setList([]);setMessage("Refresh availability with your access key.")},60000);
 return ()=>clearTimeout(id)},[list]);
 if(location.hostname!==host)return <p>Available only on the QA site.</p>;
 return <main className="min-h-screen bg-orange-50 px-5 py-12 text-slate-900">
 <div className="mx-auto max-w-5xl">
 <p className="font-bold uppercase tracking-widest text-orange-800">RotiHai · Internal testing</p>
 <h1 className="my-4 text-4xl font-bold">Android downloads</h1>
 <p>Choose the app for your role. Keep your key and download links within the test team.</p>
 {!list.length && <form className="mt-8 max-w-md rounded-2xl bg-white p-6 shadow-sm" onSubmit={async e=>{
 e.preventDefault();const form=e.currentTarget;
 const key=String(new FormData(form).get('key')).trim();form.reset();setMessage("Checking builds…");
 try{const response=await fetch("https://rotihai-main-uzjl.onrender.com/api/qa-downloads",{method:"POST",cache:"no-store",headers:{Authorization:"Bearer "+key}});
 if(!response.ok){setMessage(response.status===403?"Check your tester key.":"Downloads are unavailable. Try again later.");return}
 setList(await response.json());setMessage("")}catch{setMessage("Could not reach QA. Please retry.")}}}>
 <label className="font-semibold">Tester access key<input name="key" required type="password" autoComplete="off" className="my-3 block w-full rounded-lg border p-3"/></label>
 <button className="rounded-lg bg-orange-800 px-5 py-3 font-bold text-white">View available builds</button>
 <p role="status" className="mt-3">{message}</p></form>}
 <div className="mt-8 grid gap-5 md:grid-cols-3">{list.map(b=><article key={b.role} className="rounded-2xl bg-white p-6 shadow-sm">
 <img src={"/qa-icons/"+b.role+".png"} className="mb-4 h-14 w-14 rounded-xl" alt=""/>
 <h2 className="text-xl font-bold capitalize">RotiHai {b.role} QA</h2>
 {b.url && Date.parse(b.expiry)>Date.now()?<>
 <p className="my-2 text-sm text-slate-600">Version {b.version} · {new Date(b.date).toLocaleDateString()}</p>
 {b.bytes && <p className="text-sm text-slate-600">{(b.bytes/1048576).toFixed(1)} MiB · Android APK</p>}
 <p>{b.notes}</p>
 {b.sha256 && <details className="mt-2 text-xs"><summary>Verify download (SHA-256)</summary><code className="break-all">{b.sha256}</code></details>}
 <a className="my-4 block rounded-xl bg-orange-800 py-3 text-center font-bold text-white" href={b.url} rel="noreferrer">Download APK</a>
 <img className="mx-auto h-36 w-36" src={b.qr} alt={"Scan to download "+b.role}/>
 <p className="text-center text-sm">Expires {new Date(b.expiry).toLocaleString()}</p></>:<p className="mt-3">No verified download available.</p>}
 </article>)}</div>
 <h2 className="mb-2 mt-8 text-lg font-bold">Install on Android</h2>
 <p>Download on your phone or scan the QR code. Open the APK and follow Android’s prompts. Launch the icon marked QA. No Expo Go required.</p>
 <p className="mt-2">If Android reports a signature conflict, contact the QA lead before removing any app.</p>
 </div></main>
}
