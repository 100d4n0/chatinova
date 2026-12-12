import { Hash, Megaphone, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/format";

const GRADIENTS = [
  "from-cyan-400/30 to-blue-600/30",
  "from-emerald-400/30 to-teal-600/30",
  "from-violet-400/30 to-indigo-600/30",
  "from-amber-300/30 to-orange-600/30",
  "from-sky-300/30 to-cyan-700/30",
];

function gradientFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  return GRADIENTS[hash % GRADIENTS.length];
}

type ChatAvatarProps = {
  name: string | null | undefined;
  src?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  online?: boolean;
  kind?: "direct" | "group" | "channel";
  className?: string;
};

const SIZES = {
  sm: "h-8 w-8 text-[11px]",
  md: "h-10 w-10 text-xs",
  lg: "h-12 w-12 text-sm",
  xl: "h-20 w-20 text-xl",
};

export function ChatAvatar({ name, src, size = "md", online, kind = "direct", className }: ChatAvatarProps) {
  const Icon = kind === "channel" ? Megaphone : kind === "group" ? Users : Hash;
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <span
        className={cn(
          "flex items-center justify-center overflow-hidden rounded-full border border-cyan-200/15 bg-gradient-to-br font-semibold text-cyan-50",
          gradientFor(name ?? "nexo"),
          SIZES[size]
        )}
      >
        {src ? (
          <img src={src} alt={name ?? "Avatar"} className="h-full w-full object-cover" loading="lazy" />
        ) : kind === "direct" ? (
          initials(name)
        ) : (
          <Icon className="h-1/2 w-1/2 opacity-80" aria-hidden />
        )}
      </span>
      {online && kind === "direct" ? (
        <span
          className="pulse-dot absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#071322] bg-emerald-400"
          aria-label="online"
        />
      ) : null}
    </span>
  );
}

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("h-9 w-9", className)} aria-hidden>
      <defs>
        <linearGradient id="nexo-ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4CC9F0" />
          <stop offset="100%" stopColor="#6F8BFF" />
        </linearGradient>
      </defs>
      <ellipse cx="24" cy="24" rx="21" ry="9" fill="none" stroke="url(#nexo-ring)" strokeWidth="2" opacity="0.7" transform="rotate(-28 24 24)" />
      <ellipse cx="24" cy="24" rx="21" ry="9" fill="none" stroke="url(#nexo-ring)" strokeWidth="1.4" opacity="0.35" transform="rotate(28 24 24)" />
      <path
        d="M15 20.5c0-3 2.4-5.5 5.5-5.5h7c3 0 5.5 2.4 5.5 5.5v4c0 3-2.4 5.5-5.5 5.5h-4.2L18 33.5v-4.2A5.5 5.5 0 0 1 15 24.5z"
        fill="#4CC9F0"
        fillOpacity="0.9"
      />
      <circle cx="24" cy="24" r="2" fill="#04121F" />
    </svg>
  );
}
