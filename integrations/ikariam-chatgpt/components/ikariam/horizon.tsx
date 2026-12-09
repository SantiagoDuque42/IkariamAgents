'use client';

export function Horizon({ value, onChange }: { value: number; onChange: (hours: number) => void }) {
  return <div className="segmented" role="group" aria-label="Horizonte de planificación">
    {[6, 12, 24, 72].map((option) => <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>{option} h</button>)}
  </div>;
}
