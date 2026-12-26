import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, CornerDownLeft, Search, X } from 'lucide-react';
import { api } from '../api/client';
import { SearchResultItem } from '../types';
import { Badge } from './Badge';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

const ENTITY_TONE: Record<string, string> = {
  ip: 'static',
  device: 'active',
  subnet: 'dhcp',
  vlan: 'planned',
  rack: 'reserved',
  site: 'neutral',
  wireless: 'planned',
  vpn: 'reserved',
};

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({ open, onClose }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setQuery('');
      setResults([]);
      setLoading(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || !trimmed) {
      seqRef.current += 1;
      setResults([]);
      setLoading(false);
      return;
    }
    const reqId = ++seqRef.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.get<{ query: string; results: SearchResultItem[] }>(
          `/search?q=${encodeURIComponent(trimmed)}`
        );
        if (reqId === seqRef.current) {
          setResults(res.results);
          setActiveIndex(0);
        }
      } catch {
        if (reqId === seqRef.current) {
          setResults([]);
        }
      } finally {
        if (reqId === seqRef.current) {
          setLoading(false);
        }
      }
    }, 140);
    return () => window.clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  const selectItem = (item: SearchResultItem) => {
    navigate(item.href);
    onClose();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((i) => (i + 1) % results.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((i) => (i - 1 + results.length) % results.length);
      }
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      selectItem(results[activeIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-20 p-4 bg-black/55 backdrop-blur-[3px] modal-backdrop-enter"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border bg-[var(--surface)] shadow-2xl overflow-hidden modal-panel-enter"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Global network search"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b">
          <Search className="w-4 h-4 text-[var(--accent-fg)] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search IPs, MACs, hostnames, devices, racks, VLAN tags, subnets..."
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--fg-muted)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded text-[var(--fg-muted)] hover:text-[var(--fg)]"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] rounded border bg-[var(--surface-2)] text-[var(--fg-muted)]">
            Esc
          </kbd>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y">
          {loading && (
            <div className="px-4 py-6 text-xs text-center text-[var(--fg-muted)] skeleton-pulse">
              Searching homelab inventory...
            </div>
          )}
          {!loading && query.trim() && results.length === 0 && (
            <div className="px-4 py-8 text-xs text-center text-[var(--fg-muted)]">
              No matching resources found for <span className="font-mono text-[var(--fg)]">"{query.trim()}"</span>.
            </div>
          )}
          {!loading && !query.trim() && (
            <div className="px-4 py-8 text-xs text-center text-[var(--fg-muted)]">
              Type an IP, hostname, MAC address, device name, rack, VLAN ID (e.g. <span className="font-mono">VLAN 10</span>), or CIDR.
            </div>
          )}
          {results.map((item, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <button
                key={`${item.entity_type}-${item.id}`}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => selectItem(item)}
                className={`w-full flex items-center justify-between px-4 py-2.5 text-left transition-colors ${
                  isSelected ? 'bg-indigo-500/12' : 'hover:bg-[var(--surface-2)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{item.title}</div>
                  {item.subtitle && <div className="text-xs text-[var(--fg-muted)] truncate">{item.subtitle}</div>}
                </div>
                <Badge
                  label={item.entity_type}
                  tone={ENTITY_TONE[item.entity_type] || 'neutral'}
                  className="ml-3 shrink-0 uppercase"
                />
              </button>
            );
          })}
        </div>

        <div className="px-4 py-2 border-t bg-[var(--surface-2)]/50 flex items-center justify-between text-[11px] text-[var(--fg-muted)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <ArrowUp className="w-3 h-3" />
              <ArrowDown className="w-3 h-3" /> Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3" /> Open
            </span>
          </div>
          <span>{results.length > 0 ? `${results.length} results` : 'Ctrl+K'}</span>
        </div>
      </div>
    </div>
  );
};
