import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence, useDragControls } from 'framer-motion';
import { 
  MousePointer2, 
  Layers, 
  FlipHorizontal, 
  Sun, 
  Power, 
  ChevronRight,
  Square,
  Circle,
  Maximize2,
  Minimize2,
  ArrowUpToLine,
  Move,
  FlipVertical,
  X,
  CheckCircle2
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { SelectionShape, WindowPosition, ActiveMenu, AppState, Rect, MirrorWindow } from './types';

// Electron IPC Renderer
const ipcRenderer = (window as any).require ? (window as any).require('electron').ipcRenderer : null;

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const App: React.FC = () => {
  const [activeMenu, setActiveMenu] = useState<ActiveMenu>(null);
  const [state, setState] = useState<AppState>({
    windows: [],
    activeWindowId: null,
    isMinimized: false,
    isSelecting: false,
    isCapturing: false,
    currentSelectionShape: 'rect',
  });

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [selectionStart, setSelectionStart] = useState<{ x: number, y: number } | null>(null);
  const [tempRect, setTempRect] = useState<Rect | null>(null);
  const [resizingWindowId, setResizingWindowId] = useState<string | null>(null);
  const [isDraggingUI, setIsDraggingUI] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mainDragControls = useDragControls();

  const activeWindow = state.windows.find(w => w.id === state.activeWindowId);

  // Global Resize Listener
  useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      if (resizingWindowId) {
        setState(s => ({
          ...s,
          windows: s.windows.map(w => w.id === resizingWindowId ? {
            ...w,
            mirrorSize: {
              width: Math.max(100, w.mirrorSize.width + e.movementX),
              height: Math.max(100, w.mirrorSize.height + e.movementY)
            }
          } : w)
        }));
      }
    };
    const handleGlobalMouseUp = () => setResizingWindowId(null);

    if (resizingWindowId) {
      window.addEventListener('mousemove', handleGlobalMouseMove);
      window.addEventListener('mouseup', handleGlobalMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, [resizingWindowId]);

  // IPC: Always on Top
  useEffect(() => {
    if (ipcRenderer && activeWindow) {
      ipcRenderer.send('window-control', activeWindow.position === 'top' ? 'set-always-on-top' : 'unset-always-on-top');
    }
  }, [activeWindow?.position]);

  // IPC: Opacity
  useEffect(() => {
    if (ipcRenderer && activeWindow) {
      ipcRenderer.send('set-window-opacity', activeWindow.opacity / 100);
    }
  }, [activeWindow?.opacity]);

  // Start Screen Capture
  const startCapture = async () => {
    if (state.windows.length >= 3) {
      alert('最多只能创建 3 个镜像窗口');
      return;
    }

    try {
      // 1. Hide window
      if (ipcRenderer) ipcRenderer.send('window-control', 'hide');
      
      // 2. Delay 500ms
      await new Promise(resolve => setTimeout(resolve, 500));

      // 3. Capture
      const mediaStream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor' },
        audio: false
      } as any);

      // Cleanup old stream
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }

      setStream(mediaStream);
      
      // 4. Show window and enter selection mode
      if (ipcRenderer) {
        ipcRenderer.send('window-control', 'enter-selection');
        ipcRenderer.send('window-control', 'show');
      }
      
      setState(s => ({ ...s, isCapturing: true, isSelecting: true }));
      
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
      }
    } catch (err) {
      console.error("Error capturing screen:", err);
      if (ipcRenderer) ipcRenderer.send('window-control', 'show');
    }
  };

  // Selection Handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (!state.isSelecting) return;
    setSelectionStart({ x: e.clientX, y: e.clientY });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!state.isSelecting || !selectionStart) return;
    const currentX = e.clientX;
    const currentY = e.clientY;
    
    setTempRect({
      x: Math.min(selectionStart.x, currentX),
      y: Math.min(selectionStart.y, currentY),
      width: Math.abs(currentX - selectionStart.x),
      height: Math.abs(currentY - selectionStart.y),
    });
  };

  const handleMouseUp = () => {
    if (!state.isSelecting || !tempRect) return;
    
    const newWindow: MirrorWindow = {
      id: Math.random().toString(36).substr(2, 9),
      selectionShape: state.currentSelectionShape,
      position: 'top',
      orientation: { horizontalFlip: false, verticalFlip: false },
      opacity: 100,
      cropRect: tempRect,
      mirrorSize: { width: tempRect.width, height: tempRect.height }
    };

    setState(s => ({ 
      ...s, 
      isSelecting: false, 
      windows: [...s.windows, newWindow],
      activeWindowId: newWindow.id
    }));

    if (ipcRenderer) {
      ipcRenderer.send('window-control', 'exit-selection');
    }

    setSelectionStart(null);
    setTempRect(null);
  };

  const removeWindow = (id: string) => {
    setState(s => {
      const newWindows = s.windows.filter(w => w.id !== id);
      const nextActiveId = s.activeWindowId === id ? (newWindows[0]?.id || null) : s.activeWindowId;
      
      // If no windows left, stop the stream
      if (newWindows.length === 0 && stream) {
        stream.getTracks().forEach(track => track.stop());
        setStream(null);
      }

      return {
        ...s,
        windows: newWindows,
        activeWindowId: nextActiveId,
        isCapturing: newWindows.length > 0
      };
    });
  };

  const handleResizeStart = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setResizingWindowId(id);
    setState(s => ({ ...s, activeWindowId: id }));
  };

  const setIgnoreMouseEvents = (ignore: boolean) => {
    if (ipcRenderer && !state.isSelecting && !isDraggingUI && !resizingWindowId) {
      ipcRenderer.send('set-ignore-mouse-events', ignore);
    }
  };

  const menuItems = [
    { id: 'selection', label: '框选工具', icon: MousePointer2 },
    { id: 'position', label: '窗口位置', icon: Layers },
    { id: 'orientation', label: '画面方向', icon: FlipHorizontal },
    { id: 'opacity', label: '透明度', icon: Sun },
    { id: 'close', label: '关闭', icon: Power },
  ] as const;

  return (
    <div className="fixed inset-0 w-screen h-screen flex items-start justify-start p-8 bg-transparent overflow-hidden select-none pointer-events-none">
      <video ref={videoRef} autoPlay playsInline className="hidden" />

      {/* Selection Overlay - Only mounted when selecting */}
      {state.isSelecting && (
        <div 
          className="fixed inset-0 z-[10000] bg-black/40 cursor-crosshair pointer-events-auto"
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
        >
          <div className="absolute top-12 left-1/2 -translate-x-1/2 glass-panel px-6 py-3 rounded-full font-bold shadow-2xl animate-pulse text-emerald-accent border-emerald-accent/20">
            请在屏幕上拖拽以框选区域
          </div>
          {tempRect && (
            <div 
              className="absolute border-2 border-emerald-accent bg-emerald-accent/5 shadow-[0_0_20px_rgba(0,255,136,0.2)]"
              style={{
                left: tempRect.x,
                top: tempRect.y,
                width: tempRect.width,
                height: tempRect.height,
                borderRadius: state.currentSelectionShape === 'circle' ? '50%' : state.currentSelectionShape === 'rounded-rect' ? '20px' : '0'
              }}
            />
          )}
        </div>
      )}

      {/* Main UI Container */}
      <motion.div 
        drag
        dragControls={mainDragControls}
        dragListener={false}
        dragMomentum={false}
        onDragStart={() => setIsDraggingUI(true)}
        onDragEnd={() => setIsDraggingUI(false)}
        className="relative flex items-start gap-4 z-10 pointer-events-auto"
        onMouseEnter={() => setIgnoreMouseEvents(false)}
        onMouseLeave={() => setIgnoreMouseEvents(true)}
      >
        {/* Main Sidebar */}
        <div className="w-60 glass-panel flex flex-col rounded-2xl overflow-hidden shadow-2xl">
          {/* Draggable Header */}
          <div 
            onPointerDown={(e) => mainDragControls.start(e)}
            className="p-4 border-b border-white/5 bg-white/5 cursor-move flex flex-col gap-0.5"
          >
            <div className="text-[10px] font-black text-emerald-accent uppercase tracking-[0.2em]">VisionCapture Pro V3.0</div>
            <div className="text-[10px] text-slate-500 font-medium">Made of RenDou</div>
          </div>

          <div className="p-2 flex flex-col gap-1">
            {menuItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveMenu(activeMenu === item.id ? null : item.id)}
                className={cn(
                  "w-full flex items-center justify-between p-3 rounded-xl transition-all duration-300 group no-drag",
                  activeMenu === item.id 
                    ? "bg-emerald-accent/10 text-emerald-accent" 
                    : "hover:bg-white/5 text-slate-400 hover:text-slate-200"
                )}
              >
                <div className="flex items-center gap-3">
                  <div className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center transition-all duration-300",
                    activeMenu === item.id 
                      ? "bg-emerald-accent text-graphite shadow-[0_0_15px_rgba(0,255,136,0.4)]" 
                      : "bg-white/5 text-slate-400 group-hover:bg-white/10 group-hover:text-slate-200"
                  )}>
                    <item.icon size={16} />
                  </div>
                  <span className="text-sm font-semibold tracking-wide">{item.label}</span>
                </div>
                <ChevronRight 
                  size={14} 
                  className={cn(
                    "transition-transform duration-300",
                    activeMenu === item.id ? "rotate-90 text-emerald-accent" : "text-slate-600"
                  )} 
                />
              </button>
            ))}
          </div>
        </div>

        {/* Sub-menus */}
        <AnimatePresence mode="wait">
          {activeMenu && (
            <motion.div
              key={activeMenu}
              initial={{ x: -10, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -10, opacity: 0 }}
              className="glass-panel p-4 min-w-[220px] rounded-2xl shadow-2xl flex flex-col gap-4 self-start mt-2 border-emerald-accent/5"
            >
              {activeMenu === 'selection' && (
                <div className="flex flex-col gap-4">
                  <button 
                    onClick={startCapture}
                    disabled={state.windows.length >= 3}
                    className={cn(
                      "w-full py-3 neumorphic-button rounded-xl font-bold text-sm flex items-center justify-center gap-2 no-drag",
                      state.windows.length >= 3 
                        ? "opacity-50 cursor-not-allowed grayscale" 
                        : "text-emerald-accent border border-emerald-accent/20"
                    )}
                  >
                    <Maximize2 size={16} />
                    {state.isCapturing ? '继续框选' : '开始捕获'}
                  </button>
                  
                  <div className="grid grid-cols-3 items-center p-2 neumorphic-inset no-drag">
                    {[
                      { id: 'rect', icon: Square, label: '矩形' },
                      { id: 'rounded-rect', icon: Square, label: '圆角' },
                      { id: 'circle', icon: Circle, label: '圆形' },
                    ].map((shape) => (
                      <button
                        key={shape.id}
                        onClick={() => setState(s => ({ ...s, currentSelectionShape: shape.id as SelectionShape }))}
                        className={cn(
                          "flex flex-col items-center gap-1.5 p-2 rounded-lg transition-all no-drag justify-self-center",
                          state.currentSelectionShape === shape.id ? "text-emerald-accent" : "text-slate-500 hover:text-slate-300"
                        )}
                      >
                        <shape.icon size={20} className={shape.id === 'rounded-rect' ? 'rounded-md' : ''} />
                        <span className="text-[9px] font-bold uppercase tracking-tighter">{shape.label}</span>
                      </button>
                    ))}
                  </div>

                  {/* Window List */}
                  {state.windows.length > 0 && (
                    <div className="grid grid-cols-3 items-center p-2 no-drag">
                      {state.windows.map((win, idx) => (
                        <div key={win.id} className="relative group/win no-drag justify-self-center">
                          <button
                            onClick={() => setState(s => ({ ...s, activeWindowId: win.id }))}
                            className={cn(
                              "w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs transition-all border no-drag",
                              state.activeWindowId === win.id
                                ? "bg-emerald-accent border-emerald-accent text-graphite shadow-[0_0_10px_rgba(0,255,136,0.3)]"
                                : "bg-white/5 border-white/10 text-slate-500 hover:border-white/20"
                            )}
                          >
                            {idx + 1}
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); removeWindow(win.id); }}
                            className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover/win:opacity-100 transition-opacity hover:bg-rose-600 no-drag"
                          >
                            <X size={10} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeMenu === 'position' && activeWindow && (
                <div className="flex flex-col gap-2 no-drag">
                  {[
                    { id: 'top', label: '置于顶层', icon: ArrowUpToLine },
                    { id: 'free', label: '自由位置', icon: Move },
                  ].map((pos) => (
                    <button
                      key={pos.id}
                      onClick={() => setState(s => ({
                        ...s,
                        windows: s.windows.map(w => w.id === s.activeWindowId ? { ...w, position: pos.id as WindowPosition } : w)
                      }))}
                      className="flex items-center justify-between p-3 rounded-xl hover:bg-white/5 transition-all group no-drag"
                    >
                      <div className="flex items-center gap-3">
                        <pos.icon size={16} className={activeWindow.position === pos.id ? "text-emerald-accent" : "text-slate-500"} />
                        <span className={cn("text-sm font-medium", activeWindow.position === pos.id ? "text-slate-200" : "text-slate-500")}>{pos.label}</span>
                      </div>
                      <div className={cn(
                        "w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all",
                        activeWindow.position === pos.id ? "border-emerald-accent" : "border-slate-700"
                      )}>
                        {activeWindow.position === pos.id && <div className="w-2 h-2 rounded-full bg-emerald-accent shadow-[0_0_8px_rgba(0,255,136,0.6)]" />}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {activeMenu === 'orientation' && activeWindow && (
                <div className="flex flex-col gap-2 no-drag">
                  {[
                    { id: 'h', label: '水平翻转', icon: FlipHorizontal },
                    { id: 'v', label: '垂直翻转', icon: FlipVertical },
                  ].map((flip) => {
                    const isActive = flip.id === 'h' ? activeWindow.orientation.horizontalFlip : activeWindow.orientation.verticalFlip;
                    return (
                      <button
                        key={flip.id}
                        onClick={() => setState(s => ({
                          ...s,
                          windows: s.windows.map(w => w.id === s.activeWindowId ? {
                            ...w,
                            orientation: {
                              ...w.orientation,
                              [flip.id === 'h' ? 'horizontalFlip' : 'verticalFlip']: !isActive
                            }
                          } : w)
                        }))}
                        className="flex items-center justify-between p-3 rounded-xl hover:bg-white/5 transition-all group no-drag"
                      >
                        <div className="flex items-center gap-3">
                          <flip.icon size={16} className={isActive ? "text-emerald-accent" : "text-slate-500"} />
                          <span className={cn("text-sm font-medium", isActive ? "text-slate-200" : "text-slate-500")}>{flip.label}</span>
                        </div>
                        <div className={cn(
                          "w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all",
                          isActive ? "border-emerald-accent" : "border-slate-700"
                        )}>
                          {isActive && <div className="w-2 h-2 rounded-full bg-emerald-accent shadow-[0_0_8px_rgba(0,255,136,0.6)]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {activeMenu === 'opacity' && activeWindow && (
                <div className="flex flex-col gap-4 no-drag">
                  <div className="flex items-center justify-between no-drag">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">不透明度</span>
                    <span className="text-xs font-mono text-emerald-accent">{activeWindow.opacity}%</span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="100"
                    step="1"
                    value={activeWindow.opacity}
                    onChange={(e) => setState(s => ({
                      ...s,
                      windows: s.windows.map(w => w.id === s.activeWindowId ? { ...w, opacity: parseInt(e.target.value) } : w)
                    }))}
                    className="w-full no-drag"
                  />
                </div>
              )}

              {activeMenu === 'close' && (
                <div className="flex gap-2 no-drag">
                  <button 
                    onClick={() => { if (ipcRenderer) ipcRenderer.send('window-control', 'close'); else window.close(); }}
                    className="flex-1 neumorphic-button p-3 rounded-xl text-rose-400 border border-rose-500/20 font-bold text-xs flex items-center justify-center gap-2 no-drag"
                  >
                    <Power size={14} />
                    退出
                  </button>
                  <button 
                    onClick={() => { if (ipcRenderer) ipcRenderer.send('window-control', 'minimize'); }}
                    className="flex-1 neumorphic-button p-3 rounded-xl text-slate-300 border border-white/10 font-bold text-xs flex items-center justify-center gap-2 no-drag"
                  >
                    <Minimize2 size={14} />
                    最小化
                  </button>
                </div>
              )}

              {!activeWindow && activeMenu !== 'selection' && activeMenu !== 'close' && (
                <div className="py-8 flex flex-col items-center gap-3 text-slate-600">
                  <Maximize2 size={32} strokeWidth={1} />
                  <span className="text-xs font-medium">请先创建一个镜像窗口</span>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Mirror Windows Rendering */}
      {state.windows.map((win) => (
        <motion.div
          key={win.id}
          drag
          dragMomentum={false}
          onDragStart={() => setIsDraggingUI(true)}
          onDragEnd={() => {
            setIsDraggingUI(false);
            // After drag ends, check if we should ignore mouse events
            // We can't easily check if mouse is still inside, so we just let the next mouse move handle it
          }}
          initial={{ x: 100, y: 100 }}
          onMouseDown={() => setState(s => ({ ...s, activeWindowId: win.id }))}
          onMouseEnter={() => setIgnoreMouseEvents(false)}
          onMouseLeave={() => setIgnoreMouseEvents(true)}
          style={{
            width: win.mirrorSize.width,
            height: win.mirrorSize.height,
            zIndex: state.activeWindowId === win.id ? 9999 : 50,
            opacity: win.opacity / 100,
          }}
          className={cn(
            "fixed glass-panel overflow-hidden cursor-move group pointer-events-auto",
            win.selectionShape === 'circle' && "rounded-full",
            win.selectionShape === 'rounded-rect' && "rounded-[40px]",
            win.selectionShape === 'rect' && "rounded-none",
            state.activeWindowId === win.id && "ring-2 ring-emerald-accent/50 shadow-[0_0_40px_rgba(0,255,136,0.3)]"
          )}
        >
          {/* Resize Handle */}
          <div 
            onMouseDown={(e) => handleResizeStart(e, win.id)}
            className="absolute bottom-0 right-0 w-8 h-8 cursor-nwse-resize z-20 flex items-end justify-end p-1.5 group/handle"
          >
            <div className="w-2 h-2 border-r-2 border-b-2 border-white/20 group-hover/handle:border-emerald-accent transition-colors" />
          </div>

          <div 
            className="w-full h-full relative pointer-events-none"
            style={{
              transform: `scaleX(${win.orientation.horizontalFlip ? -1 : 1}) scaleY(${win.orientation.verticalFlip ? -1 : 1})`
            }}
          >
            <video
              autoPlay
              playsInline
              muted
              className="absolute"
              style={{
                left: -win.cropRect.x,
                top: -win.cropRect.y,
                width: window.innerWidth, 
                height: window.innerHeight,
                maxWidth: 'none',
                transform: `scale(${win.mirrorSize.width / win.cropRect.width}, ${win.mirrorSize.height / win.cropRect.height})`,
                transformOrigin: `${win.cropRect.x}px ${win.cropRect.y}px`
              }}
              ref={(el) => {
                if (el && stream) el.srcObject = stream;
              }}
            />
          </div>
          
          {/* Window Info Overlay */}
          <div className="absolute inset-0 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity bg-black/40 flex flex-col justify-between p-4">
            <div className="flex justify-between items-start">
              <div className="bg-graphite/80 backdrop-blur-md px-2 py-1 rounded-lg border border-white/10 text-[9px] font-black text-emerald-accent uppercase tracking-widest">
                Mirror {state.windows.findIndex(w => w.id === win.id) + 1}
              </div>
              <button 
                onClick={(e) => { e.stopPropagation(); removeWindow(win.id); }}
                className="bg-rose-500/80 text-white p-1.5 rounded-full pointer-events-auto hover:bg-rose-500 transition-all shadow-lg"
              >
                <X size={12} />
              </button>
            </div>
          </div>
        </motion.div>
      ))}
    </div>
  );
};

export default App;
