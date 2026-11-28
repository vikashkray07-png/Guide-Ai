import React, { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";

interface FloatingBubbleProps {
  position: { x: number; y: number };
  onPositionChange: (pos: { x: number; y: number }) => void;
  onTap: () => void;
}

const BUBBLE_SIZE = 56;
const EDGE_MARGIN = 14;

function clampPosition(x: number, y: number) {
  if (typeof window === "undefined") return { x, y };
  const maxX = Math.max(EDGE_MARGIN, window.innerWidth - BUBBLE_SIZE - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, window.innerHeight - BUBBLE_SIZE - EDGE_MARGIN);
  return {
    x: Math.min(Math.max(EDGE_MARGIN, x), maxX),
    y: Math.min(Math.max(EDGE_MARGIN, y), maxY),
  };
}

export function FloatingBubble({
  position,
  onPositionChange,
  onTap,
}: FloatingBubbleProps) {
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const handleResize = () => {
      onPositionChange(clampPosition(position.x, position.y));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [onPositionChange, position.x, position.y]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      originX: position.x,
      originY: position.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragStartRef.current;
    if (!state) return;

    const dx = e.clientX - state.pointerX;
    const dy = e.clientY - state.pointerY;
    if (!state.moved && Math.hypot(dx, dy) > 6) {
      state.moved = true;
    }

    if (state.moved) {
      onPositionChange(clampPosition(state.originX + dx, state.originY + dy));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragStartRef.current;
    dragStartRef.current = null;
    setIsDragging(false);

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if not captured
    }

    if (state && !state.moved) {
      onTap();
    }
  };

  return (
    <motion.button
      type="button"
      aria-label="Open Guide AI Overlay"
      title="Tap to open Guide AI · Drag to move"
      initial={{ scale: 0.7, opacity: 0 }}
      animate={{ scale: isDragging ? 1.06 : 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 360, damping: 24 }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        dragStartRef.current = null;
        setIsDragging(false);
      }}
      style={{
        transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
      }}
      className={`fixed top-0 left-0 z-50 flex h-14 w-14 touch-none select-none items-center justify-center rounded-full border-2 border-[#FCE3A6]/80 bg-gradient-to-br from-[#F4C465] to-[#D69D33] text-[#111827] shadow-[0_10px_28px_rgba(0,0,0,0.45)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B94B] ${
        isDragging ? "cursor-grabbing shadow-2xl" : "cursor-grab hover:brightness-105 active:scale-95"
      }`}
    >
      <span className="text-xl font-extrabold tracking-tight select-none">G</span>
    </motion.button>
  );
}
