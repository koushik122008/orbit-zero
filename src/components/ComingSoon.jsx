import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { NavIcon } from './Sidebar.jsx';

export default function ComingSoon({ item, onBack }) {
  return (
    <section className="coming-soon view-fade" aria-labelledby="coming-soon-title">
      <div className="coming-soon-content">
        <div className="coming-soon-emblem" aria-hidden="true">
          <NavIcon name={item.icon} size={22} />
        </div>
        <h2 id="coming-soon-title" className="coming-soon-title">
          {item.label}
        </h2>
        <p className="coming-soon-state">Coming soon</p>
        <p className="coming-soon-description">{item.comingSoonSummary}</p>
        <button type="button" className="back-btn" onClick={onBack}>
          <ArrowLeft size={16} strokeWidth={1.8} />
          Back to Main Dashboard
        </button>
      </div>
    </section>
  );
}
