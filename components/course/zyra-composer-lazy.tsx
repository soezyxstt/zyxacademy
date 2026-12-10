"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import type { ZyraComposerInputHandle, ZyraComposerInputProps } from "./zyra-composer-input";

export type { ZyraComposerInputHandle, ZyraComposerInputProps };

const LazyZyraComposerEditor = dynamic(
  () => import("./zyra-composer-input").then((module) => module.ZyraComposerInputWithRef),
  { ssr: false },
);

/**
 * Lazy-loaded wrapper around ZyraComposerInput that defers the CodeMirror and
 * KaTeX bundle until the composer mounts on the client while preserving the
 * imperative handle and keyboard semantics via a matching textarea fallback.
 */
export const ZyraComposerInput = React.forwardRef<ZyraComposerInputHandle, ZyraComposerInputProps>(
  function LazyZyraComposerInput(props, ref) {
    const [editorReady, setEditorReady] = React.useState(false);
    const editorHandleRef = React.useRef<ZyraComposerInputHandle | null>(null);
    const fallbackRef = React.useRef<HTMLTextAreaElement | null>(null);
    const pendingFocusRef = React.useRef<FocusOptions | null>(null);
    const latest = React.useRef(props);
    latest.current = props;

    const attachEditorRef = React.useCallback((handle: ZyraComposerInputHandle | null) => {
      editorHandleRef.current = handle;
      if (handle) {
        setEditorReady(true);
        const fallback = fallbackRef.current;
        const shouldFocus = pendingFocusRef.current !== null || (fallback !== null && document.activeElement === fallback);
        if (shouldFocus) {
          const focusOptions = pendingFocusRef.current ?? undefined;
          pendingFocusRef.current = null;
          const start = fallback?.selectionStart;
          const end = fallback?.selectionEnd;
          handle.focus(focusOptions);
          if (typeof start === "number" && typeof end === "number") {
            handle.setSelectionRange(start, end);
          }
        }
      }
    }, []);

    React.useImperativeHandle(ref, () => ({
      focus: (options?: FocusOptions) => {
        if (editorHandleRef.current) {
          editorHandleRef.current.focus(options);
          return;
        }
        pendingFocusRef.current = options ?? {};
        fallbackRef.current?.focus(options);
      },
      insertText: (text: string, range?: { from: number; to: number }) => {
        if (editorHandleRef.current) {
          return editorHandleRef.current.insertText(text, range);
        }
        const textarea = fallbackRef.current;
        if (!textarea || latest.current.disabled) return false;
        const current = latest.current.value;
        const from = range?.from ?? textarea.selectionStart ?? current.length;
        const to = range?.to ?? textarea.selectionEnd ?? current.length;
        const next = `${current.slice(0, from)}${text}${current.slice(to)}`;
        const limit = latest.current.maxLength;
        if (limit && next.length > limit && next.length > current.length) return false;
        latest.current.onChange(next);
        const cursor = from + text.length;
        latest.current.onCursorChange?.(next, cursor, cursor);
        requestAnimationFrame(() => {
          textarea.focus();
          textarea.setSelectionRange(cursor, cursor);
        });
        return next !== current;
      },
      setSelectionRange: (start: number, end: number) => {
        if (editorHandleRef.current) {
          editorHandleRef.current.setSelectionRange(start, end);
          return;
        }
        fallbackRef.current?.setSelectionRange(start, end);
      },
      get selectionStart() {
        return editorHandleRef.current?.selectionStart ?? fallbackRef.current?.selectionStart ?? 0;
      },
      get selectionEnd() {
        return editorHandleRef.current?.selectionEnd ?? fallbackRef.current?.selectionEnd ?? 0;
      },
    }), []);

    const ariaLabel = props["aria-label"] ?? props.placeholder;

    return (
      <>
        {!editorReady && (
          <textarea
            ref={fallbackRef}
            value={props.value}
            disabled={props.disabled}
            placeholder={props.placeholder}
            aria-label={ariaLabel}
            maxLength={props.maxLength}
            rows={1}
            data-editor-disabled={!!props.disabled}
            onChange={(event) => {
              const next = event.target.value;
              props.onChange(next);
              props.onCursorChange?.(next, event.target.selectionStart, event.target.selectionEnd);
            }}
            onSelect={(event) => {
              const target = event.currentTarget;
              props.onCursorChange?.(target.value, target.selectionStart, target.selectionEnd);
            }}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing &&
                !props.disabled &&
                props.submitOnEnter !== false
              ) {
                event.preventDefault();
                props.onSubmit();
              }
            }}
            className={`min-h-[36px] max-h-[160px] w-full resize-none bg-transparent p-1 leading-[1.5] outline-none placeholder:text-muted-foreground ${props.className ?? ""}`}
          />
        )}
        <LazyZyraComposerEditor {...props} editorRef={attachEditorRef} />
      </>
    );
  },
);
