type NumericProps = { id: string; label: string; min: number; max: number };
type NumericValue =
  | { optional?: false; value: number; onChange: (value: number) => void }
  | { optional: true; value?: number; onChange: (value: number | undefined) => void; placeholder?: string };

export function bounded(value: number, lower: number, upper: number) {
  return Math.min(upper, Math.max(lower, Number.isFinite(value) ? Math.trunc(value) : lower));
}

export function NumberField(props: NumericProps & NumericValue) {
  const { id, label, value, min, max } = props;
  return <label className="field" htmlFor={id}><span>{label}</span>
    <input id={id} type="number" inputMode="numeric" min={min} max={max} value={value ?? ''}
      placeholder={props.optional ? props.placeholder : undefined}
      onChange={(event) => {
        const entered = event.target.value;
        if (props.optional && !entered) props.onChange(undefined);
        else props.onChange(bounded(Number(entered), min, max));
      }} />
  </label>;
}
