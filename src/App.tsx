import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { jsPDF } from "jspdf";
import {
  ArrowDown, ArrowLeft, ArrowUp, Check, ChevronDown, ChevronRight, Copy, FileText,
  Globe2, Menu, MessageSquarePlus, MoreHorizontal, Paperclip, PanelLeftClose,
  PanelLeftOpen, Plus, Search, Settings2, Sparkles, ThumbsDown, ThumbsUp, X,
  ZoomIn, ZoomOut, RotateCcw, Download, ExternalLink,
} from "lucide-react";
import { streamGemini } from "./lib/gemini";
import { loadApiKey, loadModel, loadThreads, saveApiKey, saveModel, saveThreads } from "./lib/storage";
import type { Attachment, ChatMessage, Source, Thread } from "./lib/types";

const MODEL_OPTIONS = [
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-4-carbon",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
];
const STARTER_PROMPTS = [
  { icon: "✳", text: "Help me understand a complex topic" },
  { icon: "◉", text: "Explore a new idea with me" },
  { icon: "⌘", text: "Write or improve some code" },
];

function makeId() {
  return crypto.randomUUID();
}

function createPdf(text: string): jsPDF {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 52;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const usableWidth = pageWidth - margin * 2;
  let y = margin;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  const lines = doc.splitTextToSize(text.replace(/```[\w-]*\n?/g, "").replace(/[#*_`]/g, ""), usableWidth) as string[];
  for (const line of lines) {
    if (y > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
    doc.text(line, margin, y);
    y += 16;
  }
  return doc;
}

function isPdfRequest(text: string) {
  return /\b(create|generate|make|export)\b.{0,50}\b(pdf|document)\b|\b(pdf|document)\b.{0,50}\b(create|generate|make)\b/i.test(text);
}

