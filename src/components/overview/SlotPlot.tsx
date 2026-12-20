import { useId } from 'react';
import type { Slot } from '../../engine';
import { Icon } from '../layout/Icon';

interface SlotPlotProps {
  slots: Slot[];
  day: number;
  selected: Slot | undefined;
  totals: Map<string, number>;
  bookingCount: number;
  freeVolunteers: number | undefined;
  onDay: (day: number) => void;
  onSlot: (slotId: string) => void;
  onOpenSlot: () => void;
}

const number = (value: number) => value.toLocaleString('en-IN');

export function SlotPlot({ slots, day, selected, totals, bookingCount, freeVolunteers, onDay, onSlot, onOpenSlot }: SlotPlotProps) {
  const gradient = useId();
  const days = [...new Set(slots.map((slot) => slot.day))];
  const daySlots = slots.filter((slot) => slot.day === day);
  const count = selected ? totals.get(selected.id) ?? 0 : 0;
  const max = Math.max(0, ...totals.values());
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, max / 3)));
  const tick = Math.ceil(Math.max(1, max / 3) / magnitude) * magnitude;
  const points = daySlots.map((slot, i) => ({
    id: slot.id,
    x: daySlots.length === 1 ? 330 : 58 + i * 550 / (daySlots.length - 1),
    y: 144 - (totals.get(slot.id) ?? 0) * 126 / (tick * 3),
  }));
  const first = points.at(0);
  const last = points.at(-1);
  const line = points.map(({ x, y }) => `${x},${y}`).join(' ');

  return (
    <section className="cm-surface cm-panel cm-plot" aria-label="Planned seats by slot">
      <header className="cm-panel-heading">
        <h2>Planned seats by slot</h2>
        <select className="cm-control" aria-label="Plot day" value={day} onChange={(e) => onDay(Number(e.target.value))}>
          {days.map((item) => <option key={item} value={item}>Day {item}</option>)}
        </select>
      </header>
      {selected ? <>
        <p className="cm-plot-caption"><strong>{number(count)} seats</strong><span>{selected.id} · {selected.start}–{selected.end}</span></p>
        {daySlots.length <= 10 && first && last ? <>
          <svg className="cm-chart" viewBox="0 0 644 152" aria-hidden="true">
            <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox">
              <stop offset="0" stopColor="currentColor" stopOpacity=".34" /><stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient></defs>
            {[0, 1, 2, 3].map((i) => <g key={i}>
              <line x1="48" x2="626" y1={144 - 42 * i} y2={144 - 42 * i} className="cm-chart-guide" />
              <text x="40" y={148 - 42 * i} textAnchor="end" className="cm-chart-label">{number(i * tick)}</text>
            </g>)}
            {points.length > 1 && <><polygon points={`${first.x},144 ${line} ${last.x},144`} fill={`url(#${gradient})`} />
              <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" /></>}
            {points.map(({ id, x, y }) => <circle key={id} cx={x} cy={y} r={id === selected.id ? 5 : 3} className={id === selected.id ? 'cm-chart-active' : ''} fill="currentColor" />)}
          </svg>
          <div className="cm-plot-points" style={{ gridTemplateColumns: `repeat(${daySlots.length}, minmax(0,1fr))` }}>
            {daySlots.map((slot) => <button type="button" key={slot.id} aria-pressed={slot.id === selected.id} onClick={() => onSlot(slot.id)}>
              <span>{slot.id}</span><strong>{number(totals.get(slot.id) ?? 0)}</strong>
            </button>)}
          </div>
        </> : <ul className="cm-slot-list">
          {daySlots.map((slot) => <li key={slot.id}><button type="button" aria-pressed={slot.id === selected.id} onClick={() => onSlot(slot.id)}>
            <span>{slot.id} · {slot.start}–{slot.end}</span><strong>{number(totals.get(slot.id) ?? 0)}</strong>
            <progress aria-label={`Planned seats in ${slot.id}`} value={totals.get(slot.id) ?? 0} max={tick * 3} />
          </button></li>)}
        </ul>}
        {daySlots.every((slot) => !totals.get(slot.id)) && <p className="cm-muted text-xs">There are no planned seats on this day.</p>}
        <footer className="cm-plot-footer">
          <span>{bookingCount} {bookingCount === 1 ? 'event' : 'events'} · {freeVolunteers === undefined ? 'Past slot' : `${freeVolunteers} volunteers free`}</span>
          <select aria-label="Plot slot" className="cm-control" value={selected.id} onChange={(e) => onSlot(e.target.value)}>
            {daySlots.map((slot) => <option key={slot.id} value={slot.id}>{slot.id} · {slot.start}</option>)}
          </select>
          <button type="button" className="cm-link" onClick={onOpenSlot}>View slot <Icon name="next" /></button>
        </footer>
      </> : <p className="cm-muted">No slots in this plan.</p>}
    </section>
  );
}
