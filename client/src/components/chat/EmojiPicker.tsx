import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EMOJI_SET } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Smile } from "lucide-react";
import type { ReactNode } from "react";

type EmojiPickerProps = {
  onPick: (emoji: string) => void;
  children?: ReactNode;
  align?: "start" | "center" | "end";
  className?: string;
};

export function EmojiPicker({ onPick, children, align = "start", className }: EmojiPickerProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        {children ?? (
          <button
            type="button"
            aria-label="Escolher emoji"
            className={cn("rounded-full p-2 text-muted-foreground transition hover:bg-white/5 hover:text-cyan-200", className)}
          >
            <Smile className="h-5 w-5" />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align={align} className="w-[280px] border-cyan-200/15 bg-[#0c2038] p-3">
        <div className="grid grid-cols-8 gap-1">
          {EMOJI_SET.map(emoji => (
            <button
              key={emoji}
              type="button"
              onClick={() => onPick(emoji)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-lg transition hover:bg-cyan-400/15"
              aria-label={`Emoji ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
