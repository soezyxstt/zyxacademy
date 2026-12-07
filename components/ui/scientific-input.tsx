"use client";

import React, { useState, useRef, useMemo, useCallback } from "react";
import katex from "@/lib/math/katex";
import "katex/dist/katex.min.css";
import { X, Sigma, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import {
  validateAndNormalizeScientificAnswer,
  scientificTextToLatex,
} from "@/lib/math/scientific-answer-normalizer";

export type ScientificCategory = "math" | "physics" | "chem";

export interface ScientificSymbolItem {
  label: string;
  code: string;
  titleKey: string;
}

export const SCIENTIFIC_PALETTES: Record<ScientificCategory, ScientificSymbolItem[]> = {
  math: [
    // Pangkat, Akar & Pecahan
    { label: "x²", code: "^2", titleKey: "squared" },
    { label: "x³", code: "^3", titleKey: "cubed" },
    { label: "xⁿ", code: "^{}", titleKey: "power" },
    { label: "a/b", code: "\\frac{}{}", titleKey: "fraction" },
    { label: "√x", code: "\\sqrt{}", titleKey: "squareRoot" },
    { label: "ⁿ√x", code: "\\sqrt[]{}", titleKey: "nthRoot" },
    { label: "xₙ", code: "_{}", titleKey: "indexSubscript" },
    { label: "x₀", code: "_0", titleKey: "zeroSubscript" },
    { label: "xᵢ", code: "_i", titleKey: "iSubscript" },
    // Operator & Simbol
    { label: "±", code: "\\pm", titleKey: "plusMinus" },
    { label: "∓", code: "\\mp", titleKey: "minusPlus" },
    { label: "×", code: "\\times", titleKey: "multiply" },
    { label: "÷", code: "\\div", titleKey: "divide" },
    { label: "·", code: "\\cdot", titleKey: "multiplicationDot" },
    { label: "π", code: "\\pi", titleKey: "pi" },
    { label: "e", code: "e", titleKey: "eulerConstant" },
    { label: "∞", code: "\\infty", titleKey: "infinity" },
    // Relasi & Logika
    { label: "≤", code: "\\le", titleKey: "lessThanOrEqual" },
    { label: "≥", code: "\\ge", titleKey: "greaterThanOrEqual" },
    { label: "≠", code: "\\ne", titleKey: "notEqual" },
    { label: "≈", code: "\\approx", titleKey: "approximately" },
    { label: "∈", code: "\\in", titleKey: "elementOf" },
    { label: "∉", code: "\\notin", titleKey: "notElementOf" },
    // Kalkulus & Aljabar
    { label: "dy/dx", code: "\\frac{dy}{dx}", titleKey: "derivative" },
    { label: "∂/∂x", code: "\\frac{\\partial}{\\partial x}", titleKey: "partialDerivative" },
    { label: "∫", code: "\\int", titleKey: "indefiniteIntegral" },
    { label: "∫ₐᵇ", code: "\\int_{}^{}", titleKey: "definiteIntegral" },
    { label: "∑", code: "\\sum", titleKey: "sum" },
    { label: "lim", code: "\\lim_{x \\to }", titleKey: "limit" },
    { label: "→", code: "\\to", titleKey: "tendsTo" },
    // Trigonometri & Logaritma
    { label: "sin", code: "\\sin", titleKey: "sine" },
    { label: "cos", code: "\\cos", titleKey: "cosine" },
    { label: "tan", code: "\\tan", titleKey: "tangent" },
    { label: "arcsin", code: "\\arcsin", titleKey: "inverseSine" },
    { label: "arccos", code: "\\arccos", titleKey: "inverseCosine" },
    { label: "arctan", code: "\\arctan", titleKey: "inverseTangent" },
    { label: "ln", code: "\\ln", titleKey: "naturalLog" },
    { label: "log", code: "\\log", titleKey: "commonLog" },
    // Kurung Khusus
    { label: "|x|", code: "|{}|", titleKey: "absoluteValue" },
    { label: "[x]", code: "[{}]", titleKey: "squareBrackets" },
    { label: "{x}", code: "\\{{}\\}", titleKey: "braces" },
  ],
  physics: [
    // Sudut & Huruf Yunani
    { label: "θ", code: "\\theta", titleKey: "theta" },
    { label: "ϕ", code: "\\phi", titleKey: "phi" },
    { label: "λ", code: "\\lambda", titleKey: "wavelength" },
    { label: "Δ", code: "\\Delta", titleKey: "delta" },
    { label: "ω", code: "\\omega", titleKey: "angularVelocity" },
    { label: "Ω", code: "\\Omega", titleKey: "ohm" },
    { label: "μ", code: "\\mu", titleKey: "mu" },
    { label: "α", code: "\\alpha", titleKey: "alpha" },
    { label: "β", code: "\\beta", titleKey: "beta" },
    { label: "γ", code: "\\gamma", titleKey: "gamma" },
    { label: "ρ", code: "\\rho", titleKey: "density" },
    { label: "τ", code: "\\tau", titleKey: "torque" },
    { label: "σ", code: "\\sigma", titleKey: "sigma" },
    { label: "ε₀", code: "\\varepsilon_0", titleKey: "vacuumPermittivity" },
    { label: "ℏ", code: "\\hbar", titleKey: "reducedPlanckConstant" },
    // Notasi Ilmiah & Derajat
    { label: "10ⁿ", code: "10^{}", titleKey: "positivePowerOfTen" },
    { label: "10⁻ⁿ", code: "10^{-}", titleKey: "negativePowerOfTen" },
    { label: "°", code: "^\\circ", titleKey: "degrees" },
    { label: "°C", code: "^\\circ\\text{C}", titleKey: "celsius" },
    // Vektor & Kinematika
    { label: "v₀", code: "v_0", titleKey: "initialVelocity" },
    { label: "a_t", code: "a_t", titleKey: "tangentialAcceleration" },
    { label: "v⃗", code: "\\vec{v}", titleKey: "velocityVector" },
    { label: "F⃗", code: "\\vec{F}", titleKey: "forceVector" },
    { label: "î", code: "\\hat{i}", titleKey: "unitVectorI" },
    { label: "ĵ", code: "\\hat{j}", titleKey: "unitVectorJ" },
    { label: "k̂", code: "\\hat{k}", titleKey: "unitVectorK" },
    // Termodinamika
    { label: "ΔU", code: "\\Delta U", titleKey: "internalEnergyChange" },
    { label: "ΔS", code: "\\Delta S", titleKey: "entropyChange" },
    { label: "Q", code: "Q", titleKey: "heat" },
    { label: "W", code: "W", titleKey: "work" },
    { label: "η", code: "\\eta", titleKey: "thermalEfficiency" },
    // Satuan
    { label: "m/s", code: " m/s", titleKey: "metersPerSecond" },
    { label: "m/s²", code: " m/s^2", titleKey: "metersPerSecondSquared" },
    { label: "kg", code: " kg", titleKey: "kilogram" },
    { label: "N", code: " N", titleKey: "newton" },
    { label: "J", code: " J", titleKey: "joule" },
    { label: "W", code: " W", titleKey: "watt" },
    { label: "Pa", code: " Pa", titleKey: "pascal" },
    { label: "Hz", code: " Hz", titleKey: "hertz" },
    { label: "eV", code: " eV", titleKey: "electronvolt" },
    { label: "K", code: " K", titleKey: "kelvin" },
  ],
  chem: [
    // Molekul Umum
    { label: "H₂O", code: "H2O", titleKey: "water" },
    { label: "CO₂", code: "CO2", titleKey: "carbonDioxide" },
    { label: "CH₄", code: "CH4", titleKey: "methane" },
    { label: "NH₃", code: "NH3", titleKey: "ammonia" },
    { label: "H₂SO₄", code: "H2SO4", titleKey: "sulfuricAcid" },
    { label: "O₂", code: "O2", titleKey: "oxygen" },
    { label: "H⁺", code: "H^+", titleKey: "hydrogenIon" },
    { label: "OH⁻", code: "OH^-", titleKey: "hydroxideIon" },
    // Muatan Ion
    { label: "²⁺", code: "^{2+}", titleKey: "cationTwo" },
    { label: "³⁺", code: "^{3+}", titleKey: "cationThree" },
    { label: "⁴⁺", code: "^{4+}", titleKey: "cationFour" },
    { label: "⁻", code: "^-", titleKey: "anionOne" },
    { label: "²⁻", code: "^{2-}", titleKey: "anionTwo" },
    { label: "³⁻", code: "^{3-}", titleKey: "anionThree" },
    // Panah Reaksi
    { label: "→", code: "->", titleKey: "oneWayReaction" },
    { label: "⇌", code: "<=>", titleKey: "equilibrium" },
    { label: "↔", code: "\\leftrightarrow", titleKey: "resonance" },
    { label: "↑", code: "\\uparrow", titleKey: "gasEvolution" },
    { label: "↓", code: "\\downarrow", titleKey: "precipitate" },
    // Fase Zat
    { label: "(aq)", code: "(aq)", titleKey: "aqueous" },
    { label: "(g)", code: "(g)", titleKey: "gas" },
    { label: "(s)", code: "(s)", titleKey: "solid" },
    { label: "(l)", code: "(l)", titleKey: "liquid" },
    // Termokimia & Kesetimbangan
    { label: "ΔH", code: "\\Delta H", titleKey: "reactionEnthalpy" },
    { label: "ΔG°", code: "\\Delta G^\\circ", titleKey: "gibbsFreeEnergy" },
    { label: "ΔS", code: "\\Delta S", titleKey: "entropy" },
    { label: "Ka", code: "K_a", titleKey: "acidConstant" },
    { label: "Kb", code: "K_b", titleKey: "baseConstant" },
    { label: "Ksp", code: "K_{sp}", titleKey: "solubilityProduct" },
    { label: "pH", code: "\\text{pH}", titleKey: "pH" },
    { label: "E°", code: "E^\\circ", titleKey: "cellPotential" },
    // Ikatan
    { label: "—", code: "-", titleKey: "singleBond" },
    { label: "═", code: "=", titleKey: "doubleBond" },
    { label: "≡", code: "\\equiv", titleKey: "tripleBond" },
  ],
};

export interface ScientificInputProps {
  value: string;
  onChange: (value: string) => void;
  onNormalizedChange?: (normalized: { raw: string; normalized: string; latex: string }) => void;
  placeholder?: string;
  disabled?: boolean;
  defaultCategory?: ScientificCategory;
  className?: string;
  autoFocus?: boolean;
  id?: string;
  name?: string;
  initialPaletteOpen?: boolean;
}

export function ScientificInput({
  value,
  onChange,
  onNormalizedChange,
  placeholder,
  disabled = false,
  defaultCategory = "math",
  className,
  autoFocus = false,
  id,
  name,
  initialPaletteOpen = false,
}: ScientificInputProps) {
  const t = useTranslations("ui");
  const [activeCategory, setActiveCategory] = useState<ScientificCategory>(defaultCategory);
  const [isPaletteOpen, setIsPaletteOpen] = useState(initialPaletteOpen);
  const inputRef = useRef<HTMLInputElement>(null);

  // Validation & KaTeX conversion
  const validation = useMemo(() => {
    return validateAndNormalizeScientificAnswer(value);
  }, [value]);

  // Render KaTeX HTML
  const renderedHtml = useMemo(() => {
    if (!value.trim()) return null;
    const latexExpr = scientificTextToLatex(value);
    try {
      return katex.renderToString(latexExpr, {
        displayMode: false,
        throwOnError: false,
        output: "htmlAndMathml",
      });
    } catch {
      return null;
    }
  }, [value]);

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextVal = e.target.value;
      onChange(nextVal);
      if (onNormalizedChange) {
        const result = validateAndNormalizeScientificAnswer(nextVal);
        onNormalizedChange({
          raw: nextVal,
          normalized: result.normalized,
          latex: result.latex,
        });
      }
    },
    [onChange, onNormalizedChange],
  );

  const insertSymbol = useCallback(
    (code: string) => {
      if (disabled) return;
      const input = inputRef.current;
      if (!input) return;

      const start = input.selectionStart ?? value.length;
      const end = input.selectionEnd ?? value.length;

      let insertedText = code;
      let newCursor = start + code.length;

      if (code.includes("{}")) {
        const selected = value.substring(start, end);
        if (selected) {
          insertedText = code.replace("{}", `{${selected}}`);
          newCursor = start + insertedText.length;
        } else {
          newCursor = start + code.indexOf("{}") + 1;
        }
      }

      const nextVal = value.substring(0, start) + insertedText + value.substring(end);
      onChange(nextVal);

      if (onNormalizedChange) {
        const result = validateAndNormalizeScientificAnswer(nextVal);
        onNormalizedChange({
          raw: nextVal,
          normalized: result.normalized,
          latex: result.latex,
        });
      }

      // Restore focus and cursor position smoothly
      requestAnimationFrame(() => {
        input.focus();
        input.setSelectionRange(newCursor, newCursor);
      });
    },
    [disabled, onChange, onNormalizedChange, value],
  );

  const handleClear = useCallback(() => {
    if (disabled) return;
    onChange("");
    if (onNormalizedChange) {
      onNormalizedChange({ raw: "", normalized: "", latex: "" });
    }
    inputRef.current?.focus();
  }, [disabled, onChange, onNormalizedChange]);

  const currentSymbols = SCIENTIFIC_PALETTES[activeCategory] || [];
  const validationErrorMessage = validation.error === "Tanda kurung penutup tidak cocok atau berlebih."
    ? t("scientific.errors.mismatchedClosing")
    : validation.error === "Kurung kurawal belum tertutup."
      ? t("scientific.errors.unclosedBrace")
      : validation.error === "Kurung siku belum tertutup."
        ? t("scientific.errors.unclosedBracket")
        : validation.error
          ? t("scientific.errors.unclosedParenthesis")
          : undefined;

  return (
    <div className={cn("space-y-1 font-sans", className)}>
      {/* Error description: immediately ABOVE input field when invalid */}
      {!validation.isValid && validationErrorMessage && (
        <p className="text-body-xs font-medium text-status-error animate-in fade-in duration-200">
          {validationErrorMessage}
        </p>
      )}

      {/* Main input container with actions */}
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          value={value}
          onChange={handleInputChange}
          placeholder={placeholder ?? t("scientific.placeholder")}
          disabled={disabled}
          autoFocus={autoFocus}
          className={cn(
            "w-full h-10 rounded-lg border bg-background pl-3 pr-20 text-body-sm font-medium text-foreground placeholder:text-muted-foreground",
            "transition-colors focus:outline-none",
            validation.isValid
              ? "border-border hover:border-border/80 focus:border-brand-primary focus:ring-1 focus:ring-brand-primary/30"
              : "border-status-error focus:border-status-error focus:ring-1 focus:ring-status-error/30",
            disabled && "cursor-not-allowed opacity-60",
          )}
        />

        {/* Right inline controls: Clear and Palette Toggle */}
        <div className="absolute right-1.5 flex items-center gap-1">
          {value && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="size-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/70 flex items-center justify-center transition-colors"
              title={t("scientific.clear")}
              aria-label={t("scientific.clear")}
            >
              <X className="size-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsPaletteOpen((prev) => !prev)}
            disabled={disabled}
            className={cn(
              "flex items-center gap-1 px-2 py-1 rounded-md text-body-xs font-semibold border transition-colors select-none",
              isPaletteOpen
                ? "border-brand-primary/40 bg-brand-primary/10 text-brand-primary"
                : "border-border bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted",
              disabled && "cursor-not-allowed opacity-50",
            )}
            title={t("scientific.togglePalette")}
            aria-label={t("scientific.paletteLabel")}
            aria-expanded={isPaletteOpen}
          >
            <Sigma className="size-3" />
            <span className="text-body-2xs font-semibold">{t("scientific.symbols")}</span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-3 transition-transform duration-200 motion-reduce:transition-none",
                isPaletteOpen && "rotate-180"
              )}
            />
          </button>
        </div>
      </div>

      {/* Dimmed live KaTeX preview: directly BELOW input field, NO 'Pratinjau:' label */}
      <div
        className="min-h-[1.25rem] px-1 flex items-center text-body-xs text-muted-foreground/80 overflow-x-auto scrollbar-none"
        aria-live="polite"
      >
        {renderedHtml ? (
          <div
            className="font-serif italic text-foreground opacity-80"
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        ) : null}
      </div>

      {/* Collapsible Palette Drawer */}
      <div
        inert={!isPaletteOpen || undefined}
        aria-hidden={!isPaletteOpen || undefined}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none",
          isPaletteOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="pt-1.5 space-y-1.5 border-t border-border">
          {/* Category Tabs (Compact) */}
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1 text-body-xs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeCategory === "math"}
                onClick={() => setActiveCategory("math")}
                className={cn(
                  "px-2.5 py-0.5 rounded-md text-body-xs font-semibold transition-colors",
                  activeCategory === "math"
                    ? "bg-brand-primary/15 text-brand-primary border border-brand-primary/30"
                    : "text-muted-foreground hover:text-foreground border border-transparent hover:bg-muted/50",
                )}
              >
                {t("scientific.math")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeCategory === "physics"}
                onClick={() => setActiveCategory("physics")}
                className={cn(
                  "px-2.5 py-0.5 rounded-md text-body-xs font-semibold transition-colors",
                  activeCategory === "physics"
                    ? "bg-brand-primary/15 text-brand-primary border border-brand-primary/30"
                    : "text-muted-foreground hover:text-foreground border border-transparent hover:bg-muted/50",
                )}
              >
                {t("scientific.physics")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeCategory === "chem"}
                onClick={() => setActiveCategory("chem")}
                className={cn(
                  "px-2.5 py-0.5 rounded-md text-body-xs font-semibold transition-colors",
                  activeCategory === "chem"
                    ? "bg-brand-primary/15 text-brand-primary border border-brand-primary/30"
                    : "text-muted-foreground hover:text-foreground border border-transparent hover:bg-muted/50",
                )}
              >
                {t("scientific.chemistry")}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsPaletteOpen(false)}
              className="text-body-2xs text-muted-foreground hover:text-foreground px-1 py-0.5 rounded transition-colors"
            >
              {t("scientific.closePalette")}
            </button>
          </div>

          {/* Symbol Buttons Grid */}
          <div className="flex flex-wrap items-center gap-1 p-1.5 bg-card border border-border rounded-lg max-h-44 overflow-y-auto scrollbar-thin">
            {currentSymbols.map((item, idx) => (
              <button
                key={`${item.code}-${idx}`}
                type="button"
                disabled={disabled}
                onClick={() => insertSymbol(item.code)}
                title={t(`scientific.paletteTitles.${item.titleKey}`)}
                aria-label={t(`scientific.paletteTitles.${item.titleKey}`)}
                className={cn(
                  "min-w-8 h-7 px-1.5 rounded-md border border-border bg-background hover:bg-muted text-foreground text-body-xs font-medium font-serif",
                  "flex items-center justify-center transition-all active:scale-95 select-none shrink-0",
                  disabled && "cursor-not-allowed opacity-40",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
