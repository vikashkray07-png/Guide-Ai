import { motion } from "motion/react";
import { Layers, Mic, Monitor, ShieldCheck } from "lucide-react";

interface PermissionModalProps {
  isRequesting: boolean;
  onAllowAndActivate: () => void;
  onCancel: () => void;
}

export function PermissionModal({
  isRequesting,
  onAllowAndActivate,
  onCancel,
}: PermissionModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guide AI Permissions"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 12 }}
        transition={{ type: "spring", stiffness: 360, damping: 28 }}
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#101826] p-6 text-slate-100 shadow-2xl"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F4B94B]/15 text-[#F4B94B]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">
              Allow Guide AI Permissions
            </h2>
            <p className="text-xs text-slate-400">
              One-time setup before activating the floating bubble
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#162032] p-3">
            <Layers className="mt-0.5 h-4 w-4 shrink-0 text-[#F4B94B]" />
            <div>
              <p className="text-xs font-semibold text-white">
                Floating Overlay Bubble
              </p>
              <p className="text-[11px] text-slate-400">
                Displays the floating G button and Guide AI panel on your screen.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#162032] p-3">
            <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-[#F4B94B]" />
            <div>
              <p className="text-xs font-semibold text-white">
                Screen Capture
              </p>
              <p className="text-[11px] text-slate-400">
                Lets Guide AI read your screen when you tap Ask About Screen.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#162032] p-3">
            <Mic className="mt-0.5 h-4 w-4 shrink-0 text-[#F4B94B]" />
            <div>
              <p className="text-xs font-semibold text-white">
                Microphone Access
              </p>
              <p className="text-[11px] text-slate-400">
                Enables Hindi and English voice commands inside the overlay.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isRequesting}
            className="min-h-[44px] rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold tracking-wide text-slate-200 uppercase transition-colors hover:bg-white/10 disabled:opacity-50"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={onAllowAndActivate}
            disabled={isRequesting}
            className="min-h-[44px] rounded-xl bg-[#F4B94B] px-4 text-xs font-bold tracking-wide text-[#111827] uppercase transition-colors hover:bg-[#e5aa3d] disabled:opacity-60"
          >
            {isRequesting ? "Allowing..." : "Allow & Activate"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
