import { useEffect, useRef, useState } from "react";
import { socket } from "./socket";

type Point = { x: number; y: number };
type Stroke = { color: string; size: number; points: Point[] };
const COLORS = ["#000000","#e53935","#fb8c00","#fdd835","#43a047","#1e88e5","#8e24aa","#6d4c41"];

export default function Canvas({ canDraw }: { canDraw: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const drawing = useRef(false);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(4);

  const line = (s: Stroke, from: Point, to: Point) => {
    const ctx = ref.current!.getContext("2d")!;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.size;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  };
  const redraw = () => {
    ref.current!.getContext("2d")!.clearRect(0, 0, 800, 600);
    for (const s of strokes.current) s.points.forEach((p, i) => line(s, s.points[Math.max(0, i - 1)], p));
  };
  const begin = (s: Stroke) => { strokes.current.push(s); line(s, s.points[0], s.points[0]); };
  const extend = (p: Point) => {
    const s = strokes.current[strokes.current.length - 1];
    if (!s) return;
    line(s, s.points[s.points.length - 1], p);
    s.points.push(p);
  };

  useEffect(() => {
    const reset = (all: Stroke[]) => { strokes.current = all; drawing.current = false; redraw(); };
    socket.on("canvas", reset);
    socket.on("draw_start", begin);
    socket.on("draw_move", extend);
    return () => {
      socket.off("canvas", reset);
      socket.off("draw_start", begin);
      socket.off("draw_move", extend);
    };
  }, []);

  // convert screen position to the fixed 800x600 canvas, so all screen sizes match
  const pos = (e: React.PointerEvent): Point => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 800, y: ((e.clientY - r.top) / r.height) * 600 };
  };

  return (
    <div>
      <canvas
        ref={ref} width={800} height={600}
        onPointerDown={(e) => {
          if (!canDraw) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const p = pos(e);
          begin({ color, size, points: [p] });
          socket.emit("draw_start", { ...p, color, size });
        }}
        onPointerMove={(e) => {
          if (!canDraw || !drawing.current) return;
          const p = pos(e);
          extend(p);
          socket.emit("draw_move", p);
        }}
        onPointerUp={() => (drawing.current = false)}
        onPointerCancel={() => (drawing.current = false)}
      />
      {canDraw && (
        <div className="tools">
          {COLORS.map((c) => (
            <button key={c} aria-label={c} className={"swatch" + (c === color ? " on" : "")}
              style={{ background: c }} onClick={() => setColor(c)} />
          ))}
          <button onClick={() => setColor("#ffffff")}>Eraser</button>
          <select value={size} onChange={(e) => setSize(+e.target.value)}>
            <option value={4}>Thin</option><option value={10}>Medium</option><option value={24}>Thick</option>
          </select>
          <button onClick={() => socket.emit("draw_undo")}>Undo</button>
          <button onClick={() => socket.emit("canvas_clear")}>Clear</button>
        </div>
      )}
    </div>
  );
}
