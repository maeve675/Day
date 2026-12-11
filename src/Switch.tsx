export function Switch({ label, value, onChange, disabled = false }: { label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <button className="switch" role="switch" aria-label={label} aria-checked={value} disabled={disabled} onClick={() => onChange(!value)}><span /></button>
}
