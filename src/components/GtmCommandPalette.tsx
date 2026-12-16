"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  BarChart3,
  BrainCircuit,
  Building2,
  DatabaseZap,
  Import,
  Search,
  Sparkles,
  Target,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";

type Command = {
  label: string;
  description: string;
  href: string;
  keywords: string;
  icon: LucideIcon;
};

const COMMANDS: Command[] = [
  { label: "SDR Command Center", description: "Open the live SDR analytics dashboard", href: "/", keywords: "dashboard analytics sdr overview", icon: BarChart3 },
  { label: "Daily SDR Workspace", description: "Jump directly to the execution workspace", href: "/?workspace=1", keywords: "workspace tasks meetings daily execution", icon: UsersRound },
  { label: "Account Intelligence", description: "Research and inspect account-level intelligence", href: "/account-intelligence", keywords: "account intelligence research company", icon: BrainCircuit },
  { label: "Best Accounts", description: "Open prioritized accounts and ranking signals", href: "/best-accounts", keywords: "best accounts ranking priority signals", icon: Sparkles },
  { label: "Prospecting", description: "Open the GTM prospecting workspace", href: "/prospecting", keywords: "prospecting leads linkedin salesnav", icon: Target },
  { label: "Net New Accounts", description: "Inspect net-new companies and account opportunities", href: "/net-new-accounts", keywords: "new accounts companies market", icon: Building2 },
  { label: "Company Enrichment", description: "Open company enrichment and data-quality tooling", href: "/company-enrichment", keywords: "company enrichment ats data quality", icon: DatabaseZap },
  { label: "Lead Import", description: "Open lead import and CRM ingestion", href: "/lead-import", keywords: "lead import upload hubspot crm", icon: Import },
  { label: "Sales Navigator Prospecting", description: "Open the Sales Navigator prospecting workflow", href: "/salesnav-prospecting", keywords: "sales navigator linkedin prospecting", icon: Search },
  { label: "System Health", description: "Inspect app, cache, Postgres and integration readiness", href: "/system-health", keywords: "system health status operations cache postgres integrations", icon: Activity },
];

export function GtmCommandPalette() {
  return usePathname() === "/worklist" ? null : <ClassicCommandPalette/>;
}

function ClassicCommandPalette() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return COMMANDS;
    return COMMANDS.filter((command) => `${command.label} ${command.description} ${command.keywords}`.toLowerCase().includes(term));
  }, [query]);

  function openPalette() {
    if (document.querySelector('[data-performance-only="true"]')) return;
    setQuery("");
    setActiveIndex(0);
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  useEffect(() => {
    if (!open) return;
    // Close any dialog opened before the workspace session finished loading.
    const viewer = () => { if (document.querySelector('[data-performance-only="true"]')) setOpen(false); };
    const observer = new MutationObserver(viewer);
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-performance-only"], childList: true });
    viewer();
    return () => observer.disconnect();
  }, [open]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (document.querySelector('[data-performance-only="true"]')) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => {
          if (!value) requestAnimationFrame(() => inputRef.current?.focus());
          return !value;
        });
        return;
      }
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("sdr:search", openPalette);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("sdr:search", openPalette);
    };
  }, []);

  function run(command: Command) {
    setOpen(false);
    if (document.querySelector('[data-performance-only="true"]')) return;
    router.push(command.href);
  }

  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!filtered.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + filtered.length) % filtered.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(filtered[Math.min(activeIndex, filtered.length - 1)]);
    }
  }

  const safeActiveIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  return (
    <>
      {!open && (
        <button className="gtm-command-trigger" type="button" onClick={openPalette} aria-label="Open GTM command palette">
          <Search size={15}/><span>Search GTM</span><kbd>⌘K</kbd>
        </button>
      )}
      <AnimatePresence>
        {open && (
          <motion.div
            className="gtm-command-backdrop"
            role="presentation"
            onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
          >
            <motion.section
              className="gtm-command-palette"
              role="dialog"
              aria-modal="true"
              aria-label="GTM command palette"
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="gtm-command-search">
                <Search size={18}/>
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
                  onKeyDown={onInputKeyDown}
                  placeholder="Search dashboard, accounts, prospecting…"
                  aria-label="Search GTM commands"
                />
                <button type="button" onClick={() => setOpen(false)} aria-label="Close command palette"><X size={16}/></button>
              </div>
              <div className="gtm-command-results" role="listbox" aria-label="Commands">
                {filtered.length ? filtered.map((command, index) => {
                  const Icon = command.icon;
                  return (
                    <button
                      key={command.href + command.label}
                      type="button"
                      className={index === safeActiveIndex ? "active" : ""}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => run(command)}
                      role="option"
                      aria-selected={index === safeActiveIndex}
                    >
                      <span className="gtm-command-icon"><Icon size={17}/></span>
                      <span className="gtm-command-copy"><strong>{command.label}</strong><small>{command.description}</small></span>
                      <span className="gtm-command-enter">↵</span>
                    </button>
                  );
                }) : <div className="gtm-command-empty">No matching GTM command</div>}
              </div>
              <footer className="gtm-command-footer"><span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>↵</kbd> Open</span><span><kbd>Esc</kbd> Close</span></footer>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
