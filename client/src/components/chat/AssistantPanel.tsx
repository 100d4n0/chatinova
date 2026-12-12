import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { ArrowRight, Loader2, RefreshCw, Sparkles, Wand2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type AssistantPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationId: number | null;
  conversationTitle: string;
  onUseSuggestion: (text: string) => void;
};

export function AssistantPanel({
  open,
  onOpenChange,
  conversationId,
  conversationTitle,
  onUseSuggestion,
}: AssistantPanelProps) {
  const [summary, setSummary] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const summarize = trpc.assistant.summarize.useMutation();
  const suggest = trpc.assistant.suggest.useMutation();

  const runSummary = async () => {
    if (!conversationId) return;
    try {
      const result = await summarize.mutateAsync({ conversationId });
      setSummary(result.summary);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao resumir");
    }
  };

  const runSuggestions = async () => {
    if (!conversationId) return;
    try {
      const result = await suggest.mutateAsync({ conversationId });
      setSuggestions(result.suggestions);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao sugerir respostas");
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full border-cyan-200/15 bg-[#081a2c] sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2 text-[16px]">
            <Sparkles className="h-4 w-4 text-cyan-300" /> Assistente de atendimento
          </SheetTitle>
          <SheetDescription className="text-[12px]">
            Resumos e respostas para <span className="text-cyan-200">{conversationTitle}</span>. O conteúdo é gerado por IA a
            partir das últimas mensagens.
          </SheetDescription>
        </SheetHeader>

        <Tabs defaultValue="summary" className="mt-4">
          <TabsList className="grid w-full grid-cols-2 bg-white/[0.04]">
            <TabsTrigger value="summary" className="text-[12px]">
              Resumo
            </TabsTrigger>
            <TabsTrigger value="replies" className="text-[12px]">
              Sugestões
            </TabsTrigger>
          </TabsList>

          <TabsContent value="summary" className="mt-3 space-y-3">
            <Button
              onClick={runSummary}
              disabled={summarize.isPending}
              className="h-9 w-full bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
            >
              {summarize.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wand2 className="mr-2 h-4 w-4" />}
              Resumir conversa
            </Button>
            {summary ? (
              <div className="rounded-xl border border-cyan-200/15 bg-cyan-400/5 p-3 text-[12.5px] leading-relaxed text-slate-200 whitespace-pre-wrap">
                {summary}
              </div>
            ) : (
              <p className="px-1 text-[12px] text-muted-foreground">
                Ideal para passar o atendimento adiante ou revisar o que ficou pendente.
              </p>
            )}
            {summary ? (
              <Button variant="ghost" size="sm" onClick={runSummary} disabled={summarize.isPending} className="h-8 text-[11.5px] text-cyan-200">
                <RefreshCw className="mr-2 h-3.5 w-3.5" /> Gerar novamente
              </Button>
            ) : null}
          </TabsContent>

          <TabsContent value="replies" className="mt-3 space-y-3">
            <Button
              onClick={runSuggestions}
              disabled={suggest.isPending}
              className="h-9 w-full bg-cyan-400 text-[#04121f] hover:bg-cyan-300"
            >
              {suggest.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
              Sugerir respostas
            </Button>
            {suggestions.length === 0 ? (
              <p className="px-1 text-[12px] text-muted-foreground">
                Três opções de resposta curtas para acelerar o atendimento. Toque para levar ao campo de mensagem.
              </p>
            ) : (
              <div className="space-y-2">
                {suggestions.map((suggestion, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => {
                      onUseSuggestion(suggestion);
                      onOpenChange(false);
                    }}
                    className={cn(
                      "group flex w-full items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-left text-[12.5px] leading-relaxed transition",
                      "hover:border-cyan-300/40 hover:bg-cyan-400/5"
                    )}
                  >
                    <span className="mt-0.5 font-mono text-[10px] text-cyan-300/70">{index + 1}</span>
                    <span className="flex-1">{suggestion}</span>
                    <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-cyan-200" />
                  </button>
                ))}
                <Button variant="ghost" size="sm" onClick={runSuggestions} disabled={suggest.isPending} className="h-8 text-[11.5px] text-cyan-200">
                  <RefreshCw className="mr-2 h-3.5 w-3.5" /> Outras sugestões
                </Button>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
