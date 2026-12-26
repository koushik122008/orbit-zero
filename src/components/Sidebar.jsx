import React from 'react';
import {
  Globe2,
  Rocket,
  Satellite,
  Orbit,
  Sparkles,
  Waves,
  GitCompare,
  Layers,
  MessageSquare,
  FlaskConical,
  X,
} from 'lucide-react';
import { NAV_ITEMS } from '../data/navigation.js';

export function NavIcon({ name, size = 18 }) {
  switch (name) {
    case 'globe':
      return <Globe2 size={size} strokeWidth={1.75} />;
    case 'rocket':
      return <Rocket size={size} strokeWidth={1.75} />;
    case 'compare':
      return <GitCompare size={size} strokeWidth={1.75} />;
    case 'layers':
      return <Layers size={size} strokeWidth={1.75} />;
    case 'satellite':
      return <Satellite size={size} strokeWidth={1.75} />;
    case 'debris':
      return <Orbit size={size} strokeWidth={1.75} />;
    case 'asteroid':
      return <Sparkles size={size} strokeWidth={1.75} />;
    case 'assistant':
      return <MessageSquare size={size} strokeWidth={1.75} />;
    case 'flask':
      return <FlaskConical size={size} strokeWidth={1.75} />;
    case 'whale':
      return <Waves size={size} strokeWidth={1.75} />;
    default:
      return <Globe2 size={size} strokeWidth={1.75} />;
  }
}

export function OrbitZeroMark({ className }) {
  return (
    <svg
      className={className}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="18" cy="18" r="10.5" stroke="#5BB8FF" strokeWidth="1.6" />
      <circle
        cx="18"
        cy="18"
        r="4"
        fill="#5BB8FF"
        fillOpacity="0.22"
        stroke="#E6EEF8"
        strokeWidth="1.2"
      />
      <ellipse
        cx="18"
        cy="18"
        rx="16"
        ry="6.4"
        transform="rotate(-24 18 18)"
        stroke="#A4C6E8"
        strokeWidth="1.2"
        strokeOpacity="0.72"
      />
      <circle cx="30.5" cy="11.2" r="2.1" fill="#5BB8FF" />
    </svg>
  );
}

export default function Sidebar({ activeId, onSelect, isOpen, onClose }) {
  return (
    <>
      <div
        className={`sidebar-backdrop ${isOpen ? 'is-open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`sidebar ${isOpen ? 'is-open' : ''}`}
        aria-label="Mission navigation"
      >
        <div className="brand">
          <OrbitZeroMark className="brand-mark" />
          <div className="brand-text">
            <h1 className="brand-name">Orbit Zero</h1>
            <p className="brand-subtitle">Space Mission Control</p>
          </div>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onClose}
            aria-label="Close navigation menu"
          >
            <X size={16} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${isActive ? 'is-active' : ''}`}
                onClick={() => {
                  onSelect(item.id);
                  onClose();
                }}
                aria-current={isActive ? 'page' : undefined}
              >
                <span className="nav-item-icon" aria-hidden="true">
                  <NavIcon name={item.icon} />
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <span className="stage-indicator">
            <span className="status-dot" aria-hidden="true" />
            Orbit Zero 2.0
          </span>
          <span className="sidebar-version">v2.0</span>
        </div>
      </aside>
    </>
  );
}
