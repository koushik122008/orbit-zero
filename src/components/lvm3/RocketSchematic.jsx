import React, { useState } from 'react';
import { formatMissionTClock } from './MissionTimeline.js';

/**
 * Interactive technical SVG schematic of the ISRO LVM3 / GSLV Mark III.
 * Mirrors the live 3D rocket state (boosters attached/active/separated,
 * fairing split, core separated, C25 firing, satellite deployed with solar panels).
 * Hovering or focusing any part reveals its name, purpose, status & scheduled event.
 */

const STATUS_COLOR = {
  Active: '#f59e0b',
  Attached: '#5cd4ff',
  Inactive: '#8b95a6',
  Separated: '#475569',
  Deployed: '#34d399',
};

export default function RocketSchematic({ vehicleState }) {
  const [hoveredId, setHoveredId] = useState(null);

  if (!vehicleState) return null;

  const byId = Object.fromEntries(vehicleState.stageStatuses.map((s) => [s.id, s]));
  const s200L = byId['s200-left'];
  const s200R = byId['s200-right'];
  const l110 = byId.l110;
  const c25 = byId.c25;
  const fairing = byId.fairing;
  const payload = byId.payload;

  const activeInfo = hoveredId ? byId[hoveredId] : null;
  const isBoosterSep = s200L.status === 'Separated';
  const isFairingSep = fairing.status === 'Separated';
  const isCoreSep = l110.status === 'Separated';
  const isDeployed = payload.status === 'Deployed';

  const partProps = (id) => ({
    tabIndex: 0,
    role: 'button',
    'aria-label': `${byId[id].label}: ${byId[id].status}`,
    className: `sch-part ${hoveredId === id ? 'is-hovered' : ''}`,
    onMouseEnter: () => setHoveredId(id),
    onMouseLeave: () => setHoveredId(null),
    onFocus: () => setHoveredId(id),
    onBlur: () => setHoveredId(null),
  });

  return (
    <div className="lvm3-schematic-wrap">
      <svg
        viewBox="0 0 180 220"
        className="lvm3-schematic-svg"
        role="img"
        aria-label="Interactive LVM3 rocket schematic"
      >
        <defs>
          <linearGradient id="schOrangeFlame" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fff7d6" />
            <stop offset="55%" stopColor="#ff9438" />
            <stop offset="100%" stopColor="#ff5500" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="schBlueFlame" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f0fbff" />
            <stop offset="55%" stopColor="#5cd4ff" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Satellite Payload (revealed after fairing separation) */}
        <g
          {...partProps('payload')}
          transform={isDeployed ? 'translate(0, -14)' : 'translate(0, 0)'}
          style={{ transition: 'transform 0.45s ease' }}
        >
          {/* Solar wings unfold once deployed */}
          {isDeployed && (
            <g>
              <rect x="44" y="42" width="32" height="10" rx="1.5" fill="#1d4ed8" stroke="#5cd4ff" strokeWidth="0.9" />
              <rect x="104" y="42" width="32" height="10" rx="1.5" fill="#1d4ed8" stroke="#5cd4ff" strokeWidth="0.9" />
            </g>
          )}
          <rect
            x="80"
            y="34"
            width="20"
            height="26"
            rx="2"
            fill={isDeployed ? '#eab308' : '#b48b2d'}
            stroke={STATUS_COLOR[payload.status]}
            strokeWidth="1.2"
          />
          <line x1="90" y1="30" x2="90" y2="34" stroke="#e2e8f0" strokeWidth="1.4" />
        </g>

        {/* Hammerhead Fairing Halves */}
        <g
          {...partProps('fairing')}
          style={{
            opacity: isFairingSep ? 0.28 : 1,
            transition: 'opacity 0.4s ease',
          }}
        >
          <g
            transform={isFairingSep ? 'translate(-20, 8) rotate(-18 82 40)' : ''}
            style={{ transition: 'transform 0.45s ease' }}
          >
            <path
              d="M90 12 C76 18 71 34 71 50 L71 65 L90 65 Z"
              fill="#e2e8f0"
              stroke={STATUS_COLOR[fairing.status]}
              strokeWidth="1"
            />
            <rect x="78" y="38" width="12" height="3" fill="#ff7722" />
            <rect x="78" y="41" width="12" height="3" fill="#ffffff" />
            <rect x="78" y="44" width="12" height="3" fill="#138808" />
          </g>
          <g
            transform={isFairingSep ? 'translate(20, 8) rotate(18 98 40)' : ''}
            style={{ transition: 'transform 0.45s ease' }}
          >
            <path
              d="M90 12 C104 18 109 34 109 50 L109 65 L90 65 Z"
              fill="#dce3ec"
              stroke={STATUS_COLOR[fairing.status]}
              strokeWidth="1"
            />
            <rect x="90" y="38" width="12" height="3" fill="#ff7722" />
            <rect x="90" y="41" width="12" height="3" fill="#ffffff" />
            <rect x="90" y="44" width="12" height="3" fill="#138808" />
          </g>
        </g>

        {/* C25 Cryogenic Upper Stage (dark charcoal + chevron interstage) */}
        <g {...partProps('c25')}>
          <rect
            x="76"
            y="65"
            width="28"
            height="42"
            rx="1.5"
            fill="#374151"
            stroke={STATUS_COLOR[c25.status]}
            strokeWidth="1.2"
          />
          {/* Iconic chevron interstage graphic */}
          <path
            d="M76 96 L83 106 L90 96 L97 106 L104 96"
            fill="none"
            stroke="#cbd5e1"
            strokeWidth="1.5"
          />
          {c25.status === 'Active' && (
            <polygon points="82,107 98,107 90,148" fill="url(#schBlueFlame)" />
          )}
        </g>

        {/* L110 Liquid Core Stage */}
        <g
          {...partProps('l110')}
          transform={isCoreSep ? 'translate(0, 14)' : ''}
          style={{
            opacity: isCoreSep ? 0.28 : 1,
            transition: 'all 0.45s ease',
          }}
        >
          <rect
            x="76"
            y="107"
            width="28"
            height="68"
            rx="1.5"
            fill="#e8eef5"
            stroke={STATUS_COLOR[l110.status]}
            strokeWidth="1.2"
          />
          <text
            x="90"
            y="128"
            textAnchor="middle"
            fontSize="7"
            fontWeight="700"
            fill="#1e293b"
          >
            ISRO
          </text>
          {/* Twin Vikas nozzles */}
          <polygon points="81,175 88,175 90,185 79,185" fill="#64748b" />
          <polygon points="92,175 99,175 101,185 90,185" fill="#64748b" />
          {l110.status === 'Active' && (
            <polygon points="80,185 100,185 90,214" fill="url(#schOrangeFlame)" />
          )}
        </g>

        {/* S200 Left Booster */}
        <g
          {...partProps('s200-left')}
          transform={isBoosterSep ? 'translate(-18, 12) rotate(-14 60 140)' : ''}
          style={{
            opacity: isBoosterSep ? 0.28 : 1,
            transition: 'all 0.45s ease',
          }}
        >
          <path d="M51 112 C51 98 60 88 60 88 C60 88 69 98 69 112 Z" fill="#e8eef5" stroke={STATUS_COLOR[s200L.status]} strokeWidth="1" />
          <rect x="51" y="112" width="18" height="68" fill="#e8eef5" stroke={STATUS_COLOR[s200L.status]} strokeWidth="1.1" />
          <polygon points="53,180 67,180 70,192 50,192" fill="#5d4132" />
          <text x="60" y="148" textAnchor="middle" fontSize="6" fontWeight="700" fill="#1e293b" transform="rotate(-90 60 148)">
            ISRO
          </text>
          {s200L.status === 'Active' && (
            <polygon points="50,192 70,192 60,218" fill="url(#schOrangeFlame)" />
          )}
        </g>

        {/* S200 Right Booster */}
        <g
          {...partProps('s200-right')}
          transform={isBoosterSep ? 'translate(18, 12) rotate(14 120 140)' : ''}
          style={{
            opacity: isBoosterSep ? 0.28 : 1,
            transition: 'all 0.45s ease',
          }}
        >
          <path d="M111 112 C111 98 120 88 120 88 C120 88 129 98 129 112 Z" fill="#e8eef5" stroke={STATUS_COLOR[s200R.status]} strokeWidth="1" />
          <rect x="111" y="112" width="18" height="68" fill="#e8eef5" stroke={STATUS_COLOR[s200R.status]} strokeWidth="1.1" />
          <polygon points="113,180 127,180 130,192 110,192" fill="#5d4132" />
          <text x="120" y="148" textAnchor="middle" fontSize="6" fontWeight="700" fill="#1e293b" transform="rotate(90 120 148)">
            INDIA
          </text>
          {s200R.status === 'Active' && (
            <polygon points="110,192 130,192 120,218" fill="url(#schOrangeFlame)" />
          )}
        </g>
      </svg>

      {activeInfo ? (
        <div className="sch-tooltip" role="tooltip">
          <div className="sch-tooltip-head">
            <strong>{activeInfo.label}</strong>
            <span
              className="sch-status-dot"
              style={{ color: STATUS_COLOR[activeInfo.status] }}
            >
              {activeInfo.status}
            </span>
          </div>
          <p>{activeInfo.purpose}</p>
          <span className="sch-tooltip-time">
            Event: {formatMissionTClock(activeInfo.eventTime)}
          </span>
        </div>
      ) : (
        <p className="sch-hint">Hover any stage to inspect</p>
      )}
    </div>
  );
}
