/** 看起來是字，按下去是手機原生的選單 */
export function Pick<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return <span className="pick"><span aria-hidden="true">{options.find(([key]) => key === value)?.[1] ?? value}</span><select aria-label={label} value={value} onChange={(event) => onChange(options[event.target.selectedIndex][0])}>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></span>;
}

/** 條件表的一列：左邊名稱，右邊答案 */
export function PickRow<T extends string | number>({ name, ...pick }: { name: string; label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return <div className="pick-row"><span>{name}</span><Pick {...pick} /></div>;
}
