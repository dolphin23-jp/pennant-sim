import type { ReactNode } from 'react';

/** A sort or filter control with a short visible label in front (the control carries
 * its own accessible name). */
export function FilterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="offseason-filter">
      <span className="offseason-filter__label" aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}
