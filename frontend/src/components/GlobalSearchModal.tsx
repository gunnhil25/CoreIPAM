import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { api } from '../api/client';
import { SearchResultItem } from '../types';
import { Badge } from './Badge';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({ open, onClose }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setQuery('');
      setResults([]);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !query.trim()) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.get<{ query: string; results: SearchResultItem[] }>(
          `/search?q=${encodeURIComponent(query.trim())}`
        );
        setResults(res.results);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 p-4 bg-black/60 backdrop-blur-xs" onClick={onClose}>
      <div
        className="w-full max-w-xl rounded-xl border bg-[var(--surface)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b">
          <Search className="w-4 h-4 text-[var(--fg-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search IPs, MACs, hostnames, devices, VLANs, subnets..."
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--fg-muted)]"
          />
          <button onClick={onClose} className="p-1 text-[var(--fg-muted)] hover:text-[var(--fg)]">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto divide-y">
          {loading && <div className="px-4 py-6 text-xs text-center text-[var(--fg-muted)]">Searching...</div>}
          {!loading && query.trim() && results.length === 0 && (
            <div className="px-4 py-8 text-xs text-center text-[var(--fg-muted)]">No matching resources found.</div>
          )}
          {!loading && !query.trim() && (
            <div className="px-4 py-8 text-xs text-center text-[var(--fg-muted)]">
              Type an IP, hostname, MAC address, device name, VLAN, or subnet CIDR.
            </div>
          )}
          {results.map((item) => (
            <button
              key={`${item.entity_type}-${item.id}`}
              onClick={() => {
                navigate(item.href);
                onClose();
              }}
              className="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-[var(--surface-2)] transition-colors"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{item.title}</div>
                {item.subtitle && <div className="text-xs text-[var(--fg-muted)] truncate">{item.subtitle}</div>}
              </div>
              <Badge label={item.entity_type} tone="neutral" className="ml-3 shrink-0 uppercase" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
