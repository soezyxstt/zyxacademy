"use client";

import { Button as SdkButton } from "@ui-sdk/react/button";

import { useState } from "react";
import {
  ChevronDown,
  ExternalLink,
} from "lucide-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import type {
  OpsAiCitation,
  OpsAiProvenanceSource,
} from "@/lib/admin-ops-ai/contracts";
import {
  OPS_AI_CITATION_OFFICIAL_LABEL,
  OPS_AI_CITATION_OFFICIAL_DISCLAIMER,
} from "@/lib/admin-ops-ai/citations";
import { cn } from "@/lib/utils";

interface CitationCardsProps {
  citations?: OpsAiCitation[];
}

function getProvenanceLabel(source: OpsAiProvenanceSource) {
  switch (source) {
    case "semantic-rag":
      return "Basis Pengetahuan";
    case "database-read":
      return "Basis Data";
    case "live-tool":
      return "Navigasi";
    default:
      return "Dokumentasi";
  }
}

export function CitationCards({ citations }: CitationCardsProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [expandedSnippets, setExpandedSnippets] = useState<Record<string, boolean>>({});

  if (!citations || citations.length === 0) {
    return null;
  }

  const toggleSnippet = (id: string) => {
    setExpandedSnippets((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <Collapsible open={isExpanded} onOpenChange={setIsExpanded} className="text-body-xs font-sans text-muted-foreground my-2 select-text">
      {/* Collapsible toggle header (Cloudflare style: > Sumber referensi) */}
      <CollapsibleTrigger
        type="button"
        aria-label={`Buka atau tutup daftar sumber referensi (${citations.length} sumber)`}
        className="group flex items-start text-left gap-1.5 text-body-sm font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer py-0.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring w-full"
      >
        <ChevronDown className="size-3 text-muted-foreground group-hover:text-foreground transition-transform duration-200 -rotate-90 group-data-[open]:rotate-0 motion-reduce:transition-none mt-0.5 shrink-0" aria-hidden="true" />

        <span className="font-sans text-body-sm font-medium text-foreground block leading-snug break-words">
          {OPS_AI_CITATION_OFFICIAL_LABEL} ({citations.length} referensi)
        </span>
      </CollapsibleTrigger>

      {/* Expanded list with clean -> arrow items */}
      <CollapsiblePanel>
        <div className="mt-1.5 pl-2 border-l border-border/50 space-y-2 text-body-xs">
          <p className="text-body-xs text-muted-foreground italic leading-snug">
            {OPS_AI_CITATION_OFFICIAL_DISCLAIMER}
          </p>

          <div className="space-y-1.5 pt-0.5">
            {citations.map((cite) => {
              const provLabel = getProvenanceLabel(cite.source);
              const snippetOpen = expandedSnippets[cite.id];

              return (
                <div key={cite.id} className="space-y-0.5">
                  <div className="flex items-start gap-1.5">
                    <span className="text-muted-foreground select-none">→</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-foreground/90">
                          {cite.title}
                        </span>

                        <span className="text-body-2xs font-mono text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded-sm">
                          {provLabel}
                        </span>

                        {cite.filePath && (
                          <span className="text-body-2xs font-mono text-muted-foreground">
                            {cite.filePath}
                          </span>
                        )}

                        {cite.section && (
                          <span className="text-body-2xs text-muted-foreground">
                            › {cite.section}
                          </span>
                        )}

                        {typeof cite.score === "number" && (
                          <span className="text-body-2xs font-mono text-muted-foreground/70">
                            ({Math.round(cite.score * 100)}%)
                          </span>
                        )}
                      </div>

                      {/* Excerpt */}
                      {cite.snippet && (
                        <div className="mt-1 pl-1 text-body-xs text-muted-foreground font-sans leading-relaxed">
                          <p className={cn("bg-muted/30 p-1.5 rounded-md border border-border/30", !snippetOpen && "line-clamp-2")}>
                            {cite.snippet}
                          </p>
                          {cite.snippet.length > 120 && (
                            <SdkButton
                              type="button"
                              onClick={() => toggleSnippet(cite.id)}
                              className="mt-0.5 rounded-md text-body-sm text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring cursor-pointer"
                            >
                              {snippetOpen ? "Perkecil kutipan" : "Lihat kutipan lengkap"}
                            </SdkButton>
                          )}
                        </div>
                      )}

                      {/* Live link if specific navigation target */}
                      {cite.source === "live-tool" && cite.url && cite.url !== "/admin" && (
                        <div className="mt-0.5">
                          <a
                            href={cite.url}
                            className="inline-flex items-center gap-1 rounded-md text-body-sm text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring font-medium"
                          >
                            <span>Buka halaman: {cite.url}</span>
                            <ExternalLink className="size-2.5" />
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
