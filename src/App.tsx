import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ComparisonSlider } from "./ComparisonSlider";
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer } from 'recharts';
import "./App.css";

function App() {
  const [status, setStatus] = useState("Initializing Shield...");
  const [lastFile, setLastFile] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [securedFile, setSecuredFile] = useState<string | null>(null);
  const [isVerified, setIsVerified] = useState(false);
  const [metrics, setMetrics] = useState<any>(null);

  // --- PERSISTENT STATE ---
  const [artistName, setArtistName] = useState(() => localStorage.getItem("artistName") || "");
  const [artistSocial, setArtistSocial] = useState(() => localStorage.getItem("artistSocial") || "");
  const [autoPilot, setAutoPilot] = useState(() => localStorage.getItem("autoPilot") === "true");

  // --- LIVE REFS ---
  const autoPilotRef = useRef(autoPilot);
  const artistNameRef = useRef(artistName);
  const artistSocialRef = useRef(artistSocial);
  
  // Track if we are currently looking at a success screen to prevent "Focus" loops
  const isViewingSuccessRef = useRef(false);

  useEffect(() => { 
    localStorage.setItem("artistName", artistName);
    artistNameRef.current = artistName; 
  }, [artistName]);

  useEffect(() => { 
    localStorage.setItem("artistSocial", artistSocial);
    artistSocialRef.current = artistSocial;
  }, [artistSocial]);

  useEffect(() => { 
    localStorage.setItem("autoPilot", String(autoPilot));
    autoPilotRef.current = autoPilot;
  }, [autoPilot]);

  useEffect(() => {
    // Sync the ref whenever securedFile changes
    isViewingSuccessRef.current = !!securedFile;
  }, [securedFile]);

  // --- INITIALIZATION & WATCHER ---
  useEffect(() => {
    async function initShield() {
      try {
        const msg = await invoke("start_watching");
        setStatus(msg as string);
        checkPendingFiles();
      } catch (e) {
        console.error(e);
        setStatus("Shield Init Failed");
      }
    }
    initShield();

    const unlisten = listen("file-detected", async (event) => {
      handleFileEvent(event.payload as string);
    });

    // Only scan for pending files on focus if we aren't busy
    const onFocus = () => {
        if (!isViewingSuccessRef.current) {
            checkPendingFiles();
        }
    };

    window.addEventListener("focus", onFocus);

    return () => { 
      unlisten.then((f) => f()); 
      window.removeEventListener("focus", onFocus);
    };
  }, []); 

  // --- MAIN FILE HANDLER (Fixed Logic) ---
  async function handleFileEvent(filePath: string) {
      if (processing) return;
      // If we are already looking at this file's success screen, ignore re-detection
      if (isViewingSuccessRef.current && filePath === lastFile) return;

      resetUI();
      setLastFile(filePath);
      console.log("📂 Processing:", filePath);

      // 1. ANALYTICS
      try {
        const stats = await invoke("analyze_style", { filePath });
        setMetrics(stats);
      } catch(e) { console.error("Analytics Failed", e); }

      // 2. CHECK STATUS & TRIGGER AUTO-PILOT
      try {
        const verification = await invoke("verify_shield", { filePath });
        
        if (verification === "SECURED") {
          setIsVerified(true);
        } else {
          // This path handles "Verified but not secured" (rare)
          triggerAutoPilot(filePath);
        }
      } catch (e) {
         // CRITICAL FIX:
         // If verify_shield FAILS (throws error), it means the file is RAW.
         // This is exactly when we want Auto-Pilot to run!
         console.log("File is Raw (Verification failed as expected).");
         triggerAutoPilot(filePath);
      }
  }

  function triggerAutoPilot(filePath: string) {
    if (autoPilotRef.current) {
        console.log("🚀 Auto-Pilot Engaged for:", filePath);
        performShielding(filePath, artistNameRef.current, artistSocialRef.current);
    }
  }

  // --- PENDING FILES CHECKER ---
  async function checkPendingFiles() {
    // Don't interrupt the user if they are reviewing a secured asset
    if (isViewingSuccessRef.current || processing) return;

    try {
      const files = await invoke("get_pending_files") as string[];
      if (files && files.length > 0) {
        console.log("Found pending files:", files);
        handleFileEvent(files[0]);
      }
    } catch (e) { console.error("Pending Check Error", e); }
  }

  // --- SHIELDING LOGIC ---
  async function performShielding(targetFile: string, nameRef?: string, socialRef?: string) {
    if (processing) return; 
    setProcessing(true);
    
    await invoke("set_tray_status", { status: "processing" });

    const finalIdentity = nameRef ?? artistName ?? "Anonymous";
    const finalSocial = socialRef ?? artistSocial ?? "N/A";

    try {
      const [result] = await Promise.all([
        invoke("shield_file", { 
          filePath: targetFile,
          identity: finalIdentity,
          social: finalSocial
        }),
        new Promise(resolve => setTimeout(resolve, 1500)) 
      ]);

      setSecuredFile(result as string);
      await invoke("set_tray_status", { status: "success" });
      
      setTimeout(() => {
        invoke("set_tray_status", { status: "default" });
      }, 3000);

    } catch (error) {
      console.error(error);
      alert("Shield Failed: " + error);
      invoke("set_tray_status", { status: "default" });
    }
    setProcessing(false);
  }

  async function handleShield() {
    if (!lastFile) return;
    performShielding(lastFile);
  }

  const resetUI = () => {
    setLastFile(null);
    setSecuredFile(null);
    setIsVerified(false);
    setMetrics(null);
  };

  const chartData = metrics ? [
    { subject: 'Brushwork', A: metrics.brushwork, fullMark: 100 },
    { subject: 'Palette', A: metrics.palette, fullMark: 100 },
    { subject: 'Lighting', A: metrics.lighting, fullMark: 100 },
    { subject: 'Comp.', A: metrics.composition, fullMark: 100 },
  ] : [];

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center text-white select-none">
      
      <div className={`relative flex w-[700px] flex-col items-center justify-center rounded-2xl border bg-black/40 p-8 shadow-2xl backdrop-blur-xl transition-all duration-500 
        ${isVerified ? 'border-neon-green bg-green-900/10 shadow-[0_0_50px_rgba(0,255,65,0.2)]' : 
          securedFile ? 'border-neon-green/50' : 'border-white/10'}`}>
        
        {/* Status Bar */}
        <div className={`absolute -top-1 h-1 rounded-full transition-all duration-500 
          ${isVerified ? 'bg-neon-green w-full shadow-[0_0_20px_#00ff41]' : 
            processing ? 'bg-amber-500 w-full animate-pulse' : 
            'bg-emerald-400 w-24'}`} 
        />
        
        <h1 className="mb-2 text-3xl font-bold tracking-tighter">ArtCloak</h1>
        <p className="text-xs font-mono text-gray-400 uppercase tracking-widest mb-6">
          {isVerified ? "TRUSTED ASSET VERIFIED" : securedFile ? "ASSET SECURED" : status}
        </p>

        {/* 1. VERIFIED SCREEN */}
        {isVerified && lastFile && (
           <div className="w-full text-center animate-in zoom-in duration-300">
             <div className="mx-auto mb-6 flex h-24 w-24 items-center justify-center rounded-full border-4 border-neon-green text-neon-green bg-black/50 shadow-[0_0_30px_#00ff41]">
               <svg className="h-12 w-12" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                 <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
               </svg>
             </div>
             
             <div className="bg-white/5 rounded-lg p-4 text-left space-y-3 mb-6 border border-white/10">
                <div className="flex justify-between items-center border-b border-white/10 pb-2">
                    <span className="text-xs text-gray-400">FILE IDENTITY</span>
                    <span className="text-white font-mono text-xs truncate max-w-[200px]">{lastFile.split('/').pop()}</span>
                </div>
                <div className="flex justify-between items-center">
                    <span className="text-xs text-gray-400">ISSUER</span>
                    <span className="text-neon-green font-mono text-xs">ArtCloak Root CA</span>
                </div>
                <div className="flex justify-between items-center">
                    <span className="text-xs text-gray-400">PROTECTION</span>
                    <span className="text-neon-green font-mono text-xs">Adversarial Noise V2 (Turbo)</span>
                </div>
             </div>

             <button onClick={resetUI} className="text-xs text-gray-500 hover:text-white transition-colors uppercase tracking-widest">
               Scan New Asset
             </button>
           </div>
        )}

        {/* 2. SUCCESS SCREEN */}
        {securedFile && lastFile && !isVerified && (
          <div className="w-full flex gap-6 animate-in fade-in slide-in-from-bottom-4">
             <div className="flex-1 flex flex-col gap-2">
                <ComparisonSlider original={lastFile} secured={securedFile} />
                <div className="flex gap-2 mt-2">
                    <button onClick={resetUI} className="flex-1 py-3 bg-neon-green text-black rounded text-xs font-bold uppercase tracking-wider hover:bg-[#00cc33] transition-all shadow-[0_0_20px_rgba(0,255,65,0.4)]">
                      Done
                    </button>
                </div>
             </div>
             <div className="w-[220px] bg-white/5 rounded-lg border border-white/10 p-4 flex flex-col items-center">
                <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mb-4">Style DNA</p>
                <div className="h-[150px] w-full -ml-4">
                    <ResponsiveContainer width="100%" height="100%">
                        <RadarChart cx="50%" cy="50%" outerRadius="80%" data={chartData}>
                        <PolarGrid stroke="#333" />
                        <PolarAngleAxis dataKey="subject" tick={{ fill: '#888', fontSize: 9 }} />
                        <Radar name="Style" dataKey="A" stroke="#00ff41" fill="#00ff41" fillOpacity={0.3} />
                        </RadarChart>
                    </ResponsiveContainer>
                </div>
                <div className="w-full space-y-2 mt-2">
                    {chartData.map((d: any) => (
                        <div key={d.subject} className="flex justify-between text-[10px]">
                            <span className="text-gray-400">{d.subject}</span>
                            <span className="text-neon-green font-mono">{d.A}%</span>
                        </div>
                    ))}
                </div>
             </div>
          </div>
        )}

        {/* 3. INPUT SCREEN */}
        {lastFile && !securedFile && !isVerified && !processing && (
          <div className="w-full flex flex-col gap-4 animate-in fade-in slide-in-from-bottom-4">
             <div className="rounded bg-white/5 p-4 border-l-2 border-amber-400 mb-2">
               <p className="text-xs text-amber-400 mb-1">TARGET ACQUIRED</p>
               <p className="text-sm font-mono break-all text-gray-200">{lastFile.split('/').pop()}</p>
             </div>

             {metrics && (
                <div className="flex gap-2 mb-2">
                    <div className="flex-1 bg-black/30 p-2 rounded border border-white/5 text-center">
                        <span className="block text-[10px] text-gray-500 tracking-wider">PALETTE</span>
                        <span className="text-sm text-white font-mono">{metrics.palette}%</span>
                    </div>
                    <div className="flex-1 bg-black/30 p-2 rounded border border-white/5 text-center">
                        <span className="block text-[10px] text-gray-500 tracking-wider">LIGHTING</span>
                        <span className="text-sm text-white font-mono">{metrics.lighting}%</span>
                    </div>
                    <div className="flex-1 bg-black/30 p-2 rounded border border-white/5 text-center">
                        <span className="block text-[10px] text-gray-500 tracking-wider">DETAIL</span>
                        <span className="text-sm text-white font-mono">{metrics.brushwork}%</span>
                    </div>
                </div>
             )}

             <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                    <label className="text-[10px] text-gray-400 font-bold tracking-wider">ARTIST NAME</label>
                    <input type="text" value={artistName} onChange={(e) => setArtistName(e.target.value)} placeholder="e.g. Soham" className="bg-black/50 border border-white/10 rounded p-2 text-sm text-white focus:border-neon-green focus:outline-none transition-colors" />
                </div>
                <div className="flex flex-col gap-1">
                    <label className="text-[10px] text-gray-400 font-bold tracking-wider">SOCIAL</label>
                    <input type="text" value={artistSocial} onChange={(e) => setArtistSocial(e.target.value)} placeholder="e.g. @soham.design" className="bg-black/50 border border-white/10 rounded p-2 text-sm text-white focus:border-neon-green focus:outline-none transition-colors" />
                </div>
             </div>

             {/* AUTO-PILOT TOGGLE */}
             <div 
               className="flex items-center gap-2 mt-2 bg-white/5 p-3 rounded cursor-pointer hover:bg-white/10 transition-colors border border-white/5" 
               onClick={() => setAutoPilot(!autoPilot)}
             >
                <div className={`w-3 h-3 rounded-full transition-all duration-300 ${autoPilot ? 'bg-neon-green shadow-[0_0_10px_#00ff41]' : 'bg-gray-600'}`} />
                <span className={`text-xs font-bold tracking-wider ${autoPilot ? 'text-white' : 'text-gray-500'}`}>
                    ENABLE AUTO-SHIELD (BACKGROUND MODE)
                </span>
             </div>

             <button onClick={handleShield} className="group relative w-full overflow-hidden rounded bg-white py-3 text-black font-bold uppercase tracking-wider transition-all hover:bg-gray-200 active:scale-95 active:bg-gray-300 cursor-pointer mt-2">
               <span className="relative z-10">Sign & Shield Asset</span>
               <div className="absolute inset-0 -translate-x-full group-hover:translate-x-0 bg-neon-green/20 transition-transform duration-300" />
             </button>
          </div>
        )}

        {/* LOADING */}
        {processing && (
          <div className="flex flex-col items-center gap-3 text-amber-400 animate-pulse my-8">
            <div className="h-6 w-6 rounded-full border-2 border-amber-400 border-t-transparent animate-spin"/>
            <span className="font-mono text-sm">INJECTING ADVERSARIAL NOISE...</span>
          </div>
        )}

        {/* IDLE */}
        {!lastFile && !processing && !securedFile && !isVerified && (
          <div className="flex flex-col items-center gap-3 text-gray-500 py-12">
            <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"/>
            <span className="text-sm">Monitoring Sector...</span>
            <p className="text-xs text-gray-600">Drop file in 'ArtCloak_Shield'</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;