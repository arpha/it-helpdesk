"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser, PenLine } from "lucide-react";

interface SignaturePadProps {
    onChange: (dataUrl: string | null) => void;
    height?: number;
}

export function SignaturePad({ onChange, height = 190 }: SignaturePadProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const isDrawingRef = useRef(false);
    const [hasDrawn, setHasDrawn] = useState(false);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.max(window.devicePixelRatio || 1, 1);
        canvas.width = Math.max(rect.width, 280) * dpr;
        canvas.height = height * dpr;
        const ctx = canvas.getContext("2d");
        if (ctx) {
            ctx.scale(dpr, dpr);
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.strokeStyle = "#0f172a";
            ctx.lineWidth = 2.6;
        }
    }, [height]);

    const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current!;
        const rect = canvas.getBoundingClientRect();
        return {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
        };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.setPointerCapture(e.pointerId);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const { x, y } = getPoint(e);
        ctx.beginPath();
        ctx.moveTo(x, y);
        isDrawingRef.current = true;
        if (!hasDrawn) setHasDrawn(true);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!isDrawingRef.current) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const { x, y } = getPoint(e);
        ctx.lineTo(x, y);
        ctx.stroke();
    };

    const handlePointerUp = () => {
        if (!isDrawingRef.current) return;
        isDrawingRef.current = false;
        const canvas = canvasRef.current;
        if (canvas && hasDrawn) {
            onChange(canvas.toDataURL("image/png"));
        }
    };

    const handleClear = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        setHasDrawn(false);
        onChange(null);
    };

    return (
        <div className="space-y-2.5">
            <div className="relative rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/40 overflow-hidden">
                <canvas
                    ref={canvasRef}
                    style={{ height: `${height}px`, touchAction: "none" }}
                    className="w-full block cursor-crosshair bg-white"
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                />
                {/* Subtle baseline guide */}
                <div className="pointer-events-none absolute inset-x-6 bottom-6 border-b border-slate-200" />
                {!hasDrawn && (
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-slate-400 px-4 text-center">
                        <PenLine className="w-5 h-5 text-slate-300" />
                        <span className="text-xs font-medium">
                            Sentuh & goreskan tanda tangan di sini
                        </span>
                    </div>
                )}
            </div>
            <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">
                    {hasDrawn ? "Tanda tangan siap disimpan" : "Gunakan jari atau stylus"}
                </span>
                <button
                    type="button"
                    onClick={handleClear}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-slate-100 active:scale-95 transition"
                >
                    <Eraser className="w-3.5 h-3.5" />
                    Ulangi TTD
                </button>
            </div>
        </div>
    );
}
