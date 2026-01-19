import { useState, useEffect, useRef } from 'react';
import { readFile } from '@tauri-apps/plugin-fs';

interface Props {
  original: string;
  secured: string;
}

export function ComparisonSlider({ original, secured }: Props) {
  const [sliderPos, setSliderPos] = useState(50);
  const [diffUrl, setDiffUrl] = useState<string>("");
  const [img1Url, setImg1Url] = useState<string>("");
  const [isLoaded, setIsLoaded] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState<number>(16/9); 
  
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    setIsLoaded(false);
    setErrorMsg(null);
    setDiffUrl("");

    const loadImages = async () => {
      try {
        const [originalBytes, securedBytes] = await Promise.all([
          readFile(original),
          readFile(secured)
        ]);

        const originalBlob = new Blob([originalBytes], { type: 'image/jpeg' });
        const securedBlob = new Blob([securedBytes], { type: 'image/png' });
        
        const url1 = URL.createObjectURL(originalBlob);
        const url2 = URL.createObjectURL(securedBlob);

        if (!active) return;
        setImg1Url(url1);

        const img1 = new Image();
        const img2 = new Image();
        
        await Promise.all([
          new Promise((resolve) => { img1.onload = () => resolve(true); img1.src = url1; }),
          new Promise((resolve) => { img2.onload = () => resolve(true); img2.src = url2; })
        ]);

        if (img1.width > 0 && img1.height > 0) {
            setAspectRatio(img1.width / img1.height);
        }

        if (!canvasRef.current) return;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = img1.width;
        canvas.height = img1.height;

        ctx.drawImage(img1, 0, 0);
        const data1 = ctx.getImageData(0, 0, canvas.width, canvas.height);
        
        ctx.drawImage(img2, 0, 0);
        const data2 = ctx.getImageData(0, 0, canvas.width, canvas.height);

        const pixels1 = data1.data;
        const pixels2 = data2.data;
        const output = ctx.createImageData(canvas.width, canvas.height);
        const diffData = output.data;

        const THRESHOLD = 1; 

        for (let i = 0; i < pixels1.length; i += 4) {
            const r = Math.abs(pixels1[i] - pixels2[i]);
            const g = Math.abs(pixels1[i+1] - pixels2[i+1]);
            const b = Math.abs(pixels1[i+2] - pixels2[i+2]);

            if (r > THRESHOLD || g > THRESHOLD || b > THRESHOLD) {
                diffData[i] = 0;     
                diffData[i+1] = 255; 
                diffData[i+2] = 100; 
                diffData[i+3] = 255; 
            } else {
                diffData[i] = pixels2[i] * 0.2;     
                diffData[i+1] = pixels2[i+1] * 0.2; 
                diffData[i+2] = pixels2[i+2] * 0.2; 
                diffData[i+3] = 255; 
            }
        }

        ctx.putImageData(output, 0, 0);
        
        if (active) {
          setDiffUrl(canvas.toDataURL());
          setIsLoaded(true);
        }

      } catch (err) {
        console.error("Blob Loader Error:", err);
        if (active) setErrorMsg(String(err));
      }
    };

    loadImages();
    return () => { active = false; };
  }, [original, secured]);

  return (
    <div 
        className="relative w-full rounded-lg overflow-hidden border border-white/20 shadow-2xl bg-black max-h-[60vh] flex items-center justify-center"
        style={{ aspectRatio: aspectRatio }}
    >
      {/* ERROR MESSAGE (Fixes TS6133: unused variable) */}
      {errorMsg && (
        <div className="absolute inset-0 flex flex-col items-center justify-center z-50 bg-black/90 p-4">
           <span className="text-red-500 font-bold text-xs text-center">{errorMsg}</span>
        </div>
      )}

      {/* LOADING SPINNER */}
      {!isLoaded && !errorMsg && (
        <div className="absolute inset-0 flex flex-col items-center justify-center z-50 bg-black/80 backdrop-blur-sm">
           <div className="h-8 w-8 rounded-full border-2 border-neon-green border-t-transparent animate-spin mb-4"/>
           <span className="text-xs text-neon-green animate-pulse">GENERATING TENSOR MAP...</span>
        </div>
      )}

      <canvas ref={canvasRef} className="hidden" />

      {/* Layer 1: Background */}
      {diffUrl && (
        <img 
            src={diffUrl} 
            className="absolute inset-0 w-full h-full object-contain" 
            alt="Noise Map"
        />
      )}
      
      {/* Layer 2: Foreground */}
      {isLoaded && (
        <img 
            src={img1Url} 
            className="absolute inset-0 w-full h-full object-contain z-10"
            alt="Original"
            style={{ 
                clipPath: `inset(0 ${100 - sliderPos}% 0 0)` 
            }}
        />
      )}

      {/* Layer 3: Handle Line */}
      <div 
        className="absolute inset-y-0 w-0.5 bg-neon-green z-20 pointer-events-none shadow-[0_0_10px_#00ff41]"
        style={{ left: `${sliderPos}%` }}
      />

      {/* Layer 4: Handle Circle */}
      <div 
        className="absolute top-1/2 w-8 h-8 -ml-4 -mt-4 bg-neon-green rounded-full border-4 border-black flex items-center justify-center shadow-[0_0_20px_#00ff41] z-30 pointer-events-none"
        style={{ left: `${sliderPos}%` }}
      >
         <svg className="w-4 h-4 text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M8 9l4-4 4 4m0 6l-4 4-4-4" />
         </svg>
      </div>

      {/* Layer 5: Slider Input */}
      <input
        type="range"
        min="0"
        max="100"
        value={sliderPos}
        onChange={(e) => setSliderPos(Number(e.target.value))}
        className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-40"
      />

      {/* Labels */}
      {isLoaded && (
        <>
            <div className="absolute top-4 left-4 bg-black/60 backdrop-blur px-2 py-1 rounded text-xs font-bold text-white pointer-events-none border border-white/10 z-20">
              HUMAN VIEW
            </div>
            <div className="absolute top-4 right-4 bg-green-900/80 backdrop-blur px-2 py-1 rounded text-xs font-bold text-neon-green pointer-events-none border border-neon-green/30 z-20">
              AI TENSOR VIEW
            </div>
        </>
      )}
    </div>
  );
}