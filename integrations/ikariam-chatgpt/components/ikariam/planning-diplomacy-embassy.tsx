import type { Embassy } from '../../lib/icariam/diplomacy-embassy';
import { coordLabel, Empty, n, time } from './ui';

export function PlanningEmbassy({ embassy }: { embassy: Embassy }) {
  if (!embassy) return <section className="panel"><h3>Embajada</h3><Empty>Falta identificar la capital de la cuenta.</Empty></section>;
  const { name, point, level, reading } = embassy;
  return <div className="diplo-stack">
    <section className="panel" aria-labelledby="diplo-embassy-title">
      <div className="card-head"><div><h3 id="diplo-embassy-title">Embajada de {name}</h3>
        <p>{[point && coordLabel(point.x, point.y), level != null && 'Nivel ' + n(level)].filter(Boolean).join(' · ')}</p>
        {reading && <p>Menú observado el {time(reading.observedAt, true)}</p>}</div></div>
      {reading ? <>
        {reading.options.length > 0 && <ul className="diplo-embassy-options" aria-label="Opciones de la Embajada">
          {reading.options.map(({ label, kind, enabled }) => <li className="diplo-status" key={label}>
            {label} · {!enabled ? 'No disponible' : kind === 'gestion' ? 'Gestión' : kind === 'consulta' ? 'Consulta' : 'Por revisar'}
          </li>)}
        </ul>}
        {reading.pending.length > 0 && <p className="quiet">Pendientes de lectura {reading.pending.join(', ')}.</p>}
      </> : <Empty>Primera lectura pendiente. Puedes iniciar la consulta con «DIPLOMAT, lee la Embajada» en una sesión de Atlas.</Empty>}
    </section>
    {reading?.sections.map((entry) => <section key={entry.label} className="panel diplo-embassy-section">
      <div className="card-head"><div><h3>{entry.label}</h3><p>Observado el {time(entry.at, true)}</p></div></div>
      {entry.properties.length > 0 && <dl className="diplo-museums">
        {entry.properties.map(({ label, value }, i) => <div key={i}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      {entry.lines.length > 0 && <ul>{entry.lines.map((line) => <li key={line}>{line}</li>)}</ul>}
      {entry.tables.map((table, tableIndex) => <div key={tableIndex} className="table-wrap diplo-table" tabIndex={0} role="region"
        aria-label={table.title ?? entry.label + ' · Tabla ' + (tableIndex + 1)}>
        <table>{table.title && <caption>{table.title}</caption>}<tbody>{table.rows.map((row, i) =>
          <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody></table>
      </div>)}
    </section>)}
  </div>;
}