function suggestFollowUps(text: string, hasSources: boolean): string[] {
  const answer = text.toLowerCase();
  if (/\b(code|function|script|implementation|```)\b/.test(answer)) {
    return ["Add tests for this", "Explain how this works", "Adapt this to my project"];
  }
  if (hasSources || /\b(research|studies|latest|sources|according to)\b/.test(answer)) {
    return ["Explore another perspective", "Summarize the key evidence", "What should I verify next?"];
  }
  if (/\b(compare|comparison|trade-off|pros and cons)\b/.test(answer)) {
    return ["Recommend the best option", "Compare the trade-offs", "What did we miss?"];
  }
  return ["Can you expand on that?", "Give me a practical example", "What should I consider next?"];
}

function useDebouncedSave(threads: Thread[]) {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (threads.length && !saveThreads(threads)) {
        window.dispatchEvent(new CustomEvent("astra-storage-error"));
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [threads]);
}

function CodeBlock({ children }: { children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const getText = (node: React.ReactNode): string => {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(getText).join("");
    if (React.isValidElement<{ children?: React.ReactNode }>(node)) return getText(node.props.children);
    return "";
  };
  const codeText = getText(children);
  const copy = async () => {
    await navigator.clipboard.writeText(codeText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };
  return (
    <div className="code-frame">
      <button className="copy-code" onClick={copy} aria-label="Copy code">
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
      </button>
      <pre>{children}</pre>
    </div>
  );
}

function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function AttachmentTile({ file, onOpen, onRemove }: {
  file: Attachment;
  onOpen: (file: Attachment) => void;
  onRemove?: () => void;
}) {
  const isImage = file.mimeType.startsWith("image/");
  return (
    <div className="attachment-tile">
      <button className={`attachment-preview ${isImage ? "image-preview" : ""}`} onClick={() => onOpen(file)} title={`Preview ${file.name}`}>
        {isImage ? <img src={file.dataUrl} alt={file.name} /> : <FileText size={23} />}
      </button>
      <span className="attachment-name" title={file.name}>{file.name}</span>
      {onRemove && <button className="remove-file" onClick={onRemove} aria-label={`Remove ${file.name}`}><X size={12} /></button>}
    </div>
  );
}

function SourceCards({ sources, videos }: { sources: Source[]; videos: Source[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!sources.length) return null;
  return (
    <div className="sources-area">
      {videos.length > 0 && (
        <div className="video-row">
          {videos.map((video) => (
            <a className="video-card" href={video.uri} target="_blank" rel="noreferrer" key={video.uri}>
              <span className="video-play">▶</span><span>{video.title}</span><ExternalLink size={13} />
            </a>
          ))}
        </div>
      )}
      <button className="sources-toggle" onClick={() => setExpanded(!expanded)}>
        <Globe2 size={14} /> {expanded ? "Hide sources" : "Show all sources"} <span className="source-count">{sources.length}</span>
        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
      {expanded && (
        <div className="source-list">
          {sources.map((source) => (
            <a className="source-card" href={source.uri} target="_blank" rel="noreferrer" key={source.uri}>
              <span className="source-favicon"><img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(source.uri.split("/")[2] || "")}&sz=32`} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} /></span>
              <span className="source-copy"><strong>{source.title}</strong>{source.snippet && <small>{source.snippet}</small>}<em>{source.uri.split("/")[2] || source.uri}</em></span>
              <ExternalLink size={13} />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function CitationChips({ sources }: { sources: Source[] }) {
  if (!sources.length) return null;
  return (
    <div className="citation-chips" aria-label="Citations">
      {sources.slice(0, 4).map((source) => (
        <a href={source.uri} target="_blank" rel="noreferrer" key={source.uri} title={source.title}>
          <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(source.uri.split("/")[2] || "")}&sz=32`} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} />
          <span>{source.title}</span><ExternalLink size={10} />
        </a>
      ))}
      {sources.length > 4 && <span className="citation-more">+{sources.length - 4} sources</span>}
    </div>
  );
}

function PreviewModal({ file, onClose }: { file: Attachment | null; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  useEffect(() => setZoom(1), [file]);
  useEffect(() => {
    if (!file) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [file, onClose]);
  if (!file) return null;
  const pdf = file.mimeType === "application/pdf";
  return (
    <div className="modal-backdrop preview-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="preview-modal">
        <header className="preview-header"><span>{file.name}</span><div className="preview-controls">
          <button onClick={() => setZoom((value) => Math.max(0.5, value - 0.2))} aria-label="Zoom out"><ZoomOut size={17} /></button>
          <span>{Math.round(zoom * 100)}%</span>
          <button onClick={() => setZoom((value) => Math.min(3, value + 0.2))} aria-label="Zoom in"><ZoomIn size={17} /></button>
          <button onClick={() => setZoom(1)} aria-label="Reset zoom"><RotateCcw size={15} /></button>
          <button onClick={onClose} aria-label="Close preview"><X size={18} /></button>
        </div></header>
        <div className="preview-content">
          {pdf ? (
            <iframe title={file.name} src={file.dataUrl} style={{ transform: `scale(${zoom})` }} />
          ) : file.mimeType.startsWith("image/") ? (
            <img src={file.dataUrl} alt={file.name} style={{ transform: `scale(${zoom})` }} />
          ) : (
            <pre className="text-file-preview">{new TextDecoder().decode(Uint8Array.from(atob(file.dataUrl.split(",")[1] ?? ""), (character) => character.charCodeAt(0)))}</pre>
          )}
        </div>
      </div>
    </div>
  );
}

function SettingsModal({ apiKey, onSave, onClose }: {
  apiKey: string;
  onSave: (key: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(apiKey);
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="settings-modal">
        <header><span className="settings-icon"><Settings2 size={18} /></span><div><h2>Settings</h2><p>Your key stays in this browser.</p></div><button className="icon-btn" onClick={onClose} aria-label="Close settings"><X size={18} /></button></header>
        <label htmlFor="api-key">Gemini API key</label>
        <input id="api-key" type="password" autoComplete="off" placeholder="Paste your Gemini API key" value={value} onChange={(event) => setValue(event.target.value)} />
        <p className="settings-hint">Get a key from <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio <ExternalLink size={12} /></a>. Requests are made directly from your browser to Google.</p>
        <footer><button className="secondary-btn" onClick={onClose}>Cancel</button><button className="primary-btn" onClick={() => { onSave(value.trim()); onClose(); }}>Save key</button></footer>
      </section>
    </div>
  );
}

export default function App() {
  const [threads, setThreads] = useState<Thread[]>(loadThreads);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => loadThreads()[0]?.id ?? null);
  const [apiKey, setApiKey] = useState(loadApiKey);
  const [model, setModel] = useState(loadModel);
  const [customModel, setCustomModel] = useState(() => MODEL_OPTIONS.includes(loadModel()) ? "" : loadModel());
  const [modelChoice, setModelChoice] = useState(() => MODEL_OPTIONS.includes(loadModel()) ? loadModel() : "custom");
  const [draft, setDraft] = useState("");
  const [uploads, setUploads] = useState<Attachment[]>([]);
  const [quote, setQuote] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState("");
  const [previewFile, setPreviewFile] = useState<Attachment | null>(null);
  const [selection, setSelection] = useState<{ text: string; x: number; y: number } | null>(null);
  const [toast, setToast] = useState("");
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messages = threads.find((thread) => thread.id === activeThreadId)?.messages ?? [];

  useDebouncedSave(threads);

  useEffect(() => {
    const handleStorageError = () => setToast("Browser storage is full. Remove large attachments or clear old threads.");
    window.addEventListener("astra-storage-error", handleStorageError);
    return () => window.removeEventListener("astra-storage-error", handleStorageError);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const updateThread = useCallback((threadId: string, transform: (thread: Thread) => Thread) => {
    setThreads((current) => current.map((thread) => thread.id === threadId ? transform(thread) : thread));
  }, []);

  const createThread = () => {
    const thread: Thread = { id: makeId(), title: "New chat", updatedAt: Date.now(), messages: [] };
    setThreads((current) => [thread, ...current]);
    setActiveThreadId(thread.id);
    setDraft("");
    setUploads([]);
    setQuote("");
    setMobileSidebarOpen(false);
    inputRef.current?.focus();
  };

  const chooseModel = (value: string) => {
    setModelChoice(value);
    if (value !== "custom") {
      setModel(value);
      saveModel(value);
    } else if (customModel.trim()) {
      setModel(customModel.trim());
      saveModel(customModel.trim());
    }
  };

  const loadFiles = async (fileList: FileList | File[]) => {
    const accepted = Array.from(fileList);
    const next: Attachment[] = [];
    for (const file of accepted) {
      if (!(file.type.startsWith("image/") || file.type === "application/pdf" || file.type.startsWith("text/") || /\.(md|json|js|jsx|ts|tsx|py|html|css|yml|yaml|xml|csv|sql|sh|txt)$/i.test(file.name))) {
        setToast(`${file.name}: this file type is not supported.`);
        continue;
      }
      if (file.size > 12 * 1024 * 1024) {
        setToast(`${file.name}: files must be smaller than 12 MB.`);
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read file."));
        reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
        reader.readAsDataURL(file);
      }).catch((error: unknown) => {
        setToast(error instanceof Error ? error.message : "Could not read file.");
        return "";
      });
      if (dataUrl) next.push({ id: makeId(), name: file.name, mimeType: file.type || "text/plain", dataUrl, size: file.size });
    }
    setUploads((current) => [...current, ...next]);
  };

  const sendMessage = async (text = draft) => {
    const question = text.trim();
    if ((!question && uploads.length === 0) || sending) return;
    if (!apiKey) {
      setSettingsOpen(true);
      setToast("Add your Gemini API key to send a message.");
      return;
    }
    const currentThread = threads.find((thread) => thread.id === activeThreadId);
    const threadId = currentThread?.id ?? makeId();
    const userMessage: ChatMessage = {
      id: makeId(),
      role: "user",
      text: question || "Please review the attached file(s).",
      apiText: quote ? `Regarding this selected passage:\n> ${quote}\n\n${question || "Please explain this."}` : question || "Please review the attached file(s).",
      quote: quote || undefined,
      attachments: uploads,
    };
    const assistantId = makeId();
    const assistantMessage: ChatMessage = { id: assistantId, role: "assistant", text: "", loading: true };
    const newMessages = [...(currentThread?.messages ?? []), userMessage, assistantMessage];
    if (currentThread) {
      updateThread(threadId, (thread) => ({
        ...thread,
        title: thread.messages.length ? thread.title : (question || uploads[0]?.name || "New chat").slice(0, 52),
        updatedAt: Date.now(),
        messages: newMessages,
      }));
    } else {
      setThreads((current) => [{
        id: threadId,
        title: (question || uploads[0]?.name || "New chat").slice(0, 52),
        updatedAt: Date.now(),
        messages: newMessages,
      }, ...current]);
      setActiveThreadId(threadId);
    }
    setDraft("");
    setUploads([]);
    setQuote("");
    setSending(true);
    setSelection(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await streamGemini(apiKey, model, newMessages.slice(0, -1), (streamedText) => {
        updateThread(threadId, (thread) => ({
          ...thread,
          updatedAt: Date.now(),
          messages: thread.messages.map((message) => message.id === assistantId ? { ...message, text: streamedText } : message),
        }));
      }, controller.signal);
      const suggestions = suggestFollowUps(result.text, result.sources.length > 0);
      updateThread(threadId, (thread) => ({
        ...thread,
        messages: thread.messages.map((message) => message.id === assistantId
          ? { ...message, text: result.text, loading: false, sources: result.sources, videos: result.videos, suggestions }
          : message),
      }));
    } catch (error) {
      const aborted = error instanceof DOMException && error.name === "AbortError";
      if (!aborted) {
        const message = error instanceof Error ? error.message : "Something went wrong while contacting Gemini.";
        updateThread(threadId, (thread) => ({
          ...thread,
          messages: thread.messages.map((item) => item.id === assistantId ? { ...item, loading: false, error: message } : item),
        }));
      } else {
        updateThread(threadId, (thread) => ({
          ...thread,
          messages: thread.messages.map((item) => item.id === assistantId ? { ...item, loading: false } : item),
        }));
      }
    } finally {
      setSending(false);
      abortRef.current = null;
      inputRef.current?.focus();
    }
  };

  const cancelResponse = () => abortRef.current?.abort();
  const filteredThreads = useMemo(() => threads.filter((thread) => thread.title.toLowerCase().includes(threadSearch.toLowerCase())), [threads, threadSearch]);

  const selectText = () => {
    const activeSelection = window.getSelection();
    const selectedText = activeSelection?.toString().trim();
    if (!selectedText || !activeSelection?.rangeCount) {
      setSelection(null);
      return;
    }
    const range = activeSelection.getRangeAt(0);
    const element = range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
    if (!element?.closest(".assistant-content")) {
      setSelection(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    setSelection({ text: selectedText, x: Math.min(rect.left + rect.width / 2, window.innerWidth - 116), y: Math.min(rect.bottom + 10, window.innerHeight - 55) });
  };

  const openPdf = (text: string, title: string) => {
    const file = createPdf(text);
    const dataUrl = file.output("datauristring");
    setPreviewFile({ id: makeId(), name: `${title}.pdf`, mimeType: "application/pdf", dataUrl, size: dataUrl.length });
  };

  const exportPdf = (text: string, title: string) => {
    createPdf(text).save(`${title.slice(0, 48).replace(/[\\/:*?"<>|]/g, "-")}.pdf`);
  };

  return (
    <div className="app-shell" onMouseUp={selectText} onTouchEnd={selectText}>
      {mobileSidebarOpen && <button className="mobile-scrim" onClick={() => setMobileSidebarOpen(false)} aria-label="Close navigation" />}
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : "sidebar-collapsed"} ${mobileSidebarOpen ? "mobile-open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-mark"><Sparkles size={17} /></div>
          {sidebarOpen && <span>Astra <b>AI</b></span>}
          <button className="icon-btn collapse-btn" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}>
            {sidebarOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </button>
        </div>
        <button className={`new-thread ${!sidebarOpen ? "icon-only" : ""}`} onClick={createThread} title="New thread">
          <MessageSquarePlus size={17} />{sidebarOpen && <span>New thread</span>}<span className="shortcut">⌘ K</span>
        </button>
        {sidebarOpen ? <>
          <label className="thread-search"><Search size={15} /><input placeholder="Search threads" value={threadSearch} onChange={(event) => setThreadSearch(event.target.value)} /><kbd>⌘ F</kbd></label>
          <div className="history-heading">YOUR THREADS <span>{filteredThreads.length}</span></div>
          <div className="thread-list">
            {filteredThreads.length ? filteredThreads.map((thread) => (
              <button key={thread.id} className={`thread-item ${thread.id === activeThreadId ? "selected" : ""}`} onClick={() => { setActiveThreadId(thread.id); setUploads([]); setQuote(""); setMobileSidebarOpen(false); }}>
                <MessageSquarePlus size={15} /><span>{thread.title}</span><MoreHorizontal size={15} className="thread-more" />
              </button>
            )) : <p className="empty-threads">{threadSearch ? "No matching threads" : "Your conversations will appear here"}</p>}
          </div>
          <div className="sidebar-bottom">
            <div className="storage-note"><span className="status-dot" /> Conversations saved on this device</div>
            <button className="sidebar-settings" onClick={() => setSettingsOpen(true)}><Settings2 size={16} /><span>Settings</span></button>
          </div>
        </> : <div className="collapsed-bottom"><button className="icon-btn" onClick={() => setSettingsOpen(true)} aria-label="Settings"><Settings2 size={18} /></button></div>}
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-btn mobile-menu" onClick={() => { setSidebarOpen(true); setMobileSidebarOpen(true); }} aria-label="Open threads"><Menu size={19} /></button>
            <span className="topbar-title">{threads.find((thread) => thread.id === activeThreadId)?.title || "Astra AI"}</span>
          </div>
          <div className="topbar-actions">
            <div className="model-select">
              <Sparkles size={14} /><select aria-label="Select Gemini model" value={modelChoice} onChange={(event) => chooseModel(event.target.value)}>
                {MODEL_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                <option value="custom">Custom model ID…</option>
              </select><ChevronDown size={13} />
            </div>
            {modelChoice === "custom" && <input className="custom-model" aria-label="Custom model ID" placeholder="Model ID" value={customModel} onChange={(event) => { setCustomModel(event.target.value); setModel(event.target.value); if (event.target.value.trim()) saveModel(event.target.value.trim()); }} />}
            <button className="icon-btn top-settings" onClick={() => setSettingsOpen(true)} title="Settings"><Settings2 size={18} /></button>
          </div>
        </header>

        <div className="conversation-scroll" onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }} onDrop={(event) => { event.preventDefault(); setDragging(false); void loadFiles(event.dataTransfer.files); }}>
          {dragging && <div className="drop-overlay"><Paperclip size={22} /> Drop files to attach</div>}
          {messages.length === 0 ? (
            <div className="welcome">
              <div className="welcome-sparkle"><Sparkles size={25} /></div>
              <p className="eyebrow">YOUR THOUGHTFUL AI COMPANION</p>
              <h1>Ideas start <span>somewhere.</span></h1>
              <p className="welcome-subtitle">Ask anything, explore a thought, or bring a file to work through together.</p>
              <div className="starter-grid">
                {STARTER_PROMPTS.map((prompt) => <button key={prompt.text} className="starter-card" onClick={() => setDraft(prompt.text)}><span>{prompt.icon}</span><b>{prompt.text}</b><ArrowDown size={14} /></button>)}
              </div>
              <p className="grounding-note"><Globe2 size={14} /> Answers can include Google Search sources</p>
            </div>
          ) : (
            <div className="messages">
              {messages.map((message) => (
                <article className={`message ${message.role === "user" ? "user-message" : "assistant-message"}`} key={message.id}>
                  {message.role === "assistant" ? <div className="assistant-avatar"><Sparkles size={15} /></div> : <div className="user-avatar">Y</div>}
                  <div className="message-body">
                    {message.role === "user" && message.quote && <div className="message-quote"><ArrowLeft size={13} /><span>{message.quote}</span></div>}
                    {message.role === "user" ? (
                      <div className="user-bubble">
                        {message.text && <p>{message.text}</p>}
                        {message.attachments && message.attachments.length > 0 && <div className="message-attachments">{message.attachments.map((file) => <AttachmentTile key={file.id} file={file} onOpen={setPreviewFile} />)}</div>}
                      </div>
                    ) : (
                      <div className="assistant-content">
                        {message.videos && message.videos.length > 0 && <div className="video-row">{message.videos.map((video) => <a className="video-card" href={video.uri} target="_blank" rel="noreferrer" key={video.uri}><span className="video-play">▶</span><span>{video.title}</span><ExternalLink size={13} /></a>)}</div>}
                        {message.text ? <Markdown text={message.text} /> : message.loading && <div className="thinking"><span /><span /><span /> <small>Thinking</small></div>}
                        {message.loading && message.text && <span className="stream-cursor" />}
                        {message.error && <div className="error-box"><strong>Couldn't complete that request</strong><p>{message.error}</p><button onClick={() => setSettingsOpen(true)}>Check settings</button></div>}
                        {message.sources && <CitationChips sources={message.sources} />}
                        {message.sources && <SourceCards sources={message.sources} videos={[]} />}
                        {isPdfRequest(messages[messages.findIndex((item) => item.id === message.id) - 1]?.text ?? "") && message.text && !message.loading && (
                          <div className="generated-pdf-card"><div className="pdf-icon"><FileText size={20} /></div><div><strong>PDF document ready</strong><small>Generated from this response</small></div><button onClick={() => openPdf(message.text, "Astra AI document")}>Preview</button><button onClick={() => exportPdf(message.text, "Astra AI document")}><Download size={14} /> Download</button></div>
                        )}
                        {!message.loading && !message.error && message.text && <div className="message-toolbar">
                          <button title="Copy response" onClick={() => { void navigator.clipboard.writeText(message.text); setToast("Response copied."); }}><Copy size={14} /></button>
                          <button title="Download as PDF" onClick={() => exportPdf(message.text, "Astra AI response")}><Download size={14} /></button>
                          <button title="Helpful" onClick={() => setToast("Thanks for the feedback.")}><ThumbsUp size={14} /></button>
                          <button title="Not helpful" onClick={() => setToast("Thanks for the feedback.")}><ThumbsDown size={14} /></button>
                        </div>}
                        {!message.loading && message.suggestions && <div className="suggestions">{message.suggestions.map((suggestion) => <button key={suggestion} onClick={() => { void sendMessage(suggestion); }}>{suggestion}<ArrowUp size={12} /></button>)}</div>}
                      </div>
                    )}
                  </div>
                </article>
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        <div className="composer-wrap">
          {selection && <button className="ask-selection" style={{ left: selection.x, top: selection.y }} onMouseDown={(event) => event.preventDefault()} onClick={() => { setQuote(selection.text); setSelection(null); inputRef.current?.focus(); }}><ArrowLeft size={14} /> Ask about</button>}
          {quote && <div className="quote-composer"><ArrowLeft size={14} /><span>{quote}</span><button onClick={() => setQuote("")} aria-label="Remove quote"><X size={14} /></button></div>}
          {uploads.length > 0 && <div className="upload-strip">{uploads.map((file) => <AttachmentTile key={file.id} file={file} onOpen={setPreviewFile} onRemove={() => setUploads((current) => current.filter((entry) => entry.id !== file.id))} />)}</div>}
          <div className="composer">
            <input ref={fileInputRef} type="file" multiple accept="image/*,application/pdf,text/*,.md,.json,.js,.jsx,.ts,.tsx,.py,.html,.css,.yml,.yaml,.xml,.csv,.sql,.sh" hidden onChange={(event) => { if (event.target.files) void loadFiles(event.target.files); event.target.value = ""; }} />
            <div className="composer-tools">
              <button className="attach-btn" onClick={() => fileInputRef.current?.click()} title="Attach files"><Plus size={18} /></button>
              <textarea ref={inputRef} value={draft} rows={1} placeholder="Message Astra..." onChange={(event) => { setDraft(event.target.value); event.target.style.height = "auto"; event.target.style.height = `${Math.min(event.target.scrollHeight, 180)}px`; }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} />
              {sending ? <button className="send-btn stop-btn" onClick={cancelResponse} title="Stop response"><span /></button> : <button className="send-btn" onClick={() => { void sendMessage(); }} disabled={!draft.trim() && uploads.length === 0} title="Send message"><ArrowUp size={17} /></button>}
            </div>
            <div className="composer-foot"><span>Gemini may make mistakes. Check important information.</span><span><kbd>↵</kbd> to send <kbd>⇧ ↵</kbd> for new line</span></div>
          </div>
        </div>
      </main>
      {settingsOpen && <SettingsModal apiKey={apiKey} onClose={() => setSettingsOpen(false)} onSave={(key) => { setApiKey(key); setToast(saveApiKey(key) ? (key ? "API key saved on this device." : "API key removed.") : "Storage is unavailable; the key will not persist after reload."); }} />}
      <PreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
      {toast && <div className="toast"><span className="toast-dot" />{toast}<button onClick={() => setToast("")} aria-label="Dismiss"><X size={14} /></button></div>}
    </div>
  );
}
